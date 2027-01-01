import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers/db.js';
import { createClient, createStudent, pkce } from './helpers/fixtures.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

/**
 * The page that answers a refused form has the address of the form. The
 * language link used to point there too, so after a mistyped password "English"
 * opened a 404 and the sign-in to the app was lost.
 */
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

/** Sends a form that is refused in Polish, then opens "English" on the answer. */
const refusedThenEnglish = async (
  path: string,
  values: Record<string, string>,
  jar = new CookieJar(),
): Promise<{ path: string; page: string }> => {
  const refused = await jar.fetch(`${server.url}${path}`, form(values));
  expect(refused.status).toBeGreaterThanOrEqual(400);
  const html = await refused.text();
  expect(html).toContain('<html lang="pl"');
  const link = /class="footer__lang" href="([^"]+)"/.exec(html)![1]!.replaceAll('&amp;', '&');

  const english = await jar.fetch(`${server.url}${link}`, { headers: { accept: 'text/html' } });
  const page = await english.text();
  expect(english.status, `${link} answered ${page.slice(0, 80)}`).toBe(200);
  expect(page).toContain('<html lang="en"');
  return { path: link, page };
};

describe('the language link after a refused form', () => {
  it('stays in the sign-in to the app', async () => {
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
    const signIn = await jar.follow(`${server.url}/authorize?${query.toString()}`);
    const { pathname } = new URL(signIn.url);

    const english = await refusedThenEnglish(`${pathname}/login`, { identifier: 'jank', password: 'x' }, jar);
    expect(english.path).toBe(`${pathname}?lang=en`);
    expect(english.page).toContain('Sign in to Test Client');
  });

  it('remembers on /login where the student was going', async () => {
    const { page } = await refusedThenEnglish('/login', {
      identifier: 'jank',
      password: 'x',
      returnTo: '/dev/apps',
    });
    expect(page).toContain('name="returnTo" value="/dev/apps"');
  });

  it('keeps the token of a password reset', async () => {
    const { page } = await refusedThenEnglish('/reset-password', { token: 'a+b&c', password: 'x' });
    expect(page).toContain('name="token" value="a+b&amp;c"');
  });

  it('works on every step of signing up', async () => {
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/register?returnTo=${encodeURIComponent('/dev/apps')}`);

    const email = await refusedThenEnglish('/register/email', { email: 'jan@gmail.com' }, jar);
    expect(email.path).toBe('/register?returnTo=%2Fdev%2Fapps&lang=en');

    await jar.fetch(`${server.url}/login?lang=pl`);
    const code = await refusedThenEnglish(
      '/register/verify',
      { email: 'nowy.jan@school.pl', code: '000000', pomoc: '1' },
      jar,
    );
    expect(code.path).toBe('/register/code?email=nowy.jan%40school.pl&pomoc=1&lang=en');
  });

  it('keeps the last step of signing up open', async () => {
    const refused = await fetch(`${server.url}/register/complete`, form({ username: 'x', pomoc: '1' }));
    // Only a student with a confirmed address can open this page, so the test
    // checks the address and leaves the visit to the sign-up suite.
    expect(await refused.text()).toContain('href="/register/profile?pomoc=1&amp;lang=en"');
  });

  it('stays in the sign-up wizard', async () => {
    const step = { email: 'nowy.jan@school.pl', pomoc: '1' };
    await fetch(`${server.url}/register/email`, form(step));

    // The second code within a minute is refused, on the wizard's own page.
    const { path, page } = await refusedThenEnglish('/register/email', step);
    expect(path).toBe('/pomoc/wyslij?email=nowy.jan%40school.pl&lang=en');
    expect(page).toContain('name="pomoc" value="1"');
  });
});
