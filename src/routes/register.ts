import { Router, type Request, type Response } from 'express';
import { z, type ZodError } from 'zod';
import { env } from '../config.js';
import { localPart, maskEmail, soleDomain } from '../lib/email.js';
import { errorText } from '../lib/error-text.js';
import { MAX_ATTEMPTS } from '../lib/codes.js';
import { clearCookie, readCookie, setCookie } from '../lib/cookies.js';
import { HttpError, asyncHandler, badRequest, clientIp } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { MIN_PASSWORD_LENGTH } from '../lib/password.js';
import { DEFAULT_RETURN_TO, librusHref, loginHref, registerHref, returnPath } from '../lib/return-to.js';
import { startSession } from '../lib/session.js';
import { cleanName, helpHref, prefillEmail, progress, sendStepLocals, wizardHref } from '../lib/wizard.js';
import { INTERACTION_TTL_SECONDS } from '../oidc/provider.js';
import {
  REGISTRATION_TICKET_TTL_MS,
  checkVerificationCode,
  completeRegistration,
  librusProofFrom,
  sendVerificationCode,
} from '../services/registration.js';
import type { LibrusProof } from '../services/librus.js';
import { requestTeacher } from '../services/teachers.js';

const REGISTRATION_COOKIE = 'gorka_reg';

/** Keeps the ticket that lets this browser on to the profile step. */
export const setRegistrationTicket = (res: Response, token: string): void =>
  setCookie(res, REGISTRATION_COOKIE, token, { maxAgeMs: REGISTRATION_TICKET_TTL_MS });

export const clearRegistrationTicket = (res: Response): void => clearCookie(res, REGISTRATION_COOKIE);

/** What Librus confirmed in this browser, if it did in the last half hour. */
export const parkedLibrusProof = (req: Request): LibrusProof | null =>
  librusProofFrom(readCookie(req, REGISTRATION_COOKIE));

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

/**
 * Parks where the finished account should go, or forgets the last one. The
 * first step of registration does this on GET /register. The /pomoc wizard's
 * send step and the Librus page do the same, because neither passes through
 * GET /register.
 */
export const parkRegistrationReturn = (res: Response, returnTo: string | null): void => {
  if (returnTo) {
    setCookie(res, RETURN_COOKIE, returnTo, { maxAgeMs: RETURN_TTL_MS, path: RETURN_COOKIE_PATH });
  } else {
    clearCookie(res, RETURN_COOKIE, RETURN_COOKIE_PATH);
  }
};

/**
 * The name typed on the wizard's second step, kept for the profile step's
 * "Wyświetlana nazwa" so nobody types it twice. The wizard carries it in the
 * query string up to its send step, but that form posts to /register/email
 * and the pages after it are the ordinary ones, so from there it rides in a
 * cookie next to the return path: same path, same lifetime, cleared with the
 * other registration cookies. Never stored on the server.
 */
const NAME_COOKIE = 'gorka_reg_name';

/** Parks the wizard's name for the profile step, or forgets the last one. */
export const parkRegistrationName = (res: Response, name: string | null): void => {
  const cleaned = cleanName(name ?? '');
  if (cleaned) {
    setCookie(res, NAME_COOKIE, cleaned, { maxAgeMs: RETURN_TTL_MS, path: RETURN_COOKIE_PATH });
  } else {
    clearCookie(res, NAME_COOKIE, RETURN_COOKIE_PATH);
  }
};

/** The parked name, cleaned again on the way back in: a cookie is input too. */
const parkedName = (req: Request): string => cleanName(readCookie(req, NAME_COOKIE) ?? '');

/*
 * `pomoc=1` marks a request that came through the /pomoc wizard (src/routes/
 * help.ts). It changes nothing about what the step does, only how its page
 * looks: the wizard's progress bar and a way back into it instead of the
 * plain "step 2 of 3". It rides along as a hidden field on every form and in
 * the redirects between the steps.
 */
