import type { Response } from 'express';

const CSP_HEADER = 'Content-Security-Policy';

/** The distinct origins a set of registered redirect URIs points at. */
export const redirectOrigins = (uris: readonly string[]): string[] => {
  const origins = new Set<string>();
  for (const uri of uris) {
    try {
      const { origin } = new URL(uri);
      // validateRedirectUri (src/services/apps.ts) refuses a host containing
      // whitespace, ';' or ',' at registration, so an origin reaching here
      // should already be clean. This filter is the backstop: a comma would
      // split the header into two policies, and either character could
      // otherwise inject or truncate a directive, silently reopening the
      // invisible-login bug this header exists to fix.
      if (origin && origin !== 'null' && !/[\s;,]/.test(origin)) origins.add(origin);
    } catch {
      /* An unparseable redirect URI cannot be redirected to either. */
    }
  }
  return [...origins];
};

/**
 * Lets a page's forms submit to the given origins as well as to us.
 *
 * Chrome applies `form-action` to every hop of a form submission's redirect
 * chain, not only to the URL the form names. Signing in on the interaction page
 * is a POST, and its chain ends at the client's `redirect_uri`, on the client's
 * own origin. Under a bare `form-action 'self'` Chrome therefore aborts the
 * last hop: the server completed the login and issued the code, but the browser
 * stays on the login screen with no error and nothing happens. Pressing "sign
 * in" again then reports that the request expired, because the first press had
 * already spent the interaction. Only the second run through the whole flow
 * works, because by then the session cookie makes it a plain navigation with no
 * form in it.
 *
 * So the page that carries the form has to name where that form is allowed to
 * end up, which is the redirect URIs the client registered and nothing else.
 * Paths are left off on purpose: CSP ignores the path component when it matches
 * a redirect, so carrying it would only suggest a precision that is not there.
 *
 * The directive is rewritten in place rather than rebuilt, so helmet stays the
 * one place the policy is defined.
 */
export const allowFormActionTo = (res: Response, sources: readonly string[]): void => {
  if (!sources.length) return;

  const header = res.getHeader(CSP_HEADER);
  if (typeof header !== 'string') return;

  const directives = header.split(';');
  const index = directives.findIndex((directive) => /^\s*form-action\b/i.test(directive));

  if (index === -1) directives.push(`form-action 'self' ${sources.join(' ')}`);
  else directives[index] = `${directives[index]} ${sources.join(' ')}`;

  res.setHeader(CSP_HEADER, directives.join(';'));
};
