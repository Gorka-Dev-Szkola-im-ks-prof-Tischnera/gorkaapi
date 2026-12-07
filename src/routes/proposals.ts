import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { env } from '../config.js';

/**
 * Proposals: PDF offers to the school, listed at /propozycje.
 *
 * Each has a short link, such as gorkaapi.pl/propozycja001 for the Górka
 * Community offer to the student council, and gorkaapi.pl/propozycja002 for
 * the Gazetka Górka offer to teachers, up to gorkaapi.pl/propozycja004 for the
 * school trailer. The files live in public/propozycje,
 * so /propozycje/<name>.pdf works too, and the cover thumbnail for the list is
 * public/propozycje/okladki/<slug>.jpg (page one of the PDF).
 *
 * The PDF is sent inline so the browser opens it instead of downloading it.
 * The site's Content-Security-Policy is dropped for these responses only: a
 * PDF runs no page code of ours, and some built-in PDF viewers refuse to draw
 * under `object-src 'none'`.
 *
 * A proposal can also have a preview page, such as the 3D student card at
 * /propozycja003/karta. It is a static page with its own script file, so it
 * gets the site policy with scripts from our origin allowed and nothing else.
 *
 * `active: false` keeps the short link working but takes the proposal off the
 * list.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export type Proposal = {
  file: string;
  title: string;
  audience: string;
  date: string;
  summary: string;
  active: boolean;
  preview?: { href: string; label: string };
};

export const PROPOSALS = {
  propozycja004: {
    file: 'propozycja004.pdf',
    title: 'Trailer szkoły',
    audience: 'Dyrekcja szkoły',
    date: 'grudzień 2026',
    summary:
      'Nowy film o szkole zamiast samych ujęć z drona: prawdziwe wypowiedzi uczniów i nauczycieli, lekcje i atmosfera. Trailer, wersje pionowe i spacer 360°, za darmo.',
    active: true,
  },
  propozycja003: {
    file: 'propozycja003.pdf',
    title: 'Karta ucznia Górka API',
    audience: 'Dyrekcja szkoły',
    date: 'grudzień 2026',
    summary:
      'Wielorazowe karty NFC do drzwi i sal w barwach Górka API, każda z numerem seryjnym. Projekt i pliki do druku za darmo.',
    active: true,
    preview: { href: '/propozycja003/karta', label: 'Karta w 3D' },
  },
  propozycja002: {
    file: 'propozycja002.pdf',
    title: 'Gazetka Górka',
    audience: 'Nauczyciele i Dyrekcja',
    date: 'grudzień 2026',
    summary:
      'Elektroniczna gazetka na szkolny korytarz: ile zostało do dzwonka, ogłoszenia, Instagram i TikTok szkoły oraz panel z telefonu. Za darmo i open source.',
    active: true,
    preview: { href: 'https://reimaginedpixel.github.io/GorkaGazetkaElektroniczna', label: 'Zobacz na żywo' },
  },
  propozycja001: {
    file: 'propozycja001.pdf',
    title: 'Górka Community',
    audience: 'Samorząd Uczniowski',
    date: 'listopad 2026',
    summary:
      'Darmowe miejsce w sieci na projekty uczniów i nowy adres dla skrzynki pomysłów Samorządu.',
    active: true,
  },
} as const satisfies Record<string, Proposal>;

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

/** The proposals on the list, newest first (the order of PROPOSALS). */
export const activeProposals = (): (Proposal & { slug: string })[] =>
  Object.entries(PROPOSALS)
    .filter(([, proposal]) => proposal.active)
    .map(([slug, proposal]) => ({ slug, ...proposal }));

export const proposalsRouter = (): Router => {
  const router = Router();

  router.get('/propozycje', (_req, res) => {
    let issuerHost = env().ISSUER_URL;
    try {
      issuerHost = new URL(env().ISSUER_URL).host;
    } catch {
      /* keep the raw value */
    }
    res.render('proposals', { proposals: activeProposals(), issuerHost });
  });

  for (const [slug, { file }] of Object.entries(PROPOSALS)) {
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
