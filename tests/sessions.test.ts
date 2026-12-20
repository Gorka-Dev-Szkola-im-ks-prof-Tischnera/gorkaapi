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

/**
 * One whole sign-in through an app, typing the password on our page, and
 * pressing "Zezwól" when the request asks for the consent screen.
 */
const signInThroughApp = async (
  jar: CookieJar,
  identifier = 'jank',
  extra: Record<string, string> = {},
): Promise<{ code: string; verifier: string }> => {
  const { verifier, challenge } = pkce();
  const authorize = await jar.follow(authorizeUrl(challenge, extra));
  const interactionPath = new URL(authorize.url).pathname;
  const afterLogin = await jar.fetch(
    `${server.url}${interactionPath}/login`,
    form({ identifier, password: TEST_PASSWORD }),
  );

  let location = new URL(afterLogin.headers.get('location')!, server.url);
  while (location.origin === server.url) {
    const next = await jar.fetch(location.toString());
    if (next.status === 200 && (await next.text()).includes('Zezwól')) {
      const approved = await jar.fetch(`${server.url}${location.pathname}/confirm`, form({}));
      location = new URL(approved.headers.get('location')!, server.url);
      continue;
    }
    if (next.status < 300 || next.status >= 400) {
      throw new Error(`stopped on a page at ${location.pathname}`);
    }
    location = new URL(next.headers.get('location')!, server.url);
  }
  return { code: location.searchParams.get('code')!, verifier };
};

/** The whole thing an app does: sign in, then trade the code for tokens. */
const tokensFor = async (
  jar: CookieJar,
  secret: string,
  extra: Record<string, string> = {},
): Promise<Record<string, string>> => {
  const { code, verifier } = await signInThroughApp(jar, 'jank', extra);
  const { status, tokens } = await exchange(secret, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  expect(status).toBe(200);
  return tokens;
};

const refresh = (secret: string, refreshToken: string) =>
  exchange(secret, { grant_type: 'refresh_token', refresh_token: refreshToken });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

  it('ends the tokens an app got without offline_access, and only those', async () => {
    await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    // What the docs now say: without offline_access a refresh token lives only
    // as long as the student's GorkaAPI session.
    const bound = await tokensFor(jar, secret);
    const offline = await tokensFor(jar, secret, {
      scope: 'openid profile offline_access',
      prompt: 'consent',
    });

    await jar.fetch(`${server.url}/logout`, form({}));

    expect((await refresh(secret, bound.refresh_token!)).tokens.error).toBe('invalid_grant');
    expect((await refresh(secret, offline.refresh_token!)).status).toBe(200);
  });

  it('signs out of our own pages too when an app sends the student to /session/end', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));
    await signInThroughApp(jar);

    const page = await jar.follow(`${server.url}/session/end?client_id=test-client`);
    const pageHtml = await page.text();
    // Our own page in Polish, not oidc-provider's English default.
    expect(pageHtml).toContain('Wylogować z GorkaAPI?');
    expect(pageHtml).not.toContain('Do you want to sign-out');
    const xsrf = /name="xsrf" value="([^"]+)"/.exec(pageHtml)?.[1];
    expect(xsrf).toBeTruthy();
    const ended = await jar.fetch(
      `${server.url}/session/end/confirm`,
      form({ xsrf: xsrf!, logout: 'yes' }),
    );
    expect(ended.status).toBe(303);

    // Before, our cookie outlived it and answered the next app as this student.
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

  it('survives a double click on "Inne konto"', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInThroughApp(jar);

    const confirm = await jar.follow(authorizeUrl(pkce().challenge));
    const switchUrl = `${server.url}${new URL(confirm.url).pathname}/switch`;

    // Both presses carry the cookies the page was loaded with.
    const cookies = jar.header()!;
    const press = () =>
      fetch(switchUrl, {
        ...form({}),
        redirect: 'manual',
        headers: { ...(form({}).headers as Record<string, string>), cookie: cookies },
      });
    const [first, second] = [await press(), await press()];
    expect(first.status).toBe(303);
    expect(second.status).toBe(303);
    expect(second.headers.get('location')).toMatch(/^\/authorize\?/);
  });

  it('leaves the previous student signed in to their apps', async () => {
    await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    const tokens = await tokensFor(jar, secret);

    const confirm = await jar.follow(authorizeUrl(pkce().challenge));
    await jar.fetch(`${server.url}${new URL(confirm.url).pathname}/switch`, form({}));

    // Handing the computer over is not the previous student signing out.
    expect((await refresh(secret, tokens.refresh_token!)).status).toBe(200);
  });

  it('sends the request back as the app wrote it', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInThroughApp(jar);

    const confirm = await jar.follow(authorizeUrl(pkce().challenge, { prompt: 'consent' }));
    const switched = await jar.fetch(
      `${server.url}${new URL(confirm.url).pathname}/switch`,
      form({}),
    );
    const location = new URL(switched.headers.get('location')!, server.url);
    expect(location.pathname).toBe('/authorize');
    expect(location.searchParams.get('prompt')).toBe('consent');
    expect(location.searchParams.get('state')).toBe('state-123');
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

  it('takes the cookie when the password was typed after the app asked', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    // This is the path a student takes who registers in the middle of a
    // request: the app asks, then the password is typed on our own pages.
    const asked = await jar.follow(authorizeUrl(pkce().challenge, { prompt: 'login' }));
    expect(await asked.text()).toContain('name="identifier"');
    await sleep(1100);
    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));

    const resumed = await jar.follow(asked.url);
    expect(await resumed.text()).toContain('Tak, zaloguj mnie');
  });
});

describe('max_age', () => {
  it('lets a fresh sign-in through and asks again when it is too old', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));

    expect(await nextSignInShows(jar, { max_age: '3600' })).toBe('confirm');
    expect(await nextSignInShows(new CookieJar(), { max_age: '3600' })).toBe('password');
    await sleep(1100);
    expect(await nextSignInShows(jar, { max_age: '0' })).toBe('password');
  });
});

describe('our own login cookie', () => {
  it('is not sent again on every request while it is fresh', async () => {
    await createStudent();
    const jar = new CookieJar();
    await jar.fetch(`${server.url}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));

    const account = await jar.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(account.status).toBe(200);
    expect(account.headers.getSetCookie().some((c) => c.startsWith('gorka_sid='))).toBe(false);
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

  it('refuses a session a request in flight wrote back after the reset', async () => {
    const student = await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInThroughApp(jar);

    // oidc-provider saves every session it loaded at the end of the request,
    // so one that was mid-request during the reset puts its row back.
    const sessions = await prisma.oidcPayload.findMany({
      where: { type: 'Session', payload: { path: ['accountId'], equals: student.id } },
    });
    expect(sessions).toHaveLength(1);

    await sleep(1100);
    await resetPassword();
    await prisma.oidcPayload.createMany({ data: sessions.map(({ id: _id, ...row }) => row) as never });

    expect(await nextSignInShows(jar)).toBe('password');
  });

  it('refuses a refresh token from before the reset, whatever rows came back', async () => {
    const student = await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    const tokens = await tokensFor(jar, secret);

    const rows = await prisma.oidcPayload.findMany({
      where: { payload: { path: ['accountId'], equals: student.id } },
    });

    await sleep(1100);
    await resetPassword();
    await prisma.oidcPayload.createMany({ data: rows.map(({ id: _id, ...row }) => row) as never });

    const refreshed = await refresh(secret, tokens.refresh_token!);
    expect(refreshed.status).toBe(400);
    expect(refreshed.tokens.error).toBe('invalid_grant');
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

