import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, createStudent, pkce } from './helpers/fixtures.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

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

/** Signs in over the real /login route and keeps the session cookie. */
const signIn = async (): Promise<CookieJar> => {
  await createStudent();
  const jar = new CookieJar();
  const response = await jar.fetch(
    `${server.url}/login`,
    form({ identifier: 'jank', password: TEST_PASSWORD }),
  );
  expect(response.status).toBe(303);
  return jar;
};

const json = (jar: CookieJar, path: string, method: string, body?: unknown) =>
  jar.fetch(`${server.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe('POST /dev/apps', () => {
  it('needs a signed-in student', async () => {
    const response = await fetch(`${server.url}/dev/apps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ name: 'Nope', redirectUris: ['https://example.pl/cb'] }),
    });
    expect(response.status).toBe(401);
  });

  it('returns the secret exactly once and stores only a hash of it', async () => {
    const jar = await signIn();

    const created = await json(jar, '/dev/apps', 'POST', {
      name: 'Homework Tracker',
      redirectUris: ['https://homework.example.pl/callback', 'http://localhost:3001/callback'],
    });
    expect(created.status).toBe(201);

    const body = (await created.json()) as Record<string, string> & { redirectUris: string[] };
    expect(body.clientId).toMatch(/^app_[0-9a-f]{24}$/);
    expect(body.client_secret).toBeTruthy();
    expect(body.client_secret!.length).toBeGreaterThanOrEqual(32);
    expect(body.redirectUris).toEqual([
      'https://homework.example.pl/callback',
      'http://localhost:3001/callback',
    ]);

    // Stored as an argon2 hash, and the plaintext is nowhere in the row.
    const stored = await prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: body.clientId! },
    });
    expect(stored.clientSecretHash.startsWith('$argon2id$')).toBe(true);
    expect(stored.clientSecretHash).not.toContain(body.client_secret!);
    expect(await argon2.verify(stored.clientSecretHash, body.client_secret!)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(body.client_secret!);

    // Every later read of the app is secret-free.
    const listed = await json(jar, '/dev/apps', 'GET');
    const list = (await listed.json()) as { apps: Record<string, unknown>[] };
    expect(list.apps).toHaveLength(1);
    expect(JSON.stringify(list.apps)).not.toContain(body.client_secret!);
    expect(list.apps[0]).not.toHaveProperty('client_secret');
    expect(list.apps[0]).not.toHaveProperty('clientSecretHash');
  });

  it('refuses redirect URIs that cannot be matched exactly', async () => {
    const jar = await signIn();

    for (const uri of [
      'https://example.pl/*',
      'https://example.pl/cb#frag',
      'http://example.pl/cb',
      'not-a-url',
      'ftp://example.pl/cb',
      'https://a;b.com/cb',
      'https://a,b.com/cb',
    ]) {
      const response = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris: [uri] });
      expect(response.status, uri).toBe(400);
    }

    const none = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris: [] });
    expect(none.status).toBe(400);
  });
});

