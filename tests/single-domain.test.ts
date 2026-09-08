import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../src/config.js';
import { prisma } from '../src/db.js';
import { resetProvider } from '../src/oidc/provider.js';
import { createStudent } from './helpers/fixtures.js';
import { resetDatabase } from './helpers/db.js';
import { captureMail, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

/**
 * Every other test file runs with two configured domains (tests/setup.ts),
 * so `soleDomain` is always null there and every route test renders the
 * fallback `<input type="email">` branch. The school actually deploys with
 * one domain, and that shape, the completing `.combo` field, is otherwise
 * covered only by leaf unit tests of `completeSchoolEmail` plus one
 * hand-built `ejs.render` of the partial in isolation: nothing proves the
 * pieces compose on a booted server.
 *
 * vitest.config.ts runs every file in one shared process
 * (pool: 'forks', singleFork: true), so process.env mutations here would
 * leak into whichever file runs next. env() and oidcProvider() are each
 * memoised behind their own reset function, and createApp() captures
 * `env()` once, so a fresh app instance is required rather than just a
 * cache reset. Everything this file touches is put back in afterAll.
 */
const SINGLE_DOMAIN = 'lo2rabka.nowotarski.edu.pl';

describe('the field shape a single configured domain actually renders', () => {
  let server: TestServer;
  let previousDomains: string | undefined;

  beforeAll(async () => {
    previousDomains = process.env.ALLOWED_EMAIL_DOMAINS;
    process.env.ALLOWED_EMAIL_DOMAINS = SINGLE_DOMAIN;
    resetEnvCache();
    resetProvider();
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
    process.env.ALLOWED_EMAIL_DOMAINS = previousDomains;
    resetEnvCache();
    resetProvider();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('renders the completing .combo field on /register and /forgot-password', async () => {
    const register = await fetch(`${server.url}/register`);
    expect(register.status).toBe(200);
    expect(await register.text()).toContain('class="combo"');

    const forgot = await fetch(`${server.url}/forgot-password`);
    expect(forgot.status).toBe(200);
    expect(await forgot.text()).toContain('class="combo"');
  });

  it('completes a local part typed at /register/email into the full school address', async () => {
    const jar = new CookieJar();
    const response = await jar.fetch(`${server.url}/register/email`, form({ email: 'nowak.jan' }));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `/register/code?email=${encodeURIComponent(`nowak.jan@${SINGLE_DOMAIN}`)}`,
    );
  });

  it('completes a local part typed at /forgot-password into the full school address', async () => {
    const outbox: Outbox = captureMail();
    try {
      await createStudent({ email: `nowak.jan@${SINGLE_DOMAIN}`, username: 'nowakj' });

      const jar = new CookieJar();
      const response = await jar.fetch(`${server.url}/forgot-password`, form({ email: 'nowak.jan' }));
      expect(response.status).toBe(200);

      expect(outbox).toHaveLength(1);
      expect(outbox[0]?.to).toBe(`nowak.jan@${SINGLE_DOMAIN}`);
    } finally {
      restoreMail();
    }
  });
});
