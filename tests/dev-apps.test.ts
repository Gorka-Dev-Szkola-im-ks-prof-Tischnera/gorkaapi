import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { prisma } from '../src/db.js';
import { verifyClientSecret } from '../src/lib/client-secret.js';
import { translate, type Lang } from '../src/lib/i18n.js';
import { MAX_REDIRECT_URIS } from '../src/services/apps.js';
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

    // Stored as a SHA-256 digest, and the plaintext is nowhere in the row.
    const stored = await prisma.oAuthClient.findUniqueOrThrow({
      where: { clientId: body.clientId! },
    });
    expect(stored.clientSecretHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(stored.clientSecretHash).not.toContain(body.client_secret!);
    expect((await verifyClientSecret(stored.clientSecretHash, body.client_secret!)).ok).toBe(true);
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
    ]) {
      const response = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris: [uri] });
      expect(response.status, uri).toBe(400);
    }

    const none = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris: [] });
    expect(none.status).toBe(400);
  });

  it('takes plain http on a local network address, so an app can be tried from a phone', async () => {
    const jar = await signIn();
    const uris = [
      'http://192.168.1.20:3000/callback',
      'http://10.0.0.5/callback',
      'http://172.16.0.2:8080/callback',
      'http://172.31.255.254/callback',
      'http://127.0.0.2:3001/callback',
    ];
    const response = await json(jar, '/dev/apps', 'POST', { name: 'Na telefonie', redirectUris: uris });
    expect(response.status).toBe(201);
    expect(((await response.json()) as { redirectUris: string[] }).redirectUris).toEqual(uris);
  });

  it('still wants https on every address that is not local', async () => {
    const jar = await signIn();
    for (const uri of [
      'http://172.32.0.1/callback',
      'http://172.15.0.1/callback',
      'http://192.169.1.1/callback',
      'http://8.8.8.8/callback',
      'http://192.168.1.1.example.pl/callback',
      'http://gorka.local/callback',
    ]) {
      const response = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris: [uri] });
      expect(response.status, uri).toBe(400);
    }
  });

  /**
   * The panel translates each refusal, but the JSON answer is the API: the
   * same code and English message as always, and nothing added beside them.
   */
  it('answers a refused redirect URI with the code and the English message only', async () => {
    const jar = await signIn();
    const tooMany = Array.from(
      { length: MAX_REDIRECT_URIS + 1 },
      (_, i) => `https://example.pl/cb${i}`,
    );

    const cases: [string[], string][] = [
      [['https://example.pl/*'], 'Wildcards are not allowed: https://example.pl/*'],
      [['not-a-url'], 'Not an absolute URL: not-a-url'],
      [
        ['https://example.pl/cb#frag'],
        'A redirect URI cannot have a fragment: https://example.pl/cb#frag',
      ],
      [['ftp://example.pl/cb'], 'Only http and https are supported: ftp://example.pl/cb'],
      [
        ['http://zla.example.pl/cb'],
        'Plain http is only allowed on localhost and local network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Use https for zla.example.pl.',
      ],
      [[], 'Register at least one redirect URI.'],
      [tooMany, `At most ${MAX_REDIRECT_URIS} redirect URIs.`],
      [['https://example.pl/cb', 'https://example.pl/cb'], 'The same redirect URI is listed twice.'],
    ];

    for (const [redirectUris, message] of cases) {
      const response = await json(jar, '/dev/apps', 'POST', { name: 'Bad', redirectUris });
      expect(response.status, message).toBe(400);
      expect(await response.json(), message).toEqual({ error: 'invalid_redirect_uri', message });
    }
  });
});

