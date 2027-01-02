import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../src/config.js';
import { prisma } from '../src/db.js';
import { loadEnv } from '../src/env.js';
import { LibrusError, readLibrusPerson, setLibrusFetch } from '../src/lib/librus.js';
import { isLibrusRenewalDue } from '../src/lib/school-proof.js';
import { classValidUntil } from '../src/services/librus.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { fakeLibrus, pupil } from './helpers/librus.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, nextHop, startTestServer, type TestServer } from './helpers/server.js';

// Before the server boots: the whole feature hangs on these two.
process.env.LIBRUS_SCHOOL_NAME = 'Zespół Szkół w Rabce Zdroju';
process.env.LIBRUS_KEY_SECRET = 'librus-key-librus-key-librus-key-0123';
resetEnvCache();

const LOGIN = '1234567u';
const LIBRUS_PASSWORD = 'haslo-do-librusa';
const REDIRECT_URI = 'http://localhost:3001/callback';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => setLibrusFetch(null));

const submit = (
  jar: CookieJar,
  { query = {}, ...typed }: { query?: Record<string, string>; librusLogin?: string; librusPassword?: string } = {},
): Promise<Response> =>
  jar.fetch(
    `${server.url}/librus?${new URLSearchParams(query)}`,
    form({ librusLogin: LOGIN, librusPassword: LIBRUS_PASSWORD, ...typed }),
  );

const complete = (jar: CookieJar, extra: Record<string, string> = {}): Promise<Response> =>
  jar.fetch(
    `${server.url}/register/complete`,
    form({ username: 'janp', displayName: 'Jan Przykładowy', password: TEST_PASSWORD, ...extra }),
  );

/** A student who made their account through Librus, and the browser they did it in. */
const registered = async (): Promise<CookieJar> => {
  const jar = new CookieJar();
  await submit(jar);
  expect((await complete(jar)).status).toBe(303);
  return jar;
};

/** Moves every confirmation into the past, as 1 September does. */
const newSchoolYear = (): Promise<unknown> =>
  prisma.student.updateMany({ data: { classVerifiedUntil: new Date(Date.now() - 1000) } });

