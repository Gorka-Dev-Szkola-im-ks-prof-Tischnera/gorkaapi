import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Student } from '@prisma/client';
import { resetEnvCache } from '../src/config.js';
import { prisma } from '../src/db.js';
import { setLibrusFetch } from '../src/lib/librus.js';
import { base32, matchTotp, totpCode, totpStep } from '../src/lib/totp.js';
import { createResetToken } from '../src/services/auth.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { fakeLibrus, pupil } from './helpers/librus.js';
import { CookieJar, form, nextHop, startTestServer, type TestServer } from './helpers/server.js';

process.env.LIBRUS_SCHOOL_NAME = 'Zespół Szkół w Rabce Zdroju';
process.env.LIBRUS_KEY_SECRET = 'librus-key-librus-key-librus-key-0123';
resetEnvCache();

const SETTINGS = '/account/weryfikacja';

let server: TestServer;
let student: Student;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  // Only the clock: a code works once, so tests need the next one to come.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  await resetDatabase();
  student = await createStudent({ email: 'przykladowy.jan@school.pl' });
});

afterEach(() => {
  vi.useRealTimers();
  setLibrusFetch(null);
});

const nextCode = (): void => void vi.setSystemTime(Date.now() + 30_000);

const get = (jar: CookieJar, path: string): Promise<Response> => jar.fetch(`${server.url}${path}`);
const post = (jar: CookieJar, path: string, values: Record<string, string>): Promise<Response> =>
  jar.fetch(`${server.url}${path}`, form(values));

const typePassword = (jar: CookieJar, password = TEST_PASSWORD): Promise<Response> =>
  post(jar, '/login', { identifier: 'jank', password });

const isSignedIn = async (jar: CookieJar): Promise<boolean> => (await get(jar, '/account')).status === 200;

const decode = (secret: string): Buffer => {
  const bits = [...secret].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
};

const codesIn = (html: string): string[] => html.match(/[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}(?=<\/li>)/g) ?? [];

/** Turns it on the way a student does, and returns what they would be holding. */
const turnOn = async (): Promise<{ jar: CookieJar; app: () => string; recovery: string[] }> => {
  const jar = new CookieJar();
  await typePassword(jar);
  const page = await (await get(jar, SETTINGS)).text();
  const secret = decode(/secret=([A-Z2-7]+)/.exec(page)![1]!);
  const app = (): string => totpCode(secret, totpStep(Date.now()));
  const setup = /name="setup" value="([^"]+)"/.exec(page)![1]!;
  const done = await post(jar, SETTINGS, { action: 'on', setup, code: app(), password: TEST_PASSWORD });
  expect(done.status).toBe(200);
  const recovery = codesIn(await done.text());
  expect(recovery).toHaveLength(8);
  nextCode();
  return { jar, app, recovery };
};

