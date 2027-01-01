import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { parseEmail } from '../lib/email.js';
import { errorText } from '../lib/error-text.js';
import { asyncHandler, clientIp, formErrorStatus, notFound, uuidParam } from '../lib/http.js';
import {
  TICKET_CATEGORIES,
  TICKET_MAX,
  authorEmail,
  cleanLine,
  cleanText,
  isTicketCategory,
  keyOpensTicket,
  newTicketHref,
  ticketPath,
  type TicketCategory,
} from '../lib/tickets.js';
import {
  closeAsAuthor,
  createTicket,
  findTicket,
  listOwnTickets,
  replyAsAuthor,
  type TicketThread,
} from '../services/tickets.js';

/*
 * Tickets, the author's side. The team's side is src/routes/panel.ts.
 *
 *   /zgloszenia        a signed-in student's own tickets
 *   /zgloszenia/nowe   the form, for anyone: half of the people who need it
 *                      cannot sign in, which is what they are writing about
 *   /zgloszenia/:id    one thread: read, answer, close
 *
 * A student's thread opens for that student only. A guest's opens with the key
 * in its link (?klucz=, src/lib/tickets.ts). Everyone else gets the 404 of a
 * ticket that does not exist.
 *
 * Each form posts to the address it is shown at, so a refused one leaves the
 * browser on a page that also answers a GET (a reload, the language link).
 */

type Draft = { category: TicketCategory | null; name: string; email: string; subject: string; body: string };
type DraftField = keyof Draft;

/** In the order they stand on the form, with the sentence for each. */
const FIELD_ERRORS: Record<DraftField, string> = {
  category: 'ticket.error.category',
  name: 'ticket.error.name',
  email: 'ticket.error.email',
  subject: 'ticket.error.subject',
  body: 'ticket.error.body',
};

const fits = (value: string, max: number): boolean => value.length > 0 && value.length <= max;

/** The fields that are missing or too long. A student is not asked who they are. */
const mistakes = (draft: Draft, guest: boolean): DraftField[] => {
  const wrong: Record<DraftField, boolean> = {
    category: draft.category === null,
    name: guest && !fits(draft.name, TICKET_MAX.name),
    email: guest && parseEmail(draft.email) === null,
    subject: !fits(draft.subject, TICKET_MAX.subject),
    body: !fits(draft.body, TICKET_MAX.body),
  };
  return (Object.keys(FIELD_ERRORS) as DraftField[]).filter((field) => wrong[field]);
};

const draftFrom = (body: unknown): Draft => {
  const raw = (body ?? {}) as Record<string, unknown>;
  return {
    category: isTicketCategory(raw.category) ? raw.category : null,
    name: cleanLine(raw.name),
    email: cleanLine(raw.email),
    subject: cleanLine(raw.subject),
    body: cleanText(raw.body),
  };
};

const threadBody = z.object({ action: z.enum(['reply', 'close']), body: z.unknown() });

/** What just happened, from `?ok=`, as an i18n key. Anything else is ignored. */
const DONE: Record<string, string> = {
  nowe: 'ticket.ok.new',
  odpowiedz: 'ticket.ok.reply',
  zamkniete: 'ticket.ok.closed',
};

const doneKey = (value: unknown): string | null =>
  typeof value === 'string' && Object.hasOwn(DONE, value) ? (DONE[value] ?? null) : null;

/** The author's link with `?ok=` added, whether or not it already has a key. */
const withDone = (path: string, done: keyof typeof DONE): string =>
  `${path}${path.includes('?') ? '&' : '?'}ok=${done}`;

