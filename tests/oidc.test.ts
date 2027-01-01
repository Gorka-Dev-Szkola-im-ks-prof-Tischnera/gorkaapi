import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, nextHop, startTestServer, type TestServer } from './helpers/server.js';

let server: TestServer;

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
});

const authorizeUrl = (params: Record<string, string>): string =>
  `${server.url}/authorize?${new URLSearchParams(params).toString()}`;

const baseParams = (challenge?: string): Record<string, string> => ({
  client_id: 'test-client',
  response_type: 'code',
  redirect_uri: REDIRECT_URI,
  scope: 'openid profile email class',
  state: 'state-123',
  ...(challenge ? { code_challenge: challenge, code_challenge_method: 'S256' } : {}),
});

describe('discovery', () => {
  it('publishes a valid configuration document', async () => {
    const response = await fetch(`${server.url}/.well-known/openid-configuration`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.issuer).toBe(server.url);
    expect(body.authorization_endpoint).toBe(`${server.url}/authorize`);
    expect(body.token_endpoint).toBe(`${server.url}/token`);
    expect(body.userinfo_endpoint).toBe(`${server.url}/userinfo`);
    expect(body.jwks_uri).toBe(`${server.url}/jwks`);
    expect(body.code_challenge_methods_supported).toEqual(['S256']);
    expect(body.id_token_signing_alg_values_supported).toContain('RS256');
    expect(body.scopes_supported).toEqual(
      expect.arrayContaining(['openid', 'profile', 'email', 'class', 'offline_access']),
    );
    expect(body.grant_types_supported).toEqual(
      expect.arrayContaining(['authorization_code', 'refresh_token']),
    );
  });

  it('serves the public half of the signing key and nothing else', async () => {
    const response = await fetch(`${server.url}/jwks`);
    expect(response.status).toBe(200);

    const body = (await response.json()) as { keys: Record<string, unknown>[] };
    expect(body.keys).toHaveLength(1);
    expect(body.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    expect(body.keys[0]).toHaveProperty('kid');
    // Private material must never leave the process.
    for (const secret of ['d', 'p', 'q', 'dp', 'dq', 'qi']) {
      expect(body.keys[0]).not.toHaveProperty(secret);
    }
  });
});

describe('PKCE enforcement', () => {
  beforeEach(async () => {
    await createClient();
  });

  it('rejects an authorization request with no code_challenge', async () => {
    const response = await fetch(authorizeUrl(baseParams()), { redirect: 'manual' });
    expect(response.status).toBe(303);

    const location = new URL(response.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('error_description')).toContain('PKCE');
    expect(location.searchParams.get('state')).toBe('state-123');
  });

  it('rejects code_challenge_method=plain', async () => {
    const params = baseParams('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH');
    params.code_challenge_method = 'plain';

    const response = await fetch(authorizeUrl(params), { redirect: 'manual' });
    const location = new URL(response.headers.get('location')!);
    expect(location.searchParams.get('error')).toBe('invalid_request');
  });

  it('accepts a request that carries an S256 challenge', async () => {
    const response = await fetch(authorizeUrl(baseParams(pkce().challenge)), { redirect: 'manual' });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toMatch(/^\/interaction\//);
  });
});

describe('redirect_uri matching', () => {
  beforeEach(async () => {
    await createClient({ redirectUris: [REDIRECT_URI] });
  });

  it('refuses a redirect_uri that is not registered', async () => {
    const params = baseParams(pkce().challenge);
    params.redirect_uri = 'http://evil.example/callback';

    const response = await fetch(authorizeUrl(params), { redirect: 'manual' });
    // Never redirect to an unregistered URI, so the error stays on the provider.
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
  });

  it('refuses a prefix of a registered redirect_uri', async () => {
    for (const attempt of [
      'http://localhost:3001/callback/../evil',
      'http://localhost:3001/callback2',
      'http://localhost:3001/CALLBACK',
      'http://localhost:3001/callback?x=1',
      'http://localhost:3001',
      'https://localhost:3001/callback',
    ]) {
      const params = baseParams(pkce().challenge);
      params.redirect_uri = attempt;
      const response = await fetch(authorizeUrl(params), { redirect: 'manual' });
      expect(response.status, attempt).toBe(400);
    }
  });

  it('accepts the exact registered redirect_uri', async () => {
    const response = await fetch(authorizeUrl(baseParams(pkce().challenge)), { redirect: 'manual' });
    expect(response.status).toBe(303);
  });

  it('accepts plain http on a local network address the app registered', async () => {
    await createClient({ clientId: 'lan-client', redirectUris: ['http://192.168.1.20:3000/callback'] });
    const response = await fetch(
      authorizeUrl({
        ...baseParams(pkce().challenge),
        client_id: 'lan-client',
        redirect_uri: 'http://192.168.1.20:3000/callback',
      }),
      { redirect: 'manual' },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toMatch(/\/interaction\//);
  });
});

/**
 * oidc-provider draws its own error and logout pages. A student sent here by
 * a broken app used to land on an English list of OAuth error codes.
 */
describe('the pages oidc-provider draws itself', () => {
  it('explains a bad redirect_uri in Polish and folds the raw error away', async () => {
    await createClient();
    const response = await fetch(
      authorizeUrl({ ...baseParams(pkce().challenge), redirect_uri: 'https://evil.example/cb' }),
    );
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('<html lang="pl">');
    expect(html).toContain('Nie udało się zalogować');
    expect(html).toContain('nie ma w jej ustawieniach');
    expect(html).toMatch(/<details class="disclosure">[\s\S]*invalid_redirect_uri/);
    expect(html).not.toContain('Sign in failed');
  });

  it('speaks English to a browser that asks for it', async () => {
    await createClient();
    const response = await fetch(
      authorizeUrl({ ...baseParams(pkce().challenge), redirect_uri: 'https://evil.example/cb' }),
      { headers: { 'accept-language': 'en-GB,en;q=0.9' } },
    );
    const html = await response.text();
    expect(html).toContain('Sign-in did not work');
  });

  it('says "signed out" in Polish once the sign-out went through', async () => {
    await createClient();
    const jar = new CookieJar();
    // No session in this browser, so oidc-provider skips the question and
    // posts its own form straight on.
    const page = await jar.follow(`${server.url}/session/end?client_id=test-client`);
    const xsrf = /name="xsrf" value="([^"]+)"/.exec(await page.text())?.[1];
    const done = await jar.follow(`${server.url}/session/end/confirm`, form({ xsrf: xsrf!, logout: 'yes' }));
    const html = await done.text();
    expect(html).toContain('Wylogowano');
    expect(html).not.toContain('Sign-out Success');
  });
});

describe('the full authorization code flow', () => {
  it('runs login, consent, code exchange and userinfo end to end', async () => {
    const student = await createStudent();
    const { secret } = await createClient();
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();

    // 1. The client sends the browser to /authorize.
    const authorize = await jar.follow(authorizeUrl(baseParams(challenge)));
    expect(authorize.status).toBe(200);
    const loginPage = await authorize.text();
    expect(loginPage).toContain('name="identifier"');

    const interactionPath = new URL(authorize.url).pathname;
    expect(interactionPath).toMatch(/^\/interaction\//);

    // 2. The student signs in on the interaction page.
    const afterLogin = await jar.follow(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    expect(afterLogin.status).toBe(200);
    // The UI is Polish by default, so the consent screen is asserted in Polish.
    const consentPage = await afterLogin.text();
    expect(consentPage).toContain('Co zobaczy <em>apka</em>');
    expect(consentPage).toContain('Zobaczyć Twoją nazwę i nazwę użytkownika');
    expect(consentPage).toContain('Zobaczyć Twoją klasę');
    expect(consentPage).toContain('Zezwól');
    // Each permission comes with the student's own data, so it can be checked.
    expect(consentPage).toContain('Jan Kowalski, jank');

    // 3. The student approves. The last hop is the redirect back to the client,
    //    which is not our server, so stop following before it.
    const consentPath = new URL(afterLogin.url).pathname;
    const approve = await jar.fetch(`${server.url}${consentPath}/confirm`, form({}));
    expect(approve.status).toBe(200);

    let location = new URL((await nextHop(approve))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        throw new Error(`authorization stalled at ${location.pathname} with ${next.status}`);
      }
      location = new URL(next.headers.get('location')!, server.url);
    }

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('state')).toBe('state-123');
    expect(location.searchParams.get('iss')).toBe(server.url);
    const code = location.searchParams.get('code');
    expect(code).toBeTruthy();

    // 4. The client exchanges the code, proving it holds the verifier.
    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });

    expect(tokenResponse.status).toBe(200);
    const tokens = (await tokenResponse.json()) as Record<string, string>;
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.id_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    const idTokenPayload = JSON.parse(
      Buffer.from(tokens.id_token!.split('.')[1]!, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(idTokenPayload.iss).toBe(server.url);
    expect(idTokenPayload.aud).toBe('test-client');
    expect(idTokenPayload.sub).toBe(student.id);

    // 5. userinfo carries the claims the granted scopes allow.
    const userinfo = await fetch(`${server.url}/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(userinfo.status).toBe(200);
    expect(await userinfo.json()).toEqual({
      sub: student.id,
      username: 'jank',
      displayName: 'Jan Kowalski',
      email: 'jan.kowalski@school.pl',
      email_verified: true,
      class: '3b',
      class_verified: false,
      role: 'STUDENT',
      graduated: false,
    });

    // 6. The code is single use.
    const replay = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });
    expect(replay.status).toBe(400);
    expect((await replay.json()) as Record<string, string>).toMatchObject({
      error: 'invalid_grant',
    });
  });

  it('refuses the code when the verifier does not match the challenge', async () => {
    await createStudent();
    const { secret } = await createClient();
    const { challenge } = pkce();
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(challenge)));
    const interactionPath = new URL(authorize.url).pathname;
    const afterLogin = await jar.follow(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );

    const consentPath = new URL(afterLogin.url).pathname;
    const approve = await jar.fetch(`${server.url}${consentPath}/confirm`, form({}));

    let location = new URL((await nextHop(approve))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      location = new URL(next.headers.get('location')!, server.url);
    }
    const code = location.searchParams.get('code')!;

    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: 'a-completely-different-verifier-value-padded-out',
      }).toString(),
    });

    expect(tokenResponse.status).toBe(400);
    expect((await tokenResponse.json()) as Record<string, string>).toMatchObject({
      error: 'invalid_grant',
    });
  });

  it('refuses the code when the client secret is wrong', async () => {
    await createStudent();
    await createClient();
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(challenge)));
    const interactionPath = new URL(authorize.url).pathname;
    const afterLogin = await jar.follow(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    const consentPath = new URL(afterLogin.url).pathname;
    const approve = await jar.fetch(`${server.url}${consentPath}/confirm`, form({}));

    let location = new URL((await nextHop(approve))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      location = new URL(next.headers.get('location')!, server.url);
    }
    const code = location.searchParams.get('code')!;

    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', 'not-the-secret'),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });

    expect(tokenResponse.status).toBe(401);
    expect((await tokenResponse.json()) as Record<string, string>).toMatchObject({
      error: 'invalid_client',
    });
  });
});

describe('first-party clients', () => {
  it('skips the consent screen but still asks the student to sign in', async () => {
    const student = await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();

    // 1. Being first party buys nothing before the student has proved who they
    //    are, so /authorize still lands on the login page.
    const authorize = await jar.follow(authorizeUrl(baseParams(challenge)));
    expect(authorize.status).toBe(200);
    expect(await authorize.text()).toContain('name="identifier"');

    const interactionPath = new URL(authorize.url).pathname;
    expect(interactionPath).toMatch(/^\/interaction\//);

    // 2. Signing in is the last thing asked of the student: from here the
    //    provider should redirect straight through to the client.
    const afterLogin = await jar.fetch(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    expect(afterLogin.status).toBe(200);

    // Every hop that stops on a page instead of redirecting is kept, so the
    // assertion below is about what the student was actually shown.
    const pagesShown: string[] = [];
    let location = new URL((await nextHop(afterLogin))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        pagesShown.push(await next.text());
        break;
      }
      location = new URL(next.headers.get('location')!, server.url);
    }

    for (const page of pagesShown) expect(page).not.toContain('Zezwól');
    expect(pagesShown).toHaveLength(0);

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('state')).toBe('state-123');
    const code = location.searchParams.get('code');
    expect(code).toBeTruthy();

    // 3. The auto-granted scopes have to be the ones the consent screen would
    //    have granted, or the client would get a thinner /userinfo than the
    //    same request through the normal path.
    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });

    expect(tokenResponse.status).toBe(200);
    const tokens = (await tokenResponse.json()) as Record<string, string>;
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.id_token).toBeTruthy();

    const userinfo = await fetch(`${server.url}/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(userinfo.status).toBe(200);
    expect(await userinfo.json()).toEqual({
      sub: student.id,
      username: 'jank',
      displayName: 'Jan Kowalski',
      email: 'jan.kowalski@school.pl',
      email_verified: true,
      class: '3b',
      class_verified: false,
      role: 'STUDENT',
      graduated: false,
    });
  });

  it('still shows the consent screen to a client that is not first party', async () => {
    await createStudent();
    await createClient({ isFirstParty: false });
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(authorize.url).pathname;

    const afterLogin = await jar.follow(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    expect(afterLogin.status).toBe(200);
    expect(new URL(afterLogin.url).pathname).toMatch(/^\/interaction\//);
    expect(await afterLogin.text()).toContain('Zezwól');
  });
});

/**
 * Chrome enforces `form-action` on every hop of a form submission's redirect
 * chain, including the ones after the client's callback. An app whose callback
 * went on to `listingapp://auth` left the student on our page with the code
 * already spent, and the second press reported an expired request. The forms
 * are therefore answered with a page that refreshes, never with a redirect.
 */
describe('leaving a form on an interaction page for the app', () => {
  const formAction = (response: Response): string =>
    (response.headers.get('content-security-policy') ?? '')
      .split(';')
      .map((directive) => directive.trim())
      .find((directive) => directive.toLowerCase().startsWith('form-action')) ?? '';

  const expectRefresh = async (response: Response): Promise<void> => {
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    const next = new URL((await nextHop(response))!);
    expect(next.origin).toBe(server.url);
    expect(next.pathname).toMatch(/^\/authorize\//);
    // The same address as a link, for a browser that ignores the refresh.
    expect(await response.text()).toContain(`href="${next.toString()}"`);
  };

  it('answers login, confirm, continue and abort with a refresh, not a redirect', async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();
    const start = async (): Promise<string> => {
      const page = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
      return `${server.url}${new URL(page.url).pathname}`;
    };

    const login = await jar.fetch(`${await start()}/login`, form({ identifier: 'jank', password: TEST_PASSWORD }));
    const consent = await jar.follow((await nextHop(login))!);
    await expectRefresh(login);

    const consentUrl = `${server.url}${new URL(consent.url).pathname}`;
    const approved = await jar.fetch(`${consentUrl}/confirm`, form({}));
    const toApp = await jar.fetch((await nextHop(approved))!);
    await expectRefresh(approved);
    expect(toApp.headers.get('location')).toMatch(/^http:\/\/localhost:3001\/callback\?code=/);

    await expectRefresh(await jar.fetch(`${await start()}/continue`, form({})));
    await expectRefresh(await jar.fetch(`${await start()}/abort`, form({})));
  });

  it('gives an impatient second click nothing to land on', async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();
    const page = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const login = await jar.fetch(
      `${server.url}${new URL(page.url).pathname}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    const html = await login.text();
    const body = html.slice(html.indexOf('<main'));
    // One link, for a browser that ignores the refresh, and no button.
    expect(body.match(/<a\b/g)).toHaveLength(1);
    expect(body).toMatch(/<p class="win__late">[^<]*<a href="[^"]*\/authorize\//);
    expect(body).not.toMatch(/<button|<form/);

    // That link waits ten seconds, whatever the motion settings say.
    const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.win__late \{[^}]*visibility: hidden;[^}]*animation: late-show 1ms linear 10s forwards;/);
    expect(css).toMatch(/body \.win \.win__late \{\s*animation-delay: 10s !important;/);
  });

  it('survives a double click that arrives before the browser has moved on', async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();
    const page = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const action = `${server.url}${new URL(page.url).pathname}/login`;
    const body = { identifier: 'jank', password: TEST_PASSWORD };

    await jar.fetch(action, form(body));
    const second = await jar.fetch(action, form(body));
    await expectRefresh(second);
  });

  it("keeps form-action at 'self', also after a wrong password", async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();
    const page = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    expect(formAction(page)).toBe("form-action 'self'");

    const failed = await jar.fetch(
      `${server.url}${new URL(page.url).pathname}/login`,
      form({ identifier: 'jank', password: 'not the password' }),
    );
    expect(failed.status).toBe(401);
    expect(formAction(failed)).toBe("form-action 'self'");
    // The app being signed in to must not vanish from the heading on a retry.
    expect(await failed.text()).toContain('Test Client');
  });
});

describe('"To nie Ty?" on the consent screen', () => {
  it('starts the same request over for someone else', async () => {
    await createStudent();
    await createStudent({ email: 'nowak.ola@school.pl', username: 'olan', displayName: 'Ola Nowak' });
    await createClient();
    const jar = new CookieJar();
    const consentAs = async (loginUrl: string, identifier: string): Promise<Response> =>
      jar.follow(`${server.url}${new URL(loginUrl).pathname}/login`, form({ identifier, password: TEST_PASSWORD }));

    const first = await consentAs((await jar.follow(authorizeUrl(baseParams(pkce().challenge)))).url, 'jank');
    const html = await first.text();
    const action = `${new URL(first.url).pathname}/switch`;
    expect(html).toContain(`action="${action}"`);
    expect(html).toContain('To nie Ty?');

    const again = await jar.follow(`${server.url}${action}`, form({}));
    const login = await again.text();
    expect(login).toContain('name="identifier"');
    expect(login).toContain('Test Client');
    expect(login).not.toContain('Jan Kowalski');

    const second = await consentAs(again.url, 'olan');
    expect(await second.text()).toContain('Ola Nowak, olan');
    const resume = await nextHop(
      await jar.fetch(`${server.url}${new URL(second.url).pathname}/confirm`, form({})),
    );
    const back = new URL((await nextHop(await jar.fetch(resume!)))!);
    expect(back.origin + back.pathname).toBe(REDIRECT_URI);
    expect(back.searchParams.get('code')).toBeTruthy();
    expect(back.searchParams.get('state')).toBe('state-123');
  });
});

/**
 * An app that opens the sign-in in a popup waits for its callback page in
 * that popup to report back through `window.opener`. Helmet's default
 * `Cross-Origin-Opener-Policy: same-origin` cut that link the moment the
 * popup reached GorkaAPI: the popup finished the sign-in, could not find the
 * app that opened it, and the app never heard back. Every page on the way
 * through a sign-in has to leave the opener alone.
 */
describe('Cross-Origin-Opener-Policy for sign-in popups', () => {
  const coop = (response: Response): string | null => response.headers.get('cross-origin-opener-policy');

  it('leaves the opener alone on /authorize and its redirect', async () => {
    await createClient();
    const response = await fetch(authorizeUrl(baseParams(pkce().challenge)), { redirect: 'manual' });
    expect(response.status).toBe(303);
    expect(coop(response)).toBe('unsafe-none');
  });

  it('leaves it alone on the login and consent screens', async () => {
    await createStudent();
    await createClient({ isFirstParty: false });
    const jar = new CookieJar();

    const login = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    expect(coop(login)).toBe('unsafe-none');

    const consent = await jar.follow(
      `${server.url}${new URL(login.url).pathname}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    expect(await consent.text()).toContain('Zezwól');
    expect(coop(consent)).toBe('unsafe-none');
  });

  it('leaves it alone on the detours a student can take mid sign-in', async () => {
    for (const path of ['/login', '/register', '/pomoc', '/forgot-password', '/terms']) {
      const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
      expect(coop(response), path).toBe('unsafe-none');
    }
  });

  it('keeps full isolation on the account page and the developer panel', async () => {
    for (const path of ['/', '/account', '/dev/apps']) {
      const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
      expect(coop(response), path).toBe('same-origin');
    }
  });
});

/**
 * The screen that stands between "a page pointed a window at /authorize" and
 * "an app has this student's identity". Before it existed, a student with a
 * session here signed in to a first-party app with nothing on screen at all.
 */
describe('confirming a sign-in the session answered on its own', () => {
  /** Runs one whole authorization, leaving the session cookie in the jar. */
  const signInOnce = async (jar: CookieJar): Promise<URL> => {
    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(authorize.url).pathname;
    const afterLogin = await jar.fetch(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );

    let location = new URL((await nextHop(afterLogin))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        throw new Error(`stopped on a page at ${location.pathname}`);
      }
      location = new URL(next.headers.get('location')!, server.url);
    }
    return location;
  };

  it('does not ask again when the password was just typed', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();

    const landed = await signInOnce(jar);
    expect(landed.origin + landed.pathname).toBe(REDIRECT_URI);
    expect(landed.searchParams.get('code')).toBeTruthy();
  });

  it('asks before handing the account over on the next authorization', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInOnce(jar);

    // The session alone used to carry this the whole way to the client.
    const second = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    expect(second.status).toBe(200);
    expect(new URL(second.url).pathname).toMatch(/^\/interaction\//);

    const page = await second.text();
    expect(page).toContain('Tak, zaloguj mnie');
    expect(page).toContain('Test Client');
    expect(page).toContain('Jan Kowalski');
  });

  it('goes through once the student presses the button', async () => {
    const student = await createStudent();
    const { secret } = await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInOnce(jar);

    const { verifier, challenge } = pkce();
    const second = await jar.follow(authorizeUrl(baseParams(challenge)));
    const interactionPath = new URL(second.url).pathname;

    const confirmed = await jar.fetch(`${server.url}${interactionPath}/continue`, form({}));
    expect(confirmed.status).toBe(200);

    let location = new URL((await nextHop(confirmed))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        throw new Error(`stopped on a page at ${location.pathname}`);
      }
      location = new URL(next.headers.get('location')!, server.url);
    }

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    const code = location.searchParams.get('code');
    expect(code).toBeTruthy();

    // The code minted this way has to be worth exactly what the first one was.
    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenResponse.status).toBe(200);
    const tokens = (await tokenResponse.json()) as Record<string, string>;
    const payload = JSON.parse(
      Buffer.from(tokens.id_token!.split('.')[1]!, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload.sub).toBe(student.id);
  });

  it('sends the app away empty handed when the student says no', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInOnce(jar);

    const second = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(second.url).pathname;

    const aborted = await jar.fetch(`${server.url}${interactionPath}/abort`, form({}));
    let location = new URL((await nextHop(aborted))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      location = new URL(next.headers.get('location')!, server.url);
    }

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('access_denied');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('lets the consent screen stand in for it, so an app is never approved twice in a row', async () => {
    await createStudent();
    await createClient({ isFirstParty: false });
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(authorize.url).pathname;
    const consent = await jar.follow(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: TEST_PASSWORD }),
    );
    expect(await consent.text()).toContain('Zezwól');

    const consentPath = new URL(consent.url).pathname;
    const approve = await jar.fetch(`${server.url}${consentPath}/confirm`, form({}));

    // Straight to the client: pressing Zezwól is the confirmation, so the
    // confirm screen must not appear behind it.
    let location = new URL((await nextHop(approve))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        throw new Error(`stopped on a page at ${location.pathname}`);
      }
      location = new URL(next.headers.get('location')!, server.url);
    }
    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('code')).toBeTruthy();
  });
});

