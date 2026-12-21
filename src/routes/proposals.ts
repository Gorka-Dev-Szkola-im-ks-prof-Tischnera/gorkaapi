import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { env } from '../config.js';

/**
 * Proposals: PDF offers to the school, listed at /propozycje.
 *
 * Each has a short link, such as gorkaapi.pl/propozycja001 for the Górka
 * Community app proposal for the whole school, and gorkaapi.pl/propozycja002 for
 * the Gazetka Górka offer to teachers, up to gorkaapi.pl/propozycja005 for
 * GórkaMarket, the students' market. The files live in public/propozycje,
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
 *
 * `why` (why the proposal was made) and `people` (who proposes it, who does
 * the work, who confirms it) show on the list. Each PDF repeats them on its
 * second page, "Kto i dlaczego"; the sources are in design/, so change both
 * together.
 */

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export type ProposalPerson = { role: string; who: string };

export type Proposal = {
  file: string;
  title: string;
  audience: string;
  date: string;
  summary: string;
  why: string;
  people: readonly ProposalPerson[];
  active: boolean;
  preview?: { href: string; label: string };
};

export const PROPOSALS = {
  propozycja005: {
    file: 'propozycja005.pdf',
    title: 'GórkaMarket',
    audience: 'Dyrekcja, Samorząd i uczniowie',
    date: 'grudzień 2026',
    summary:
      'Szkolny market ogłoszeń tylko dla uczniów: podręczniki, elektronika, druk 3D, usługi i rzeczy do oddania, z odbiorem w szkole. Logowanie przez GorkaAPI, każde ogłoszenie sprawdza AI i moderator z Samorządu, a szkoła nie pośredniczy w płatnościach. Za darmo.',
    why: 'W szkole ciągle ktoś czegoś szuka albo coś sprzedaje, a dzieje się to na grupach i w prywatnych wiadomościach, bez zasad i bez pewności, kto jest po drugiej stronie.',
    people: [
      { role: 'Proponuje i robi', who: 'Konrad Kukuła' },
      { role: 'Moderacja', who: 'Samorząd Uczniowski (proponowany)' },
      { role: 'Opiekun', who: 'Nauczyciel z panelem (proponowany)' },
      { role: 'Potwierdza', who: 'Dyrektor szkoły' },
    ],
    active: true,
  },
  propozycja004: {
    file: 'propozycja004.pdf',
    title: 'Trailer szkoły',
    audience: 'Dyrekcja szkoły',
    date: 'grudzień 2026',
    summary:
      'Nowy film o szkole zamiast samych ujęć z drona: prawdziwe wypowiedzi uczniów i nauczycieli, lekcje i atmosfera. Trailer, wersje pionowe i spacer 360°, za darmo.',
    why: 'Prośba o film, który dobrze wprowadza do szkoły: prawdziwe lekcje i wypowiedzi nauczycieli, a nie tylko ujęcia z drona.',
    people: [
      { role: 'Robią', who: 'Konrad Kukuła, Sebastian\u00a0M. i\u00a0Veronika\u00a0K.\u00a0(3T)' },
      { role: 'Opiekun i pomoc', who: 'Wojciech Mierzwa, nauczyciel (proponowany)' },
      { role: 'Potwierdza', who: 'Dyrektor szkoły' },
    ],
    active: true,
  },
  propozycja003: {
    file: 'propozycja003.pdf',
    title: 'Karta ucznia Górka API',
    audience: 'Dyrekcja szkoły',
    date: 'grudzień 2026',
    summary:
      'Wielorazowe karty NFC do drzwi i sal w barwach Górka API, każda z numerem seryjnym. Projekt i pliki do druku za darmo.',
    why: 'Szkoła chce wprowadzić system kart, o czym Konrad usłyszał od pana Waldemara Węglarza. Zamiast przepłacać za gotowe rozwiązania, może zaprojektować kartę albo zaproponować cały system.',
    people: [
      { role: 'Proponuje i robi', who: 'Konrad Kukuła' },
      { role: 'Potwierdzają', who: 'Waldemar Węglarz i\u00a0Dyrektor szkoły' },
    ],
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
    why: 'Telewizor na korytarzu, na którym pani Dyrektor i nauczyciele wyświetlają ogłoszenia. Pomysł zgłosił nauczyciel, pan Piotr Wąchala.',
    people: [
      { role: 'Pomysł', who: 'Piotr Wąchala, nauczyciel' },
      { role: 'Robi', who: 'Konrad Kukuła' },
    ],
    active: true,
    preview: { href: 'https://gorka-dev-szkola-im-ks-prof-tischnera.github.io/GorkaGazetkaElektroniczna/', label: 'Zobacz na żywo' },
  },
  propozycja001: {
    file: 'propozycja001.pdf',
    title: 'Górka Community',
    audience: 'Dyrekcja, Samorząd i uczniowie',
    date: 'grudzień 2026',
    summary:
      'Szkolne social media Górki: posty z oznaczeniami, propozycje z podpisami, ankiety, przypięte ogłoszenia Samorządu i moderowane anonimowe opinie, bez hejtu. Do tego darmowe miejsce na projekty uczniów i aplikacja na iOS i Androida.',
    why: 'Dużo osób robi projekty, ale mało kto je publikuje, a szkoła jest mało ze sobą połączona. Tu można dzielić się notatkami i poznawać ludzi ze szkoły.',
    people: [
      { role: 'Proponuje i robi', who: 'Konrad Kukuła' },
      { role: 'Potwierdza', who: 'Dyrektor szkoły' },
    ],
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
