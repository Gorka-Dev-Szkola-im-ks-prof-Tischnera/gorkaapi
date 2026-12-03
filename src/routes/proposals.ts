import { fileURLToPath } from 'node:url';
import { Router } from 'express';

/**
 * Short links to PDF proposals, such as gorkaapi.pl/propozycja001 for the
 * Górka Community offer to the student council, and gorkaapi.pl/propozycja002
 * for the Gazetka Górka offer to teachers. The files live in
 * public/propozycje, so /propozycje/<name>.pdf works too.
 *
 * The PDF is sent inline so the browser opens it instead of downloading it.
 * The site's Content-Security-Policy is dropped for these responses only: a
 * PDF runs no page code of ours, and some built-in PDF viewers refuse to draw
 * under `object-src 'none'`.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export const PROPOSALS = {
  propozycja001: 'propozycja001.pdf',
  propozycja002: 'propozycja002.pdf',
} as const;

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

  return router;
};
