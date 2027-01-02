import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { errorText } from '../lib/error-text.js';
import { HttpError, asyncHandler, clientIp, formErrorStatus } from '../lib/http.js';
import { LIBRUS_PURPOSES, librusHref, loginHref, registerHref, safeReturnTo } from '../lib/return-to.js';
import { createResetToken, resetPath } from '../services/auth.js';
import { linkLibrus, signInWithLibrus, tieLibrus, type LibrusInput } from '../services/librus.js';
import {
  clearRegistrationTicket,
  parkRegistrationName,
  parkRegistrationReturn,
  parkedLibrusProof,
  setRegistrationTicket,
} from './register.js';
import { finishSignIn } from './second-step.js';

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
 *   class     confirms the class of the account already signed in here and
 *             connects the two. When Librus answered in this browser a moment
 *             ago, one button does it (views/librus-connect.ejs): that is the
 *             student who pressed "Zaloguj się przez Librusa" on top of an
 *             account they already had. `&again=1` asks Librus anyway.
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
    const proof = page.for === 'class' && req.query.again !== '1' ? parkedLibrusProof(req) : null;
    if (proof) {
      res.render('librus-connect', {
        proof,
        username: req.student!.username,
        returnTo: page.returnTo,
        againHref: `${librusHref(page.returnTo, 'class')}&again=1`,
      });
      return;
    }
    res.render('librus', locals(page));
  });

  router.post(
    '/librus/connect',
    asyncHandler(async (req, res) => {
      const page: Page = { for: 'class', returnTo: safeReturnTo((req.body as Record<string, unknown> | undefined)?.returnTo) };
      const proof = parkedLibrusProof(req);
      if (!proof || !req.student) return res.redirect(303, librusHref(page.returnTo, 'class')!);
      // Used up either way: what does not fit this account now never will.
      clearRegistrationTicket(res);
      try {
        const student = await tieLibrus(req.student, proof);
        req.log.info({ studentId: student.id }, 'librus connected');
        res.redirect(303, page.returnTo);
      } catch (err) {
        res.status(formErrorStatus(req, err)).render('librus', locals(page, '', errorText(req.t, err)));
      }
    }),
  );

  /** Does what the page was opened for and says where to go next. */
  const finish = async (req: Request, res: Response, page: Page, input: LibrusInput): Promise<string> => {
    if (page.for === 'class' && req.student) {
      const student = await linkLibrus(req.student, input);
      req.log.info({ studentId: student.id }, 'class confirmed through librus');
      return page.returnTo;
    }

    const result = await signInWithLibrus(input);
    if (result.kind === 'known') {
      req.log.info({ studentId: result.student.id, for: page.for }, 'librus knows this student');
      if (page.for === 'password') return resetPath(await createResetToken(result.student.id));
      return (await finishSignIn(res, result.student, page.returnTo)).next;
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
        res.status(formErrorStatus(req, err)).render('librus', locals(page, login, errorText(req.t, err)));
      }
    }),
  );

  return router;
};
