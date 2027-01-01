import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Ticket } from '@prisma/client';
import { prisma } from '../src/db.js';
import { translate } from '../src/lib/i18n.js';
import { setMailer } from '../src/lib/mailer.js';
import { STAFF_NOTICE_RULES, TICKET_RULES } from '../src/lib/ratelimit.js';
import { TICKET_MAX, cleanLine, cleanText, keyOpensTicket, ticketPath } from '../src/lib/tickets.js';
import { replyAsTeam } from '../src/services/tickets.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, createClient, createStudent } from './helpers/fixtures.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

/*
 * Tickets (src/routes/tickets.ts), the panel where they are answered
 * (src/routes/panel.ts) and how somebody becomes a teacher.
 */

let server: TestServer;
let outbox: Outbox;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  outbox = captureMail();
});

afterEach(() => restoreMail());

const html = { headers: { accept: 'text/html' } };

const signIn = async (username: string): Promise<CookieJar> => {
  const jar = new CookieJar();
  const response = await jar.fetch(`${server.url}/login`, form({ identifier: username, password: TEST_PASSWORD }));
  expect(response.headers.get('location')).toBe('/account');
  return jar;
};

/** One of each: a student, another student, a teacher and an admin. */
const people = async (): Promise<Record<'jan' | 'ola' | 'ewa' | 'adam', CookieJar>> => {
  await createStudent();
  await createStudent({ email: 'nowak.ola@school.pl', username: 'olan', displayName: 'Ola Nowak' });
  await createStudent({ email: 'zielinska.ewa@school.pl', username: 'ewaz', displayName: 'Ewa Zielińska', role: 'TEACHER' });
  await createStudent({ email: 'admin@school.pl', username: 'adam', displayName: 'Adam Adminowski', role: 'ADMIN' });
  return { jan: await signIn('jank'), ola: await signIn('olan'), ewa: await signIn('ewaz'), adam: await signIn('adam') };
};

const WORDS = { kategoria: '', category: 'apka', subject: 'Apka nie działa', body: 'Po zalogowaniu widzę białą stronę.' };
const GUEST = { ...WORDS, name: 'Kasia', email: 'kasia@example.com' };

const send = (jar: CookieJar, values: Record<string, string> = WORDS): Promise<Response> =>
  jar.fetch(`${server.url}/zgloszenia/nowe`, form(values));

const onlyTicket = async (): Promise<Ticket> => {
  const tickets = await prisma.ticket.findMany();
  expect(tickets).toHaveLength(1);
  return tickets[0]!;
};

const page = async (jar: CookieJar, path: string): Promise<{ status: number; text: string }> => {
  const response = await jar.fetch(`${server.url}${path}`, html);
  return { status: response.status, text: await response.text() };
};

