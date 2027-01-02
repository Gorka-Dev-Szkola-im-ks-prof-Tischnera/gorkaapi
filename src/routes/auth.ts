import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config.js';
import { soleDomain } from '../lib/email.js';
import { errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, clientIp } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { MIN_PASSWORD_LENGTH } from '../lib/password.js';
import { DEFAULT_RETURN_TO, librusHref, registerHref, safeReturnTo } from '../lib/return-to.js';
import { helpHref } from '../lib/wizard.js';
import { authenticate, completePasswordReset, requestPasswordReset } from '../services/auth.js';
import { finishSignIn } from './second-step.js';

const loginBody = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
  returnTo: z.string().optional(),
});

const forgotBody = z.object({ email: z.string().trim().min(1, 'Email is required') });

const resetBody = z.object({
  token: z.string().min(1, 'Reset token is required'),
  password: z.string().min(MIN_PASSWORD_LENGTH),
});

/**
 * Signing in on GorkaAPI's own site (not inside an app's authorization
 * request; that login page is POST /interaction/:uid/login in
 * interaction.ts), plus the forgotten-password flow.
 *
 * Every POST here serves two kinds of caller, told apart by wantsHtml()
 * (src/lib/negotiate.ts):
 *   - a browser form post gets a redirect on success, and on failure the same
 *     page re-rendered with the message and what the student typed (401 for a
 *     wrong password, 400 for a bad reset), so nothing is lost;
 *   - a JSON caller gets JSON, and failures are thrown to the error handler
 *     (src/middleware/errors.ts), which turns HttpError into { error, ... }.
 *
 * returnTo arrives from the query string and the hidden form field, so it is
 * attacker-controlled. safeReturnTo() (src/lib/return-to.ts) only lets
 * same-origin paths through and falls back to /account.
 *
 * A completed password reset signs the student in: they just proved they own
 * the mailbox and typed a new password. The reset itself ends every older
 * session; see completePasswordReset in src/services/auth.ts. Both ways in
 * stop for the code from an authenticator app when the student uses one
 * (finishSignIn in second-step.ts).
 */
export const authRouter = (): Router => {
  const router = Router();

  /** The sign-up wizard, carrying where this sign-in was headed. */
  const loginHelpHref = (returnTo: string): string =>
    helpHref({ returnTo: returnTo === DEFAULT_RETURN_TO ? null : returnTo });

  router.get('/login', (req, res) => {
    const returnTo = safeReturnTo(req.query.returnTo);
    res.render('login', {
      error: null,
      identifier: '',
      returnTo,
      action: '/login',
      appName: null,
      registerHref: registerHref(returnTo),
      librusHref: librusHref(returnTo),
      helpHref: loginHelpHref(returnTo),
    });
  });

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const body = loginBody.parse(req.body);
      const html = wantsHtml(req);
      const returnTo = safeReturnTo(body.returnTo);

      try {
        const student = await authenticate({
          identifier: body.identifier,
          password: body.password,
          ip: clientIp(req),
        });
        const { signedIn, next } = await finishSignIn(res, student, returnTo);
        req.log.info({ studentId: student.id, signedIn }, 'password accepted');

        if (html) {
          res.redirect(303, next);
          return;
        }
        if (!signedIn) {
          throw new HttpError(401, 'second_step_required', 'Send the code from the authenticator app to /login/code.');
        }
        res.status(200).json({ id: student.id, username: student.username });
      } catch (err) {
        if (!html) throw err;
        res.status(401).render('login', {
          appName: null,
          error: errorText(req.t, err),
          identifier: body.identifier,
          returnTo,
          action: '/login',
          registerHref: registerHref(returnTo),
          librusHref: librusHref(returnTo),
          helpHref: loginHelpHref(returnTo),
        });
      }
    }),
  );

  /** The locals the reset form needs, whether it is fresh, refused or sent. */
  const forgotStep = (sent: boolean): Record<string, unknown> => ({
    sent,
    emailDomain: soleDomain(env().ALLOWED_EMAIL_DOMAINS),
    librusHref: librusHref(null, 'password'),
  });

  router.get('/forgot-password', (_req, res) => {
    res.render('forgot-password', { error: null, ...forgotStep(false) });
  });

  router.post(
    '/forgot-password',
    asyncHandler(async (req, res) => {
      const body = forgotBody.parse(req.body);
      const html = wantsHtml(req);

      try {
        await requestPasswordReset({ emailInput: body.email, ip: clientIp(req), lang: req.lang });
      } catch (err) {
        // A private address belongs back on the form with the reason. A rate
        // limit stays the error page's job, so its Retry-After header survives.
        if (!html || !(err instanceof HttpError) || err.status !== 400) throw err;
        res.status(400).render('forgot-password', {
          error: errorText(req.t, err),
          ...forgotStep(false),
        });
        return;
      }

      req.log.info('password reset requested');

      if (html) {
        res.render('forgot-password', { error: null, ...forgotStep(true) });
        return;
      }
      // Deliberately the same answer whether or not the address is known.
      res.status(202).json({ status: 'sent' });
    }),
  );

  router.get('/reset-password', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    res.render('reset-password', { error: null, token });
  });

  router.post(
    '/reset-password',
    asyncHandler(async (req, res) => {
      const parsed = resetBody.safeParse(req.body);
      const html = wantsHtml(req);
      const token = typeof req.body?.token === 'string' ? req.body.token : '';

      if (!parsed.success) {
        if (!html) throw parsed.error;
        res.status(400).render('reset-password', {
          error: req.t('error.weak_password'),
          token,
        });
        return;
      }

      try {
        const student = await completePasswordReset(parsed.data);
        req.log.info({ studentId: student.id }, 'password reset completed');
        const { next } = await finishSignIn(res, student, DEFAULT_RETURN_TO);

        if (html) {
          res.redirect(303, next);
          return;
        }
        res.status(200).json({ status: 'reset' });
      } catch (err) {
        if (!html) throw err;
        res.status(400).render('reset-password', {
          error: errorText(req.t, err),
          token,
        });
      }
    }),
  );

  return router;
};
