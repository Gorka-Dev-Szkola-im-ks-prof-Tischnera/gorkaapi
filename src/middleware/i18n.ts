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
  const other: Lang = lang === 'pl' ? 'en' : 'pl';
  res.locals.otherLang = other;

  // Keep every other query parameter when switching language: the code step
  // carries ?email= and would otherwise lose it.
  const url = new URL(req.originalUrl, 'http://placeholder');
  url.searchParams.set('lang', other);
  res.locals.switchLangUrl = `${url.pathname}${url.search}`;

  // A page served in one language must not be cached and shown in the other.
  res.setHeader('Vary', 'Accept-Language, Cookie');
  res.setHeader('Content-Language', lang);

  next();
};