describe('a ticket from a signed-in student', () => {
  it('is saved, listed and readable, and the admins hear about it', async () => {
    const { jan } = await people();
    const sent = await send(jan);
    const ticket = await onlyTicket();
    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(`/zgloszenia/${ticket.id}?ok=nowe`);
    expect(ticket).toMatchObject({ status: 'OPEN', category: 'apka', guestEmail: null, lang: 'pl' });

    expect((await page(jan, '/zgloszenia')).text).toContain('Apka nie działa');
    const thread = await page(jan, `/zgloszenia/${ticket.id}?ok=nowe`);
    expect(thread.status).toBe(200);
    expect(thread.text).toContain('Po zalogowaniu widzę białą stronę.');
    // The link to keep is for people with no account to find the ticket on.
    expect(thread.text).not.toContain(translate('pl', 'ticket.keep.title'));

    // One mail, to the admin and not to the teacher, with nothing private in it.
    expect(outbox.map((mail) => mail.to)).toEqual(['admin@school.pl']);
    expect(outbox[0]!.text).toContain('/panel');
    expect(outbox[0]!.text + outbox[0]!.html).not.toMatch(/Kowalski|białą|Apka nie/);
  });

  it('does not exist for anyone else who is not staff', async () => {
    const { jan, ola } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    expect((await page(ola, `/zgloszenia/${id}`)).status).toBe(404);
    expect((await page(ola, '/zgloszenia')).text).not.toContain('Apka nie działa');
    expect((await ola.fetch(`${server.url}/zgloszenia/${id}`, form({ action: 'close' }))).status).toBe(404);

    // The mail with an answer links here, so signed out means "sign in first".
    const out = await new CookieJar().fetch(`${server.url}/zgloszenia/${id}`, html);
    expect(out.headers.get('location')).toBe(`/login?returnTo=${encodeURIComponent(`/zgloszenia/${id}`)}`);
    const late = await new CookieJar().fetch(`${server.url}/zgloszenia/${id}`, form({ action: 'reply', body: 'Halo' }));
    expect(late.headers.get('location')).toBe(`/login?returnTo=${encodeURIComponent(`/zgloszenia/${id}`)}`);
    expect((await onlyTicket()).status).toBe('OPEN');
  });

  it('does not wait for a mail service that hangs', async () => {
    const { jan } = await people();
    setMailer({ name: 'console', send: () => new Promise(() => undefined) });
    expect((await send(jan)).status).toBe(303);
  }, 10_000);

  it('goes with the account', async () => {
    const { jan } = await people();
    await send(jan);
    await prisma.student.delete({ where: { username: 'jank' } });
    expect(await prisma.ticket.count()).toBe(0);
    expect(await prisma.ticketMessage.count()).toBe(0);
  });
});

