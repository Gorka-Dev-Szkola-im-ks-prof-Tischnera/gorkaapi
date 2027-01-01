import type { Prisma, Student, Ticket, TicketStatus } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import type { Lang } from '../lib/i18n.js';
import { isLang, DEFAULT_LANG } from '../lib/i18n.js';
import { mailer, ticketReplyEmail } from '../lib/mailer.js';
import {
  TICKET_IP_RULES,
  TICKET_REPLY_RULES,
  TICKET_RULES,
  consumeRateLimits,
  rateLimitMessage,
  type Rule,
} from '../lib/ratelimit.js';
import { assertAdmin, assertStaff } from '../lib/roles.js';
import { ticketPath, type TicketCategory } from '../lib/tickets.js';
import { logger } from '../logger.js';
import { notifyAdmins } from './notify.js';

/*
 * Tickets: messages to the GorkaAPI team, each one a thread.
 *
 *   author   createTicket, listOwnTickets, replyAsAuthor, closeAsAuthor
 *   team     listTickets, ticketCounts, replyAsTeam, setTicketStatus,
 *            deleteTicket (ADMIN)
 *
 * The status says whose turn it is: OPEN is ours, ANSWERED is the author's.
 * Every message moves it, so nobody has to keep it up to date, and an author
 * who writes in a closed ticket opens it again.
 *
 * Who may read one thread is decided in the routes: the author by sign-in or
 * by the key in a guest's link, the team by role.
 */

/** How long the same text from the same person counts as one click too many. */
const REPEAT_MS = 2 * 60 * 1000;

const limited = (rule: Rule, retryAfterSeconds: number): HttpError =>
  new HttpError(429, 'too_many_requests', rateLimitMessage(rule), { retryAfterSeconds }, { name: 'ticket' });

const charge = async (...groups: Parameters<typeof consumeRateLimits>[1][number][]): Promise<void> => {
  const limit = await consumeRateLimits('ticket', groups);
  if (!limit.allowed) throw limited(limit.rule, limit.retryAfterSeconds);
};

/**
 * One at a time for everyone holding the same key, until the transaction ends.
 * There is no script to disable a button after the first click, and a double
 * click on slow school Wi-Fi sends the form twice within milliseconds: without
 * the lock both requests would find nothing to repeat and both would write.
 */
const lock = (tx: Prisma.TransactionClient, key: string): Promise<number> =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

export type TicketAuthor =
  | { student: Student }
  /** Nobody checked this address. It is only where the answer goes. */
  | { guest: { name: string; email: string }; ip: string };

export type NewTicket = { category: TicketCategory; subject: string; body: string; lang: Lang };

export const createTicket = async (author: TicketAuthor, input: NewTicket): Promise<Ticket> => {
  const who =
    'student' in author
      ? { studentId: author.student.id, guestName: null, guestEmail: null }
      : { studentId: null, guestName: author.guest.name, guestEmail: author.guest.email };
  const key = who.studentId ?? `guest:${who.guestEmail?.toLowerCase()}`;

  await charge(
    { keys: [key], rules: TICKET_RULES, suffix: 'new' },
    ...('ip' in author ? [{ keys: [author.ip], rules: TICKET_IP_RULES, suffix: 'new:ip' }] : []),
  );

  const { ticket, repeated } = await prisma.$transaction(async (tx) => {
    await lock(tx, `ticket:new:${key}`);
    const earlier = await tx.ticket.findFirst({
      where: {
        ...who,
        subject: input.subject,
        createdAt: { gt: new Date(Date.now() - REPEAT_MS) },
        messages: { some: { fromTeam: false, body: input.body } },
      },
    });
    if (earlier) return { ticket: earlier, repeated: true };

    const created = await tx.ticket.create({
      data: {
        ...who,
        category: input.category,
        subject: input.subject,
        lang: input.lang,
        messages: { create: { authorId: who.studentId, fromTeam: false, body: input.body } },
      },
    });
    return { ticket: created, repeated: false };
  });

  if (!repeated) await notifyAdmins('tickets');
  return ticket;
};

export const listOwnTickets = (student: Student): Promise<Ticket[]> =>
  prisma.ticket.findMany({
    where: { studentId: student.id },
    orderBy: { lastMessageAt: 'desc' },
    take: 100,
  });

const threadInclude = {
  student: { select: { displayName: true, username: true, email: true, class: true, role: true } },
  messages: {
    orderBy: { createdAt: 'asc' },
    include: { author: { select: { displayName: true, role: true } } },
  },
} satisfies Prisma.TicketInclude;

export type TicketThread = Prisma.TicketGetPayload<{ include: typeof threadInclude }>;

/** The thread, whoever asks. The caller decides whether they may see it. */
export const findTicket = (id: string): Promise<TicketThread | null> =>
  prisma.ticket.findUnique({ where: { id }, include: threadInclude });