describe('the codes', () => {
  const secret = Buffer.from('12345678901234567890');

  it('are the ones of RFC 6238', () => {
    expect(totpCode(secret, totpStep(59_000))).toBe('287082');
    expect(totpCode(secret, totpStep(1_111_111_109_000))).toBe('081804');
    expect(totpCode(secret, totpStep(20_000_000_000_000))).toBe('353130');
    expect(base32(secret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('count one step either side of now, and never again once used', () => {
    const now = 1_111_111_109_000;
    const step = totpStep(now);
    const at = (offset: number, after?: number): number | null =>
      matchTotp(secret, totpCode(secret, step + offset), now, after);
    expect([at(-2), at(-1), at(0), at(1), at(2)]).toEqual([null, step - 1, step, step + 1, null]);
    expect(at(0, step)).toBeNull();
    expect(at(-1, step)).toBeNull();
    expect(at(1, step)).toBe(step + 1);
  });
});

describe('turning it on', () => {
  it('shows a QR code, takes a code made from it and shows the recovery codes once', async () => {
    const { jar, recovery } = await turnOn();
    const settings = await get(jar, SETTINGS);
    expect(settings.headers.get('cache-control')).toBe('no-store');
    const html = await settings.text();
    expect(html).toContain('Zostało kodów zapasowych: 8');
    for (const code of recovery) expect(html).not.toContain(code);
    expect(await (await get(jar, '/account')).text()).toContain('Pytamy o niego przy każdym logowaniu');
  });

  it('keeps neither the secret nor the recovery codes readable in the database', async () => {
    const jar = new CookieJar();
    await typePassword(jar);
    const page = await (await get(jar, SETTINGS)).text();
    const shown = /secret=([A-Z2-7]+)/.exec(page)![1]!;
    const setup = /name="setup" value="([^"]+)"/.exec(page)![1]!;
    const code = totpCode(decode(shown), totpStep(Date.now()));
    const codes = codesIn(
      await (await post(jar, SETTINGS, { action: 'on', setup, code, password: TEST_PASSWORD })).text(),
    );
    const row = JSON.stringify(await prisma.secondStep.findFirstOrThrow());
    for (const form of [shown, decode(shown).toString('base64url'), decode(shown).toString('hex')]) {
      expect(row).not.toContain(form);
    }
    for (const one of codes) expect(row).not.toContain(one.replace('-', ''));
  });

  it('needs the password, so an open session is not enough to lock its owner out', async () => {
    const jar = new CookieJar();
    await typePassword(jar);
    const page = await (await get(jar, SETTINGS)).text();
    const setup = /name="setup" value="([^"]+)"/.exec(page)![1]!;
    const code = totpCode(decode(/secret=([A-Z2-7]+)/.exec(page)![1]!), totpStep(Date.now()));

    const refused = await post(jar, SETTINGS, { action: 'on', setup, code, password: 'not the password' });
    expect(refused.status).toBe(401);
    const html = await refused.text();
    // Under the password, not under the code, which was right.
    expect(html).toContain('id="password-error" role="alert">Złe hasło do GorkaAPI.');
    expect(html).not.toContain('id="code-error"');
    // The same secret again: the app is already set up with it.
    expect(html).toContain(setup);
    expect(await prisma.secondStep.count()).toBe(0);
  });

  it('refuses a wrong code, and a setup made for someone else', async () => {
    const jar = new CookieJar();
    await typePassword(jar);
    const page = await (await get(jar, SETTINGS)).text();
    const setup = /name="setup" value="([^"]+)"/.exec(page)![1]!;
    expect((await post(jar, SETTINGS, { action: 'on', setup, code: '000000', password: TEST_PASSWORD })).status).toBe(401);

    await createStudent({ email: 'inna.ola@school.pl', username: 'ola' });
    const other = new CookieJar();
    await post(other, '/login', { identifier: 'ola', password: TEST_PASSWORD });
    const code = totpCode(decode(/secret=([A-Z2-7]+)/.exec(page)![1]!), totpStep(Date.now()));
    expect((await post(other, SETTINGS, { action: 'on', setup, code, password: TEST_PASSWORD })).status).toBe(400);
    expect(await prisma.secondStep.count()).toBe(0);
  });
});

