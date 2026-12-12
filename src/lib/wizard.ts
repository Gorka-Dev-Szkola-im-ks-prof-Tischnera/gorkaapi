import { checkSchoolEmail, localPart, soleDomain } from './email.js';
import { DEFAULT_RETURN_TO, loginHref, returnPath } from './return-to.js';

/*
 * The /pomoc sign-up wizard (src/routes/help.ts), minus the HTTP.
 *
 * Everything the wizard knows travels in the query string: there is no
 * script on the site to keep state in, and no reason to put a half-typed name
 * in a cookie or a table. So every page reads the same four values back out
 * of the URL with readWizardContext(), and every link it prints puts them
 * back with wizardHref(). Each value is cleaned on the way in, so a page can
 * print it without thinking about where it came from.
 *
 * The steps are numbered here once, because two of them (the code and the
 * profile) are the ordinary /register pages showing the wizard's progress bar
 * when they are reached from it.
 */

/** The wizard's steps in order. `label` is an i18n key. */
export const WIZARD_STEPS = [
  { n: 1, label: 'help.step.start' },
  { n: 2, label: 'help.step.name' },
  { n: 3, label: 'help.step.address' },
  { n: 4, label: 'help.step.mailbox' },
  { n: 5, label: 'help.step.send' },
  { n: 6, label: 'help.step.code' },
  { n: 7, label: 'help.step.profile' },
] as const;

export type WizardStep = (typeof WIZARD_STEPS)[number]['n'];

export const WIZARD_TOTAL_STEPS = WIZARD_STEPS.length;

export type WizardProgress = { step: number; total: number; label: string };

export const progress = (step: WizardStep): WizardProgress => ({
  step,
  total: WIZARD_TOTAL_STEPS,
  label: WIZARD_STEPS[step - 1]?.label ?? 'help.step.start',
});

/**
 * The bar on /pomoc/gotowe, after the last step: every segment done.
 * partials/help-progress.ejs reads a step past the total as "all done".
 */
export const finished = (): WizardProgress => ({
  step: WIZARD_TOTAL_STEPS + 1,
  total: WIZARD_TOTAL_STEPS,
  label: 'help.stepsDone',
});

/** Long enough for any real name, short enough to keep URLs sane. */
const NAME_MAX = 40;

/** The longest local part an address may have (RFC 5321). */
const LOCAL_PART_MAX = 64;

/*
 * Polish letters spelled out, because two of them do not decompose: NFD turns
 * "ą" into "a" plus a combining ogonek, but "ł" is a letter of its own and
 * would otherwise simply vanish. The school's mail system writes them all as
 * plain ASCII: Łukasz Żółć is zolc.lukasz.
 */
const POLISH_FOLD: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
};

/**
 * One name as it appears in a school address: lowercase ASCII, Polish (and
 * any other) diacritics dropped, spaces removed, a hyphen between the parts of
 * a double-barrelled name kept. Anything else (apostrophes, dots, digits,
 * emoji) is not part of an address and goes.
 *
 *   "Nowak-Kowalska" -> "nowak-kowalska"
 *   "Van der Berg"   -> "vanderberg"
 *   "Żółć"           -> "zolc"
 */
export const foldName = (input: string): string => {
  let out = '';
  for (const ch of input.normalize('NFC').toLocaleLowerCase('pl')) out += POLISH_FOLD[ch] ?? ch;
  return (
    out
      // é, ü, ö and friends: split off the accent, then drop it.
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      // Every kind of dash (hyphen, en dash, minus...) is the one hyphen.
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(/\s+/g, '')
      .replace(/[^a-z-]/g, '')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
  );
};

/**
 * A typed address with the Polish letters of its local part folded the way
 * the school writes them ("łęcka.żaneta" -> "lecka.zaneta"), lowercased and
 * without spaces. Unlike foldName it keeps digits, dots and everything else,
 * because it fixes an address rather than building one. The domain, if there
 * is one, is left as typed for the usual checks to judge.
 */
export const foldTypedAddress = (typed: string): string => {
  const fold = (local: string): string => {
    let out = '';
    for (const ch of local.normalize('NFC').toLocaleLowerCase('pl')) out += POLISH_FOLD[ch] ?? ch;
    return out.normalize('NFD').replace(/\p{M}+/gu, '').replace(/\s+/g, '');
  };
  const at = typed.lastIndexOf('@');
  return at < 0 ? fold(typed) : `${fold(typed.slice(0, at))}${typed.slice(at)}`;
};

/** Whether the part before "@" has a letter outside ASCII, a Polish one usually. */
export const hasNonAsciiLetter = (typed: string): boolean => {
  const at = typed.lastIndexOf('@');
  const local = at < 0 ? typed : typed.slice(0, at);
  return /(?![A-Za-z])\p{L}/u.test(local);
};

/**
 * The school's address format, nazwisko.imie, built from what the student
 * typed. Null when either half has nothing left after folding, or the result
 * could never be a real address. It is only ever a suggestion: the student
 * sees it in an editable field before anything is sent to it.
 */