describe('the rest of the developer panel', () => {
  const register = async (jar: CookieJar) => {
    const response = await json(jar, '/dev/apps', 'POST', {
      name: 'Homework Tracker',
      redirectUris: ['https://homework.example.pl/callback'],
    });
    return (await response.json()) as Record<string, string>;
  };

  it('lists only the caller\'s own apps', async () => {
    const jar = await signIn();
    await register(jar);

    const other = await prisma.student.create({
      data: {
        email: 'anna.nowak@school.pl',
        username: 'annan',
        displayName: 'Anna Nowak',
        emailVerifiedAt: new Date(),
        passwordHash: await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id }),
      },
    });
    await prisma.oAuthClient.create({
      data: {
        clientId: 'app_someoneelse',
        clientSecretHash: 'x',
        name: 'Not Yours',
        redirectUris: ['https://other.example.pl/cb'],
        ownerStudentId: other.id,
      },
    });

    const listed = await json(jar, '/dev/apps', 'GET');
    const list = (await listed.json()) as { apps: { name: string }[] };
    expect(list.apps.map((app) => app.name)).toEqual(['Homework Tracker']);
  });

  it('edits name, logo and redirect URIs', async () => {
    const jar = await signIn();
    const app = await register(jar);

    const patched = await json(jar, `/dev/apps/${app.id}`, 'PATCH', {
      name: 'Homework Tracker v2',
      logoUrl: 'https://homework.example.pl/logo.png',
      redirectUris: ['https://homework.example.pl/oauth/callback'],
    });
    expect(patched.status).toBe(200);

    const body = (await patched.json()) as Record<string, unknown>;
    expect(body.name).toBe('Homework Tracker v2');
    expect(body.logoUrl).toBe('https://homework.example.pl/logo.png');
    expect(body.redirectUris).toEqual(['https://homework.example.pl/oauth/callback']);
  });

  it('refuses to edit an app owned by someone else', async () => {
    const jar = await signIn();
    const other = await prisma.student.create({
      data: {
        email: 'anna.nowak@school.pl',
        username: 'annan',
        displayName: 'Anna Nowak',
        emailVerifiedAt: new Date(),
        passwordHash: 'x',
      },
    });
    const theirs = await prisma.oAuthClient.create({
      data: {
        clientId: 'app_theirs',
        clientSecretHash: 'x',
        name: 'Theirs',
        redirectUris: ['https://other.example.pl/cb'],
        ownerStudentId: other.id,
      },
    });

    expect((await json(jar, `/dev/apps/${theirs.id}`, 'PATCH', { name: 'Mine now' })).status).toBe(403);
    expect((await json(jar, `/dev/apps/${theirs.id}`, 'DELETE')).status).toBe(403);
  });

  it('rotates the secret and invalidates the old one', async () => {
    const jar = await signIn();
    const app = await register(jar);
    const before = await prisma.oAuthClient.findUniqueOrThrow({ where: { id: app.id! } });

    const rotated = await json(jar, `/dev/apps/${app.id}/rotate-secret`, 'POST');
    expect(rotated.status).toBe(200);
    const body = (await rotated.json()) as Record<string, string>;

    expect(body.client_secret).not.toBe(app.client_secret);
    const after = await prisma.oAuthClient.findUniqueOrThrow({ where: { id: app.id! } });
    expect(after.clientSecretHash).not.toBe(before.clientSecretHash);
    expect(await argon2.verify(after.clientSecretHash, body.client_secret!)).toBe(true);
    expect(await argon2.verify(after.clientSecretHash, app.client_secret!)).toBe(false);
  });

  it('deletes an app', async () => {
    const jar = await signIn();
    const app = await register(jar);

    expect((await json(jar, `/dev/apps/${app.id}`, 'DELETE')).status).toBe(204);
    expect(await prisma.oAuthClient.count()).toBe(0);
  });
});

