import { env } from '../config.js';

/**
 * Where a page sends the student once it is done with them.
 *
 * Signing in, registering and the sign-in prompt of an authorization request
 * all need the same answer, and they hand it to each other through query
 * strings and a cookie, so the rule for what counts as a safe destination
 * lives here instead of being restated in each of them.
 */

/** Where anyone lands who was not on their way somewhere else. */
export const DEFAULT_RETURN_TO = '/account';

/** Longer than any path we generate, so anything longer is not ours. */
const MAX_LENGTH = 512;

/**
 * The destination, when the value is one we are willing to send a browser to.
 *
 * Same-origin paths only. `//evil.example` and `/\evil.example` both start
 * with a slash and both resolve to another origin, so a value has to survive
 * more than a `startsWith('/')` before it goes into a Location header.
 */
export const returnPath = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  if (value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith('/')) return null;
  if (value.startsWith('//') || value.startsWith('/\\')) return null;
  // A control character in a redirect target is a header split attempt, never
  // part of a path.
  if ([...value].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return null;
  return value;
};

/** The same question, for the places that need an answer either way. */
export const safeReturnTo = (value: unknown): string => returnPath(value) ?? DEFAULT_RETURN_TO;

const withReturnTo = (path: string, returnTo: unknown): string => {
  const destination = returnPath(returnTo);
  return destination === null || destination === DEFAULT_RETURN_TO
    ? path
    : `${path}?returnTo=${encodeURIComponent(destination)}`;
};

/** The create-account link on a sign-in page, carrying where it was headed. */
export const registerHref = (returnTo: unknown): string => withReturnTo('/register', returnTo);

/** The sign-in link on the first registration step, the same idea in reverse. */
export const loginHref = (returnTo: unknown): string => withReturnTo('/login', returnTo);

/** Where the code from an authenticator app is asked for, on the way there. */
export const secondStepHref = (returnTo: unknown): string => withReturnTo('/login/code', returnTo);

/** Why someone is on the Librus page: to get in, to confirm a class, or to reset a password. */
export const LIBRUS_PURPOSES = ['signin', 'class', 'password'] as const;

export type LibrusPurpose = (typeof LIBRUS_PURPOSES)[number];

/** The Librus page for one of those, or null while that way in is turned off. */
export const librusHref = (returnTo: unknown, purpose: LibrusPurpose = 'signin'): string | null => {
  if (!env().librus) return null;
  const href = withReturnTo('/librus', returnTo);
  if (purpose === 'signin') return href;
  return `${href}${href.includes('?') ? '&' : '?'}for=${purpose}`;
};
