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

export type EmailCheck =
  | { ok: true; email: string; domain: string }
  | { ok: false; reason: 'invalid_email' | 'domain_not_allowed' };

/** Parse, allowlist and normalise in the one order the routes need. */
export const checkSchoolEmail = (input: string, allowedDomains: readonly string[]): EmailCheck => {
  const parsed = parseEmail(input);
  if (!parsed) return { ok: false, reason: 'invalid_email' };
  if (!isAllowedDomain(parsed.domain, allowedDomains)) return { ok: false, reason: 'domain_not_allowed' };

  const email = normaliseEmail(input);
  if (!email) return { ok: false, reason: 'invalid_email' };
  return { ok: true, email, domain: parsed.domain };
};
