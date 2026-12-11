import { Router, type Request, type Response } from 'express';
import { env } from '../config.js';
import { allowFormActionTo } from '../lib/csp.js';
import { soleDomain } from '../lib/email.js';
import { loginHref } from '../lib/return-to.js';
import { localPart } from '../lib/email.js';
import {
  fieldValue,
  finished,
  foldTypedAddress,
  hasNonAsciiLetter,
  progress,
  readWizardContext,
  sendStepLocals,
  suggestLocalPart,
  suggestionDomain,
  ticketUrl,
  wizardDisplayName,
  wizardHref,
  type WizardContext,
} from '../lib/wizard.js';
import { parkRegistrationName, parkRegistrationReturn } from './register.js';

/*
 * /pomoc: a help wizard for creating an account, one page per step, for the
 * students who would otherwise give up on the bare three-field form.
 *
 *   1 /pomoc              "Do you have your school mail, and its password?"
 *   2 /pomoc/imie         first and last name
 *   3 /pomoc/adres        the suggested nazwisko.imie address, editable
 *       /pomoc/inny-adres "Masz innego?" and its branches:
 *       /pomoc/nie-znam-adresu, /pomoc/inny-szkolny, /pomoc/prywatny
 *     /pomoc/haslo-do-poczty  forgot the mailbox password (from 1, 3 or 4)
 *   4 /pomoc/poczta       sign in to the school webmail in another tab
 *   5 /pomoc/wyslij       the send-code form, prefilled, posting to
 *                         /register/email like the ordinary first step
 *   6 /register/code      the ordinary pages, showing this progress bar
 *   7 /register/profile   when they carry ?pomoc=1
 *     /pomoc/gotowe       the finish page, when no app is waiting for the
 *                         new account: back to Górka Guesser from here
 *
 * Every page is a GET, and every form on them is a GET to the next page,
 * except step 5, which is the real registration POST. There is no script
 * (the CSP forbids it), so all state is in the query string: see
 * src/lib/wizard.ts. The animations are CSS and switch off with
 * prefers-reduced-motion and the "less motion" setting.
 */

/** Where the forgot-the-mailbox-password page goes back to, by `?skad=`. */
const PASSWORD_FROM = {
  start: { step: 1, path: '/pomoc' },
  inny: { step: 3, path: '/pomoc/inny-adres' },
  poczta: { step: 4, path: '/pomoc/poczta' },
} as const;

type PasswordFrom = keyof typeof PASSWORD_FROM;

const isPasswordFrom = (value: unknown): value is PasswordFrom =>
  typeof value === 'string' && Object.hasOwn(PASSWORD_FROM, value);

/** The origin of Górka Guesser, for the one form that submits there. */
const ticketOrigin = (): string | null => {
  try {
    return new URL(env().GORKAGUESSER_URL).origin;
  } catch {
    return null;
  }
};

