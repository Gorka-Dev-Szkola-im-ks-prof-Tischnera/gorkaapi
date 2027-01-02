import type { Request, Response } from 'express';
import { env } from '../config.js';

/**
 * Express 5 does not parse cookies and cookie-parser is not in the dependency
 * list, so we read the header directly. Values are URL encoded on the way out.
 */
export const readCookie = (req: Request, name: string): string | null => {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
};

export type CookieOptions = { maxAgeMs?: number; path?: string };

/*
 * Every cookie we set ourselves goes through these two, so they all get the
 * same flags: httpOnly (no page script could read them anyway, the CSP allows
 * none), SameSite=Lax (sent on top-level navigations back from an app, not
 * on cross-site POSTs), and Secure whenever env().cookieSecure is true (the
 * default in production; see COOKIE_SECURE). These values are not signed
 * here: anything that must not be forged, like the login session, is signed
 * with src/lib/tokens.ts before it is stored. oidc-provider sets its own
 * cookies with its own options (cookieOptions in src/oidc/provider.ts).
 *
 * Our cookie names: gorka_sid (login session, src/lib/session.ts), gorka_reg,
 * gorka_reg_return and gorka_reg_name (registration ticket, from a mailed code
 * or from Librus, where to go afterwards, and the /pomoc wizard's name for the
 * display name field, src/routes/register.ts), gorka_step (the password was
 * right, the code from the app is still missing, src/routes/second-step.ts),
 * gorka_lang (language) and gorka_a11y (accessibility settings). A new one also
 * needs a row in the cookie policy (src/lib/legal.ts).
 */

export const setCookie = (res: Response, name: string, value: string, options: CookieOptions = {}): void => {
  res.cookie(name, value, {
    httpOnly: true,
    secure: env().cookieSecure,
    sameSite: 'lax',
    path: options.path ?? '/',
    ...(options.maxAgeMs === undefined ? {} : { maxAge: options.maxAgeMs }),
  });
};

export const clearCookie = (res: Response, name: string, path = '/'): void => {
  res.clearCookie(name, {
    httpOnly: true,
    secure: env().cookieSecure,
    sameSite: 'lax',
    path,
  });
};
