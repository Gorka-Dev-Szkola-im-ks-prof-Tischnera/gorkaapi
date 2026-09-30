import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config.js';
import { localPart, maskEmail, soleDomain } from '../lib/email.js';
import { errorText } from '../lib/error-text.js';
import { MAX_ATTEMPTS } from '../lib/codes.js';
import { clearCookie, readCookie, setCookie } from '../lib/cookies.js';
import { HttpError, asyncHandler, badRequest, clientIp } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { MIN_PASSWORD_LENGTH } from '../lib/password.js';
import { loginHref, returnPath, safeReturnTo } from '../lib/return-to.js';
import { startSession } from '../lib/session.js';
import { INTERACTION_TTL_SECONDS } from '../oidc/provider.js';
import {
  REGISTRATION_TICKET_TTL_MS,
  checkVerificationCode,
  completeRegistration,
  sendVerificationCode,
} from '../services/registration.js';

const REGISTRATION_COOKIE = 'gorka_reg';

/**
 * Where the student goes the moment the account exists.
 *
 * Almost always an app's sign-in prompt: a student who picks "create an
 * account" there is in the middle of an authorization request that is waiting
 * on them, and finishing on /account strands the app. The link into
 * registration carries that path, and this is where it waits.
 *
 * A cookie, not a hidden field on every step, because the three steps are
 * three separate pages with a trip to a mailbox in the middle. The ticket
 * cookie next to it already proves that is the shape that survives.
 */
const RETURN_COOKIE = 'gorka_reg_return';

/** Nothing outside registration reads it, so nothing else is sent it. */
const RETURN_COOKIE_PATH = '/register';

/** The request it points at expires first: outliving it leads nowhere good. */
const RETURN_TTL_MS = INTERACTION_TTL_SECONDS * 1000;

const emailBody = z.object({ email: z.string().min(1, 'Email is required') });

const verifyBody = z.object({
  email: z.string().min(1, 'Email is required'),
  code: z.string().min(1, 'Code is required').transform((value) => value.replace(/\s/g, '')),
});

const completeBody = z.object({
  registrationToken: z.string().optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9](?:[a-z0-9._-]{1,28})[a-z0-9]$/,
      'Username must be 3-30 characters: letters, digits, dot, dash or underscore',
    ),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
  displayName: z.string().trim().min(1, 'Display name is required').max(80),
  class: z
    .string()
    .trim()
    .max(10)
    .regex(/^[a-zA-Z0-9]{1,10}$/, 'Class looks like "3b"')
    .optional()
    .or(z.literal('')),
});

/** Renders the step page again with the message, instead of a bare JSON error. */
const renderStepError = (
  req: import('express').Request,
  res: import('express').Response,
  view: string,
  locals: Record<string, unknown>,
  err: unknown,
): void => {
  const status = err instanceof HttpError ? err.status : 400;
  res.status(status).render(view, { error: errorText(req.t, err), ...locals });
};