describe('deleting an app from the panel', () => {
  const register = async (jar: CookieJar) => {
    const response = await json(jar, '/dev/apps', 'POST', {
      name: 'Homework Tracker',
      redirectUris: ['https://homework.example.pl/callback'],
    });
    return (await response.json()) as Record<string, string>;
  };

  it('asks first: a post without confirm shows the page and deletes nothing', async () => {
    const jar = await signIn();
    const app = await register(jar);

    const asked = await jar.fetch(`${server.url}/dev/apps/${app.id}/delete`, form({}));
    expect(asked.status).toBe(200);
    const html = await asked.text();
    expect(html).toContain('Homework Tracker');
    expect(html).toContain(`/dev/apps/${app.id}/delete`);

    expect(await prisma.oAuthClient.count()).toBe(1);
  });

  it('deletes on the confirmed post and sends the browser back to the list', async () => {
    const jar = await signIn();
    const app = await register(jar);

    const deleted = await jar.fetch(
      `${server.url}/dev/apps/${app.id}/delete`,
      form({ confirm: '1' }),
    );
    expect(deleted.status).toBe(303);
    expect(deleted.headers.get('location')).toBe('/dev/apps');
    expect(await prisma.oAuthClient.count()).toBe(0);
  });

  /**
   * Posting `confirm` by hand proves the route. It does not prove the page,
   * and the first version of that page shipped a confirm button that carried
   * no `confirm` field — so it posted straight back to itself and the app
   * could never be deleted by anyone actually clicking it. This submits what
   * the rendered form actually contains.
   */
  it('deletes when the form on the confirmation page is submitted as rendered', async () => {
    const jar = await signIn();
    const app = await register(jar);

    const page = await (await jar.fetch(`${server.url}/dev/apps/${app.id}/delete`, form({}))).text();

    const action = /<form[^>]*action="([^"]*\/delete)"/.exec(page)?.[1];
    expect(action).toBe(`/dev/apps/${app.id}/delete`);

    const fields: Record<string, string> = {};
    for (const [, name, value] of page.matchAll(
      /<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g,
    )) {
      fields[name] = value;
    }
    expect(fields).toHaveProperty('confirm');

    const submitted = await jar.fetch(`${server.url}${action}`, form(fields));
    expect(submitted.status).toBe(303);
    expect(await prisma.oAuthClient.count()).toBe(0);
  });

  it('will not delete an app owned by someone else, confirmed or not', async () => {
    const jar = await signIn();
    const other = await prisma.student.create({
      data: {
        email: 'anna.nowak@school.pl',
        username: 'annan',
        displayName: 'Anna Nowak',
        emailVerifiedAt: new Date(),
        passwordHash: 'x',
      },
    });
    const theirs = await prisma.oAuthClient.create({
      data: {
        clientId: 'app_theirs',
        clientSecretHash: 'x',
        name: 'Theirs',
        redirectUris: ['https://other.example.pl/cb'],
        ownerStudentId: other.id,
      },
    });

    // The confirmation page must not show somebody else's app either, however
    // briefly — it names the app and lists its redirect URIs.
    expect((await jar.fetch(`${server.url}/dev/apps/${theirs.id}/delete`, form({}))).status).toBe(
      403,
    );
    expect(
      (await jar.fetch(`${server.url}/dev/apps/${theirs.id}/delete`, form({ confirm: '1' })))
        .status,
    ).toBe(403);
    expect(await prisma.oAuthClient.count()).toBe(1);
  });

  it('refuses a first-party app and says so in the panel', async () => {
    const jar = await signIn();
    const app = await register(jar);
    await prisma.oAuthClient.update({
      where: { id: app.id! },
      data: { isFirstParty: true },
    });

    const refused = await jar.fetch(
      `${server.url}/dev/apps/${app.id}/delete`,
      form({ confirm: '1' }),
    );
    expect(refused.status).toBe(403);
    // The panel comes back with the reason on it, not the generic error page.
    expect(await refused.text()).toContain('administrator');
    expect(await prisma.oAuthClient.count()).toBe(1);
  });
});

describe('a registered app at /authorize', () => {
  it('accepts the registered redirect_uri and refuses anything else', async () => {
    const jar = await signIn();
    const created = await json(jar, '/dev/apps', 'POST', {
      name: 'Homework Tracker',
      redirectUris: ['https://homework.example.pl/callback'],
    });
    const app = (await created.json()) as Record<string, string>;

    const authorize = (redirectUri: string): string =>
      `${server.url}/authorize?${new URLSearchParams({
        client_id: app.clientId!,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: 'openid profile',
        state: 'abc',
        code_challenge: pkce().challenge,
        code_challenge_method: 'S256',
      }).toString()}`;

    const good = await fetch(authorize('https://homework.example.pl/callback'), {
      redirect: 'manual',
    });
    expect(good.status).toBe(303);
    expect(good.headers.get('location')).toMatch(/^\/interaction\//);

    // An unregistered URI is never redirected to, so the error stays here.
    for (const bad of [
      'https://homework.example.pl/callback2',
      'https://homework.example.pl/',
      'https://attacker.example/callback',
      'http://homework.example.pl/callback',
    ]) {
      const response = await fetch(authorize(bad), { redirect: 'manual' });
      expect(response.status, bad).toBe(400);
      expect(response.headers.get('location'), bad).toBeNull();
    }
  });
});