export const suggestLocalPart = (firstName: string, lastName: string): string | null => {
  const first = foldName(firstName);
  const last = foldName(lastName);
  if (!first || !last) return null;
  const local = `${last}.${first}`;
  return local.length <= LOCAL_PART_MAX ? local : null;
};

const firstValue = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

/**
 * A name from the query string, safe to print back into a field: letters,
 * spaces, hyphens and apostrophes only, whitespace collapsed, capped in
 * length. Everything else is dropped rather than rejected, so a stray
 * character does not throw away the rest of what was typed.
 */
export const cleanName = (raw: unknown): string => {
  const value = firstValue(raw);
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}' \u2019-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
};

/**
 * An address handed to a page in `?email=`, as the normalised school address,
 * or null. It goes through exactly the checks a typed address does
 * (checkSchoolEmail: completion, exact-match allowlist, normalisation), so a
 * link can only ever prefill an address the form would have accepted anyway.
 *
 * Junk that a link picks up on its way here is stripped first: a `mailto:`
 * prefix, whitespace (a pasted address often ends in a newline), the angle
 * brackets and quotes of "Name <address>", and a full stop the sentence the
 * link sat in ended with.
 */
export const prefillEmail = (raw: unknown, allowedDomains: readonly string[]): string | null => {
  const value = firstValue(raw);
  if (typeof value !== 'string') return null;
  const cleaned = value
    .slice(0, 320)
    .replace(/^\s*mailto:/i, '')
    .replace(/\s+/g, '')
    .replace(/^[<"']+/, '')
    .replace(/[>"'.,;:!?]+$/, '');
  if (!cleaned) return null;
  const checked = checkSchoolEmail(cleaned, allowedDomains);
  return checked.ok ? checked.email : null;
};

/** What the wizard carries from page to page. */
export type WizardContext = {
  imie: string;
  nazwisko: string;
  /** A school address that passed prefillEmail(), never anything else. */
  email: string | null;
  /** Where registration goes afterwards, usually /interaction/<uid>. */
  returnTo: string | null;
};

export const readWizardContext = (
  query: Record<string, unknown>,
  allowedDomains: readonly string[],
): WizardContext => {
  const returnTo = returnPath(firstValue(query.returnTo));
  return {
    imie: cleanName(query.imie),
    nazwisko: cleanName(query.nazwisko),
    email: prefillEmail(query.email, allowedDomains),
    returnTo: returnTo === DEFAULT_RETURN_TO ? null : returnTo,
  };
};

/**
 * The name the student typed on step 2, as the profile step's "Wyświetlana
 * nazwa" prefill: "Żaneta Łęcka-Ćwik". Empty when they typed none.
 */
export const wizardDisplayName = (ctx: Pick<WizardContext, 'imie' | 'nazwisko'>): string =>
  [ctx.imie, ctx.nazwisko].filter(Boolean).join(' ');

/** A link to another wizard page, carrying the context and any extras. */
export const wizardHref = (
  path: string,
  ctx: Partial<WizardContext>,
  extra: Record<string, string> = {},
): string => {
  const params = new URLSearchParams();
  if (ctx.imie) params.set('imie', ctx.imie);
  if (ctx.nazwisko) params.set('nazwisko', ctx.nazwisko);
  if (ctx.email) params.set('email', ctx.email);
  if (ctx.returnTo) params.set('returnTo', ctx.returnTo);
  for (const [name, value] of Object.entries(extra)) params.set(name, value);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

/** The wizard's first page, for the "Pomoc" links on the other pages. */
export const helpHref = (ctx: Partial<WizardContext> = {}): string => wizardHref('/pomoc', ctx);

/**
 * An account ticket on Górka Guesser's contact form. The address goes along
 * when there is one, so nobody has to type it twice.
 */
export const ticketUrl = (baseUrl: string, email?: string | null): string => {
  const params = new URLSearchParams({ kategoria: 'konto' });
  if (email) params.set('email', email);
  return `${baseUrl}/contact?${params.toString()}`;
};

/**
 * The domain a suggestion is completed with. With one allowed domain it is
 * that one, and the field asks for the local part only. With several the
 * first is the best guess, and the field shows the whole address so the
 * student can change either half.
 */
export const suggestionDomain = (allowedDomains: readonly string[]): string | null =>
  soleDomain(allowedDomains) ?? allowedDomains[0] ?? null;

/** What goes in an email field: the local part when the field shows the domain. */
export const fieldValue = (email: string | null, allowedDomains: readonly string[]): string =>
  email ? localPart(email, allowedDomains) : '';

/** The send step's view locals, shared with POST /register/email's error path. */
export const sendStepLocals = (
  ctx: WizardContext,
  allowedDomains: readonly string[],
  typed?: string,
): Record<string, unknown> => ({
  progress: progress(5),
  backHref: wizardHref('/pomoc/poczta', ctx),
  emailDomain: soleDomain(allowedDomains),
  email: typed === undefined ? fieldValue(ctx.email, allowedDomains) : localPart(typed, allowedDomains),
  signInHref: loginHref(ctx.returnTo),
});