export const helpRouter = (): Router => {
  const router = Router();

  // A help page that names who is signing up must not sit in a shared cache.
  router.use('/pomoc', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const context = (req: Request): WizardContext =>
    readWizardContext(req.query as Record<string, unknown>, env().ALLOWED_EMAIL_DOMAINS);

  /** Every page's links, so a view never builds a URL itself. */
  const links = (ctx: WizardContext): Record<string, string> => ({
    start: wizardHref('/pomoc', ctx),
    name: wizardHref('/pomoc/imie', ctx),
    address: wizardHref('/pomoc/adres', ctx),
    other: wizardHref('/pomoc/inny-adres', ctx),
    unknown: wizardHref('/pomoc/nie-znam-adresu', ctx),
    otherSchool: wizardHref('/pomoc/inny-szkolny', ctx),
    private: wizardHref('/pomoc/prywatny', ctx),
    mailbox: wizardHref('/pomoc/poczta', ctx),
    send: wizardHref('/pomoc/wyslij', ctx),
    passwordFromStart: wizardHref('/pomoc/haslo-do-poczty', ctx, { skad: 'start' }),
    passwordFromOther: wizardHref('/pomoc/haslo-do-poczty', ctx, { skad: 'inny' }),
    passwordFromMailbox: wizardHref('/pomoc/haslo-do-poczty', ctx, { skad: 'poczta' }),
    // The private-address ticket, from someone who may not read the school
    // mailbox at all: the school address the wizard guessed is not where a
    // reply should go, so the form starts without one.
    ticket: ticketUrl(env().GORKAGUESSER_URL, null),
    signIn: loginHref(ctx.returnTo),
  });

  const render = (
    res: Response,
    view: string,
    ctx: WizardContext,
    locals: Record<string, unknown>,
    status = 200,
  ): void => {
    res.status(status).render(view, { ctx, links: links(ctx), error: null, ...locals });
  };

  /**
   * Step 3's page, for its own GET and for step 4 refusing an address.
   * `typing` is the version for a student who said they know the address:
   * no suggestion, an empty field, a title that asks for it.
   */
  const renderAddress = (
    res: Response,
    ctx: WizardContext,
    value: string,
    error: string | null,
    status = 200,
    typing = false,
  ): void => {
    const allowed = env().ALLOWED_EMAIL_DOMAINS;
    const domain = suggestionDomain(allowed);
    render(
      res,
      'help-address',
      ctx,
      {
        progress: progress(3),
        // Back to the names to fix them, so the guess made from them stays here.
        backHref: wizardHref('/pomoc/imie', { ...ctx, email: null }),
        // One domain: the field holds the part before "@" and prints the rest.
        emailDomain: soleDomain(allowed),
        suggestionDomain: domain,
        value,
        error,
        typing,
      },
      status,
    );
  };

  router.get('/pomoc', (req, res) => {
    const ctx = context(req);
    render(res, 'help-start', ctx, { progress: progress(1), backHref: null });
  });

  router.get('/pomoc/imie', (req, res) => {
    const ctx = context(req);
    render(res, 'help-name', ctx, {
      progress: progress(2),
      backHref: wizardHref('/pomoc', ctx),
      // A link that already knew the address can skip the guessing.
      knownHref: ctx.email ? wizardHref('/pomoc/adres', { ...ctx, imie: '', nazwisko: '' }) : null,
      // And a student who knows it can type it instead of having it guessed.
      typeHref: wizardHref('/pomoc/adres', { returnTo: ctx.returnTo }, { wpisz: '1' }),
    });
  });

  router.get('/pomoc/adres', (req, res) => {
    const ctx = context(req);
    const allowed = env().ALLOWED_EMAIL_DOMAINS;
    const askedByName = 'imie' in req.query || 'nazwisko' in req.query;

    // The name form does not send `email`, so a fresh pair of names always
    // gets a fresh suggestion. A known address (a back link from step 4, a
    // prefilled link) is shown as it is, edits included.
    if (ctx.email) {
      renderAddress(res, ctx, fieldValue(ctx.email, allowed), null);
      return;
    }

    // "Znam swój adres, wpiszę go" on step 2: an empty field, no guess.
    if (req.query.wpisz === '1') {
      renderAddress(res, ctx, '', null, 200, true);
      return;
    }

    const local = suggestLocalPart(ctx.imie, ctx.nazwisko);
    const domain = suggestionDomain(allowed);
    if (local && domain) {
      const suggested = `${local}@${domain}`;
      renderAddress(res, { ...ctx, email: suggested }, fieldValue(suggested, allowed), null);
      return;
    }

    if (!askedByName) {
      res.redirect(303, wizardHref('/pomoc/imie', ctx));
      return;
    }
    render(
      res,
      'help-name',
      ctx,
      {
        progress: progress(2),
        backHref: wizardHref('/pomoc', ctx),
        knownHref: null,
        typeHref: wizardHref('/pomoc/adres', { returnTo: ctx.returnTo }, { wpisz: '1' }),
        error: req.t('help.name.error'),
      },
      400,
    );
  });

  router.get('/pomoc/inny-adres', (req, res) => {
    const ctx = context(req);
    render(res, 'help-other', ctx, { progress: progress(3), backHref: wizardHref('/pomoc/adres', ctx) });
  });

  router.get('/pomoc/nie-znam-adresu', (req, res) => {
    const ctx = context(req);
    render(res, 'help-unknown', ctx, { progress: progress(3), backHref: wizardHref('/pomoc/inny-adres', ctx) });
  });

  router.get('/pomoc/inny-szkolny', (req, res) => {
    const ctx = context(req);
    // The ticket form submits to Górka Guesser, so this page, and only this
    // one, lets a form leave the site (see src/lib/csp.ts).
    const origin = ticketOrigin();
    if (origin) allowFormActionTo(res, [origin]);
    render(res, 'help-other-school', ctx, {
      progress: progress(3),
      backHref: wizardHref('/pomoc/inny-adres', ctx),
      ticketAction: `${env().GORKAGUESSER_URL}/contact`,
    });
  });

  router.get('/pomoc/prywatny', (req, res) => {
    const ctx = context(req);
    render(res, 'help-private', ctx, { progress: progress(3), backHref: wizardHref('/pomoc/inny-adres', ctx) });
  });

  router.get('/pomoc/haslo-do-poczty', (req, res) => {
    const ctx = context(req);
    const from = isPasswordFrom(req.query.skad) ? PASSWORD_FROM[req.query.skad] : PASSWORD_FROM.start;
    render(res, 'help-mail-password', ctx, {
      progress: progress(from.step),
      backHref: wizardHref(from.path, ctx),
    });
  });

  /**
   * Steps 4 and 5 need an address. One that fails the checks goes back to
   * step 3 with the reason; no address at all starts the guessing over.
   */
  const withAddress = (req: Request, res: Response, ctx: WizardContext): boolean => {
    if (ctx.email) return true;
    const typed = (typeof req.query.email === 'string' ? req.query.email : '').trim().slice(0, 254);
    const typing = req.query.wpisz === '1';
    if (typed && hasNonAsciiLetter(typed)) {
      // The likeliest edit to a suggestion: the student "fixed" it back to
      // how their name is spelt. Say exactly that, and put the folded
      // address in the field for them to confirm rather than retype.
      const folded = localPart(foldTypedAddress(typed), env().ALLOWED_EMAIL_DOMAINS);
      renderAddress(res, ctx, folded, req.t('help.address.polish'), 400, typing);
      return false;
    }
    if (typed) {
      renderAddress(res, ctx, typed, req.t('help.address.invalid'), 400, typing);
      return false;
    }
    res.redirect(303, wizardHref('/pomoc/imie', ctx));
    return false;
  };

  router.get('/pomoc/poczta', (req, res) => {
    const ctx = context(req);
    if (!withAddress(req, res, ctx)) return;
    const webmailUrl = env().SCHOOL_WEBMAIL_URL;
    let webmailHost = webmailUrl;
    try {
      webmailHost = new URL(webmailUrl).host;
    } catch {
      /* The env schema already checked it is a URL. */
    }
    render(res, 'help-mailbox', ctx, {
      progress: progress(4),
      backHref: wizardHref('/pomoc/adres', ctx),
      webmailUrl,
      webmailHost,
    });
  });

  router.get('/pomoc/wyslij', (req, res) => {
    const ctx = context(req);
    if (!withAddress(req, res, ctx)) return;
    // The same bookkeeping as GET /register: the form below posts straight to
    // /register/email, so this is the last page that can say where the
    // finished account should go (an app's sign-in prompt, usually), and the
    // last one that knows the name for the profile step's display name.
    parkRegistrationReturn(res, ctx.returnTo);
    parkRegistrationName(res, wizardDisplayName(ctx));
    render(res, 'help-send', ctx, sendStepLocals(ctx, env().ALLOWED_EMAIL_DOMAINS));
  });

  /**
   * The end of the wizard, when no app was waiting for the account (the
   * student came from Górka Guesser's "Pokaż krok po kroku", say, which opens
   * /pomoc with no returnTo). Without it the last step dropped them on
   * /account, a page with no way back to the game. Only for the student who
   * just signed in: anyone else is sent to the start.
   */
  router.get('/pomoc/gotowe', (req, res) => {
    if (!req.student) {
      res.redirect(303, '/pomoc');
      return;
    }
    const ctx = context(req);
    render(res, 'help-done', ctx, {
      progress: finished(),
      backHref: null,
      student: req.student,
      gorkaGuesserHref: `${env().GORKAGUESSER_URL}/login`,
    });
  });

  return router;
};
