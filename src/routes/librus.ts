import { Router, type Request } from 'express';
import { z } from 'zod';
import { errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, clientIp } from '../lib/http.js';
import { LIBRUS_PURPOSES, librusHref, loginHref, registerHref, safeReturnTo } from '../lib/return-to.js';
import { startSession } from '../lib/session.js';
import { createResetToken, resetPath } from '../services/auth.js';
import { linkLibrus, signInWithLibrus } from '../services/librus.js';
import { parkRegistrationName, parkRegistrationReturn, setRegistrationTicket } from './register.js';

const pageQuery = z.object({
  for: z.enum(LIBRUS_PURPOSES).catch('signin'),
  returnTo: z.unknown().transform(safeReturnTo),
});

/** Not called `login` and `password`, so no password manager offers the GorkaAPI ones. */
const formBody = z.object({
  librusLogin: z.string().trim().min(1).max(60),
  librusPassword: z.string().min(1).max(200),
});

type Page = z.infer<typeof pageQuery>;

/**
 * "Zaloguj się przez Librusa": one page that sends a Librus login and password
 * to Librus once and keeps neither (src/services/librus.ts). `?for=` says what
 * the answer is for:
 *
 *   signin    (default) signs in whoever the Librus account belongs to. The
 *             first time there is nobody, and the student goes on to
 *             /register/profile to pick a username and a password.
 *   class     confirms the class of the account already signed in here.
 *   password  for a forgotten GorkaAPI password: the same proof, then the
 *             ordinary page for setting a new one.
 *
 * The form posts to the address it is on, query included, so the language
 * link on a refused form still knows what the page was for.
 *
 * Browser forms only, with no JSON answer like the other forms have. An app
 * that could post here would have to collect its users' Librus passwords, and
 * the point of this page is that nobody else has to.
 */
export const librusRouter = (): Router => {
  const router = Router();

  const locals = (page: Page, login = '', error: string | null = null): Record<string, unknown> => ({
    purpose: page.for,
    action: librusHref(page.returnTo, page.for),
    login,
    error,
    backHref: page.for === 'class' ? '/account' : loginHref(page.returnTo),
    emailHref: registerHref(page.returnTo),
  });

  router.use('/librus', (_req, res, next) => {
    if (!librusHref(null)) return next('router');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /** Confirming a class needs to know whose: sign in first, then come back. */
  const needsSignIn = (req: Request, page: Page): string | null =>
    page.for === 'class' && !req.student ? loginHref(librusHref(page.returnTo, 'class')) : null;

  router.get('/librus', (req, res) => {
    const page = pageQuery.parse(req.query);
    const signIn = needsSignIn(req, page);
    if (signIn) return res.redirect(303, signIn);
    res.render('librus', locals(page));
  });

  /** Does what the page was opened for and says where to go next. */
  const finish = async (
    req: Request,
    res: Parameters<typeof startSession>[0],
    page: Page,
    input: Parameters<typeof signInWithLibrus>[0],
  ): Promise<string> => {
    if (page.for === 'class' && req.student) {
      const student = await linkLibrus(req.student, input);
      req.log.info({ studentId: student.id }, 'class confirmed through librus');
      return page.returnTo;
    }

    const result = await signInWithLibrus(input);
    if (result.kind === 'known') {
      req.log.info({ studentId: result.student.id, for: page.for }, 'student signed in through librus');
      if (page.for === 'password') return resetPath(await createResetToken(result.student.id));
      startSession(res, result.student.id);
      return page.returnTo;
    }

    if (page.for === 'password') {
      throw new HttpError(404, 'librus_no_account', 'No account was made through that Librus account.');
    }
    setRegistrationTicket(res, result.registrationToken);
    parkRegistrationReturn(res, page.returnTo);
    parkRegistrationName(res, null);
    return '/register/profile';
  };

  router.post(
    '/librus',
    asyncHandler(async (req, res) => {
      const page = pageQuery.parse(req.query);
      const signIn = needsSignIn(req, page);
      if (signIn) return res.redirect(303, signIn);

      const typed = formBody.safeParse(req.body ?? {});
      if (!typed.success) {
        res.status(400).render('librus', locals(page, '', req.t('error.fillBoth')));
        return;
      }

      const { librusLogin: login, librusPassword: password } = typed.data;
      try {
        res.redirect(303, await finish(req, res, page, { login, password, ip: clientIp(req) }));
      } catch (err) {
        // The login goes back into the field, the password never does.
        const status = err instanceof HttpError ? err.status : 500;
        res.status(status).render('librus', locals(page, login, errorText(req.t, err)));
      }
    }),
  );

  return router;
};