describe('a ticket from someone without an account', () => {
  it('opens with the key in its link and with no other', async () => {
    const jar = new CookieJar();
    const sent = await send(jar, GUEST);
    const ticket = await onlyTicket();
    const link = new URL(sent.headers.get('location')!, server.url);
    expect(link.pathname).toBe(`/zgloszenia/${ticket.id}`);

    const thread = await page(new CookieJar(), link.pathname + link.search);
    expect(thread.status).toBe(200);
    expect(thread.text).toContain(translate('pl', 'ticket.keep.title'));
    expect(thread.text).toContain('kasia@example.com');

    await send(new CookieJar(), { ...GUEST, email: 'inna@example.com', subject: 'Inna sprawa' });
    const other = (await prisma.ticket.findFirst({ where: { guestEmail: 'inna@example.com' } }))!;
    const otherKey = new URL(ticketPath(other), server.url).search;
    for (const query of [otherKey, '?klucz=', '?klucz=x', `${link.search.slice(0, link.search.indexOf('&') - 1)}`]) {
      expect((await page(new CookieJar(), link.pathname + query)).status, query).toBe(404);
    }
    // Being signed in does not help either, unless it is to the panel.
    await createStudent();
    expect((await page(await signIn('jank'), link.pathname)).status).toBe(404);
  });

  it('lets the key run out after a year', () => {
    const ticket = { id: 'a1b2c3d4-0000-4000-8000-000000000000', studentId: null };
    const key = new URL(ticketPath(ticket, 0), server.url).searchParams.get('klucz');
    const day = 24 * 60 * 60 * 1000;
    expect(keyOpensTicket(key, ticket.id, 364 * day)).toBe(true);
    expect(keyOpensTicket(key, ticket.id, 366 * day)).toBe(false);
  });

  it('keeps what was typed when something is missing, and marks it', async () => {
    const refused = await send(new CookieJar(), { ...GUEST, category: '', email: 'kasia@', subject: '' });
    expect(refused.status).toBe(400);
    const text = await refused.text();
    expect(text).toContain(GUEST.body);
    expect(text).toContain(translate('pl', 'ticket.error.category'));
    expect(text).toContain(translate('pl', 'ticket.error.email'));
    expect(text).toMatch(/<input id="email"[^>]*aria-invalid="true"/);
    expect(text).not.toMatch(/<input id="name"[^>]*aria-invalid/);
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('prints what people type, never runs it', async () => {
    const nasty = '"><img src=x onerror=alert(1)></textarea><script>alert(1)</script>';
    const sent = await send(new CookieJar(), { ...GUEST, name: nasty.slice(0, 60), subject: nasty, body: nasty });
    const { adam } = await people();
    const { id } = await onlyTicket();
    const author = await page(new CookieJar(), sent.headers.get('location')!);
    const team = await page(adam, `/panel/zgloszenia/${id}`);
    const list = await page(adam, '/panel');
    const again = await (await send(new CookieJar(), { ...GUEST, category: '', subject: nasty, body: nasty })).text();
    for (const text of [author.text, team.text, list.text, again]) {
      expect(text).toContain('&lt;img src=x');
      expect(text).not.toMatch(/<script|<img src=x/);
    }
  });
});

describe('sending more than once', () => {
  it('makes one ticket and one message out of a double click', async () => {
    await createStudent();
    const jan = await signIn('jank');
    const [first, second] = await Promise.all([send(jan), send(jan)]);
    expect(first!.headers.get('location')).toBe(second!.headers.get('location'));
    const { id } = await onlyTicket();

    const reply = (): Promise<Response> =>
      jan.fetch(`${server.url}/zgloszenia/${id}`, form({ action: 'reply', body: 'Dalej to samo.' }));
    await Promise.all([reply(), reply()]);
    expect(await prisma.ticketMessage.count()).toBe(2);
  });

  it('stops a flood, and the typing survives it', async () => {
    const jar = new CookieJar();
    const limit = TICKET_RULES[0]!.limit;
    for (let i = 0; i < limit; i += 1) expect((await send(jar, { ...GUEST, subject: `Sprawa ${i}` })).status).toBe(303);
    const refused = await send(jar, { ...GUEST, subject: 'O jedną za dużo' });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toContain('O jedną za dużo');
    expect(await prisma.ticket.count()).toBe(limit);
  });

  it('never lets tickets eat the mail quota of the sign-up codes', async () => {
    await createStudent({ role: 'ADMIN' });
    for (let i = 0; i < STAFF_NOTICE_RULES[0]!.limit + 3; i += 1) {
      await send(new CookieJar(), { ...GUEST, email: `osoba${i}@example.com` });
    }
    expect(outbox).toHaveLength(STAFF_NOTICE_RULES[0]!.limit);
  });
});

describe('answering in the panel', () => {
  const answer = (jar: CookieJar, id: string, values: Record<string, string>): Promise<Response> =>
    jar.fetch(`${server.url}/panel/zgloszenia/${id}`, form(values));

  it('is for teachers and admins only', async () => {
    const { jan, ewa, adam } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    for (const path of ['/panel', '/panel/apki', `/panel/zgloszenia/${id}`, '/panel/nauczyciele']) {
      expect((await page(jan, path)).status, path).toBe(403);
      const out = await new CookieJar().fetch(`${server.url}${path}`, html);
      expect(out.headers.get('location'), path).toMatch(/^\/login/);
    }
    expect((await answer(jan, id, { action: 'reply', body: 'Sam sobie odpowiem' })).status).toBe(403);
    expect((await page(ewa, '/panel')).text).toContain('Jan Kowalski, 3b');
    expect((await page(adam, '/panel')).status).toBe(200);
  });

  it('mails the answer, and the thread goes back and forth', async () => {
    const { jan, ewa } = await people();
    await send(jan);
    const { id, number } = await onlyTicket();
    outbox.length = 0;

    const sent = await answer(ewa, id, { action: 'reply', body: 'Wyczyść ciasteczka.' });
    expect(sent.headers.get('location')).toBe(`/panel/zgloszenia/${id}?ok=wyslane`);
    expect((await onlyTicket()).status).toBe('ANSWERED');
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: 'jan.kowalski@school.pl' });
    expect(outbox[0]!.subject).toContain(String(number));
    expect(outbox[0]!.text).toContain('Wyczyść ciasteczka.');
    expect(outbox[0]!.text).toContain(`${server.url}/zgloszenia/${id}`);

    // The author hears from the team, the team sees which of them it was.
    const author = await page(jan, `/zgloszenia/${id}`);
    expect(author.text).toContain(translate('pl', 'ticket.from.team'));
    expect(author.text + outbox[0]!.text + outbox[0]!.html).not.toContain('Zielińska');
    expect((await page(ewa, `/panel/zgloszenia/${id}`)).text).toContain('Ewa Zielińska');

    await answer(ewa, id, { action: 'close' });
    expect((await onlyTicket()).status).toBe('CLOSED');
    await jan.fetch(`${server.url}/zgloszenia/${id}`, form({ action: 'reply', body: 'Dalej nie działa.' }));
    expect((await onlyTicket()).status).toBe('OPEN');
    await answer(ewa, id, { action: 'reply-close', body: 'Naprawione.' });
    expect((await onlyTicket()).status).toBe('CLOSED');
    await answer(ewa, id, { action: 'reopen' });
    expect((await onlyTicket()).status).toBe('OPEN');
  });

  it('sends a guest their key with the answer', async () => {
    await send(new CookieJar(), GUEST);
    const { ewa } = await people();
    const { id } = await onlyTicket();
    await answer(ewa, id, { action: 'reply', body: 'Już działa.' });
    const mail = outbox.at(-1)!;
    expect(mail.to).toBe('kasia@example.com');
    const link = new URL(/https?:\/\/\S+klucz=\S+/.exec(mail.text)![0]);
    expect((await page(new CookieJar(), link.pathname + link.search)).text).toContain('Już działa.');
    // Nobody checked that address, and whoever answers is told so.
    expect((await page(ewa, `/panel/zgloszenia/${id}`)).text).toContain(translate('pl', 'panel.unverified'));
  });

  it('saves an answer whose mail failed, and says so', async () => {
    const { jan, ewa } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    setMailer({
      name: 'console',
      async send() {
        throw new Error('mail is down');
      },
    });
    const sent = await answer(ewa, id, { action: 'reply', body: 'Wyczyść ciasteczka.' });
    expect(sent.headers.get('location')).toBe(`/panel/zgloszenia/${id}?ok=bez-maila`);
    expect((await page(jan, `/zgloszenia/${id}`)).text).toContain('Wyczyść ciasteczka.');

    // The same answer again retries the mail, once, and adds no message.
    outbox = captureMail();
    for (let i = 0; i < 2; i += 1) {
      const again = await answer(ewa, id, { action: 'reply', body: 'Wyczyść ciasteczka.' });
      expect(again.headers.get('location')).toBe(`/panel/zgloszenia/${id}?ok=wyslane`);
    }
    expect(outbox.map((mail) => mail.to)).toEqual(['jan.kowalski@school.pl']);
    expect(await prisma.ticketMessage.count()).toBe(2);
  });

  it('refuses an empty answer and one that is too long', async () => {
    const { jan, ewa } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    for (const body of ['', ' \n ', 'x'.repeat(TICKET_MAX.body + 1)]) {
      expect((await answer(ewa, id, { action: 'reply', body })).status).toBe(400);
    }
    expect(await prisma.ticketMessage.count()).toBe(1);
  });

  it('lets an admin delete a ticket, and not a teacher', async () => {
    const { jan, ewa, adam } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    expect((await page(ewa, `/panel/zgloszenia/${id}`)).text).not.toContain('value="delete"');
    expect((await answer(ewa, id, { action: 'delete' })).status).toBe(403);
    expect(await prisma.ticket.count()).toBe(1);
    expect((await answer(adam, id, { action: 'delete' })).headers.get('location')).toBe('/panel?ok=usuniete');
    expect(await prisma.ticket.count()).toBe(0);
    expect((await page(adam, `/panel/zgloszenia/${id}`)).status).toBe(404);
  });

  it('is refused by the service too, should a route forget to ask', async () => {
    const student = await createStudent();
    await expect(replyAsTeam(student, 'whatever', 'x', { close: false })).rejects.toMatchObject({ status: 403 });
  });

  it('shows every app with its author, and nothing secret', async () => {
    const { ewa } = await people();
    const { client } = await createClient({ name: 'Plan lekcji' });
    const jan = await prisma.student.findUniqueOrThrow({ where: { username: 'jank' } });
    await prisma.oAuthClient.update({ where: { id: client.id }, data: { ownerStudentId: jan.id } });
    const { text } = await page(ewa, '/panel/apki');
    expect(text).toContain('Plan lekcji');
    expect(text).toContain('Jan Kowalski');
    expect(text).not.toContain(client.clientSecretHash);
    expect(text).not.toMatch(/<form/);
  });

  it('answers a made-up address with a 404 or an empty page, never a 500', async () => {
    const { adam, jan } = await people();
    for (const id of ['%00', 'abc', '..%2f', 'a1b2c3d4-0000-4000-8000-000000000000']) {
      expect((await page(adam, `/panel/zgloszenia/${id}`)).status, id).toBe(404);
      expect((await page(jan, `/zgloszenia/${id}`)).status, id).toBe(404);
      expect((await page(new CookieJar(), `/zgloszenia/${id}?klucz=x`)).status, id).toBe(404);
    }
    for (const query of ['?strona=999999999999', '?strona=-1', '?strona=x', '?stan=constructor', '?stan=x&ok=toString']) {
      expect((await page(adam, `/panel${query}`)).status, query).toBe(200);
    }
  });
});