describe('the conversation with Librus', () => {
  it('reads who it is, the class and the school, then signs out', async () => {
    const fake = fakeLibrus(pupil({ year: 2027 }));
    expect(await readLibrusPerson('1234567U', LIBRUS_PASSWORD)).toEqual({
      login: LOGIN,
      firstName: 'Jan',
      lastName: 'Przykładowy',
      className: '3T',
      schoolName: 'Zespół Szkół w Rabce-Zdroju',
      yearEnd: '2027-06-25',
      isStudent: true,
    });
    expect(fake.calls.at(-1)).toBe('GET synergia.librus.pl/wyloguj');
  });

  it('asks the gateway for nothing but those three records', async () => {
    const fake = fakeLibrus(pupil());
    await readLibrusPerson(LOGIN, LIBRUS_PASSWORD);
    expect(fake.calls.filter((call) => call.includes('/gateway/'))).toEqual([
      'GET synergia.librus.pl/gateway/api/2.0/Me',
      'GET synergia.librus.pl/gateway/api/2.0/Classes',
      'GET synergia.librus.pl/gateway/api/2.0/Schools',
    ]);
  });

  it.each<[string, () => Response, string]>([
    ['a captcha', () => new Response('<div class="g-recaptcha"></div>'), 'captcha'],
    ['a rate limit', () => new Response('', { status: 429 }), 'busy'],
    ['maintenance', () => new Response('', { status: 503 }), 'unavailable'],
    ['a page it does not know', () => new Response('<html></html>'), 'unavailable'],
    [
      'a redirect to another site',
      () => new Response(null, { status: 302, headers: { location: 'https://librus.pl.evil.example/' } }),
      'unavailable',
    ],
  ])('tells %s apart', async (_name, answer, kind) => {
    const fake = fakeLibrus(pupil());
    fake.formAnswer = answer;
    const error = await readLibrusPerson(LOGIN, LIBRUS_PASSWORD).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LibrusError);
    expect(error).toMatchObject({ kind });
    expect(fake.calls.every((call) => /^\w+ (synergia|api)\.librus\.pl\//.test(call))).toBe(true);
  });

  it('never puts what was typed into an error', async () => {
    setLibrusFetch(async (_url, init) => {
      throw new Error(`could not send ${String(init.body)} for ${LOGIN}`);
    });
    const error = (await readLibrusPerson(LOGIN, LIBRUS_PASSWORD).catch((err: unknown) => err)) as Error;
    expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toMatch(/1234567u|haslo-do/);
  });
});

describe('how long a class counts', () => {
  it('runs to the end of August after the school year, Polish time', () => {
    expect(classValidUntil('2027-06-25', Date.parse('2026-10-01'))).toEqual(new Date('2027-08-31T22:00:00Z'));
  });

  it('works the year out when Librus does not say', () => {
    expect(classValidUntil(null, Date.parse('2026-10-01'))).toEqual(new Date('2027-08-31T22:00:00Z'));
    expect(classValidUntil(null, Date.parse('2027-02-01'))).toEqual(new Date('2027-08-31T22:00:00Z'));
  });

  it("gives last year's class two weeks when Librus is late with the new one", () => {
    expect(classValidUntil('2026-06-26', Date.parse('2026-09-02T10:00:00Z'))).toEqual(
      new Date('2026-09-16T10:00:00Z'),
    );
  });

  it('never locks out an account with a school address, or a graduate', () => {
    const expired = { librusKey: 'k', emailVerifiedAt: null, graduatedAt: null, classVerifiedUntil: new Date(0) };
    expect(isLibrusRenewalDue(expired)).toBe(true);
    expect(isLibrusRenewalDue({ ...expired, emailVerifiedAt: new Date() })).toBe(false);
    expect(isLibrusRenewalDue({ ...expired, graduatedAt: new Date() })).toBe(false);
  });
});

describe('configuration', () => {
  const base = { ...process.env, LIBRUS_SCHOOL_NAME: '', LIBRUS_KEY_SECRET: '' };

  it('is off until both variables are set, and refuses half of it', () => {
    expect(loadEnv(base).librus).toBeNull();
    expect(() => loadEnv({ ...base, LIBRUS_SCHOOL_NAME: 'ZS' })).toThrow(/set both, or neither/);
    expect(() => loadEnv({ ...base, LIBRUS_KEY_SECRET: 'k'.repeat(40) })).toThrow(/set both, or neither/);
    expect(() => loadEnv({ ...base, LIBRUS_SCHOOL_NAME: 'ZS', LIBRUS_KEY_SECRET: 'short' })).toThrow(/32/);
  });
});

describe('creating an account through Librus', () => {
  it('says what happens to the login and password before they are typed', async () => {
    const response = await fetch(`${server.url}/librus`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const html = await response.text();
    expect(html).toContain('Login i hasło do Librusa od razu usuwamy');
    expect(html.indexOf('od razu usuwamy')).toBeLessThan(html.indexOf('name="librusPassword"'));
  });

  it('shows the Librus button on sign-in, sign-up and the forgotten password page', async () => {
    const page = async (path: string): Promise<string> => (await fetch(`${server.url}${path}`)).text();
    expect(await page('/login?returnTo=%2Fdev%2Fapps')).toMatch(
      /class="btn-librus" href="\/librus\?returnTo=%2Fdev%2Fapps"/,
    );
    expect(await page('/register')).toContain('href="/librus"');
    expect(await page('/forgot-password')).toContain('href="/librus?for=password"');
  });

  it('goes from Librus to the profile step to a signed-in account', async () => {
    fakeLibrus(pupil());
    const jar = new CookieJar();

    const checked = await submit(jar);
    expect(checked.status).toBe(303);
    expect(checked.headers.get('location')).toBe('/register/profile');

    const profile = await (await jar.fetch(`${server.url}/register/profile`)).text();
    expect(profile).toContain('value="Jan Przykładowy"');
    expect(profile).toContain('Librus potwierdził klasę 3t');
    expect(profile).not.toContain('name="class"');

    // A class slipped into the form does not beat the one Librus gave.
    const done = await complete(jar, { class: '1a' });
    expect(done.headers.get('location')).toBe('/account');

    const student = await prisma.student.findFirstOrThrow();
    expect(student).toMatchObject({ email: null, emailVerifiedAt: null, username: 'janp', class: '3t' });
    expect(student.classVerifiedUntil!.getTime()).toBeGreaterThan(Date.now());

    const account = await (await jar.fetch(`${server.url}/account`)).text();
    expect(account).toContain('klasa potwierdzona do');
    expect(account).not.toContain('niezweryfikowany');
  });

  it('keeps neither the login nor the password anywhere in the database', async () => {
    fakeLibrus(pupil());
    await registered();
    const everything = JSON.stringify([
      await prisma.student.findMany(),
      await prisma.rateLimitHit.findMany(),
      await prisma.oidcPayload.findMany(),
      await prisma.verificationCode.findMany(),
      await prisma.passwordReset.findMany(),
    ]);
    expect(everything).toContain('librus:60000:');
    expect(everything.toLowerCase()).not.toContain(LOGIN);
    expect(everything).not.toContain(LIBRUS_PASSWORD);
  });

  it('signs the same Librus account in next time, without a second account', async () => {
    fakeLibrus(pupil());
    await registered();
    const jar = new CookieJar();
    const again = await submit(jar, { librusLogin: '1234567U', query: { returnTo: '/dev/apps' } });
    expect(again.headers.get('location')).toBe('/dev/apps');
    expect((await jar.fetch(`${server.url}/account`)).status).toBe(200);
    expect(await prisma.student.count()).toBe(1);
  });

  it('uses a ticket once', async () => {
    fakeLibrus(pupil());
    const first = new CookieJar();
    const second = new CookieJar();
    await submit(first);
    await submit(second);
    await complete(first);
    const late = await complete(second, { username: 'janp2' });
    expect(late.status).toBe(409);
    expect(await late.text()).toContain('jest już połączone');
  });

  it('signs in with the GorkaAPI password too, so Librus is not asked again', async () => {
    const fake = fakeLibrus(pupil());
    await registered();
    const asked = fake.calls.length;
    const response = await fetch(`${server.url}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'janp', password: TEST_PASSWORD }),
    });
    expect(response.status).toBe(200);
    expect(fake.calls).toHaveLength(asked);
  });
});

describe('who is turned away', () => {
  const refused = async (status: number, message: string): Promise<void> => {
    const response = await submit(new CookieJar());
    const html = await response.text();
    expect(response.status).toBe(status);
    expect(html).toContain(message);
    expect(html).toContain(`value="${LOGIN}"`);
    expect(html).not.toContain(LIBRUS_PASSWORD);
    expect(await prisma.student.count()).toBe(0);
  };

  it('a wrong password', async () => {
    fakeLibrus({ ...pupil(), password: 'inne' });
    await refused(401, 'Librus nie przyjął tego loginu lub hasła.');
  });

  it('another school', async () => {
    fakeLibrus({ ...pupil(), school: { Name: 'Zespół Szkół w Nowym Targu' } });
    await refused(403, 'z innej szkoły');
  });

  it('a parent, by group and by name', async () => {
    const child = pupil();
    fakeLibrus({ ...child, me: { ...child.me, Account: { ...child.me.Account, GroupId: 5 } } });
    await refused(403, 'kontem ucznia');
    fakeLibrus({ ...child, me: { ...child.me, Account: { ...child.me.Account, FirstName: 'Anna' } } });
    await refused(403, 'kontem ucznia');
  });

  it('an account with no class', async () => {
    fakeLibrus({ ...pupil(), schoolClass: undefined });
    await refused(403, 'kontem ucznia');
  });

  it('a fourth try at one login in a minute, without asking Librus', async () => {
    const fake = fakeLibrus({ ...pupil(), password: 'inne' });
    for (let i = 0; i < 3; i += 1) expect((await submit(new CookieJar())).status).toBe(401);
    const asked = fake.calls.length;
    expect((await submit(new CookieJar(), { librusLogin: '1234567U' })).status).toBe(429);
    expect(fake.calls).toHaveLength(asked);
  });

  it('and keeps the destination, in the form and in the language link', async () => {
    fakeLibrus({ ...pupil(), password: 'inne' });
    const html = await (await submit(new CookieJar(), { query: { returnTo: '/dev/apps' } })).text();
    expect(html).toContain('action="/librus?returnTo=%2Fdev%2Fapps"');
    expect(html).toContain('href="/librus?returnTo=%2Fdev%2Fapps&amp;lang=en"');
  });

  it('an empty form', async () => {
    const fake = fakeLibrus(pupil());
    expect((await submit(new CookieJar(), { librusPassword: '' })).status).toBe(400);
    expect(fake.calls).toEqual([]);
  });
});

describe('a new school year', () => {
  it('asks for Librus again, takes the new class and keeps the account', async () => {
    const fake = fakeLibrus(pupil());
    const jar = await registered();
    const before = await prisma.student.findFirstOrThrow();

    await newSchoolYear();
    fake.pupils.set(LOGIN, pupil({ number: 4 }));

    // The open session and the GorkaAPI password both stop working.
    expect((await jar.fetch(`${server.url}/account`)).headers.get('location')).toContain('/login');
    const password = await jar.fetch(`${server.url}/login`, form({ identifier: 'janp', password: TEST_PASSWORD }));
    expect(await password.text()).toContain('Zaczął się nowy rok szkolny');

    expect((await submit(jar)).headers.get('location')).toBe('/account');
    const after = await prisma.student.findFirstOrThrow();
    expect(after).toMatchObject({ id: before.id, username: 'janp', class: '4t' });
    expect((await jar.fetch(`${server.url}/account`)).status).toBe(200);
  });

  it('does not say so to someone who has the password wrong', async () => {
    fakeLibrus(pupil());
    await registered();
    await newSchoolYear();
    const response = await fetch(`${server.url}/login`, form({ identifier: 'janp', password: 'not the password' }));
    expect(await response.text()).not.toContain('nowy rok szkolny');
  });
});

describe('confirming the class of an account made with a school address', () => {
  const signedIn = async (email: string): Promise<CookieJar> => {
    await createStudent({ email, class: '1a' });
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/login`, form({ identifier: email, password: TEST_PASSWORD }));
    return jar;
  };

  it('offers it on /account, and ties the Librus account to it', async () => {
    fakeLibrus(pupil());
    const jar = await signedIn('przykladowy.jan@school.pl');
    expect(await (await jar.fetch(`${server.url}/account`)).text()).toContain('href="/librus?for=class"');

    expect((await submit(jar, { query: { for: 'class' } })).headers.get('location')).toBe('/account');
    expect(await prisma.student.findFirstOrThrow()).toMatchObject({
      email: 'przykladowy.jan@school.pl',
      class: '3t',
    });
    expect(await (await jar.fetch(`${server.url}/account`)).text()).not.toContain('/librus?for=class');

    // And from now on that Librus account opens this one.
    await submit(new CookieJar());
    expect(await prisma.student.count()).toBe(1);
  });

  it('refuses a Librus account with another surname, or one already taken', async () => {
    fakeLibrus(pupil());
    const other = await signedIn('kowalski.adam@school.pl');
    const wrongName = await submit(other, { query: { for: 'class' } });
    expect(wrongName.status).toBe(409);
    expect(await wrongName.text()).toContain('należy do kogoś innego');

    await registered();
    const taken = await submit(other, { query: { for: 'class' } });
    expect(taken.status).toBe(409);
    expect(await prisma.student.findFirst({ where: { username: 'jank' } })).toMatchObject({
      class: '1a',
      librusKey: null,
    });
  });

  it('keeps the account working when the confirmation runs out', async () => {
    fakeLibrus(pupil());
    const jar = await signedIn('przykladowy.jan@school.pl');
    await submit(jar, { query: { for: 'class' } });
    await newSchoolYear();
    const account = await jar.fetch(`${server.url}/account`);
    expect(account.status).toBe(200);
    expect(await account.text()).toContain('href="/librus?for=class"');
  });

  it('needs someone signed in', async () => {
    const response = await new CookieJar().fetch(`${server.url}/librus?for=class`);
    expect(response.headers.get('location')).toBe('/login?returnTo=%2Flibrus%3Ffor%3Dclass');
  });
});

describe('pressing the Librus button on top of an account that exists', () => {
  const confirmed = async (email: string): Promise<CookieJar> => {
    await createStudent({ email, class: '1a' });
    const jar = new CookieJar();
    await submit(jar, { query: { returnTo: '/dev/apps' } });
    return jar;
  };
  const signIn = (jar: CookieJar, email: string, returnTo: string): Promise<Response> =>
    jar.fetch(`${server.url}/login`, form({ identifier: email, password: TEST_PASSWORD, returnTo }));

  it('connects the two with one button, without asking Librus twice', async () => {
    const fake = fakeLibrus(pupil());
    const jar = await confirmed('przykladowy.jan@school.pl');
    const asked = fake.calls.length;

    const profile = await (await jar.fetch(`${server.url}/register/profile`)).text();
    const href = /href="(\/login\?returnTo=[^"]+)"/.exec(profile)![1]!.replaceAll('&amp;', '&');
    const connect = new URL(href, server.url).searchParams.get('returnTo')!;
    await signIn(jar, 'przykladowy.jan@school.pl', connect);

    const page = await (await jar.fetch(`${server.url}${connect}`)).text();
    expect(page).toContain('Jan Przykładowy, 3t');
    expect(page).toContain('jank');
    expect(page).not.toContain('name="librusPassword"');

    const done = await jar.fetch(`${server.url}/librus/connect`, form({ returnTo: '/dev/apps' }));
    expect(done.headers.get('location')).toBe('/dev/apps');
    expect(fake.calls).toHaveLength(asked);
    expect(await prisma.student.findMany()).toMatchObject([{ class: '3t', email: 'przykladowy.jan@school.pl' }]);
    expect((await prisma.student.findFirstOrThrow()).librusKey).not.toBeNull();
  });

  it('does not connect it to the next student at the same computer', async () => {
    fakeLibrus(pupil());
    const jar = await confirmed('kowalski.adam@school.pl');
    await signIn(jar, 'kowalski.adam@school.pl', '/account');
    const refused = await jar.fetch(`${server.url}/librus/connect`, form({}));
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('należy do kogoś innego');
    expect((await prisma.student.findFirstOrThrow()).librusKey).toBeNull();
    // And it is not offered again.
    expect(await (await jar.fetch(`${server.url}/librus?for=class`)).text()).toContain('name="librusPassword"');
  });
});

describe('adding a school address to an account made through Librus', () => {
  const EMAIL = 'przykladowy.jan@school.pl';
  let outbox: Outbox;

  beforeEach(() => {
    outbox = captureMail();
    fakeLibrus(pupil());
  });

  afterEach(() => restoreMail());

  const send = (jar: CookieJar, email = EMAIL): Promise<Response> =>
    jar.fetch(`${server.url}/account/email`, form({ email }));
  const add = (jar: CookieJar, code: string, password = TEST_PASSWORD, email = EMAIL): Promise<Response> =>
    jar.fetch(`${server.url}/account/email/code`, form({ email, code, password }));

  it('takes the code from that mailbox, and then September changes nothing', async () => {
    const jar = await registered();
    expect(await (await jar.fetch(`${server.url}/account`)).text()).toContain('href="/account/email"');

    const sent = await send(jar);
    expect(sent.headers.get('location')).toBe(`/account/email/code?email=${encodeURIComponent(EMAIL)}`);
    expect(outbox[0]!.text).toContain('dodaje ten adres do konta');
    const page = await (await jar.fetch(`${server.url}${sent.headers.get('location')}`)).text();
    expect(page).toContain('action="/account/email/code"');

    expect((await add(jar, codeFrom(outbox[0]!))).headers.get('location')).toBe('/account');
    const student = await prisma.student.findFirstOrThrow();
    expect(student).toMatchObject({ email: EMAIL, username: 'janp' });
    expect(student.emailVerifiedAt).not.toBeNull();

    // Either one vouches for the account now.
    await newSchoolYear();
    expect((await jar.fetch(`${server.url}/account`)).status).toBe(200);
    const byEmail = await new CookieJar().fetch(
      `${server.url}/login`,
      form({ identifier: EMAIL, password: TEST_PASSWORD }),
    );
    expect(byEmail.status).toBe(303);
    expect((await submit(new CookieJar())).headers.get('location')).toBe('/account');

    // Once: there is no way to swap it for another one.
    expect((await jar.fetch(`${server.url}/account/email`)).headers.get('location')).toBe('/account');
  });

  it('needs the password, and a wrong one does not cost the code', async () => {
    const jar = await registered();
    await send(jar);
    const code = codeFrom(outbox[0]!);
    const refused = await add(jar, code, 'not the password');
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain('Złe hasło do GorkaAPI.');
    expect((await prisma.student.findFirstOrThrow()).email).toBeNull();
    expect((await add(jar, code)).status).toBe(303);
  });

  it('refuses a wrong code, a private address and one that has an account', async () => {
    const jar = await registered();
    await createStudent({ email: 'kowalski.adam@school.pl' });
    expect((await send(jar, 'jan@gmail.com')).status).toBe(400);
    const taken = await send(jar, 'kowalski.adam@school.pl');
    expect(taken.status).toBe(409);
    expect(await taken.text()).toContain('osobne konto GorkaAPI');
    expect(outbox).toHaveLength(0);

    await send(jar);
    const wrong = codeFrom(outbox[0]!) === '000000' ? '111111' : '000000';
    expect((await add(jar, wrong)).status).toBe(400);
    expect((await prisma.student.findFirstOrThrow({ where: { username: 'janp' } })).email).toBeNull();
  });
});

describe('a forgotten GorkaAPI password', () => {
  it('is replaced after Librus says who it is', async () => {
    fakeLibrus(pupil());
    await registered();
    const jar = new CookieJar();
    const link = (await submit(jar, { query: { for: 'password' } })).headers.get('location')!;
    expect(link).toMatch(/^\/reset-password\?token=/);
    // Proof for a new password, not a sign-in.
    expect((await jar.fetch(`${server.url}/account`)).status).toBe(302);

    const token = new URL(link, server.url).searchParams.get('token')!;
    await jar.fetch(`${server.url}/reset-password`, form({ token, password: 'a brand new password' }));
    const login = await new CookieJar().fetch(
      `${server.url}/login`,
      form({ identifier: 'janp', password: 'a brand new password' }),
    );
    expect(login.status).toBe(303);
  });

  it('has nothing to replace without an account', async () => {
    fakeLibrus(pupil());
    expect((await submit(new CookieJar(), { query: { for: 'password' } })).status).toBe(404);
  });
});

describe('an account without an address elsewhere on the site', () => {
  it('writes a ticket and reads the answer there, with no mail promised or sent', async () => {
    fakeLibrus(pupil());
    const jar = await registered();
    const outbox = captureMail();
    try {
      const page = await (await jar.fetch(`${server.url}/zgloszenia/nowe`)).text();
      expect(page).toContain('Odpowiedź znajdziesz w swoich zgłoszeniach.');
      const sent = await jar.fetch(
        `${server.url}/zgloszenia/nowe`,
        form({ kategoria: '', category: 'apka', subject: 'Nie działa', body: 'Biała strona.' }),
      );
      expect(await (await jar.fetch(`${server.url}${sent.headers.get('location')}`)).text()).toContain(
        'Odpowiedź pojawi się na tej stronie.',
      );

      await createStudent({ username: 'ewaz', email: 'zielinska.ewa@school.pl', role: 'TEACHER' });
      const ewa = new CookieJar();
      await ewa.fetch(`${server.url}/login`, form({ identifier: 'ewaz', password: TEST_PASSWORD }));
      const ticket = await prisma.ticket.findFirstOrThrow();
      const panel = `${server.url}/panel/zgloszenia/${ticket.id}`;
      expect(await (await ewa.fetch(panel)).text()).toContain('To konto nie ma maila.');
      const answered = await ewa.fetch(panel, form({ action: 'reply', body: 'Już działa.' }));
      expect(answered.headers.get('location')).toMatch(/ok=bez-adresu$/);

      expect(await (await jar.fetch(`${server.url}/zgloszenia/${ticket.id}`)).text()).toContain('Już działa.');
      expect(outbox).toHaveLength(0);
    } finally {
      restoreMail();
    }
  });

  it('cannot ask to be a teacher: Librus said it is a student', async () => {
    fakeLibrus(pupil());
    const jar = new CookieJar();
    await submit(jar);
    expect(await (await jar.fetch(`${server.url}/register/profile`)).text()).not.toContain('name="teacher"');
    await complete(jar, { teacher: '1' });
    expect(await (await jar.fetch(`${server.url}/account`)).text()).not.toContain('/account/nauczyciel');
    expect((await jar.fetch(`${server.url}/account/nauczyciel`)).headers.get('location')).toBe('/account');
    expect(await prisma.teacherRequest.count()).toBe(0);
  });
});

describe('signing in to an app through Librus', () => {
  const authorize = (challenge: string): string =>
    `${server.url}/authorize?${new URLSearchParams({
      client_id: 'test-client',
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: 'openid profile email class offline_access',
      prompt: 'consent',
      state: 's',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`;

  /** Presses the one button that lets the app in, and returns the address it is sent to. */
  const approve = async (jar: CookieJar, page: Response): Promise<URL> => {
    const action = /action="(\/interaction\/[^"]+\/(?:confirm|continue))"/.exec(await page.text())?.[1];
    let response = await jar.fetch(`${server.url}${action}`, form({}));
    for (let hop = 0; hop < 6; hop += 1) {
      const next = new URL((await nextHop(response))!, server.url);
      if (next.href.startsWith(REDIRECT_URI)) return next;
      response = await jar.fetch(next.href);
      if (!(await nextHop(response))) return approve(jar, response);
    }
    throw new Error('never reached the app');
  };

  it('gives the app a confirmed class and no address, until the school year ends', async () => {
    fakeLibrus(pupil());
    const { secret } = await createClient();
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();

    const login = await jar.follow(authorize(challenge));
    const interaction = new URL(login.url).pathname;
    const button = `href="/librus?returnTo=${encodeURIComponent(interaction)}"`;
    expect(await login.text()).toContain(button);

    await submit(jar, { query: { returnTo: interaction } });
    const done = await complete(jar);
    expect(done.headers.get('location')).toBe(interaction);

    const back = await approve(jar, await jar.follow(`${server.url}${interaction}`));
    const token = (body: Record<string, string>): Promise<Response> =>
      fetch(`${server.url}/token`, {
        method: 'POST',
        headers: {
          authorization: basicAuth('test-client', secret),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(body).toString(),
      });
    const tokens = (await (
      await token({
        grant_type: 'authorization_code',
        code: back.searchParams.get('code')!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { access_token: string; refresh_token: string };
    const userinfo = (): Promise<Response> =>
      fetch(`${server.url}/userinfo`, { headers: { authorization: `Bearer ${tokens.access_token}` } });

    const student = await prisma.student.findFirstOrThrow();
    expect(await (await userinfo()).json()).toEqual({
      sub: student.id,
      username: 'janp',
      displayName: 'Jan Przykładowy',
      class: '3t',
      class_verified: true,
      role: 'STUDENT',
      graduated: false,
    });

    await newSchoolYear();
    expect((await userinfo()).status).toBe(401);
    expect((await token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).status).toBe(400);

    // The app's next sign-in stops at the login page, and Librus gets past it.
    const again = await jar.follow(authorize(pkce().challenge));
    const retry = new URL(again.url).pathname;
    expect(await again.text()).toContain('btn-librus');
    expect((await submit(jar, { query: { returnTo: retry } })).headers.get('location')).toBe(retry);
    const consent = await jar.follow(`${server.url}${retry}`);
    expect((await approve(jar, consent)).searchParams.get('code')).toBeTruthy();
  });
});
