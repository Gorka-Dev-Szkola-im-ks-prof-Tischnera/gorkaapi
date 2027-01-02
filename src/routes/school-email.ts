import { Router, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../config.js';
import { localPart, maskEmail, soleDomain } from '../lib/email.js';
import { codeFormErrors, errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, clientIp, formErrorStatus } from '../lib/http.js';
import { requireStudentPage } from '../lib/session.js';
import { addSchoolEmail, sendVerificationCode } from '../services/registration.js';

const codeHref = (email: string): string => `/account/email/code?email=${encodeURIComponent(email)}`;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * /account/email: a school address for an account that was made through Librus
 * and has none. Two pages, like the start of signing up: the address, then the
 * code from that mailbox together with the GorkaAPI password.
 */
export const schoolEmailRouter = (): Router => {
  const router = Router();

  /** An address is added once. There is no page for changing one. */
  const withoutEmail: RequestHandler = (req, res, next) => {
    if (req.student!.email) return res.redirect(303, '/account');
    next();
  };

  router.use('/account/email', requireStudentPage(), withoutEmail);

  const renderAddress = (req: Request, res: Response, typed = '', err: unknown = null): void => {
    const allowedDomains = env().ALLOWED_EMAIL_DOMAINS;
    res.status(err ? formErrorStatus(req, err) : 200).render('account-email', {
      email: localPart(typed, allowedDomains),
      emailDomain: soleDomain(allowedDomains),
      error: err ? errorText(req.t, err) : null,
    });
  };

  const renderCode = (req: Request, res: Response, email: string, err: unknown = null): void =>
    res.status(err ? formErrorStatus(req, err) : 200).render('register-code', {
      adding: true,
      pomoc: false,
      email,
      emailMasked: maskEmail(email),
      webmailUrl: env().SCHOOL_WEBMAIL_URL,
      changeHref: '/account/email',
      ...codeFormErrors(req.t, err),
    });

  router.get('/account/email', (req, res) => renderAddress(req, res));

  router.post(
    '/account/email',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const typed = text(body.email);
      try {
        const { email } = await sendVerificationCode({
          emailInput: typed,
          ip: clientIp(req),
          lang: req.lang,
          existingAccount: true,
        });
        req.log.info({ studentId: req.student!.id }, 'code sent to add a school address');
        res.redirect(303, codeHref(email));
      } catch (err) {
        // "Send a new code" pressed too soon: the last one still works, and
        // this is the page that takes it.
        if (body.step === 'code' && err instanceof HttpError && err.status === 429) {
          return renderCode(req, res, typed, err);
        }
        renderAddress(req, res, typed, err);
      }
    }),
  );

  router.get('/account/email/code', (req, res) => renderCode(req, res, text(req.query.email)));

  router.post(
    '/account/email/code',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = text(body.email);
      try {
        await addSchoolEmail(req.student!, {
          emailInput: email,
          code: text(body.code).replace(/\s/g, ''),
          password: text(body.password),
          ip: clientIp(req),
        });
        req.log.info({ studentId: req.student!.id }, 'school address added');
        res.redirect(303, '/account');
      } catch (err) {
        renderCode(req, res, email, err);
      }
    }),
  );

  return router;
};