describe('"Jestem nauczycielem"', () => {
  const ask = (jar: CookieJar, note = 'Fizyka'): Promise<Response> =>
    jar.fetch(`${server.url}/account/nauczyciel`, form({ note }));
  const roleOf = async (username: string): Promise<string> =>
    (await prisma.student.findUniqueOrThrow({ where: { username } })).role;

  it('only asks; an admin says yes, and the role works from the next click', async () => {
    const { jan, ewa, adam } = await people();
    await ask(jan);
    expect(await roleOf('jank')).toBe('STUDENT');
    expect((await page(jan, '/panel')).status).toBe(403);
    expect((await page(jan, '/account')).text).toContain(translate('pl', 'account.teacherPending'));
    expect(outbox.map((mail) => mail.to)).toEqual(['admin@school.pl']);

    const request = await prisma.teacherRequest.findFirstOrThrow();
    const decide = (jar: CookieJar, action: string): Promise<Response> =>
      jar.fetch(`${server.url}/panel/nauczyciele/prosby/${request.id}`, form({ action }));
    // Neither the one who asked nor a teacher may decide.
    expect((await decide(jan, 'approve')).status).toBe(403);
    expect((await decide(ewa, 'approve')).status).toBe(403);
    expect(await roleOf('jank')).toBe('STUDENT');

    expect((await page(adam, '/panel/nauczyciele')).text).toContain('Fizyka');
    await decide(adam, 'approve');
    expect(await roleOf('jank')).toBe('TEACHER');
    expect((await page(jan, '/panel')).status).toBe(200);
    expect(outbox.at(-1)!.to).toBe('jan.kowalski@school.pl');

    // A stale page cannot turn a yes into a no.
    expect((await decide(adam, 'reject')).headers.get('location')).toBe('/panel/nauczyciele?ok=juz');
    expect(await roleOf('jank')).toBe('TEACHER');
  });

  it('can be refused, asked again, and taken away', async () => {
    const { jan, adam } = await people();
    await ask(jan);
    const { id, studentId } = await prisma.teacherRequest.findFirstOrThrow();
    const url = `${server.url}/panel/nauczyciele/prosby/${id}`;
    await adam.fetch(url, form({ action: 'reject' }));
    expect(await roleOf('jank')).toBe('STUDENT');
    expect((await page(jan, '/account/nauczyciel')).text).toContain(translate('pl', 'teacher.rejected'));

    await ask(jan, 'Uczę fizyki w 2b');
    await adam.fetch(url, form({ action: 'approve' }));
    expect(await roleOf('jank')).toBe('TEACHER');

    await adam.fetch(`${server.url}/panel/nauczyciele/${studentId}/odbierz`, form({}));
    expect(await roleOf('jank')).toBe('STUDENT');
    expect((await page(jan, '/panel')).status).toBe(403);
  });

  it('never touches an admin', async () => {
    const { adam, ewa } = await people();
    const admin = await prisma.student.findUniqueOrThrow({ where: { username: 'adam' } });
    const url = `${server.url}/panel/nauczyciele/${admin.id}/odbierz`;
    expect((await ewa.fetch(url, form({}))).status).toBe(403);
    expect((await adam.fetch(url, form({}))).status).toBe(404);
    expect(await roleOf('adam')).toBe('ADMIN');
    await ask(adam);
    expect(await prisma.teacherRequest.count()).toBe(0);
  });

  it('can be ticked while registering, and still gives nothing by itself', async () => {
    const register = async (email: string, username: string, extra: Record<string, string>): Promise<CookieJar> => {
      const jar = new CookieJar();
      await jar.fetch(`${server.url}/register/email`, form({ email }));
      await jar.fetch(`${server.url}/register/verify`, form({ email, code: codeFrom(outbox.at(-1)!) }));
      expect((await page(jar, '/register/profile')).text).toMatch(/<input id="teacher"[^>]*type="checkbox"/);
      const done = await jar.fetch(
        `${server.url}/register/complete`,
        form({ username, displayName: 'Ktoś', class: '', password: TEST_PASSWORD, ...extra }),
      );
      expect(done.status).toBe(303);
      return jar;
    };
    await register('uczen.jan@school.pl', 'uczen', {});
    expect(await prisma.teacherRequest.count()).toBe(0);
    await register('nauczyciel.ewa@school.pl', 'ewa1', { teacher: '1', role: 'ADMIN' });
    expect(await roleOf('ewa1')).toBe('STUDENT');
    expect(await prisma.teacherRequest.findFirstOrThrow()).toMatchObject({ status: 'PENDING' });
  });
});

