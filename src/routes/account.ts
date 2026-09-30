import { Router } from 'express';
import { env } from '../config.js';
import { asyncHandler } from '../lib/http.js';
import { endSession, requireStudentPage } from '../lib/session.js';
import { endOidcSession } from '../oidc/provider.js';

/**
 * The smallest page that proves you are signed in and links to the developer
 * panel. Deliberately plain: the real UI lands on top of it later.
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
      res.render('account', { student: req.student });
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      await endOidcSession(req, res);
      endSession(res);
      res.redirect(303, '/login');
    }),
  );

  return router;
};
