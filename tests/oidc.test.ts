import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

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
    expect(consentPage).toContain('chce użyć Twojego konta GorkaAPI');
    expect(consentPage).toContain('Zobaczyć Twoją nazwę użytkownika');
    expect(consentPage).toContain('Zobaczyć Twoją klasę');
    expect(consentPage).toContain('Zezwól');

    // 3. The student approves. The last hop is the redirect back to the client,
    //    which is not our server, so stop following before it.
    const consentPath = new URL(afterLogin.url).pathname;
    const approve = await jar.fetch(`${server.url}${consentPath}/confirm`, form({}));
    expect(approve.status).toBe(303);

    let location = new URL(approve.headers.get('location')!, server.url);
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

    let location = new URL(approve.headers.get('location')!, server.url);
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

    let location = new URL(approve.headers.get('location')!, server.url);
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
    expect(afterLogin.status).toBe(303);

    // Every hop that stops on a page instead of redirecting is kept, so the
    // assertion below is about what the student was actually shown.
    const pagesShown: string[] = [];
    let location = new URL(afterLogin.headers.get('location')!, server.url);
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
 * chain, and the chain that starts on these pages ends at the client's
 * `redirect_uri`. When the directive did not name that origin the browser
 * aborted the last hop with no error on screen: the student pressed "sign in",
 * the provider completed the login, and the popup sat on the login page. The
 * second press then reported an expired request, because the first had already
 * spent the interaction, and only starting the whole flow again worked.
 */
describe('form-action on the pages that end an authorization request', () => {
  const formAction = (response: Response): string => {
    const header = response.headers.get('content-security-policy') ?? '';
    return (
      header
        .split(';')
        .map((directive) => directive.trim())
        .find((directive) => directive.toLowerCase().startsWith('form-action')) ?? ''
    );
  };

  it('names the client redirect origin on the login page', async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    expect(authorize.status).toBe(200);
    expect(formAction(authorize)).toBe("form-action 'self' http://localhost:3001");
  });

  it('names it again when the password was wrong, so the retry still works', async () => {
    await createStudent();
    await createClient();
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(authorize.url).pathname;

    const failed = await jar.fetch(
      `${server.url}${interactionPath}/login`,
      form({ identifier: 'jank', password: 'not the password' }),
    );
    expect(failed.status).toBe(401);
    expect(formAction(failed)).toBe("form-action 'self' http://localhost:3001");
    // The app being signed in to must not vanish from the heading on a retry.
    expect(await failed.text()).toContain('Test Client');
  });

  it('names it on the consent page, which is where Allow lives', async () => {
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
    expect(formAction(consent)).toBe("form-action 'self' http://localhost:3001");
  });

  it('lists every registered redirect origin once', async () => {
    await createStudent();
    await createClient({
      redirectUris: [
        'http://localhost:3001/callback',
        'http://localhost:3001/other/callback',
        'https://app.example/callback',
      ],
    });
    const jar = new CookieJar();

    const params = baseParams(pkce().challenge);
    const authorize = await jar.follow(authorizeUrl(params));
    expect(formAction(authorize)).toBe(
      "form-action 'self' http://localhost:3001 https://app.example",
    );
  });

  it('leaves the pages that are only ours alone', async () => {
    const login = await fetch(`${server.url}/login`);
    expect(formAction(login)).toBe("form-action 'self'");

    const register = await fetch(`${server.url}/register`);
    expect(formAction(register)).toBe("form-action 'self'");
  });

  it('never lets a redirect origin containing a semicolon into the header', async () => {
    // validateRedirectUri refuses this at registration; this client is
    // written straight to the database to exercise the filter as a backstop.
    await createStudent();
    await createClient({ redirectUris: [REDIRECT_URI, 'https://a;b.com/cb'] });
    const jar = new CookieJar();

    const authorize = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    expect(authorize.status).toBe(200);
    expect(formAction(authorize)).toBe("form-action 'self' http://localhost:3001");
    expect(authorize.headers.get('content-security-policy')).not.toContain(';b.com');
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

    let location = new URL(afterLogin.headers.get('location')!, server.url);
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

  it('returns interaction_required under prompt=none, even with a live session and an existing grant', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInOnce(jar);

    // confirm_login is requestable: false, so the provider cannot show it to
    // answer a prompt=none request. It has to error instead.
    const params = { ...baseParams(pkce().challenge), prompt: 'none' };
    const response = await jar.fetch(authorizeUrl(params));
    expect(response.status).toBe(303);

    const location = new URL(response.headers.get('location')!, server.url);
    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('interaction_required');
    expect(location.searchParams.get('code')).toBeNull();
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
    expect(confirmed.status).toBe(303);

    let location = new URL(confirmed.headers.get('location')!, server.url);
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
    let location = new URL(aborted.headers.get('location')!, server.url);
    while (location.origin === server.url) {
      const next = await jar.fetch(location.toString());
      location = new URL(next.headers.get('location')!, server.url);
    }

    expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    expect(location.searchParams.get('error')).toBe('access_denied');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('cannot be answered by POSTing to /confirm, the consent route', async () => {
    await createStudent();
    await createClient({ isFirstParty: true });
    const jar = new CookieJar();
    await signInOnce(jar);

    const second = await jar.follow(authorizeUrl(baseParams(pkce().challenge)));
    const interactionPath = new URL(second.url).pathname;
    expect(await second.text()).toContain('Tak, zaloguj mnie');

    const response = await jar.fetch(`${server.url}${interactionPath}/confirm`, form({}));
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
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
    let location = new URL(approve.headers.get('location')!, server.url);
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
    expect(confirmed.status).toBe(303);

    let location = new URL(confirmed.headers.get('location')!, server.url);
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
