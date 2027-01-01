import { signToken, verifyToken, type SignedPayload } from './tokens.js';

/*
 * Tickets, minus the HTTP and the database: what a ticket may be about, how
 * typed text is cleaned, and the link that lets someone without an account
 * back into their own ticket. The rest is in src/services/tickets.ts and
 * src/routes/tickets.ts.
 */

/** What a ticket is about. The label is the i18n key `ticket.category.<slug>`. */
export const TICKET_CATEGORIES = ['konto', 'logowanie', 'apka', 'blad', 'inne'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const isTicketCategory = (value: unknown): value is TicketCategory =>
  typeof value === 'string' && (TICKET_CATEGORIES as readonly string[]).includes(value);

/**
 * In characters. The body stays well under the 32 kB a form post may have
 * (src/app.ts), since a Polish letter takes six bytes once it is URL encoded.
 */
export const TICKET_MAX = { name: 60, subject: 120, body: 4000 } as const;

/**
 * Typed text as we store it. Browsers count a line break as one character
 * against maxlength but send two, so line breaks are folded before anything is
 * measured. Control characters go: Postgres refuses a NUL outright.
 */
export const cleanText = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(/[^\P{Cc}\n\t]/gu, '')
        .trim()
    : '';

/** The same for a one-line field. It ends up in mail subjects, so no breaks. */
export const cleanLine = (value: unknown): string => cleanText(value).replace(/\s+/g, ' ');

/** The new ticket form, with what the page linking to it already knows. */
export const newTicketHref = (category?: TicketCategory): string =>
  category ? `/zgloszenia/nowe?kategoria=${category}` : '/zgloszenia/nowe';

const KEY_TTL_MS = 365 * 24 * 60 * 60 * 1000;

/** `purpose` stops any other signed value (a session, say) opening a ticket. */
type TicketKey = SignedPayload & { ticket: string; purpose: 'ticket' };

const ticketKey = (ticketId: string, now: number): string =>
  signToken({ ticket: ticketId, purpose: 'ticket', exp: now + KEY_TTL_MS });

/** Whether the `?klucz=` of a guest's link opens this ticket. */
export const keyOpensTicket = (key: unknown, ticketId: string, now: number = Date.now()): boolean => {
  if (typeof key !== 'string') return false;
  const payload = verifyToken<TicketKey>(key, undefined, now);
  return payload?.purpose === 'ticket' && payload.ticket === ticketId;
};

/**
 * Where the answer is mailed. Null for an account made through Librus, which
 * has no address: its owner reads the answer on /zgloszenia.
 */
export const authorEmail = (ticket: {
  guestEmail: string | null;
  student: { email: string | null } | null;
}): string | null => (ticket.student ? ticket.student.email : ticket.guestEmail);

/**
 * The author's way in. A student's ticket needs their sign-in and nothing
 * else. A guest has no account to sign in to, so their link carries a key.
 */
export const ticketPath = (
  ticket: { id: string; studentId: string | null },
  now: number = Date.now(),
): string =>
  ticket.studentId ? `/zgloszenia/${ticket.id}` : `/zgloszenia/${ticket.id}?klucz=${ticketKey(ticket.id, now)}`;