/**
 * A student sent to GorkaAPI by an app is often a student who has no GorkaAPI
 * account yet, so "create an account" is part of the authorization request and
 * not a way out of it. The request has to survive all three registration steps
 * and come back to the student as the confirmation screen, or the app is left
 * waiting for an answer that the student, now sitting on their new account
 * page, has no way to send.
 */
describe('registering from a sign-in prompt', () => {
  const NEW_EMAIL = 'nowa.uczennica@school.pl';
  const profile = {
    username: 'nowa',
    password: TEST_PASSWORD,
    displayName: 'Nowa Uczennica',
    class: '1a',
  };

  let outbox: Outbox;

  beforeEach(() => {
    outbox = captureMail();
  });

  afterEach(() => restoreMail());

  it('hands the brand new account to the app that asked for it', async () => {
    const { secret } = await createClient({ isFirstParty: true });
    const { verifier, challenge } = pkce();
    const jar = new CookieJar();

    // 1. The app sends someone who has no account at all.
    const authorize = await jar.follow(authorizeUrl(baseParams(challenge)));
    const interactionPath = new URL(authorize.url).pathname;
    const loginPage = await authorize.text();

    // 2. The way out of the login page carries the request with it.
    const createHref = /<a href="(\/register[^"]*)"/.exec(loginPage)?.[1];
    expect(createHref).toBe(`/register?returnTo=${encodeURIComponent(interactionPath)}`);

    const registerPage = await jar.follow(`${server.url}${createHref}`);
    expect(registerPage.status).toBe(200);
    // The jar below ignores cookie paths, so the scoping is asserted here: the
    // cookie has to reach /register/complete and nowhere else.
    const parked = registerPage.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('gorka_reg_return='));
    expect(parked).toContain('Path=/register');

    // 3. The three steps, exactly as a student walks them.
    const afterEmail = await jar.follow(`${server.url}/register/email`, form({ email: NEW_EMAIL }));
    expect(afterEmail.status).toBe(200);

    const afterCode = await jar.fetch(
      `${server.url}/register/verify`,
      form({ email: NEW_EMAIL, code: codeFrom(outbox[0]!) }),
    );
    expect(afterCode.status).toBe(303);

    const complete = await jar.fetch(`${server.url}/register/complete`, form(profile));

    // 4. Back into the interaction rather than onto /account, and the request
    //    picks itself up from the session registration just started. It stops
    //    at confirm_login, which is right: nothing in the three steps behind
    //    the student named the app, so this is the first screen that tells
    //    them who is about to be handed the account they have just made.
    expect(complete.status).toBe(303);
    expect(complete.headers.get('location')).toBe(interactionPath);

    const confirmPage = await jar.follow(`${server.url}${interactionPath}`);
    expect(confirmPage.status).toBe(200);
    const shown = await confirmPage.text();
    expect(shown).toContain('Tak, zaloguj mnie');
    expect(shown).toContain('Test Client');
    expect(shown).toContain('Nowa Uczennica');

    // 5. Pressing it finishes an authorization request that was started
    //    before this account existed.
    const confirmPath = new URL(confirmPage.url).pathname;
    const confirmed = await jar.fetch(`${server.url}${confirmPath}/continue`, form({}));
    expect(confirmed.status).toBe(200);

    let location = new URL((await nextHop(confirmed))!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      if (next.status < 300 || next.status >= 400) {
        throw new Error(`registration stalled at ${location.pathname} with ${next.status}`);
      }
      location = new URL(next.headers.get('location')!, server.url);
    }

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('state')).toBe('state-123');
    const code = location.searchParams.get('code');
    expect(code).toBeTruthy();

    // 6. And the code is worth the same as one from any other sign-in.
    const tokenResponse = await fetch(`${server.url}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth('test-client', secret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenResponse.status).toBe(200);
    const tokens = (await tokenResponse.json()) as Record<string, string>;

    const userinfo = await fetch(`${server.url}/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(userinfo.status).toBe(200);
    expect(await userinfo.json()).toMatchObject({
      username: 'nowa',
      displayName: 'Nowa Uczennica',
      email: NEW_EMAIL,
      email_verified: true,
      class: '1a',
    });
  });

  it('forgets a request the student walked away from', async () => {
    const jar = new CookieJar();

    // One registration entered from an app's prompt and abandoned, then a
    // second one started from the front page. The second must not inherit the
    // first one's destination: that request is somebody else's, or long gone.
    await jar.follow(`${server.url}/register?returnTo=%2Finteraction%2Fabandoned`);
    await jar.follow(`${server.url}/register`);

    await jar.follow(`${server.url}/register/email`, form({ email: NEW_EMAIL }));
    await jar.fetch(
      `${server.url}/register/verify`,
      form({ email: NEW_EMAIL, code: codeFrom(outbox[0]!) }),
    );

    const complete = await jar.fetch(`${server.url}/register/complete`, form(profile));
    expect(complete.status).toBe(303);
    expect(complete.headers.get('location')).toBe('/account');
  });
});
