import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { errorText } from '../lib/error-text.js';
import { asyncHandler, clientIp } from '../lib/http.js';
import { registerHref } from '../lib/return-to.js';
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

  router.get(
    '/interaction/:uid',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const clientId = String(details.params.client_id ?? '');
      const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
      const clientName = client?.name ?? clientId;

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

      const rerender = (message: string): void => {
        res.status(401).render('login', {
          appName: null,
          error: message,
          identifier: typeof req.body?.identifier === 'string' ? req.body.identifier : '',
          returnTo: '',
          action: `/interaction/${details.uid}/login`,
          registerHref: registerHref(`/interaction/${details.uid}`),
        });
      };

      if (!body.success) {
        rerender(req.t('error.fillBoth'));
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
          { login: { accountId: student.id } },
          { mergeWithLastSubmission: false },
        );
      } catch (err) {
        rerender(errorText(req.t, err));
      }
    }),
  );

  router.post(
    '/interaction/:uid/confirm',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const accountId = details.session?.accountId;
      if (!accountId) {
        res.status(400).render('error', {
          title: req.t('error.cannotContinue'),
          message: req.t('error.signInAgain'),
        });
        return;
      }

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
