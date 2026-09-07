/** Domains that collapse dots in the local part. Nothing else does. */
const DOT_COLLAPSING_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export type ParsedEmail = { local: string; domain: string };

/**
 * Splits on the LAST "@" and rejects anything that is not a single, sane
 * address. Deliberately stricter than RFC 5322: school addresses are boring.
 */
export const parseEmail = (input: string): ParsedEmail | null => {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return null;
  if (/\s/.test(trimmed)) return null;

  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;

  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1).toLowerCase();

  if (local.includes('@')) return null;
  if (local.length > 64) return null;
  if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return null;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;

  // A label is 1-63 chars of letters, digits and internal hyphens, and the
  // TLD must be alphabetic. No trailing dot, so "school.pl." is rejected too.
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;

  return { local, domain };
};

/**
 * EXACT equality on the part after "@", against the configured list.
 *
 * Never use endsWith here. "student@school.pl.attacker.pl" ends with
 * "school.pl" and would be accepted, handing anyone who controls
 * attacker.pl an account on the school's identity provider.
 */
export const isAllowedDomain = (domain: string, allowedDomains: readonly string[]): boolean => {
  // Exact string equality, nothing normalised away. A trailing dot makes
  // "school.pl." a different string, and that is the answer we want.
  const candidate = domain.trim().toLowerCase();
  return allowedDomains.some((allowed) => allowed.trim().toLowerCase() === candidate);
};

/**
 * Canonical form stored in the database, so "S.Kowalski+spam@Gmail.com" and
 * "skowalski@gmail.com" cannot become two accounts.
 * - lowercase everything
 * - drop everything from the first "+" in the local part
 * - drop dots from the local part only when the domain collapses them
 */
export const normaliseEmail = (input: string): string | null => {
  const parsed = parseEmail(input);
  if (!parsed) return null;

  let local = parsed.local.toLowerCase();
  const plus = local.indexOf('+');
  if (plus >= 0) local = local.slice(0, plus);
  if (DOT_COLLAPSING_DOMAINS.has(parsed.domain)) local = local.replaceAll('.', '');
  if (local.length === 0) return null;

  return `${local}@${parsed.domain}`;
};

/**
 * The one configured domain, or null when the school runs several.
 *
 * With a single domain the forms can ask for the part before "@" and put the
 * rest back themselves. With two there is nothing to complete, because
 * "nowak.jan" would be a different person on each of them.
 */
export const soleDomain = (allowedDomains: readonly string[]): string | null => {
  if (allowedDomains.length !== 1) return null;
  const domain = allowedDomains[0]?.trim().toLowerCase();
  return domain ? domain : null;
};

/**
 * Turns "nowak.jan" into "nowak.jan@<the school domain>".
 *
 * This never widens what is accepted. Anything that already carries an "@"
 * is passed through untouched, so a full address on another domain is still
 * rejected by the allowlist rather than rewritten into a school one, and the
 * completed address goes through exactly the same checks as a typed one.
 */
export const completeSchoolEmail = (input: string, allowedDomains: readonly string[]): string => {
  const trimmed = input.trim();
  const domain = soleDomain(allowedDomains);
  if (!domain || trimmed.length === 0) return trimmed;

  // A trailing "@" is what someone leaves behind when they start typing the
  // whole address into a field that already shows the domain beside it.
  const local = trimmed.endsWith('@') ? trimmed.slice(0, -1) : trimmed;
  if (local.length === 0 || local.includes('@')) return trimmed;

  return `${local}@${domain}`;
};

/**
 * The other direction, for putting a value back into a field that shows the
 * domain beside it: "nowak.jan@school.pl" comes back as "nowak.jan", and
 * anything else is left exactly as it was typed.
 */
export const localPart = (input: string, allowedDomains: readonly string[]): string => {
  const trimmed = input.trim();
  const domain = soleDomain(allowedDomains);
  if (!domain) return trimmed;

  const suffix = `@${domain}`;
  return trimmed.toLowerCase().endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
};

export type EmailCheck =
  | { ok: true; email: string; domain: string }
  | { ok: false; reason: 'invalid_email' | 'domain_not_allowed' };

/** Complete, parse, allowlist and normalise in the one order the routes need. */
export const checkSchoolEmail = (input: string, allowedDomains: readonly string[]): EmailCheck => {
  const completed = completeSchoolEmail(input, allowedDomains);

  const parsed = parseEmail(completed);
  if (!parsed) return { ok: false, reason: 'invalid_email' };
  if (!isAllowedDomain(parsed.domain, allowedDomains)) return { ok: false, reason: 'domain_not_allowed' };

  const email = normaliseEmail(completed);
  if (!email) return { ok: false, reason: 'invalid_email' };
  return { ok: true, email, domain: parsed.domain };
};

/**
 * Shows just enough of an address for someone to recognise their own without
 * putting the whole thing on screen: the first three characters of the local
 * part, then a fixed mask, then the domain.
 *
 * The mask is always the same length so it does not leak how long the local
 * part is, and a very short local part still keeps one character hidden.
 */
export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '•••';

  const local = email.slice(0, at);
  const domain = email.slice(at);
  const visibleCount = Math.min(3, Math.max(1, local.length - 1));

  return `${local.slice(0, visibleCount)}•••${domain}`;
};
