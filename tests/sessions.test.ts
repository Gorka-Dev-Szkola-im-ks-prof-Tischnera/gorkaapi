import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { completePasswordReset, requestPasswordReset } from '../src/services/auth.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { captureMail, resetTokenFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

/**
 * Everything that has to end a way into an account: signing out, handing a
 * shared computer to the next student, and a password reset. Each one is
 * checked against every door it has to close, not just the one it is named for.
 */

let server: TestServer;
let outbox: Outbox;

const REDIRECT_URI = 'http://localhost:3001/callback';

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

const authorizeUrl = (challenge: string, extra: Record<string, string> = {}): string =>
  `${server.url}/authorize?${new URLSearchParams({
    client_id: 'test-client',
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: 'openid profile',
    state: 'state-123',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...extra,
  }).toString()}`;

/** Follows our own redirects and stops at the first hop that leaves for the client. */
const toClient = async (jar: CookieJar, response: Response): Promise<URL> => {
  let location = new URL(response.headers.get('location')!, server.url);
  while (location.origin === server.url) {
    const next = await jar.fetch(location.toString());
    if (next.status < 300 || next.status >= 400) {
      throw new Error(`stopped on a page at ${location.pathname}`);
    }
    location = new URL(next.headers.get('location')!, server.url);
  }
  return location;
};

/** One whole sign-in through an app, typing the password on our page. */
const signInThroughApp = async (
  jar: CookieJar,
  identifier = 'jank',
): Promise<{ code: string; verifier: string }> => {
  const { verifier, challenge } = pkce();
  const authorize = await jar.follow(authorizeUrl(challenge));
  const interactionPath = new URL(authorize.url).pathname;
  const afterLogin = await jar.fetch(
    `${server.url}${interactionPath}/login`,
    form({ identifier, password: TEST_PASSWORD }),
  );
  const landed = await toClient(jar, afterLogin);
  return { code: landed.searchParams.get('code')!, verifier };
};