describe('signing in with it on', () => {
  it('takes the password, then the code, then goes where the student was going', async () => {
    const { app } = await turnOn();
    const jar = new CookieJar();
    const first = await post(jar, '/login', { identifier: 'jank', password: TEST_PASSWORD, returnTo: '/dev/apps' });
    expect(first.headers.get('location')).toBe('/login/code?returnTo=%2Fdev%2Fapps');
    expect(await isSignedIn(jar)).toBe(false);

    const page = await (await get(jar, '/login/code?returnTo=%2Fdev%2Fapps')).text();
    expect(page).toContain('action="/login/code?returnTo=%2Fdev%2Fapps"');

    const wrong = await post(jar, '/login/code?returnTo=%2Fdev%2Fapps', { code: '000000' });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('Zły kod');
    expect(await isSignedIn(jar)).toBe(false);

    const done = await post(jar, '/login/code?returnTo=%2Fdev%2Fapps', { code: app() });
    expect(done.headers.get('location')).toBe('/dev/apps');
    expect(await isSignedIn(jar)).toBe(true);
  });

  it('does not take the ticket of the first step for a session', async () => {
    await turnOn();
    const jar = new CookieJar();
    await typePassword(jar);
    const ticket = /gorka_step=([^;]+)/.exec(jar.header()!)![1]!;
    const response = await fetch(`${server.url}/account`, {
      headers: { cookie: `gorka_sid=${ticket}` },
      redirect: 'manual',
    });
    expect(response.status).toBe(302);
  });

  it('takes each code once', async () => {
    const { app } = await turnOn();
    const code = app();
    const jars = await Promise.all(
      [1, 2, 3].map(async () => {
        const jar = new CookieJar();
        await typePassword(jar);
        return jar;
      }),
    );
    const answers = await Promise.all(jars.map((jar) => post(jar, '/login/code', { code })));
    expect(answers.map((one) => one.status).sort()).toEqual([303, 401, 401]);
  });

  it('takes a recovery code once, however it is typed', async () => {
    const { recovery } = await turnOn();
    const typed = recovery[0]!.toLowerCase().replace('-', ' ');
    const jar = new CookieJar();
    await typePassword(jar);
    const page = await (await get(jar, '/login/code?recovery=1')).text();
    expect(page).toContain('action="/login/code?recovery=1"');
    expect((await post(jar, '/login/code?recovery=1', { code: typed })).status).toBe(303);
    expect(await isSignedIn(jar)).toBe(true);

    const again = new CookieJar();
    await typePassword(again);
    expect((await post(again, '/login/code?recovery=1', { code: typed })).status).toBe(401);
    expect((await prisma.secondStep.findFirstOrThrow()).recoveryCodes).toHaveLength(7);
  });

  it('lets recovery codes in after SESSION_SECRET changed, when the app no longer can', async () => {
    const { app, recovery } = await turnOn();
    const before = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = 'another-secret-another-secret-another-secret';
    resetEnvCache();
    try {
      const jar = new CookieJar();
      await typePassword(jar);
      expect((await post(jar, '/login/code', { code: app() })).status).toBe(401);
      expect((await post(jar, '/login/code', { code: recovery[0]! })).status).toBe(303);
    } finally {
      process.env.SESSION_SECRET = before;
      resetEnvCache();
    }
  });

  it('stops guessing, even with the right code after that', async () => {
    const { app } = await turnOn();
    // turnOn() itself did not use this limit: the setup is not a guess.
    for (let i = 0; i < 5; i += 1) {
      const jar = new CookieJar();
      await typePassword(jar);
      expect((await post(jar, '/login/code', { code: '000000' })).status).toBe(401);
    }
    const jar = new CookieJar();
    await typePassword(jar);
    const late = await post(jar, '/login/code', { code: app() });
    expect(late.status).toBe(429);
    expect(await late.text()).toContain('Za dużo prób z kodem');
  });

  it('forgets the first step after ten minutes, and after a password reset', async () => {
    const { app } = await turnOn();
    const slow = new CookieJar();
    await typePassword(slow);
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1000);
    expect((await post(slow, '/login/code', { code: app() })).headers.get('location')).toBe('/login');

    const thief = new CookieJar();
    await typePassword(thief);
    nextCode();
    const token = await createResetToken(student.id);
    await post(new CookieJar(), '/reset-password', { token, password: 'a brand new password' });
    expect((await post(thief, '/login/code', { code: app() })).headers.get('location')).toBe('/login');
    expect(await isSignedIn(thief)).toBe(false);
  });

  it('tells a JSON caller, who sends the code the same way', async () => {
    const { app } = await turnOn();
    const jar = new CookieJar();
    const json = (path: string, body: unknown): Promise<Response> =>
      jar.fetch(`${server.url}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const first = await json('/login', { identifier: 'jank', password: TEST_PASSWORD });
    expect(first.status).toBe(401);
    expect(await first.json()).toMatchObject({ error: 'second_step_required' });
    expect(await isSignedIn(jar)).toBe(false);
    expect(await (await json('/login/code', { code: app() })).json()).toEqual({ id: student.id, username: 'jank' });
    expect(await isSignedIn(jar)).toBe(true);
  });
});

describe('the other ways in', () => {
  it('a password reset still asks for the code', async () => {
    const { app } = await turnOn();
    const jar = new CookieJar();
    const token = await createResetToken(student.id);
    const reset = await post(jar, '/reset-password', { token, password: 'a brand new password' });
    expect(reset.headers.get('location')).toBe('/login/code');
    expect(await isSignedIn(jar)).toBe(false);
    await post(jar, '/login/code', { code: app() });
    expect(await isSignedIn(jar)).toBe(true);
  });

  it('so does Librus', async () => {
    fakeLibrus(pupil());
    const typed = { librusLogin: '1234567u', librusPassword: 'haslo-do-librusa' };
    const { jar: mine, app } = await turnOn();
    expect((await post(mine, '/librus?for=class', typed)).headers.get('location')).toBe('/account');

    const jar = new CookieJar();
    const response = await post(jar, '/librus?returnTo=%2Fdev%2Fapps', typed);
    expect(response.headers.get('location')).toBe('/login/code?returnTo=%2Fdev%2Fapps');
    expect(await isSignedIn(jar)).toBe(false);
    await post(jar, '/login/code', { code: app() });
    expect(await isSignedIn(jar)).toBe(true);
  });

  it('and so does an app, on a page that names it', async () => {
    const { app } = await turnOn();
    const redirectUri = 'http://localhost:3001/callback';
    const { secret } = await createClient({ redirectUris: [redirectUri], isFirstParty: true, name: 'Plan lekcji' });
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();
    const query = new URLSearchParams({
      client_id: 'test-client',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid',
      state: 's',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    const interaction = (await get(jar, `/authorize?${query}`)).headers.get('location')!;
    const path = new URL(interaction, server.url).pathname;

    const password = await post(jar, `${path}/login`, { identifier: 'jank', password: TEST_PASSWORD });
    expect(password.headers.get('location')).toBe(`${path}/code`);
    // Going back to the app's request is not a way around the code.
    expect(await (await get(jar, path)).text()).toContain('name="password"');

    const page = await (await get(jar, `${path}/code`)).text();
    expect(page).toContain('Plan lekcji');
    expect(page).toContain(`action="${path}/abort"`);
    expect((await post(jar, `${path}/code`, { code: '000000' })).status).toBe(401);

    let response = await post(jar, `${path}/code`, { code: app() });
    let next = await nextHop(response);
    while (next && !next.startsWith(redirectUri)) {
      response = await jar.fetch(new URL(next, server.url).toString());
      next = await nextHop(response);
    }
    const code = new URL(next!).searchParams.get('code')!;
    const token = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        authorization: basicAuth('test-client', secret),
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    expect(token.status).toBe(200);
  });
});

describe('changing it later', () => {
  it('swaps the recovery codes for new ones', async () => {
    const { jar, app, recovery } = await turnOn();
    const response = await post(jar, SETTINGS, { action: 'codes', code: app(), password: TEST_PASSWORD });
    const fresh = codesIn(await response.text());
    expect(fresh).toHaveLength(8);
    expect(fresh).not.toContain(recovery[0]);
    nextCode();
    const old = new CookieJar();
    await typePassword(old);
    expect((await post(old, '/login/code', { code: recovery[0]! })).status).toBe(401);
    expect((await post(old, '/login/code', { code: fresh[0]! })).status).toBe(303);
  });

  it('turns off with the password and a code, and with nothing less', async () => {
    const { jar, app } = await turnOn();
    const noPassword = await post(jar, SETTINGS, { action: 'off', code: app(), password: 'not the password' });
    expect(noPassword.status).toBe(401);
    expect((await post(jar, SETTINGS, { action: 'off', code: '000000', password: TEST_PASSWORD })).status).toBe(401);
    expect(await prisma.secondStep.count()).toBe(1);

    const off = await post(jar, SETTINGS, { action: 'off', code: app(), password: TEST_PASSWORD });
    expect(off.headers.get('location')).toBe('/account');
    expect(await prisma.secondStep.count()).toBe(0);
    expect((await typePassword(new CookieJar())).headers.get('location')).toBe('/account');
  });
});
