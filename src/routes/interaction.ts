import { Router, type Request, type Response } from 'express';
import type { InteractionDetails, InteractionResult } from 'oidc-provider';
import { z } from 'zod';
import { prisma } from '../db.js';
import { errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, clientIp } from '../lib/http.js';
import { librusHref, registerHref } from '../lib/return-to.js';
import { helpHref } from '../lib/wizard.js';
import { endSession } from '../lib/session.js';
import { CONFIRM_RESULT } from '../oidc/policy.js';
import { describeScopes } from '../oidc/scopes.js';
import { forgetOidcSession, oidcProvider } from '../oidc/provider.js';
import { authenticate } from '../services/auth.js';
import { holdForSecondStep, owesSecondStep, renderSecondStep, takeSecondStep } from './second-step.js';

const loginBody = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

/**
 * Whether our own login cookie can stand in for the password on this login
 * prompt. It answers each reason the prompt fired for, or none of them:
 *
 *   - no_session: yes, that is what it is for.
 *   - max_age: if the password was typed within the age the app allows.
 *   - login_prompt (prompt=login): only if the password was typed after the
 *     app asked, which is what happens when a student registers or signs in
 *     on our own pages in the middle of the request.
 *   - librus_expired: yes. The cookie would not have been loaded if the
 *     account still had to go back to Librus (loadSession()).
 *
 * Anything else (an id_token_hint naming someone, a session older than a
 * password reset) goes to the password page. A cookie from before `auth` was
 * recorded answers only no_session.
 */
