import type { Response } from 'express';
import { translate, type Lang, type Translator } from '../lib/i18n.js';

/**
 * The three pages oidc-provider draws itself: its error page and the two
 * pages of RP-initiated logout. Its defaults are English, styled with a Google
 * Fonts import our CSP blocks, and the error page lists the raw OAuth error at
 * a student who only pressed "Sign in" in somebody's app. These render
 * src/views/oidc-page.ejs instead, in the student's language.
 *
 * oidc-provider is mounted on the express app (src/app.ts), and the i18n, a11y
 * and asset middleware run before it, so `ctx.res` is the express response with
 * `t`, `lang` and the rest already in `res.locals`.
 */

type OidcPageKind = 'error' | 'logout' | 'loggedOut';

/** The slice of oidc-provider's Koa context these pages use. */
export type OidcPageContext = {
  res: unknown;
  type: string;
  body: unknown;
  oidc?: { client?: { clientName?: string; clientId: string } };
};
type Ctx = OidcPageContext;

const expressResponse = (ctx: Ctx): Response | null => {
  const res = ctx.res as Partial<Response>;
  return typeof res.app?.render === 'function' && res.locals ? (res as Response) : null;
};

const appName = (ctx: Ctx): string | null => {
  try {
    return ctx.oidc?.client?.clientName || ctx.oidc?.client?.clientId || null;
  } catch {
    // ctx.oidc throws when the request never reached a route that has one.
    return null;
  }
};

const render = (res: Response, kind: OidcPageKind, data: Record<string, unknown>): Promise<string> =>
  new Promise((resolve, reject) => {
    res.app.render('oidc-page', { ...res.locals, kind, ...data }, (err: Error | null, html?: string) =>
      err ? reject(err) : resolve(html ?? ''),
    );
  });

/**
 * One line a student can act on, picked from the error the app caused. The
 * exact OAuth error is still on the page, folded under "details", for the
 * developer they pass it on to.
 */
export const errorMessageKey = (out: Record<string, unknown>): string => {
  const error = String(out.error ?? '');
  const description = String(out.error_description ?? '').toLowerCase();
  if (error === 'invalid_redirect_uri' || description.includes('redirect_uri')) return 'oidc.error.redirectUri';
  if (error === 'invalid_client' || description.includes('client_id')) return 'oidc.error.client';
  if (description.includes('code_challenge') || description.includes('pkce')) return 'oidc.error.pkce';
  if (error === 'invalid_scope') return 'oidc.error.scope';
  if (error === 'unsupported_response_type' || error === 'unauthorized_client') return 'oidc.error.responseType';
  if (description.includes('expired') || description.includes('not found')) return 'oidc.error.expired';
  return 'oidc.error.generic';
};

/** The words of the plain fallback, for a render that cannot reach the views. */
const fallbackT = (lang: Lang): Translator => (key, params) => translate(lang, key, params);

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Used only when the views cannot be reached: still Polish, still no raw dump on top. */
const plainErrorPage = (out: Record<string, unknown>): string => {
  const t = fallbackT('pl');
  const rows = Object.entries(out)
    .map(([key, value]) => `<li><strong>${escapeHtml(key)}</strong>: ${escapeHtml(String(value))}</li>`)
    .join('');
  return [
    '<!doctype html><html lang="pl"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(t('oidc.error.title'))} &middot; GorkaAPI</title>`,
    '<link rel="stylesheet" href="/style.css"></head><body><main>',
    `<h1>${escapeHtml(t('oidc.error.title'))}</h1>`,
    `<p>${escapeHtml(t(errorMessageKey(out)))}</p>`,
    `<details><summary>${escapeHtml(t('oidc.error.details'))}</summary><ul>${rows}</ul></details>`,
    `<p><a href="/login">${escapeHtml(t('common.backToSignIn'))}</a></p>`,
    '</main></body></html>',
  ].join('');
};

export const renderErrorPage = async (ctx: Ctx, out: Record<string, unknown>): Promise<string> => {
  const res = expressResponse(ctx);
  if (!res) return plainErrorPage(out);
  const t = res.locals.t as Translator;
  const details = Object.entries(out).map(([key, value]) => [key, String(value)]);
  return render(res, 'error', {
    title: t('oidc.error.title'),
    message: t(errorMessageKey(out)),
    details,
  }).catch(() => plainErrorPage(out));
};

export const renderLogoutPage = async (ctx: Ctx, form: string): Promise<string> => {
  const res = expressResponse(ctx);
  if (!res) throw new Error('logout page rendered outside the express app');
  const t = res.locals.t as Translator;
  const app = appName(ctx);
  return render(res, 'logout', {
    title: t('oidc.logout.title'),
    message: app ? t('oidc.logout.messageApp', { app }) : t('oidc.logout.message'),
    form,
  });
};

export const renderLoggedOutPage = async (ctx: Ctx): Promise<string> => {
  const res = expressResponse(ctx);
  if (!res) throw new Error('logout page rendered outside the express app');
  const t = res.locals.t as Translator;
  const app = appName(ctx);
  return render(res, 'loggedOut', {
    title: t('oidc.loggedOut.title'),
    message: app ? t('oidc.loggedOut.messageApp', { app }) : t('oidc.loggedOut.message'),
  });
};
