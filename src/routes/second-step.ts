import { Router, type Request, type Response } from 'express';
import type { Student } from '@prisma/client';
import { renderSVG } from 'uqr';
import { clearCookie, readCookie, setCookie } from '../lib/cookies.js';
import { codeFormErrors, errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, badRequest, clientIp, formErrorStatus } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { loginHref, safeReturnTo, secondStepHref } from '../lib/return-to.js';
import { requireStudentPage, startSession } from '../lib/session.js';
import {
  SECOND_STEP_TTL_MS,
  isSecondStepPending,
  passSecondStep,
  renewRecoveryCodes,
  resumeSecondStepSetup,
  secondStepOf,
  secondStepTicket,
  startSecondStepSetup,
  turnOffSecondStep,
  turnOnSecondStep,
} from '../services/second-step.js';

/*
 * The code from an authenticator app: the page that asks for it while signing
 * in, and /account/weryfikacja, which turns it on and off. An app's sign-in
 * has the same page under /interaction/:uid/code (src/routes/interaction.ts),
 * because only that route can hand the answer to the waiting app.
 */

/** Says "this browser passed the first step", for SECOND_STEP_TTL_MS. */
const COOKIE = 'gorka_step';

/** Whether the student still owes us a code. Remembers the first step when they do. */
export const holdForSecondStep = async (res: Response, student: Student): Promise<boolean> => {
  const ticket = await secondStepTicket(student.id);
  if (ticket) setCookie(res, COOKIE, ticket, { maxAgeMs: SECOND_STEP_TTL_MS });
  return ticket !== null;
};

/**
 * Signs in a student who passed the first step and says where they go next.
 * Every way into an account that exists goes through here, not startSession().
 */
export const finishSignIn = async (
  res: Response,
  student: Student,
  returnTo: string,
): Promise<{ signedIn: boolean; next: string }> => {
  if (await holdForSecondStep(res, student)) return { signedIn: false, next: secondStepHref(returnTo) };
  startSession(res, student.id);
  return { signedIn: true, next: returnTo };
};

export const owesSecondStep = (req: Request): boolean => isSecondStepPending(readCookie(req, COOKIE));

const field = (req: Request, name: string): string => {
  const value = (req.body as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' ? value : '';
};

/** Checks the code that was posted, on whichever of the two pages. */
export const takeSecondStep = async (req: Request, res: Response): Promise<Student> => {
  const student = await passSecondStep({ ticket: readCookie(req, COOKIE), code: field(req, 'code') });
  clearCookie(res, COOKIE);
  return student;
};

/**
 * `href` is the page's own address. `recovery=1` on it swaps the six boxes for
 * a field that takes a recovery code; the form posts to the same address.
 */
export const renderSecondStep = (
  req: Request,
  res: Response,
  href: string,
  locals: Record<string, unknown>,
  err: unknown = null,
): void => {
  const recovery = req.query.recovery === '1';
  const recoveryHref = `${href}${href.includes('?') ? '&' : '?'}recovery=1`;
  res.status(err ? formErrorStatus(req, err) : 200).render('second-step', {
    recovery,
    action: recovery ? recoveryHref : href,
    switchHref: recovery ? href : recoveryHref,
    error: err ? errorText(req.t, err) : null,
    ...locals,
  });
};

export const secondStepRouter = (): Router => {
  const router = Router();

  router.use(['/login/code', '/account/weryfikacja'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/login/code', (req, res) => {
    const returnTo = safeReturnTo(req.query.returnTo);
    if (!owesSecondStep(req)) return res.redirect(303, loginHref(returnTo));
    renderSecondStep(req, res, secondStepHref(returnTo), { backHref: loginHref(returnTo) });
  });

  router.post(
    '/login/code',
    asyncHandler(async (req, res) => {
      const html = wantsHtml(req);
      const returnTo = safeReturnTo(req.query.returnTo);
      try {
        const student = await takeSecondStep(req, res);
        req.log.info({ studentId: student.id }, 'student signed in with a second step');
        startSession(res, student.id);
        if (html) return res.redirect(303, returnTo);
        res.status(200).json({ id: student.id, username: student.username });
      } catch (err) {
        if (!html) throw err;
        if (err instanceof HttpError && err.code === 'second_step_expired') {
          return res.redirect(303, loginHref(returnTo));
        }
        renderSecondStep(req, res, secondStepHref(returnTo), { backHref: loginHref(returnTo) }, err);
      }
    }),
  );

  const renderSettings = async (
    req: Request,
    res: Response,
    shown: { err?: unknown; codes?: string[] } = {},
  ): Promise<void> => {
    const student = req.student!;
    const on = await secondStepOf(student.id);
    const setup = on ? null : (resumeSecondStepSetup(student, field(req, 'setup')) ?? startSecondStepSetup(student));
    res.status(shown.err ? formErrorStatus(req, shown.err) : 200).render('two-step', {
      on,
      // The address in the code is ours and the library only draws squares.
      setup: setup && { ...setup, qr: renderSVG(setup.uri, { border: 2 }) },
      codes: shown.codes ?? null,
      ...codeFormErrors(req.t, shown.err),
    });
  };

  router.get('/account/weryfikacja', requireStudentPage(), asyncHandler((req, res) => renderSettings(req, res)));

  router.post(
    '/account/weryfikacja',
    requireStudentPage(),
    asyncHandler(async (req, res) => {
      const student = req.student!;
      const action = field(req, 'action');
      const proof = { code: field(req, 'code'), password: field(req, 'password'), ip: clientIp(req) };
      try {
        if (action === 'off') {
          await turnOffSecondStep(student, proof);
          req.log.info({ studentId: student.id }, 'second step turned off');
          return res.redirect(303, '/account');
        }
        if (action !== 'on' && action !== 'codes') throw badRequest('invalid_request', 'Unknown action.');
        const codes =
          action === 'on'
            ? await turnOnSecondStep(student, { ...proof, setup: field(req, 'setup') })
            : await renewRecoveryCodes(student, proof);
        req.log.info({ studentId: student.id, action }, 'second step changed');
        // Shown in the answer itself: they are not stored, so there is no page
        // to redirect to that could show them.
        await renderSettings(req, res, { codes });
      } catch (err) {
        await renderSettings(req, res, { err });
      }
    }),
  );

  return router;
};