const cookieAnswersLogin = (details: InteractionDetails, authAt: number | undefined): boolean =>
  details.prompt.reasons.every((reason) => {
    switch (reason) {
      case 'no_session':
      case 'librus_expired':
        return true;
      case 'max_age': {
        const maxAge = Number(details.params.max_age);
        return authAt !== undefined && Number.isFinite(maxAge) && Date.now() - authAt <= maxAge * 1000;
      }
      case 'login_prompt':
        return authAt !== undefined && Math.floor(authAt / 1000) > details.iat;
      default:
        return false;
    }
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
   * Records what the student decided and sends the browser on, for the routes
   * a form posts to. It answers with a page (views/continue.ejs) whose meta
   * refresh opens the next URL, not with a redirect.
   *
   * Chrome holds every redirect that follows a form submission against the
   * `form-action` of the page the form was on, and that chain does not end at
   * the client's redirect_uri: the app's callback usually redirects again, to
   * another origin or to a deep link such as listingapp://auth. We cannot know
   * those addresses, so they cannot be listed in the policy. Chrome then drops
   * the hop silently. The app has already spent the code, the student still
   * sees our page, presses the button again and is told the request expired.
   *
   * A meta refresh is a new navigation with no form behind it, so form-action
   * does not apply to it and can stay at 'self' on the password page.
   */
  const finishFromForm = async (
    req: Request,
    res: Response,
    result: InteractionResult,
    options: { mergeWithLastSubmission: boolean },
  ): Promise<void> => {
    const nextUrl = await provider.interactionResult(req, res, result, options);
    res.render('continue', { nextUrl });
  };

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
        // Already signed in to GorkaAPI itself: no reason to ask twice, as long
        // as that sign-in answers every reason this prompt fired for.
        if (req.student && cookieAnswersLogin(details, req.studentAuthAt)) {
          await provider.interactionFinished(
            req,
            res,
            {
              login: {
                accountId: req.student.id,
                // When the password was really typed, so the app's auth_time
                // and every later max_age are measured from that, not from now.
                ...(req.studentAuthAt === undefined ? {} : { ts: Math.floor(req.studentAuthAt / 1000) }),
              },
            },
            { mergeWithLastSubmission: false },
          );
          return;
        }
        res.render('login', {
          appName: clientName,
          logoUrl: client?.logoUrl ?? null,
          abortHref: `/interaction/${details.uid}/abort`,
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
          librusHref: librusHref(`/interaction/${details.uid}`),
          // The wizard is the same detour, step by step.
          helpHref: helpHref({ returnTo: `/interaction/${details.uid}` }),
          // An app that knows this person has no account yet (its own sign-up
          // button) sends screen=register, and gets the sign-up path first,
          // with the sign-in form folded away under it. Any other value, or
          // none, is the ordinary sign-in page.
          screen: details.params.screen === 'register' ? 'register' : 'login',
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
       * second time, so it needs the same heading as the first render: a
       * student who mistyped their password must not see the app they are
       * signing in to disappear from the page.
       */
      const rerender = async (message: string): Promise<void> => {
        const clientId = String(details.params.client_id ?? '');
        const client = await prisma.oAuthClient.findUnique({ where: { clientId } });

        res.status(401).render('login', {
          appName: client?.name ?? (clientId || null),
          logoUrl: client?.logoUrl ?? null,
          abortHref: `/interaction/${details.uid}/abort`,
          error: message,
          identifier: typeof req.body?.identifier === 'string' ? req.body.identifier : '',
          returnTo: '',
          action: `/interaction/${details.uid}/login`,
          registerHref: registerHref(`/interaction/${details.uid}`),
          librusHref: librusHref(`/interaction/${details.uid}`),
          helpHref: helpHref({ returnTo: `/interaction/${details.uid}` }),
          // A failed password means they chose to sign in: show that form.
          screen: 'login',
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
        if (await holdForSecondStep(res, student)) {
          res.redirect(303, `/interaction/${details.uid}/code`);
          return;
        }
        await finishFromForm(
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

  /** The heading and the way out that the code page shares with the login page. */
  const secondStepLocals = async (details: InteractionDetails): Promise<Record<string, unknown>> => {
    const clientId = String(details.params.client_id ?? '');
    const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
    return {
      appName: client?.name ?? (clientId || null),
      logoUrl: client?.logoUrl ?? null,
      abortHref: `/interaction/${details.uid}/abort`,
      backHref: `/interaction/${details.uid}`,
    };
  };

  /** The second step of the form above, for a student who uses one. */
  router.get(
    '/interaction/:uid/code',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const home = `/interaction/${details.uid}`;
      if (details.prompt.name !== 'login' || !owesSecondStep(req)) return res.redirect(303, home);
      renderSecondStep(req, res, `${home}/code`, await secondStepLocals(details));
    }),
  );

  router.post(
    '/interaction/:uid/code',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      const home = `/interaction/${details.uid}`;
      let accountId: string;
      try {
        accountId = (await takeSecondStep(req, res)).id;
      } catch (err) {
        if (err instanceof HttpError && err.code === 'second_step_expired') return res.redirect(303, home);
        renderSecondStep(req, res, `${home}/code`, await secondStepLocals(details), err);
        return;
      }
      req.log.info({ studentId: accountId, uid: details.uid }, 'interaction login with a second step');
      await finishFromForm(
        req,
        res,
        { login: { accountId }, [CONFIRM_RESULT]: { by: 'password' } },
        { mergeWithLastSubmission: false },
      );
    }),
  );

  /**
   * "Yes, sign me in". The only thing that answers confirm_login, and the only
   * button on a GorkaAPI page that lets an app have the student's identity when
   * the session, rather than the student, did the signing in.
   */
  router.post(
    '/interaction/:uid/continue',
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

      req.log.info(
        { clientId: String(details.params.client_id ?? ''), uid: details.uid },
        'sign-in confirmed',
      );
      await finishFromForm(
        req,
        res,
        { [CONFIRM_RESULT]: { by: 'button' } },
        { mergeWithLastSubmission: true },
      );
    }),
  );

  /**
   * "Another account" on the confirmation screen, "Not you?" on the consent
   * one. Makes this browser forget both sessions and starts the
   * same authorization request over, so whoever is at the keyboard can sign in
   * as themselves. Without it a shared computer offered only the last
   * student's account or "Not now", for as long as that student's session
   * lasted.
   *
   * Nothing is ended on the server: the previous student did not ask to be
   * signed out of their apps, and a double click finds the interaction still
   * there. Having no session is already enough to bring up the password page,
   * so the request goes back exactly as the app sent it.
   */
  router.post(
    '/interaction/:uid/switch',
    asyncHandler(async (req, res) => {
      const details = await provider.interactionDetails(req, res);
      forgetOidcSession(req, res);
      endSession(res);

      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(details.params)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          if (typeof item === 'string') params.append(name, item);
        }
      }

      req.log.info({ clientId: String(details.params.client_id ?? ''), uid: details.uid }, 'account switch');
      res.redirect(303, `/authorize?${params.toString()}`);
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

      await finishFromForm(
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
      await finishFromForm(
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