describe('typed text', () => {
  it('keeps line breaks, folded to one character, and drops control characters', () => {
    expect(cleanText(' a\r\nb\rc\u0000\u0007\td ')).toBe('a\nb\nc\td');
    expect(cleanLine('a\r\nBcc: x@example.com')).toBe('a Bcc: x@example.com');
    expect(cleanText(undefined)).toBe('');
    expect(cleanText(['a'])).toBe('');
  });
});

describe('the ticket pages', () => {
  it('render in both languages with one h1, no script and no em dash', async () => {
    const { jan, adam } = await people();
    await send(jan);
    const { id } = await onlyTicket();
    await jan.fetch(`${server.url}/account/nauczyciel`, form({ note: '' }));
    const pages: [CookieJar, string][] = [
      [new CookieJar(), '/zgloszenia/nowe'],
      [jan, '/zgloszenia'],
      [jan, '/zgloszenia/nowe'],
      [jan, `/zgloszenia/${id}`],
      [jan, '/account'],
      [jan, '/account/nauczyciel'],
      [adam, '/account'],
      [adam, '/panel'],
      [adam, '/panel?stan=zamkniete'],
      [adam, `/panel/zgloszenia/${id}`],
      [adam, '/panel/apki'],
      [adam, '/panel/nauczyciele'],
    ];
    for (const [jar, path] of pages) {
      for (const lang of ['en', 'pl']) {
        const { status, text } = await page(jar, `${path}${path.includes('?') ? '&' : '?'}lang=${lang}`);
        expect(status, `${path} ${lang}`).toBe(200);
        expect(text, `${path} ${lang}`).toContain(`<html lang="${lang}">`);
        expect(text.match(/<h1\b/g), `${path} ${lang}`).toHaveLength(1);
        expect(text, `${path} ${lang}`).not.toMatch(/<script\b|\u2014/i);
        // A key with no translation is printed as the key.
        expect(text, `${path} ${lang}`).not.toMatch(/>\s*(ticket|panel|teacher|role|account)\.[a-zA-Z.]+\s*</);
      }
    }
  });
});
