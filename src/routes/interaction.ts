import type { RequestHandler } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { allowFormActionTo, redirectOrigins } from '../lib/csp.js';
import { errorText } from '../lib/error-text.js';
import { asyncHandler, badRequest, clientIp } from '../lib/http.js';
import { registerHref } from '../lib/return-to.js';
import { CONFIRM_RESULT } from '../oidc/policy.js';
import { describeScopes } from '../oidc/scopes.js';
import { oidcProvider } from '../oidc/provider.js';
import { authenticate } from '../services/auth.js';

const loginBody = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

/**
 * The interaction endpoints oidc-provider redirects to when it needs a human:
 * first to prove who they are, then to approve what the app is asking for.
 *
 * These pages must never be cached or framed, because they are the whole
 * security boundary of the authorization request.
 */
export const interactionRouter = (): Router => {
  const router = Router();
  const provider = oidcProvider();

  router.use('/interaction', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  /**
   * Guards a POST route to the one prompt it is meant to answer, so
   * `/confirm` (consent) can never mint a code by answering `confirm_login`,
   * and vice versa. Stores the details it fetches on `res.locals.details` so
   * the route handler does not have to look them up again.
   */
  const expectPrompt = (name: string): RequestHandler => (req, res, next) => {
    void provider
      .interactionDetails(req, res)
      .then((details) => {
        res.locals.details = details;
        if (details.prompt.name !== name) {
          next(badRequest('wrong_prompt', `This step is not ${name}.`));
          return;
        }
        next();
      })
      .catch(next);
  };

  router.get(
    '/interaction/:uid',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const clientId = String(details.params.client_id ?? '');
      const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
      const clientName = client?.name ?? clientId;

      // Both pages below end in a form whose submission finishes at the
      // client's redirect_uri. Without this the browser refuses that last hop.
      allowFormActionTo(res, redirectOrigins(client?.redirectUris ?? []));

      if (details.prompt.name === 'login') {
        // Already signed in to GorkaAPI itself: no reason to ask twice.
        if (req.student) {
          await provider.interactionFinished(
            req,
            res,
            { login: { accountId: req.student.id } },
            { mergeWithLastSubmission: false },
          );
          return;
        }
        res.render('login', {
          appName: clientName,
          error: null,
          identifier: '',
          returnTo: '',
          action: `/interaction/${details.uid}/login`,
          // A student with no account yet leaves for the registration flow,
          // and this is what brings them back: the last step redirects here,
          // where the session it just started finishes the interaction and the
          // app gets its student. Without it registering ends on /account and
          // the app is left waiting for an answer that never comes.
          registerHref: registerHref(`/interaction/${details.uid}`),
        });
        return;
      }

      if (details.prompt.name === 'confirm_login') {
        // Whose sign-in this is comes from the interaction's own session, the
        // same way the consent screen reads it.
        const accountId = details.session?.accountId;
        const student = accountId
          ? await prisma.student.findUnique({ where: { id: accountId } })
          : null;

        res.render('confirm-login', {
          uid: details.uid,
          clientName,
          logoUrl: client?.logoUrl ?? null,
          student: student ?? req.student ?? null,
        });
        return;
      }

      if (details.prompt.name === 'consent') {
        // Whose consent this is comes from the interaction's own session, not
        // from our login cookie: signing in through the interaction does not
        // set one, so req.student is usually empty here.
        const accountId = details.session?.accountId;
        const consenting = accountId
          ? await prisma.student.findUnique({ where: { id: accountId } })
          : null;

        res.render('interaction', {
          uid: details.uid,
          clientName,
          logoUrl: client?.logoUrl ?? null,
          scopes: describeScopes(String(details.params.scope ?? '')),
          student: consenting ?? req.student ?? null,
        });
        return;
      }

      res.status(400).render('error', {
        title: req.t('error.cannotContinue'),
        message: `Unsupported interaction: ${details.prompt.name}`,
      });
    }),
  );

  router.post(
    '/interaction/:uid/login',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const body = loginBody.safeParse(req.body);

      /**
       * The same page again, with the message on it. It carries the form a
       * second time, so it needs the same widened form-action as the first
       * render, and the same heading: a student who mistyped their password
       * must not see the app they are signing in to disappear from the page.
       */
      const rerender = async (message: string): Promise<void> => {
        const clientId = String(details.params.client_id ?? '');
        const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
        allowFormActionTo(res, redirectOrigins(client?.redirectUris ?? []));

        res.status(401).render('login', {
          appName: client?.name ?? (clientId || null),
          error: message,
          identifier: typeof req.body?.identifier === 'string' ? req.body.identifier : '',
          returnTo: '',
          action: `/interaction/${details.uid}/login`,
          registerHref: registerHref(`/interaction/${details.uid}`),
        });
      };

      if (!body.success) {
        await rerender(req.t('error.fillBoth'));
        return;
      }

      try {
        const student = await authenticate({
          identifier: body.data.identifier,
          password: body.data.password,
          ip: clientIp(req),
        });
        req.log.info({ studentId: student.id, uid: details.uid }, 'interaction login');
        await provider.interactionFinished(
          req,
          res,
          // Typing the password here is the confirmation, so confirm_login is
          // answered in the same breath rather than asked on the next screen.
          { login: { accountId: student.id }, [CONFIRM_RESULT]: { by: 'password' } },
          { mergeWithLastSubmission: false },
        );
      } catch (err) {
        await rerender(errorText(req.t, err));
      }
    }),
  );

  /**
   * "Yes, sign me in". The only thing that answers confirm_login, and the only
   * button on a GorkaAPI page that lets an app have the student's identity when
   * the session, rather than the student, did the signing in.
   */
  router.post(
    '/interaction/:uid/continue',
    expectPrompt('confirm_login'),
    asyncHandler(async (req, res) => {
      const details = res.locals.details;

      req.log.info(
        { clientId: String(details.params.client_id ?? ''), uid: details.uid },
        'sign-in confirmed',
      );
      await provider.interactionFinished(
        req,
        res,
        { [CONFIRM_RESULT]: { by: 'button' } },
        { mergeWithLastSubmission: true },
      );
    }),
  );

  router.post(
    '/interaction/:uid/confirm',
    expectPrompt('consent'),
    asyncHandler(async (req, res) => {
      const details = res.locals.details;
      // expectPrompt guarantees the active prompt is consent, and the policy
      // only reaches consent once the login prompt has resolved with a
      // session account, so this is never empty.
      const accountId: string = details.session.accountId;
      const clientId = String(details.params.client_id ?? '');
      const missingScope = details.prompt.details.missingOIDCScope as string[] | undefined;
      const missingClaims = details.prompt.details.missingOIDCClaims as string[] | undefined;

      const grant = details.grantId
        ? ((await provider.Grant.find(details.grantId)) ??
          new provider.Grant({ accountId, clientId }))
        : new provider.Grant({ accountId, clientId });

      if (missingScope?.length) grant.addOIDCScope(missingScope.join(' '));
      if (missingClaims?.length) grant.addOIDCClaims(missingClaims);

      const grantId = await grant.save();
      req.log.info({ clientId, uid: details.uid }, 'consent granted');

      await provider.interactionFinished(
        req,
        res,
        { consent: { grantId } },
        { mergeWithLastSubmission: true },
      );
    }),
  );

  router.post(
    '/interaction/:uid/abort',
    asyncHandler(async (req, res) => {
      req.log.info('consent denied');
      await provider.interactionFinished(
        req,
        res,
        {
          error: 'access_denied',
          error_description: 'The student did not approve the request.',
        },
        { mergeWithLastSubmission: false },
      );
    }),
  );

  return router;
};
