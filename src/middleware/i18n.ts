import type { RequestHandler } from 'express';
import { readCookie, setCookie } from '../lib/cookies.js';
import {
  DEFAULT_LANG,
  LANG_COOKIE,
  fromAcceptLanguage,
  isLang,
  translate,
  type Lang,
  type Translator,
} from '../lib/i18n.js';

declare module 'express-serve-static-core' {
  interface Request {
    lang: Lang;
    t: Translator;
  }
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * The language link: `address` in the other language, with its other query
 * parameters kept (the code step carries ?email= and would otherwise lose it).
 *
 * Every page gets one for its own address, below. A page that answers a form,
 * such as "wrong password", has to pass its own as `switchLangUrl`: its address
 * is the form's, and opening that as a link is a 404, or a form that forgot
 * where the student was going.
 */
export const langHref = (lang: Lang, address: string): string => {
  const url = new URL(address, 'http://placeholder');
  url.searchParams.set('lang', lang === 'pl' ? 'en' : 'pl');
  return `${url.pathname}${url.search}`;
};

/**
 * Language resolution, most explicit first:
 *   1. ?lang=pl|en   (also remembered in a cookie)
 *   2. the cookie
 *   3. Accept-Language
 *   4. Polish
 */
export const i18n = (): RequestHandler => (req, res, next) => {
  const asked = typeof req.query.lang === 'string' ? req.query.lang.toLowerCase() : null;
  const cookie = readCookie(req, LANG_COOKIE);

  let lang: Lang = DEFAULT_LANG;
  if (isLang(asked)) {
    lang = asked;
    setCookie(res, LANG_COOKIE, lang, { maxAgeMs: YEAR_MS });
  } else if (isLang(cookie)) {
    lang = cookie;
  } else {
    lang = fromAcceptLanguage(req.get('accept-language')) ?? DEFAULT_LANG;
  }

  req.lang = lang;
  req.t = (key, params) => translate(lang, key, params);

  // Views get t() and lang without every route having to pass them.
  res.locals.t = req.t;
  res.locals.lang = lang;
  res.locals.otherLang = lang === 'pl' ? 'en' : 'pl';
  res.locals.switchLangUrl = langHref(lang, req.originalUrl);

  // A page served in one language must not be cached and shown in the other.
  res.setHeader('Vary', 'Accept-Language, Cookie');
  res.setHeader('Content-Language', lang);

  next();
};
