import { Router, type Request, type RequestHandler, type Response } from 'express';
import { env } from '../config.js';
import { errorText } from '../lib/error-text.js';
import { asyncHandler, formErrorStatus } from '../lib/http.js';
import { librusHref } from '../lib/return-to.js';
import { isStaff } from '../lib/roles.js';
import { isClassVerified } from '../lib/school-proof.js';
import { endSession, requireStudentPage } from '../lib/session.js';
import { cleanLine } from '../lib/tickets.js';
import { endOidcSession } from '../oidc/provider.js';
import { secondStepOf } from '../services/second-step.js';
import { TEACHER_NOTE_MAX, mayAskForTeacher, requestTeacher, teacherRequestOf } from '../services/teachers.js';

/**
 * The front page, the signed-in account page and sign-out. The account page
 * shows who you are signed in as and links to the developer panel; signing
 * out ends both our own login cookie and the oidc-provider session (see
 * endOidcSession in src/oidc/provider.ts for why both have to go). Also
 * /account/nauczyciel, where a teacher asks for the teacher role.
 */
export const accountRouter = (): Router => {
  const router = Router();

  // The front page. Signed-in students still see it, but the nav points at
  // their account instead of the sign-in page.
  router.get('/', (req, res) => {
    let issuerHost = env().ISSUER_URL;
    try {
      issuerHost = new URL(env().ISSUER_URL).host;
    } catch {
      /* keep the raw value */
    }
    res.render('landing', { student: req.student ?? null, issuerHost });
  });

  router.get(
    '/account',
    requireStudentPage(),
    asyncHandler(async (req, res) => {
      const student = req.student!;
      const staff = isStaff(student);
      const until = isClassVerified(student) ? student.classVerifiedUntil : null;
      res.render('account', {
        student,
        staff,
        mayAskTeacher: mayAskForTeacher(student),
        secondStep: await secondStepOf(student.id),
        teacherRequest: await teacherRequestOf(student),
        // The last day it counts: the stored moment is the midnight after it.
        classVerifiedUntil:
          until &&
          new Date(until.getTime() - 1).toLocaleDateString(req.lang === 'pl' ? 'pl-PL' : 'en-GB', {
            dateStyle: 'long',
            timeZone: 'Europe/Warsaw',
          }),
        // Teachers have no class to confirm.
        librusHref: until || staff || student.graduatedAt ? null : librusHref(null, 'class'),
      });
    }),
  );

  const renderTeacher = async (
    req: Request,
    res: Response,
    failed: { error: string; note: string; status: number } | null = null,
  ): Promise<void> => {
    res.status(failed?.status ?? 200).render('teacher-request', {
      request: await teacherRequestOf(req.student!),
      maxNote: TEACHER_NOTE_MAX,
      error: failed?.error ?? null,
      note: failed?.note ?? '',
    });
  };

  const studentsOnly: RequestHandler = (req, res, next) => {
    if (!mayAskForTeacher(req.student!)) {
      res.redirect(303, '/account');
      return;
    }
    next();
  };

  router.get('/account/nauczyciel', requireStudentPage(), studentsOnly, asyncHandler((req, res) => renderTeacher(req, res)));

  router.post(
    '/account/nauczyciel',
    requireStudentPage(),
    studentsOnly,
    asyncHandler(async (req, res) => {
      const note = cleanLine((req.body as Record<string, unknown> | undefined)?.note).slice(0, TEACHER_NOTE_MAX);
      try {
        await requestTeacher(req.student!, note, req.lang);
      } catch (err) {
        const status = formErrorStatus(req, err);
        await renderTeacher(req, res, { error: errorText(req.t, err), note, status });
        return;
      }
      res.redirect(303, '/account/nauczyciel');
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      // Our own cookie first, and whatever happens to the second session, the
      // student still leaves signed out of this one: pressing "Sign out" on a
      // shared computer must never end on an error page that left it running.
      endSession(res);
      try {
        await endOidcSession(req, res);
      } catch (err) {
        req.log.error({ err }, 'could not end the oidc session on sign-out');
      }
      res.redirect(303, '/login');
    }),
  );

  return router;
};