export const ticketsRouter = (): Router => {
  const router = Router();
  router.param('id', uuidParam);

  router.use('/zgloszenia', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const renderForm = (
    req: Request,
    res: Response,
    draft: Draft,
    failed: { error: string; fields: readonly DraftField[]; status: number } | null = null,
  ): void => {
    res.status(failed?.status ?? 200).render('ticket-new', {
      categories: TICKET_CATEGORIES,
      max: TICKET_MAX,
      draft,
      student: req.student ?? null,
      error: failed?.error ?? null,
      invalid: Object.fromEntries((failed?.fields ?? []).map((field) => [field, true])),
    });
  };

  router.get(
    '/zgloszenia',
    asyncHandler(async (req, res) => {
      if (!req.student) {
        res.redirect(303, newTicketHref());
        return;
      }
      res.render('tickets', { student: req.student, tickets: await listOwnTickets(req.student) });
    }),
  );

  router.get('/zgloszenia/nowe', (req, res) => {
    // The help wizard sends along the address that did not work. It is what
    // the ticket is about, so it goes into the message as well, and the
    // address to answer to can still be changed.
    const about = cleanLine(req.query.email);
    const email = parseEmail(about) ? about : '';
    renderForm(req, res, {
      category: isTicketCategory(req.query.kategoria) ? req.query.kategoria : null,
      name: '',
      email,
      subject: email ? req.t('ticket.prefill.subject') : '',
      body: email ? `${req.t('ticket.prefill.body', { email })}\n\n` : '',
    });
  });

  router.post(
    '/zgloszenia/nowe',
    asyncHandler(async (req, res) => {
      const draft = draftFrom(req.body);
      const student = req.student;
      const fields = mistakes(draft, !student);
      if (fields.length || draft.category === null) {
        const error = fields.map((field) => req.t(FIELD_ERRORS[field], TICKET_MAX)).join(' ');
        renderForm(req, res, draft, { error, fields, status: 400 });
        return;
      }

      try {
        const ticket = await createTicket(
          student ? { student } : { guest: { name: draft.name, email: draft.email }, ip: clientIp(req) },
          { category: draft.category, subject: draft.subject, body: draft.body, lang: req.lang },
        );
        req.log.info({ ticket: ticket.number, category: ticket.category, guest: !student }, 'ticket created');
        res.redirect(303, withDone(ticketPath(ticket), 'nowe'));
      } catch (err) {
        // Mostly the rate limit. Whatever it was, the typing survives it.
        const status = formErrorStatus(req, err);
        renderForm(req, res, draft, { error: errorText(req.t, err), fields: [], status });
      }
    }),
  );

  /** The ticket, if whoever asks is its author. Otherwise it does not exist. */
  const ownTicket = async (req: Request): Promise<TicketThread> => {
    const ticket = await findTicket(String(req.params.id));
    const mine =
      ticket !== null &&
      (ticket.studentId === null
        ? keyOpensTicket(req.query.klucz, ticket.id)
        : ticket.studentId === req.student?.id);
    if (!mine) throw notFound('No ticket with that id.');
    return ticket;
  };

  const renderThread = (
    req: Request,
    res: Response,
    ticket: TicketThread,
    failed: { error: string; body: string; status: number } | null = null,
  ): void => {
    const path = ticketPath(ticket);
    res.status(failed?.status ?? 200).render('ticket', {
      ticket,
      student: req.student ?? null,
      action: path,
      guestLink: ticket.studentId ? null : `${String(res.locals.origin)}${path}`,
      maxBody: TICKET_MAX.body,
      done: failed ? null : doneKey(req.query.ok),
      email: authorEmail(ticket),
      error: failed?.error ?? null,
      body: failed?.body ?? '',
    });
  };

  // The mail with an answer links here, and a session can end while a reply is
  // being typed. Signed out, a student needs the sign-in page and not a 404; a
  // guest's link has its key.
  router.all('/zgloszenia/:id', (req, res, next) => {
    if (req.student || req.query.klucz !== undefined) {
      next();
      return;
    }
    res.redirect(303, `/login?returnTo=${encodeURIComponent(req.path)}`);
  });

  router.get(
    '/zgloszenia/:id',
    asyncHandler(async (req, res) => {
      renderThread(req, res, await ownTicket(req));
    }),
  );

  router.post(
    '/zgloszenia/:id',
    asyncHandler(async (req, res) => {
      const ticket = await ownTicket(req);
      const { action, body: raw } = threadBody.parse(req.body);
      const path = ticketPath(ticket);

      if (action === 'close') {
        await closeAsAuthor(ticket);
        res.redirect(303, withDone(path, 'zamkniete'));
        return;
      }

      const body = cleanText(raw);
      if (!fits(body, TICKET_MAX.body)) {
        renderThread(req, res, ticket, { error: req.t('ticket.error.body', TICKET_MAX), body, status: 400 });
        return;
      }
      try {
        await replyAsAuthor(ticket, body);
      } catch (err) {
        const status = formErrorStatus(req, err);
        renderThread(req, res, ticket, { error: errorText(req.t, err), body, status });
        return;
      }
      res.redirect(303, withDone(path, 'odpowiedz'));
    }),
  );

  return router;
};
