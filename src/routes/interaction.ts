import type { RequestHandler, Response } from 'express';
import { Router } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { prisma } from '../db.js';
import { cspDirectives, redirectOrigins } from '../lib/csp.js';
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

  /**
   * Chrome applies `form-action` to every hop of a form submission's redirect
   * chain, not only to the URL the form names. Signing in on the interaction
   * page is a POST, and its chain ends at the client's `redirect_uri`, on the
   * client's own origin. Under the app-wide `form-action 'self'` Chrome
   * therefore aborts the last hop: the server completed the login and issued
   * the code, but the browser stays on the login screen with no error and
   * nothing happens. Pressing "sign in" again then reports that the request
   * expired, because the first press had already spent the interaction.
   *
   * So every response under this router names where its forms are allowed to
   * end up: the redirect URIs the client registered, resolved by the loader
   * below onto `res.locals.formActionOrigins` before this runs. Paths are
   * left off on purpose: CSP ignores the path component when it matches a
   * redirect, so carrying it would only suggest a precision that is not
   * there. `useDefaults: false` keeps helmet from mixing its own defaults
   * into a policy that otherwise matches the app-wide one directive for
   * directive.
   */
  const interactionCsp = helmet.contentSecurityPolicy({
    useDefaults: false,
    directives: {
      ...cspDirectives,
      formAction: [
        "'self'",
        // Helmet's directive function is typed against the bare Node
        // ServerResponse, which has no `locals`; Express adds it at runtime,
        // and the loader above has already set it by the time this runs.
        (_req, res) => ((res as unknown as Response).locals.formActionOrigins ?? []).join(' '),
      ],
    },
  });

  /**
   * One loader for the whole `/interaction/:uid` prefix: the details, the
   * client they belong to, and the origins its forms are allowed to submit
   * to, computed once and shared by every GET and POST under it instead of
   * being fetched again by each.
   *
   * The client is stored as `oauthClient`, not `client`: EJS treats a data
   * key named `client` as its own "compile a standalone function" option
   * (`_OPTS_PASSABLE_WITH_DATA` in ejs/lib/ejs.js), which silently drops the
   * `include()` helper every template on this router depends on.
   */
  router.use(
    '/interaction/:uid',
    asyncHandler(async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const details = await provider.interactionDetails(req, res);
      const clientId = String(details.params.client_id ?? '');
      res.locals.details = details;
      res.locals.oauthClient = await prisma.oAuthClient.findUnique({ where: { clientId } });
      res.locals.formActionOrigins = redirectOrigins(res.locals.oauthClient?.redirectUris ?? []);
      next();
    }),
    interactionCsp,
  );

  /** Guards a POST route to the one prompt it is meant to answer, so
   * `/confirm` (consent) can never mint a code by answering `confirm_login`,
   * and vice versa. */
  const expectPrompt = (name: string): RequestHandler => (req, res, next) =>
    res.locals.details.prompt.name === name
      ? next()
      : next(badRequest('wrong_prompt', `This step is not ${name}.`));

  /** The locals the login page needs, whether it is the first render or the
   * retry after a wrong password. */
  const renderLogin = (
    res: Response,
    uid: string,
    clientName: string | null,
    error: string | null,
    identifier: string,
  ): void => {
    res.render('login', {
      appName: clientName,
      error,
      identifier,
      returnTo: '',
      action: `/interaction/${uid}/login`,
      // A student with no account yet leaves for the registration flow, and
      // this is what brings them back: the last step redirects here, where
      // the session it just started finishes the interaction and the app
      // gets its student. Without it registering ends on /account and the
      // app is left waiting for an answer that never comes.
      registerHref: registerHref(`/interaction/${uid}`),
    });
  };

  router.get(
    '/interaction/:uid',
    asyncHandler(async (req, res) => {
      const details = res.locals.details;
      const client = res.locals.oauthClient;
      const clientId = String(details.params.client_id ?? '');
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
        renderLogin(res, details.uid, clientName, null, '');
        return;
      }

      // Both branches below resolve "who is this" the same way: from the
      // interaction's own session, not from our login cookie. Signing in
      // through the interaction never sets that cookie, so there is no
      // req.student fallback here: a security screen that fell back to a
      // different person's name would be worse than one that errors, and by
      // the time either prompt is showing, the policy check that got us here
      // already required a session accountId.
      const accountId = details.session?.accountId;
      const signedInStudent = accountId
        ? await prisma.student.findUnique({ where: { id: accountId } })
        : null;

      if (details.prompt.name === 'confirm_login') {
        res.render('confirm-login', {
          uid: details.uid,
          clientName,
          logoUrl: client?.logoUrl ?? null,
          student: signedInStudent,
        });
        return;
      }

      if (details.prompt.name === 'consent') {
        res.render('interaction', {
          uid: details.uid,
          clientName,
          logoUrl: client?.logoUrl ?? null,
          scopes: describeScopes(String(details.params.scope ?? '')),
          student: signedInStudent,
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
      const details = res.locals.details;
      const body = loginBody.safeParse(req.body);

      // A student who mistyped their password must not see the app they are
      // signing in to disappear from the page.
      const rerender = (message: string): void => {
        const clientName = res.locals.oauthClient?.name ?? (String(details.params.client_id ?? '') || null);
        res.status(401);
        renderLogin(
          res,
          details.uid,
          clientName,
          message,
          typeof req.body?.identifier === 'string' ? req.body.identifier : '',
        );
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
        req.log.info(
          { studentId: student.id, uid: details.uid, confirmedBy: 'password' },
          'interaction login',
        );
        await provider.interactionFinished(
          req,
          res,
          // Typing the password here is the confirmation, so confirm_login is
          // answered in the same breath rather than asked on the next screen.
          { login: { accountId: student.id }, [CONFIRM_RESULT]: true },
          { mergeWithLastSubmission: false },
        );
      } catch (err) {
        rerender(errorText(req.t, err));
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
        { clientId: String(details.params.client_id ?? ''), uid: details.uid, confirmedBy: 'button' },
        'sign-in confirmed',
      );
      await provider.interactionFinished(
        req,
        res,
        { [CONFIRM_RESULT]: true },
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
