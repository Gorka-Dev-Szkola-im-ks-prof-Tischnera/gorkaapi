import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

/**
 * A refused password and "you are not signed in" are both a 401 `unauthorized`,
 * and JSON callers may rely on that code. The pages have to tell them apart: for a
 * while a mistyped password was answered with "Najpierw się zaloguj.", on the
 * very form the student had just used to sign in.
 */
const TEXTS = [
  {
    lang: 'pl',
    wrong: 'Zła nazwa użytkownika lub hasło.',
    notVerified: 'Najpierw potwierdź swój szkolny e-mail.',
    signInFirst: 'Najpierw się zaloguj.',
  },
  {
    lang: 'en',
    wrong: 'Wrong username or password.',
    notVerified: 'Verify your school email address first.',
    signInFirst: 'Sign in first.',
  },
] as const;

/** The page must not say which of these it was: that would list who has an account. */
const REFUSED = [
  ['a wrong password', 'jank'],
  ['an unknown username', 'nie.ma.takiego'],
  ['an unknown e-mail address', 'nie.ma@school.pl'],
] as const;

const PASSWORD = 'not the password';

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
  await createStudent();
});

/** What the red box on the sign-in form says, found by its role: class names change with the design. */
const alertOn = async (response: Response): Promise<string | undefined> =>
  /<p [^>]*role="alert"[^>]*>([^<]*)<\/p>/.exec(await response.text())?.[1];

const json = (body: unknown, lang: string): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json', 'accept-language': lang },
  body: JSON.stringify(body),
});

describe.each(TEXTS)('a refused sign-in ($lang)', ({ lang, wrong, notVerified, signInFirst }) => {
  it.each(REFUSED)('says the same on /login for %s', async (_case, identifier) => {
    const response = await fetch(`${server.url}/login?lang=${lang}`, form({ identifier, password: PASSWORD }));
    expect(response.status).toBe(401);
    expect(await alertOn(response)).toBe(wrong);
  });

  // A popup sign-in goes through this page too.
  it.each(REFUSED)('says the same inside an app sign-in for %s', async (_case, identifier) => {
    await createClient();
    const jar = new CookieJar();
    const query = new URLSearchParams({
      client_id: 'test-client',
      response_type: 'code',
      redirect_uri: 'http://localhost:3001/callback',
      scope: 'openid',
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
    });
    await jar.fetch(`${server.url}/login?lang=${lang}`);
    const page = await jar.follow(`${server.url}/authorize?${query.toString()}`);

    const response = await jar.fetch(`${page.url}/login`, form({ identifier, password: PASSWORD }));
    expect(response.status).toBe(401);
    expect(await alertOn(response)).toBe(wrong);
  });

  it('names an e-mail that is not confirmed yet, but only after the right password', async () => {
    await prisma.student.updateMany({ data: { emailVerifiedAt: null } });
    const signIn = (password: string): Promise<Response> =>
      fetch(`${server.url}/login?lang=${lang}`, form({ identifier: 'jank', password }));

    expect(await alertOn(await signIn(TEST_PASSWORD))).toBe(notVerified);
    expect(await alertOn(await signIn(PASSWORD))).toBe(wrong);
  });

  it.each(REFUSED)('keeps the JSON answer as it was for %s', async (_case, identifier) => {
    const response = await fetch(`${server.url}/login`, json({ identifier, password: PASSWORD }, lang));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'unauthorized', message: 'Wrong username or password.' });
  });

  it('still says "sign in first" to someone who is not signed in', async () => {
    const page = await fetch(`${server.url}/dev/apps?lang=${lang}`, form({ name: 'Apka' }));
    expect(page.status).toBe(401);
    expect(await page.text()).toContain(signInFirst);

    const api = await fetch(`${server.url}/dev/apps`, json({ name: 'Apka' }, lang));
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: 'unauthorized', message: 'Sign in first' });
  });
});