export const registerRouter = (): Router => {
  const router = Router();

  /** The locals the first step needs, whether it is fresh or replayed. */
  const emailStep = (typed: string, returnTo: unknown): Record<string, unknown> => {
    const allowedDomains = env().ALLOWED_EMAIL_DOMAINS;
    const domain = soleDomain(allowedDomains);
    return {
      allowedDomains,
      emailDomain: domain,
      // With one domain the field holds the part before "@", so a value
      // coming back from a failed submit has to lose the domain again.
      email: localPart(typed, allowedDomains),
      // "Already have an account?" goes back into whatever sent the student
      // here, rather than dropping them on a /login that has forgotten it.
      signInHref: loginHref(returnTo),
    };
  };

  router.get('/register', (req, res) => {
    // Arriving with nothing to carry clears what the last visit left, so a
    // registration started fresh from the front page cannot inherit the
    // destination of one abandoned half an hour ago.
    const returnTo = returnPath(req.query.returnTo);
    if (returnTo) {
      setCookie(res, RETURN_COOKIE, returnTo, {
        maxAgeMs: RETURN_TTL_MS,
        path: RETURN_COOKIE_PATH,
      });
    } else {
      clearCookie(res, RETURN_COOKIE, RETURN_COOKIE_PATH);
    }

    res.render('register-email', { error: null, ...emailStep('', returnTo) });
  });

  router.post(
    '/register/email',
    asyncHandler(async (req, res) => {
      const body = emailBody.parse(req.body);
      const html = wantsHtml(req);
      try {
        const result = await sendVerificationCode({ emailInput: body.email, ip: clientIp(req) });
        req.log.info({ step: 'send_code' }, 'verification code issued');
        if (html) {
          res.redirect(303, `/register/code?email=${encodeURIComponent(result.email)}`);
          return;
        }
        res.status(202).json({
          status: 'sent',
          email: result.email,
          expiresAt: result.expiresAt.toISOString(),
          maxAttempts: MAX_ATTEMPTS,
        });
      } catch (err) {
        if (!html) throw err;
        renderStepError(
          req,
          res,
          'register-email',
          emailStep(body.email, readCookie(req, RETURN_COOKIE)),
          err,
        );
      }
    }),
  );

  router.get('/register/code', (req, res) => {
    const email = typeof req.query.email === 'string' ? req.query.email : '';
    res.render('register-code', {
      error: null,
      email,
      emailMasked: maskEmail(email),
      webmailUrl: env().SCHOOL_WEBMAIL_URL,
    });
  });

  router.post(
    '/register/verify',
    asyncHandler(async (req, res) => {
      const body = verifyBody.parse(req.body);
      const html = wantsHtml(req);
      try {
        const result = await checkVerificationCode({
          emailInput: body.email,
          code: body.code,
          ip: clientIp(req),
        });
        req.log.info({ step: 'verify_code' }, 'email verified');
        if (html) {
          setCookie(res, REGISTRATION_COOKIE, result.registrationToken, {
            maxAgeMs: REGISTRATION_TICKET_TTL_MS,
          });
          res.redirect(303, '/register/profile');
          return;
        }
        res.status(200).json({ status: 'verified', email: result.email, registrationToken: result.registrationToken });
      } catch (err) {
        if (!html) throw err;
        renderStepError(
          req,
          res,
          'register-code',
          {
            email: body.email,
            emailMasked: maskEmail(body.email),
            webmailUrl: env().SCHOOL_WEBMAIL_URL,
          },
          err,
        );
      }
    }),
  );

  router.get('/register/profile', (req, res) => {
    if (!readCookie(req, REGISTRATION_COOKIE)) {
      res.redirect(303, '/register');
      return;
    }
    res.render('register-profile', { error: null, values: {} });
  });

  router.post(
    '/register/complete',
    asyncHandler(async (req, res) => {
      const body = completeBody.parse(req.body);
      const html = wantsHtml(req);
      const token = body.registrationToken ?? readCookie(req, REGISTRATION_COOKIE);
      if (!token) throw badRequest('missing_ticket', 'Verify your email address first.');

      try {
        const student = await completeRegistration({
          registrationToken: token,
          username: body.username,
          password: body.password,
          displayName: body.displayName,
          studentClass: body.class || undefined,
        });
        req.log.info({ studentId: student.id, step: 'complete' }, 'student registered');

        // Usually an app's sign-in prompt, and that is the whole point:
        // /interaction/:uid carries the authorization request on off the
        // session started here, instead of asking for the password the student
        // chose ten seconds ago. It stops on our own confirm_login screen,
        // which is also what keeps this redirect inside `form-action 'self'`:
        // this is a form submission, and Chrome holds every hop of its chain
        // against that directive. A policy change that let the chain run all
        // the way to the client's redirect_uri would need the widening
        // lib/csp.ts does for the interaction pages.
        const returnTo = safeReturnTo(readCookie(req, RETURN_COOKIE));
        clearCookie(res, REGISTRATION_COOKIE);
        clearCookie(res, RETURN_COOKIE, RETURN_COOKIE_PATH);
        startSession(res, student.id);

        if (html) {
          res.redirect(303, returnTo);
          return;
        }
        res.status(201).json({
          id: student.id,
          email: student.email,
          username: student.username,
          displayName: student.displayName,
          class: student.class,
          role: student.role,
          emailVerified: student.emailVerifiedAt !== null,
        });
      } catch (err) {
        if (!html) throw err;
        renderStepError(
          req,
          res,
          'register-profile',
          {
                  values: { username: body.username, displayName: body.displayName, class: body.class ?? '' },
          },
          err,
        );
      }
    }),
  );

  return router;
};
