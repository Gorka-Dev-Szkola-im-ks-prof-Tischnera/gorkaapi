import type { Student } from '@prisma/client';
import { Router } from 'express';
import { env } from '../config.js';
import { asyncHandler } from '../lib/http.js';
import { librusHref } from '../lib/return-to.js';
import { isClassVerified } from '../lib/school-proof.js';
import { endSession, requireStudentPage } from '../lib/session.js';
import { endOidcSession } from '../oidc/provider.js';

/**
 * The front page, the signed-in account page and sign-out. The account page
 * shows who you are signed in as and links to the developer panel; signing
 * out ends both our own login cookie and the oidc-provider session (see
 * endOidcSession in src/oidc/provider.ts for why both have to go).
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
    asyncHandler((req, res) => {
      const student = req.student as Student;
      const until = isClassVerified(student) ? student.classVerifiedUntil : null;
      res.render('account', {
        student,
        // The last day it counts: the stored moment is the midnight after it.
        classVerifiedUntil:
          until &&
          new Date(until.getTime() - 1).toLocaleDateString(req.lang === 'pl' ? 'pl-PL' : 'en-GB', {
            dateStyle: 'long',
            timeZone: 'Europe/Warsaw',
          }),
        librusHref: until || student.graduatedAt ? null : librusHref(null, 'class'),
      });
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
