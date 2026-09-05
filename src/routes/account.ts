import { Router } from 'express';
import { asyncHandler } from '../lib/http.js';
import { endSession, requireStudentPage } from '../lib/session.js';

/**
 * The smallest page that proves you are signed in and links to the developer
 * panel. Deliberately plain: the real UI lands on top of it later.
 */
export const accountRouter = (): Router => {
  const router = Router();

  // The masthead logo points here from every page.
  router.get('/', (req, res) => {
    res.redirect(req.student ? '/account' : '/login');
  });

  router.get(
    '/account',
    requireStudentPage(),
    asyncHandler((req, res) => {
      res.render('account', { title: 'Your account', student: req.student });
    }),
  );

  router.post('/logout', (_req, res) => {
    endSession(res);
    res.redirect(303, '/login');
  });

  return router;
};
