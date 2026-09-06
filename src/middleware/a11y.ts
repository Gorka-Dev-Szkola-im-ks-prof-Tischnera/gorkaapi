import type { RequestHandler } from 'express';
import { readCookie } from '../lib/cookies.js';
import { A11Y_COOKIE, a11yBodyClass, parseA11y } from '../lib/a11y.js';

declare module 'express-serve-static-core' {
  interface Request {
    a11y: import('../lib/a11y.js').A11ySettings;
  }
}

/**
 * Puts the reader's accessibility settings on every rendered page.
 *
 * Runs for all routes rather than just the settings page: the point of the
 * switches is that the whole provider calms down, including the login screen a
 * student is redirected into from another app.
 *
 * `Vary: Cookie` is already set by the i18n middleware, which is what keeps a
 * cache from serving one student's settings to the next.
 */
export const a11y = (): RequestHandler => (req, res, next) => {
  const settings = parseA11y(readCookie(req, A11Y_COOKIE));
  req.a11y = settings;
  res.locals.a11y = settings;
  res.locals.a11yBodyClass = a11yBodyClass(settings);
  next();
};