const exchange = async (
  secret: string,
  body: Record<string, string>,
): Promise<{ status: number; tokens: Record<string, string> }> => {
  const response = await fetch(`${server.url}/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: basicAuth('test-client', secret),
    },
    body: new URLSearchParams(body).toString(),
  });
  return { status: response.status, tokens: (await response.json()) as Record<string, string> };
};

/** What the next app sign-in in this browser shows: the password page or the confirm button. */
const nextSignInShows = async (jar: CookieJar, extra: Record<string, string> = {}): Promise<string> => {
  const page = await jar.follow(authorizeUrl(pkce().challenge, extra));
  expect(page.status).toBe(200);
  const html = await page.text();
  if (html.includes('name="identifier"')) return 'password';
  if (html.includes('Tak, zaloguj mnie')) return 'confirm';
  throw new Error(`unexpected page at ${page.url}`);
};

describe('signing out of GorkaAPI', () => {
  it('ends the session apps sign in with, not only our own cookie', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    await signInThroughApp(jar);
    expect(await nextSignInShows(jar)).toBe('confirm');

    const out = await jar.fetch(`${server.url}/logout`, form({}));
    expect(out.status).toBe(303);

    // Before the fix this was still "confirm", with the last student's name on it.
    expect(await nextSignInShows(jar)).toBe('password');
  });

  it('ends both when the student was signed in to both', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));
    await signInThroughApp(jar);

    await jar.fetch(`${server.url}/logout`, form({}));

    const account = await jar.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(account.status).toBe(302);
    expect(await nextSignInShows(jar)).toBe('password');
  });
});

describe('the next student at a shared computer', () => {
  it('can pick another account on the confirm screen and sign in as themselves', async () => {
    await createStudent();
    const other = await createStudent({
      email: 'anna.nowak@school.pl',
      username: 'annan',
      displayName: 'Anna Nowak',
    });
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    await signInThroughApp(jar);

    const { verifier, challenge } = pkce();
    const confirm = await jar.follow(authorizeUrl(challenge));
    const confirmHtml = await confirm.text();
    expect(confirmHtml).toContain('Jan Kowalski');
    expect(confirmHtml).toContain('Inne konto');

    const interactionPath = new URL(confirm.url).pathname;
    const switched = await jar.follow(`${server.url}${interactionPath}/switch`, form({}));
    expect(switched.status).toBe(200);
    expect(await switched.text()).toContain('name="identifier"');

    // The request carried on is the app's original one, so the code it ends
    // in still matches the verifier the app is holding.
    const loginPath = new URL(switched.url).pathname;
    const afterLogin = await jar.fetch(
      `${server.url}${loginPath}/login`,
      form({ identifier: 'annan', password: TEST_PASSWORD }),
    );
    const landed = await toClient(jar, afterLogin);
    expect(landed.searchParams.get('state')).toBe('state-123');

    const { status, tokens } = await exchange(secret, {
      grant_type: 'authorization_code',
      code: landed.searchParams.get('code')!,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(status).toBe(200);
    const payload = JSON.parse(
      Buffer.from(tokens.id_token!.split('.')[1]!, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload.sub).toBe(other.id);
  });
});

describe('prompt=login', () => {
  it('asks for the password even when our own login cookie is there', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));

    // An app that asked for the password to be typed again gets that...
    expect(await nextSignInShows(jar, { prompt: 'login' })).toBe('password');
    // ...while the same cookie still carries an ordinary sign-in through.
    expect(await nextSignInShows(jar)).toBe('confirm');
  });
});

describe('a password reset', () => {
  const resetPassword = async (): Promise<void> => {
    await requestPasswordReset({ emailInput: 'jan.kowalski@school.pl', ip: '203.0.113.10' });
    const token = resetTokenFrom(outbox.at(-1)!);
    await completePasswordReset({ token, password: 'a brand new long password' });
  };

  it('signs out every browser that held the old login cookie', async () => {
    await createStudent();
    const elsewhere = new CookieJar();
    await elsewhere.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));

    const before = await elsewhere.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(before.status).toBe(200);

    await resetPassword();

    const after = await elsewhere.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(after.status).toBe(302);
    expect(after.headers.get('location')).toMatch(/^\/login/);
  });

  it('leaves the browser that did the reset signed in', async () => {
    await createStudent();
    const jar = new CookieJar();

    await jar.fetch(`${server.url}/forgot-password`, form({ email: 'jan.kowalski@school.pl' }));
    const token = resetTokenFrom(outbox.at(-1)!);
    await jar.fetch(
      `${server.url}/reset-password`,
      form({ token, password: 'a brand new long password' }),
    );

    const account = await jar.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(account.status).toBe(200);
  });

  it('revokes every app grant, token and session the old password opened', async () => {
    await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    const { code, verifier } = await signInThroughApp(jar);
    const issued = await exchange(secret, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(issued.status).toBe(200);
    const { access_token: accessToken, refresh_token: refreshToken } = issued.tokens;

    const userinfoBefore = await fetch(`${server.url}/userinfo`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(userinfoBefore.status).toBe(200);

    await resetPassword();

    const userinfoAfter = await fetch(`${server.url}/userinfo`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(userinfoAfter.status).toBe(401);

    const refreshed = await exchange(secret, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken!,
    });
    expect(refreshed.status).toBe(400);
    expect(refreshed.tokens.error).toBe('invalid_grant');

    // The session that would have offered "sign in as Jan" is gone as well.
    expect(await nextSignInShows(jar)).toBe('password');
  });

  it('leaves other students alone', async () => {
    await createStudent();
    await createStudent({ email: 'anna.nowak@school.pl', username: 'annan', displayName: 'Anna Nowak' });
    await createClient({ isFirstParty: true });

    const anna = new CookieJar();
    await signInThroughApp(anna, 'annan');

    await resetPassword();

    expect(await nextSignInShows(anna)).toBe('confirm');
  });
});