const pomocFlag = z
  .string()
  .optional()
  .transform((value) => value === '1');

const emailBody = z.object({
  email: z.string().min(1, 'Email is required'),
  pomoc: pomocFlag,
  // 'code' when this is the "send a new code" button on the code page, so a
  // refusal can be shown there instead of throwing the student back a step.
  step: z.string().optional(),
});

const verifyBody = z.object({
  email: z.string().min(1, 'Email is required'),
  code: z.string().min(1, 'Code is required').transform((value) => value.replace(/\s/g, '')),
  pomoc: pomocFlag,
});

/**
 * The profile form's fields and what a failed check on each one says. The
 * page names every field that failed, in this order, so a student with a
 * Polish letter in the username and a space in the class fixes both at once.
 */
const PROFILE_FIELD_ERRORS = {
  username: 'error.invalid_username',
  displayName: 'error.invalid_display_name',
  class: 'error.invalid_class',
  password: 'error.weak_password',
} as const;

type ProfileField = keyof typeof PROFILE_FIELD_ERRORS;

const isProfileField = (value: unknown): value is ProfileField =>
  typeof value === 'string' && Object.hasOwn(PROFILE_FIELD_ERRORS, value);

/** The fields a failed parse of completeBody complains about, in form order. */
const failedFields = (error: ZodError): ProfileField[] => {
  const failed = new Set(error.issues.map((issue) => issue.path[0]).filter(isProfileField));
  return (Object.keys(PROFILE_FIELD_ERRORS) as ProfileField[]).filter((field) => failed.has(field));
};

