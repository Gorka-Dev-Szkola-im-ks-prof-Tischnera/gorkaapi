import { fileURLToPath } from 'node:url';
import { Router } from 'express';

/**
 * Short links to PDF proposals, such as gorkaapi.pl/propozycja001 for the
 * Górka Community offer to the student council. The files live in
 * public/propozycje, so /propozycje/<name>.pdf works too.
 *
 * The PDF is sent inline so the browser opens it instead of downloading it.
 * The site's Content-Security-Policy is dropped for these responses only: a
 * PDF runs no page code of ours, and some built-in PDF viewers refuse to draw
 * under `object-src 'none'`.
 *
 * A proposal can also have a preview page, such as the 3D student card at
 * /propozycja003/karta. It is a static page with its own script file, so it
 * gets the site policy with scripts from our origin allowed and nothing else.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export const PROPOSALS = {
  propozycja001: 'propozycja001.pdf',
  propozycja003: 'propozycja003.pdf',
} as const;

export const PREVIEWS = {
  '/propozycja003/karta': 'karta/karta.html',
} as const;

export const PREVIEW_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

export const proposalsRouter = (): Router => {
  const router = Router();

  for (const [slug, file] of Object.entries(PROPOSALS)) {
    router.get(`/${slug}`, (_req, res, next) => {
      res.removeHeader('Content-Security-Policy');
      res.setHeader('Content-Disposition', `inline; filename="${file}"`);
      res.sendFile(here(`../public/propozycje/${file}`), (err) => {
        if (err) next(err);
      });
    });
  }

  for (const [path, file] of Object.entries(PREVIEWS)) {
    router.get(path, (_req, res, next) => {
      res.setHeader('Content-Security-Policy', PREVIEW_CSP);
      res.sendFile(here(`../public/propozycje/${file}`), (err) => {
        if (err) next(err);
      });
    });
  }

  return router;
};
