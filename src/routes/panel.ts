import { Router, type Request, type Response } from 'express';
import type { TicketStatus } from '@prisma/client';
import { z } from 'zod';
import { asyncHandler, notFound, uuidParam } from '../lib/http.js';
import { isAdmin, requireAdmin, requireStaff } from '../lib/roles.js';
import { requireStudentPage } from '../lib/session.js';
import { TICKET_MAX, authorEmail, cleanText } from '../lib/tickets.js';
import { listAllApps } from '../services/apps.js';
import {
  countTeacherRequests,
  decideTeacherRequest,
  listTeacherRequests,
  listTeachers,
  revokeTeacher,
} from '../services/teachers.js';
import {
  TICKETS_PER_PAGE,
  deleteTicket,
  findTicket,
  listTickets,
  replyAsTeam,
  setTicketStatus,
  ticketCounts,
  type TicketThread,
} from '../services/tickets.js';

/*
 * /panel, for teachers and admins (src/lib/roles.ts says who may do what).
 *
 *   /panel                  tickets, by whose turn it is
 *   /panel/zgloszenia/:id   one thread: answer, close, open again, delete
 *   /panel/apki             every registered app, to look at
 *   /panel/nauczyciele      ADMIN only: who asked for the teacher role, who has it
 */

/** `?stan=` on the list, in the order of the tabs. */
const TABS: Record<string, TicketStatus> = { nowe: 'OPEN', odpowiedziane: 'ANSWERED', zamkniete: 'CLOSED' };

/** What just happened, from `?ok=`. `bad` marks what needs a second look. */
const DONE: Record<string, { key: string; bad?: true }> = {
  wyslane: { key: 'panel.ok.sent' },
  'bez-maila': { key: 'panel.ok.notMailed', bad: true },
  'bez-adresu': { key: 'panel.ok.noAddress' },
  zamkniete: { key: 'panel.ok.closed' },
  otwarte: { key: 'panel.ok.reopened' },
  usuniete: { key: 'panel.ok.deleted' },
  zatwierdzone: { key: 'panel.ok.approved' },
  odrzucone: { key: 'panel.ok.rejected' },
  juz: { key: 'panel.ok.alreadyDecided', bad: true },
  odebrane: { key: 'panel.ok.revoked' },
};

const doneOf = (value: unknown): { key: string; bad?: true } | null =>
  typeof value === 'string' && Object.hasOwn(DONE, value) ? (DONE[value] ?? null) : null;

const ticketAction = z.object({
  action: z.enum(['reply', 'reply-close', 'close', 'reopen', 'delete']),
  body: z.unknown(),
});

const requestAction = z.object({ action: z.enum(['approve', 'reject']) });

