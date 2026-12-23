import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { hashClientSecret, verifyClientSecret } from '../src/lib/client-secret.js';
import { TOKEN_RULES } from '../src/lib/ratelimit.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, basicAuth, createClient, createStudent, pkce } from './helpers/fixtures.js';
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

const introspect = (clientId: string, secret: string, token: string): Promise<Response> =>
  fetch(`${server.url}/token/introspection`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: basicAuth(clientId, secret),
    },
    body: new URLSearchParams({ token }).toString(),
  });

/** Runs a real sign-in for `clientId` and returns the tokens it was issued. */
const signInThrough = async (clientId: string, secret: string): Promise<Record<string, string>> => {
  const { verifier, challenge } = pkce();
  const jar = new CookieJar();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: 'openid profile',
    state: 's',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  const authorize = await jar.follow(`${server.url}/authorize?${params.toString()}`);
  const interactionPath = new URL(authorize.url).pathname;
  const afterLogin = await jar.follow(
    `${server.url}${interactionPath}/login`,
    form({ identifier: 'jank', password: TEST_PASSWORD }),
  );
  const approve = await jar.fetch(`${server.url}${new URL(afterLogin.url).pathname}/confirm`, form({}));
  let location = new URL((await nextHop(approve))!, server.url);
  while (location.origin === server.url) {
    const next = await jar.fetch(location.toString());
    location = new URL(next.headers.get('location')!, server.url);
  }

  const response = await fetch(`${server.url}/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: basicAuth(clientId, secret),
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: location.searchParams.get('code')!,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }).toString(),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, string>;
};

describe('client secret storage', () => {
  it('hashes with SHA-256 and verifies in constant time', async () => {
    const stored = hashClientSecret('the-secret');
    expect(stored).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await verifyClientSecret(stored, 'the-secret')).toEqual({ ok: true, legacy: false });
    expect((await verifyClientSecret(stored, 'the-secreT')).ok).toBe(false);
    expect((await verifyClientSecret('garbage', 'the-secret')).ok).toBe(false);
  });

  it('accepts the right secret and refuses a wrong one at the token endpoints', async () => {
    const { secret } = await createClient();
    expect((await introspect('test-client', secret, 'not-a-token')).status).toBe(200);
    expect((await introspect('test-client', `${secret}x`, 'not-a-token')).status).toBe(401);
  });

  it('still accepts an app registered under the old argon2 hash, and upgrades it', async () => {
    const { secret } = await createClient({ legacyArgon2: true });

    // A wrong secret leaves the old row alone.
    expect((await introspect('test-client', 'wrong', 'not-a-token')).status).toBe(401);
    let row = await prisma.oAuthClient.findUniqueOrThrow({ where: { clientId: 'test-client' } });
    expect(row.clientSecretHash.startsWith('$argon2id$')).toBe(true);

    expect((await introspect('test-client', secret, 'not-a-token')).status).toBe(200);
    row = await prisma.oAuthClient.findUniqueOrThrow({ where: { clientId: 'test-client' } });
    expect(row.clientSecretHash).toMatch(/^sha256:/);

    // And the same secret goes on working after the upgrade.
    expect((await introspect('test-client', secret, 'not-a-token')).status).toBe(200);
  });
});

describe('introspection', () => {
  it('answers for a client’s own tokens and says nothing about another app’s', async () => {
    await createStudent();
    const mine = await createClient({ clientId: 'app-a' });
    const theirs = await createClient({ clientId: 'app-b' });
    const tokens = await signInThrough('app-a', mine.secret);

    const own = (await (await introspect('app-a', mine.secret, tokens.access_token!)).json()) as Record<
      string,
      unknown
    >;
    expect(own).toMatchObject({ active: true, client_id: 'app-a' });

    // App B holding A's token must not be able to check it, or replay it to
    // an API that only looks at "active".
    const other = (await (await introspect('app-b', theirs.secret, tokens.access_token!)).json()) as Record<
      string,
      unknown
    >;
    expect(other).toEqual({ active: false });
  });
});

describe('token endpoint rate limit', () => {
  it('refuses with 429 and Retry-After once an IP spends its minute', async () => {
    const { secret } = await createClient();
    expect((await introspect('test-client', secret, 'x')).status).toBe(200);

    // Fast-forward the bucket instead of sending hundreds of requests.
    const perMinute = TOKEN_RULES.find((rule) => rule.name === 'per minute')!;
    await prisma.rateLimitHit.updateMany({
      where: { bucketKey: { startsWith: `token:${perMinute.windowMs}:` } },
      data: { count: perMinute.limit },
    });

    const refused = await introspect('test-client', secret, 'x');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await refused.json()) as Record<string, string>).error).toBe('too_many_requests');
  });

  it('leaves the rest of the OIDC endpoints alone', async () => {
    await prisma.rateLimitHit.create({
      data: { bucketKey: 'token:60000:anything', windowEnds: new Date(Date.now() + 60_000), count: 1 },
    });
    const discovery = await fetch(`${server.url}/.well-known/openid-configuration`);
    expect(discovery.status).toBe(200);
    expect(await prisma.rateLimitHit.count({ where: { bucketKey: { startsWith: 'token:' } } })).toBe(1);
  });
});