/** Adds a message, unless it repeats the last one, and moves the status. */
const addMessage = (
  ticketId: string,
  message: { authorId: string | null; fromTeam: boolean; body: string },
  status: TicketStatus,
): Promise<{ id: string; added: boolean }> =>
  prisma.$transaction(async (tx) => {
    await lock(tx, `ticket:${ticketId}`);
    const last = await tx.ticketMessage.findFirst({ where: { ticketId }, orderBy: { createdAt: 'desc' } });
    const repeated =
      last !== null &&
      last.fromTeam === message.fromTeam &&
      last.authorId === message.authorId &&
      last.body === message.body &&
      Date.now() - last.createdAt.getTime() < REPEAT_MS;
    const { id } = repeated ? last : await tx.ticketMessage.create({ data: { ticketId, ...message } });
    await tx.ticket.update({
      where: { id: ticketId },
      data: { status, ...(repeated ? {} : { lastMessageAt: new Date() }) },
    });
    return { id, added: !repeated };
  });

export const replyAsAuthor = async (ticket: Ticket, body: string): Promise<void> => {
  await charge({ keys: [ticket.id], rules: TICKET_REPLY_RULES, suffix: 'reply' });
  const { added } = await addMessage(ticket.id, { authorId: ticket.studentId, fromTeam: false, body }, 'OPEN');
  if (added) await notifyAdmins('tickets');
};

export const closeAsAuthor = async (ticket: Ticket): Promise<void> => {
  await prisma.ticket.update({ where: { id: ticket.id }, data: { status: 'CLOSED' } });
};

export const TICKETS_PER_PAGE = 30;

export type TicketRow = Prisma.TicketGetPayload<{
  include: { student: { select: { displayName: true; class: true } }; _count: { select: { messages: true } } };
}>;

/**
 * One page of the panel's list. What waits for us comes oldest first, so the
 * one who has waited longest is on top; the rest newest first.
 */
export const listTickets = async (staff: Student, status: TicketStatus, page: number): Promise<TicketRow[]> => {
  assertStaff(staff);
  return prisma.ticket.findMany({
    where: { status },
    orderBy: [{ lastMessageAt: status === 'OPEN' ? 'asc' : 'desc' }, { id: 'asc' }],
    skip: (page - 1) * TICKETS_PER_PAGE,
    take: TICKETS_PER_PAGE,
    include: {
      student: { select: { displayName: true, class: true } },
      _count: { select: { messages: true } },
    },
  });
};

export const ticketCounts = async (staff: Student): Promise<Record<TicketStatus, number>> => {
  assertStaff(staff);
  const groups = await prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } });
  const counts: Record<TicketStatus, number> = { OPEN: 0, ANSWERED: 0, CLOSED: 0 };
  for (const group of groups) counts[group.status] = group._count._all;
  return counts;
};

const existing = async (id: string): Promise<TicketThread> => {
  const ticket = await findTicket(id);
  if (!ticket) throw notFound('No ticket with that id.');
  return ticket;
};

/**
 * Answers, and mails the answer to the author. `mailed` is false when the mail
 * did not go out: the answer is saved either way, and the panel says so, since
 * a guest who lost their link would otherwise never see it. Sending the same
 * answer again then retries the mail; after one that went out it does nothing.
 */
export const replyAsTeam = async (
  staff: Student,
  id: string,
  body: string,
  options: { close: boolean },
): Promise<{ mailed: boolean }> => {
  assertStaff(staff);
  const ticket = await existing(id);
  const { id: messageId, added } = await addMessage(
    ticket.id,
    { authorId: staff.id, fromTeam: true, body },
    options.close ? 'CLOSED' : 'ANSWERED',
  );
  if (!added) {
    // Claimed in one write, so that a double click cannot mail it twice.
    const retry = await prisma.ticketMessage.updateMany({
      where: { id: messageId, mailFailed: true },
      data: { mailFailed: false },
    });
    if (retry.count === 0) return { mailed: true };
  }

  const to = ticket.student?.email ?? ticket.guestEmail;
  if (!to) return { mailed: false };
  try {
    await mailer().send({
      to,
      ...ticketReplyEmail({
        number: ticket.number,
        subject: ticket.subject,
        body,
        url: `${env().ISSUER_URL}${ticketPath(ticket)}`,
        lang: isLang(ticket.lang) ? ticket.lang : DEFAULT_LANG,
      }),
    });
    return { mailed: true };
  } catch (err) {
    logger.error({ err, ticket: ticket.number }, 'could not mail the answer to a ticket');
    await prisma.ticketMessage.updateMany({ where: { id: messageId }, data: { mailFailed: true } });
    return { mailed: false };
  }
};

export const setTicketStatus = async (staff: Student, id: string, status: 'OPEN' | 'CLOSED'): Promise<void> => {
  assertStaff(staff);
  const ticket = await existing(id);
  await prisma.ticket.update({ where: { id: ticket.id }, data: { status } });
};

/** For good, thread and all. This is how a guest's data is erased on request. */
export const deleteTicket = async (admin: Student, id: string): Promise<void> => {
  assertAdmin(admin);
  const { count } = await prisma.ticket.deleteMany({ where: { id } });
  if (count === 0) throw notFound('No ticket with that id.');
};