export const panelRouter = (): Router => {
  const router = Router();
  router.param('id', uuidParam);

  router.use('/panel', requireStudentPage(), requireStaff(), (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /** Every page here has the same bar, with what is waiting counted in it. */
  const render = async (
    req: Request,
    res: Response,
    view: string,
    current: 'tickets' | 'apps' | 'teachers',
    locals: Record<string, unknown>,
    status = 200,
  ): Promise<void> => {
    const admin = isAdmin(req.student);
    const [counts, requests] = await Promise.all([ticketCounts(req.student!), admin ? countTeacherRequests() : 0]);
    res.status(status).render(view, {
      current,
      admin,
      counts,
      requests,
      student: req.student,
      done: doneOf(req.query.ok),
      ...locals,
    });
  };

  router.get(
    '/panel',
    asyncHandler(async (req, res) => {
      const asked = typeof req.query.stan === 'string' && Object.hasOwn(TABS, req.query.stan) ? req.query.stan : 'nowe';
      const status = TABS[asked] ?? 'OPEN';
      // Capped, so a made-up page number cannot overflow the OFFSET.
      const page = Math.min(Math.max(1, Math.trunc(Number(req.query.strona)) || 1), 10_000);
      const tickets = await listTickets(req.student!, status, page);
      await render(req, res, 'panel-tickets', 'tickets', { tabs: TABS, tab: asked, tickets, page, perPage: TICKETS_PER_PAGE });
    }),
  );

  const load = async (req: Request): Promise<TicketThread> => {
    const ticket = await findTicket(String(req.params.id));
    if (!ticket) throw notFound('No ticket with that id.');
    return ticket;
  };

  const renderTicket = (
    req: Request,
    res: Response,
    ticket: TicketThread,
    failed: { error: string; body: string } | null = null,
  ): Promise<void> =>
    render(
      req,
      res,
      'panel-ticket',
      'tickets',
      { ticket, maxBody: TICKET_MAX.body, error: failed?.error ?? null, body: failed?.body ?? '' },
      failed ? 400 : 200,
    );

  router.get(
    '/panel/zgloszenia/:id',
    asyncHandler(async (req, res) => renderTicket(req, res, await load(req))),
  );

  router.post(
    '/panel/zgloszenia/:id',
    asyncHandler(async (req, res) => {
      const ticket = await load(req);
      const { action, body: raw } = ticketAction.parse(req.body);
      const staff = req.student!;
      const here = `/panel/zgloszenia/${ticket.id}`;
      req.log.info({ ticket: ticket.number, action, by: staff.id }, 'ticket handled');

      switch (action) {
        case 'reply':
        case 'reply-close': {
          const body = cleanText(raw);
          if (body.length === 0 || body.length > TICKET_MAX.body) {
            await renderTicket(req, res, ticket, { error: req.t('ticket.error.body', TICKET_MAX), body });
            return;
          }
          const { mailed } = await replyAsTeam(staff, ticket.id, body, { close: action === 'reply-close' });
          const done = !authorEmail(ticket) ? 'bez-adresu' : mailed ? 'wyslane' : 'bez-maila';
          res.redirect(303, `${here}?ok=${done}`);
          return;
        }
        case 'close':
          await setTicketStatus(staff, ticket.id, 'CLOSED');
          res.redirect(303, `${here}?ok=zamkniete`);
          return;
        case 'reopen':
          await setTicketStatus(staff, ticket.id, 'OPEN');
          res.redirect(303, `${here}?ok=otwarte`);
          return;
        case 'delete':
          await deleteTicket(staff, ticket.id);
          res.redirect(303, '/panel?ok=usuniete');
      }
    }),
  );

  router.get(
    '/panel/apki',
    asyncHandler(async (req, res) => {
      await render(req, res, 'panel-apps', 'apps', { apps: await listAllApps(req.student!) });
    }),
  );

  router.get(
    '/panel/nauczyciele',
    requireAdmin(),
    asyncHandler(async (req, res) => {
      const [pending, teachers] = await Promise.all([listTeacherRequests(req.student!), listTeachers(req.student!)]);
      await render(req, res, 'panel-teachers', 'teachers', { pending, teachers });
    }),
  );

  router.post(
    '/panel/nauczyciele/prosby/:id',
    requireAdmin(),
    asyncHandler(async (req, res) => {
      const { action } = requestAction.parse(req.body);
      const decided = await decideTeacherRequest(req.student!, String(req.params.id), action === 'approve');
      if (!decided) {
        res.redirect(303, '/panel/nauczyciele?ok=juz');
        return;
      }
      req.log.info({ request: req.params.id, action, by: req.student!.id }, 'teacher request decided');
      res.redirect(303, `/panel/nauczyciele?ok=${action === 'approve' ? 'zatwierdzone' : 'odrzucone'}`);
    }),
  );

  router.post(
    '/panel/nauczyciele/:id/odbierz',
    requireAdmin(),
    asyncHandler(async (req, res) => {
      await revokeTeacher(req.student!, String(req.params.id));
      req.log.info({ teacher: req.params.id, by: req.student!.id }, 'teacher role taken away');
      res.redirect(303, '/panel/nauczyciele?ok=odebrane');
    }),
  );

  return router;
};