const completeBody = z.object({
  pomoc: pomocFlag,
  // "Jestem nauczycielem". Asks an admin for the role, gives nothing by itself.
  teacher: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((value) => value === true || value === '1'),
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
  req: Request,
  res: Response,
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
    const destination = returnPath(returnTo);
    return {
      allowedDomains,
      emailDomain: domain,
      // With one domain the field holds the part before "@", so a value
      // coming back from a failed submit has to lose the domain again.
      email: localPart(typed, allowedDomains),
      // "Already have an account?" goes back into whatever sent the student
      // here, rather than dropping them on a /login that has forgotten it.
      signInHref: loginHref(returnTo),
      librusHref: librusHref(returnTo),
      // The wizard carries the same destination, and the address if there is
      // a valid one, so switching to it loses nothing.
      helpHref: helpHref({
        email: prefillEmail(typed, allowedDomains),
        returnTo: destination === '/account' ? null : destination,
      }),
    };
  };

  /** The code step's locals. `pomoc` swaps in the wizard's progress bar. */
  const codeStep = (req: Request, email: string, pomoc: boolean): Record<string, unknown> => {
    const allowedDomains = env().ALLOWED_EMAIL_DOMAINS;
    const returnTo = returnPath(readCookie(req, RETURN_COOKIE));
    const ctx = {
      email: prefillEmail(email, allowedDomains),
      returnTo: returnTo === '/account' ? null : returnTo,
    };
    return {
      email,
      emailMasked: maskEmail(email),
      webmailUrl: env().SCHOOL_WEBMAIL_URL,
      pomoc,
      progress: progress(6),
      backHref: wizardHref('/pomoc/wyslij', ctx),
      helpHref: helpHref(ctx),
      // Back to the first step with the destination still on it: a bare
      // /register would forget the app that is waiting.
      changeHref: registerHref(returnTo),
    };
  };

  router.get('/register', (req, res) => {
    // Arriving with nothing to carry clears what the last visit left, so a
    // registration started fresh from the front page cannot inherit the
    // destination of one abandoned half an hour ago, nor the name the last
    // student on this computer typed into the wizard.
    const returnTo = returnPath(req.query.returnTo);
    parkRegistrationReturn(res, returnTo);
    parkRegistrationName(res, null);

    // ?email= fills the field in, for links that already know the address
    // (the wizard, Górka Guesser). Only an address the form would accept
    // anyway gets through: anything else leaves the field empty.
    const prefill = prefillEmail(req.query.email, env().ALLOWED_EMAIL_DOMAINS) ?? '';

    res.render('register-email', { error: null, ...emailStep(prefill, returnTo) });
  });

  router.post(
    '/register/email',
    asyncHandler(async (req, res) => {
      const body = emailBody.parse(req.body);
      const html = wantsHtml(req);
      try {
        const result = await sendVerificationCode({ emailInput: body.email, ip: clientIp(req), lang: req.lang });
        req.log.info({ step: 'send_code' }, 'verification code issued');
        if (html) {
          const pomoc = body.pomoc ? '&pomoc=1' : '';
          res.redirect(303, `/register/code?email=${encodeURIComponent(result.email)}${pomoc}`);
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

        // "Send a new code" pressed too soon: the code already sent is still
        // good, so the place to say "wait" is the page where it gets typed.
        if (body.step === 'code' && err instanceof HttpError && err.status === 429) {
          renderStepError(req, res, 'register-code', codeStep(req, body.email, body.pomoc), err);
          return;
        }

        // The same, pressed on the first step instead (the student went back
        // from the code page and sent again): this address was sent to a
        // moment ago, so the way forward is the page that takes the code,
        // which nothing else on the send step links to.
        const sentRecently =
          err instanceof HttpError &&
          err.status === 429 &&
          (err.details as { reason?: unknown } | undefined)?.reason === 'email';
        const address = prefillEmail(body.email, env().ALLOWED_EMAIL_DOMAINS);
        const codeHref =
          sentRecently && address
            ? `/register/code?email=${encodeURIComponent(address)}${body.pomoc ? '&pomoc=1' : ''}`
            : null;

        const returnTo = readCookie(req, RETURN_COOKIE);
        if (body.pomoc) {
          const destination = returnPath(returnTo);
          const ctx = {
            imie: '',
            nazwisko: '',
            email: prefillEmail(body.email, env().ALLOWED_EMAIL_DOMAINS),
            returnTo: destination === '/account' ? null : destination,
          };
          renderStepError(
            req,
            res,
            'help-send',
            { ctx, codeHref, ...sendStepLocals(ctx, env().ALLOWED_EMAIL_DOMAINS, body.email) },
            err,
          );
          return;
        }

        renderStepError(req, res, 'register-email', { codeHref, ...emailStep(body.email, returnTo) }, err);
      }
    }),
  );

  router.get('/register/code', (req, res) => {
    const email = typeof req.query.email === 'string' ? req.query.email : '';
    res.render('register-code', { error: null, ...codeStep(req, email, req.query.pomoc === '1') });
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
          setRegistrationTicket(res, result.registrationToken);
          res.redirect(303, body.pomoc ? '/register/profile?pomoc=1' : '/register/profile');
          return;
        }
        res.status(200).json({ status: 'verified', email: result.email, registrationToken: result.registrationToken });
      } catch (err) {
        if (!html) throw err;
        renderStepError(req, res, 'register-code', codeStep(req, body.email, body.pomoc), err);
      }
    }),
  );

  /**
   * The profile step's locals. `invalid` names the fields a failed submit
   * complained about, so the page can mark them. `librus` is what Librus
   * confirmed, for a student who came from there: the class is then shown
   * instead of asked for.
   */
  const profileStep = (
    req: Request,
    values: Record<string, string>,
    pomoc: boolean,
    invalid: readonly ProfileField[] = [],
  ): Record<string, unknown> => ({
    values,
    pomoc,
    invalid: Object.fromEntries(invalid.map((field) => [field, true])),
    progress: progress(7),
    librus: parkedLibrusProof(req),
    // Into the account they already have, which the Librus page then offers to
    // connect without asking Librus again, and on to whatever was waiting.
    connectHref: loginHref(librusHref(returnPath(readCookie(req, RETURN_COOKIE)), 'class')),
  });

  router.get('/register/profile', (req, res) => {
    const ticket = readCookie(req, REGISTRATION_COOKIE);
    if (!ticket) {
      res.redirect(303, '/register');
      return;
    }
    const pomoc = req.query.pomoc === '1';
    // The wizard asked for the name on step 2; here is where it is wanted.
    // Librus already said it.
    const proof = parkedLibrusProof(req);
    const displayName = proof ? `${proof.firstName} ${proof.lastName}`.trim() : pomoc ? parkedName(req) : '';
    res.render('register-profile', { error: null, ...profileStep(req, displayName ? { displayName } : {}, pomoc) });
  });

  router.post(
    '/register/complete',
    asyncHandler(async (req, res) => {
      const html = wantsHtml(req);
      const parsed = completeBody.safeParse(req.body);
      if (!parsed.success) {
        // A JSON caller keeps the machine-readable 400 (src/middleware/errors.ts).
        if (!html) throw parsed.error;

        // A browser gets the form back with what was typed (bar the password)
        // and one line per field that failed, in Polish, instead of a raw
        // English JSON error that loses the wizard. Read from the raw body,
        // since the parse that would have cleaned it is what failed.
        const raw = (req.body ?? {}) as Record<string, unknown>;
        const text = (value: unknown, max: number): string =>
          typeof value === 'string' ? value.trim().slice(0, max) : '';
        const fields = failedFields(parsed.error);
        const message = fields.length
          ? [...new Set(fields.map((field) => req.t(PROFILE_FIELD_ERRORS[field])))].join(' ')
          : req.t('error.generic');
        res.status(400).render('register-profile', {
          error: message,
          ...profileStep(
            req,
            {
              username: text(raw.username, 60),
              displayName: text(raw.displayName, 120),
              class: text(raw.class, 20),
              teacher: raw.teacher === '1' ? '1' : '',
            },
            raw.pomoc === '1',
            fields,
          ),
        });
        return;
      }

      const body = parsed.data;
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

        // The account exists by now, so a failure here must not look like a
        // failed registration. /account/nauczyciel is there to ask again.
        if (body.teacher) {
          await requestTeacher(student, '', req.lang).catch((err: unknown) =>
            req.log.error({ err }, 'could not file a teacher request'),
          );
        }

        // Usually an app's sign-in prompt, and that is the whole point:
        // /interaction/:uid carries the authorization request on off the
        // session started here, instead of asking for the password the student
        // chose ten seconds ago. It stops on our own confirm_login screen,
        // which is also what keeps this redirect inside `form-action 'self'`:
        // this is a form submission, and Chrome holds every hop of its chain
        // against that directive. A policy change that let the chain run all
        // the way to the client's redirect_uri would have to answer with a page
        // instead, the way finishFromForm in src/routes/interaction.ts does.
        const parked = returnPath(readCookie(req, RETURN_COOKIE));
        clearRegistrationTicket(res);
        clearCookie(res, RETURN_COOKIE, RETURN_COOKIE_PATH);
        clearCookie(res, NAME_COOKIE, RETURN_COOKIE_PATH);
        startSession(res, student.id);

        if (html) {
          // No app waiting: the wizard ends on its own finish page, which
          // sends the student back to Górka Guesser, where most of them came
          // from without a returnTo; the plain form ends on /account as before.
          const waiting = parked !== null && parked !== DEFAULT_RETURN_TO;
          res.redirect(303, waiting ? parked : body.pomoc ? '/pomoc/gotowe' : DEFAULT_RETURN_TO);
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
          profileStep(
            req,
            {
              username: body.username,
              displayName: body.displayName,
              class: body.class ?? '',
              teacher: body.teacher ? '1' : '',
            },
            body.pomoc,
          ),
          err,
        );
      }
    }),
  );

  return router;
};