describe('refusing the register form in the page language', () => {
  /** Posts the panel's form as a browser would and returns the alert's text. */
  const refused = async (
    jar: CookieJar,
    lang: Lang,
    fields: Record<string, string>,
  ): Promise<string | undefined> => {
    const response = await jar.fetch(`${server.url}/dev/apps?lang=${lang}`, form(fields));
    expect(response.status).toBe(400);
    return /<p class="alert"[^>]*>([^<]*)<\/p>/.exec(await response.text())?.[1];
  };

  /**
   * The Polish line, and not the English one: a missing Polish entry falls
   * back to English and would otherwise pass unnoticed.
   */
  const expectPolish = (
    alert: string | undefined,
    key: string,
    params?: Record<string, string | number>,
  ): void => {
    expect(alert, key).toBe(translate('pl', key, params));
    expect(alert, key).not.toBe(translate('en', key, params));
  };

  it('explains plain http in Polish on the Polish page', async () => {
    const jar = await signIn();

    const alert = await refused(jar, 'pl', {
      name: 'Zła apka',
      redirectUris: 'http://zla.example.pl/cb',
    });
    expect(alert).toBe('Zwykłe http jest dozwolone tylko na localhost i adresach z sieci lokalnej (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Użyj https dla zla.example.pl.');
  });

  it('has a Polish line for every reason a redirect URI is refused', async () => {
    const jar = await signIn();
    const lines = (...uris: string[]): string => uris.join('\r\n');
    const tooMany = Array.from(
      { length: MAX_REDIRECT_URIS + 1 },
      (_, i) => `https://example.pl/cb${i}`,
    );

    const cases: [string, string, Record<string, string | number>?][] = [
      ['https://example.pl/*', 'wildcard', { uri: 'https://example.pl/*' }],
      ['not-a-url', 'not_absolute', { uri: 'not-a-url' }],
      ['https://example.pl/cb#frag', 'fragment', { uri: 'https://example.pl/cb#frag' }],
      ['ftp://example.pl/cb', 'scheme', { uri: 'ftp://example.pl/cb' }],
      ['http://zla.example.pl/cb', 'plain_http', { host: 'zla.example.pl' }],
      ['', 'none'],
      [lines(...tooMany), 'too_many', { max: MAX_REDIRECT_URIS }],
      [lines('https://example.pl/cb', 'https://example.pl/cb'), 'duplicate'],
    ];

    for (const [redirectUris, reason, params] of cases) {
      const alert = await refused(jar, 'pl', { name: 'Zła apka', redirectUris });
      expectPolish(alert, `error.invalid_redirect_uri.${reason}`, params);
    }
    expect(await prisma.oAuthClient.count()).toBe(0);
  });

  it('says what is wrong with the other fields in Polish too', async () => {
    const jar = await signIn();
    const good = 'https://example.pl/cb';

    expectPolish(await refused(jar, 'pl', { name: '   ', redirectUris: good }), 'dev.nameRequired');
    // A hand-made post can leave a field out entirely.
    expectPolish(await refused(jar, 'pl', { redirectUris: good }), 'dev.nameRequired');
    expectPolish(
      await refused(jar, 'pl', { name: 'x'.repeat(81), redirectUris: good }),
      'dev.nameTooLong',
      { max: 80 },
    );
    expectPolish(
      await refused(jar, 'pl', { name: 'Apka', logoUrl: 'nie-url', redirectUris: good }),
      'dev.logoInvalid',
    );
    expectPolish(await refused(jar, 'pl', { name: 'Apka' }), 'error.invalid_redirect_uri.none');
    expect(await prisma.oAuthClient.count()).toBe(0);
  });

  it('stays in English on the English page', async () => {
    const jar = await signIn();

    expect(
      await refused(jar, 'en', { name: 'Bad app', redirectUris: 'http://zla.example.pl/cb' }),
    ).toBe('Plain http is only allowed on localhost and local network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Use https for zla.example.pl.');
    expect(await refused(jar, 'en', { name: '', redirectUris: 'https://example.pl/cb' })).toBe(
      'Give the app a name.',
    );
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
    expect((await verifyClientSecret(after.clientSecretHash, body.client_secret!)).ok).toBe(true);
    expect((await verifyClientSecret(after.clientSecretHash, app.client_secret!)).ok).toBe(false);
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
   * no `confirm` field, so it posted straight back to itself and the app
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
    for (const [, name = '', value = ''] of page.matchAll(
      /<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g,
    )) {
      if (name !== undefined) fields[name] = value ?? '';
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
    // briefly: it names the app and lists its redirect URIs.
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

describe('the panel in a browser', () => {
  const page = async (jar: CookieJar, path = '/dev/apps'): Promise<string> =>
    (await jar.fetch(`${server.url}${path}`, { headers: { accept: 'text/html' } })).text();

  it('shows the secret once, ready to paste, and that secret is the real one', async () => {
    const jar = await signIn();

    const created = await jar.fetch(
      `${server.url}/dev/apps`,
      form({ name: 'Homework Tracker', redirectUris: 'https://homework.example.pl/callback' }),
    );
    expect(created.status).toBe(201);
    const html = await created.text();

    // The browser lands on the secret: the form posts to #result.
    expect(html).toMatch(/<section class="secret" id="result"/);
    const secret = /secret__value--hot">([^<]+)</.exec(html)?.[1];
    expect(secret).toBeTruthy();

    // The .env block carries the same pair, under the names the docs use.
    const stored = await prisma.oAuthClient.findFirstOrThrow();
    const text = html.replace(/<[^>]+>/g, '');
    expect(text).toContain(`GORKA_CLIENT_ID=${stored.clientId}`);
    expect(text).toContain(`GORKA_CLIENT_SECRET=${secret}`);
    expect((await verifyClientSecret(stored.clientSecretHash, secret!)).ok).toBe(true);

    // And the next visit has no trace of it.
    const later = await page(jar);
    expect(later).toContain('Homework Tracker');
    expect(later).not.toContain(secret!);
    expect(later).not.toContain('id="result"');
  });

  it('keeps what was typed when the form is refused, with the reason on the form', async () => {
    const jar = await signIn();

    const refused = await jar.fetch(
      `${server.url}/dev/apps`,
      form({
        name: 'Homework Tracker',
        logoUrl: 'https://homework.example.pl/logo.png',
        redirectUris: 'http://homework.example.pl/callback',
      }),
    );
    expect(refused.status).toBe(400);
    const html = await refused.text();

    expect(html).toMatch(/<p class="alert" role="alert" id="result">[^<]*https/);
    expect(html).toContain('value="Homework Tracker"');
    expect(html).toContain('value="https://homework.example.pl/logo.png"');
    expect(html).toMatch(/>http:\/\/homework\.example\.pl\/callback<\/textarea>/);
    expect(await prisma.oAuthClient.count()).toBe(0);
  });

  it('escapes what was typed back into the form', async () => {
    const jar = await signIn();

    const refused = await jar.fetch(
      `${server.url}/dev/apps`,
      form({ name: '"><script>x</script>', redirectUris: '</textarea><b>no</b>' }),
    );
    const html = await refused.text();
    expect(html).not.toContain('<script>x</script>');
    expect(html).not.toContain('<b>no</b>');
  });

  it('offers no delete button on a first-party app it would refuse to delete', async () => {
    const jar = await signIn();
    const app = await prisma.oAuthClient.create({
      data: {
        clientId: 'app_firstparty',
        clientSecretHash: 'x',
        name: 'GorkaAPI',
        redirectUris: ['https://gorkaapi.example.pl/cb'],
        isFirstParty: true,
        ownerStudentId: (await prisma.student.findFirstOrThrow()).id,
      },
    });

    const html = await page(jar);
    expect(html).toContain('app_firstparty');
    expect(html).toContain(`/dev/apps/${app.id}/rotate-secret`);
    expect(html).not.toContain(`/dev/apps/${app.id}/delete`);
  });

  it('shows a logo only from https, and always keeps the letter under it', async () => {
    const jar = await signIn();
    const owner = await prisma.student.findFirstOrThrow();
    for (const [clientId, logoUrl] of [
      ['app_https', 'https://cdn.example.pl/a.png'],
      ['app_http', 'http://cdn.example.pl/b.png'],
    ] as const) {
      await prisma.oAuthClient.create({
        data: {
          clientId,
          clientSecretHash: 'x',
          name: clientId,
          logoUrl,
          redirectUris: ['https://x.example.pl/cb'],
          ownerStudentId: owner.id,
        },
      });
    }

    const html = await page(jar);
    expect(html).toContain('src="https://cdn.example.pl/a.png"');
    expect(html).not.toContain('http://cdn.example.pl/b.png');
    expect(html.match(/class="avatar__letter">A</g)).toHaveLength(2);
  });
});
