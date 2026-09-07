import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env, resetEnvCache } from '../src/config.js';
import { prisma } from '../src/db.js';
import { HttpError } from '../src/lib/http.js';
import { HOUR, MINUTE } from '../src/lib/ratelimit.js';
import {
  RESET_TTL_MS,
  authenticate,
  completePasswordReset,
  requestPasswordReset,
} from '../src/services/auth.js';
import { resetDatabase } from './helpers/db.js';
import { captureMail, resetTokenFrom, resetUrlFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { TEST_PASSWORD, createStudent } from './helpers/fixtures.js';
import { CookieJar, form, startTestServer, type TestServer } from './helpers/server.js';

const EMAIL = 'jan.kowalski@school.pl';
const IP = '203.0.113.10';
const NEW_PASSWORD = 'a brand new long password';

let outbox: Outbox;

/** Distinct clocks per test keep the fixed-window buckets from colliding. */
let clock = Date.parse('2026-02-01T09:00:00.000Z');
const tick = (): number => (clock += 7 * HOUR);

const expectHttpError = async (
  promise: Promise<unknown>,
  code: string,
  status?: number,
): Promise<HttpError> => {
  const err = await promise.then(
    () => null,
    (e: unknown) => e as HttpError,
  );
  expect(err, `expected ${code} but the call resolved`).toBeInstanceOf(HttpError);
  expect(err?.code).toBe(code);
  if (status) expect(err?.status).toBe(status);
  return err as HttpError;
};

beforeEach(async () => {
  await resetDatabase();
  outbox = captureMail();
});

afterEach(() => restoreMail());

afterAll(async () => {
  await prisma.$disconnect();
});

describe('asking for a reset link', () => {
  it('mails a link to the school address and stores only a hash of the token', async () => {
    const now = tick();
    await createStudent();
    await requestPasswordReset({ emailInput: EMAIL, ip: IP }, now);

    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe(EMAIL);

    const url = resetUrlFrom(outbox[0]!);
    expect(url.pathname).toBe('/reset-password');

    const token = url.searchParams.get('token') as string;
    expect(token.length).toBeGreaterThan(20);

    const stored = await prisma.passwordReset.findFirstOrThrow();
    expect(stored.tokenHash).not.toContain(token);
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.expiresAt.getTime()).toBe(now + RESET_TTL_MS);
    expect(stored.consumedAt).toBeNull();
  });

  it('finds the account through the same normalisation registration used', async () => {
    const student = await createStudent();
    await requestPasswordReset({ emailInput: '  Jan.Kowalski+spam@School.PL ', ip: IP }, tick());

    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe(EMAIL);
    const stored = await prisma.passwordReset.findFirstOrThrow();
    expect(stored.studentId).toBe(student.id);
  });

  it('says nothing about an address with no account', async () => {
    // No throw and no mail: the reply is identical to the hit above, so the
    // endpoint cannot be walked to find out who has an account.
    await expect(
      requestPasswordReset({ emailInput: 'nobody.here@school.pl', ip: IP }, tick()),
    ).resolves.toBeUndefined();

    expect(outbox).toHaveLength(0);
    expect(await prisma.passwordReset.count()).toBe(0);
  });

  it('refuses a private address out loud, before any mail is sent', async () => {
    await createStudent();

    const err = await expectHttpError(
      requestPasswordReset({ emailInput: 'jan.kowalski@gmail.com', ip: IP }, tick()),
      'domain_not_allowed',
      400,
    );
    expect(err.message).toContain('school.pl');
    expect(outbox).toHaveLength(0);
    expect(await prisma.passwordReset.count()).toBe(0);
  });

  it('rejects the subdomain bypass', async () => {
    await expectHttpError(
      requestPasswordReset({ emailInput: 'jan.kowalski@school.pl.attacker.pl', ip: IP }, tick()),
      'domain_not_allowed',
      400,
    );
    expect(outbox).toHaveLength(0);
  });

  it('rejects something that is not an address at all', async () => {
    await expectHttpError(
      requestPasswordReset({ emailInput: 'not an address', ip: IP }, tick()),
      'invalid_email',
      400,
    );
    expect(outbox).toHaveLength(0);
  });

  it('retires the previous link when a second one is asked for', async () => {
    const now = tick();
    await createStudent();

    await requestPasswordReset({ emailInput: EMAIL, ip: IP }, now);
    const first = resetTokenFrom(outbox[0]!);

    // A minute later, so the per-minute send limit does not fire.
    await requestPasswordReset({ emailInput: EMAIL, ip: IP }, now + MINUTE + 1000);
    const second = resetTokenFrom(outbox[1]!);
    expect(second).not.toBe(first);

    await expectHttpError(
      completePasswordReset({ token: first, password: NEW_PASSWORD }, now + MINUTE + 2000),
      'invalid_reset_token',
      400,
    );

    const student = await completePasswordReset(
      { token: second, password: NEW_PASSWORD },
      now + MINUTE + 3000,
    );
    expect(student.email).toBe(EMAIL);
  });
});

/**
 * The sign-up and reset forms ask for the part before "@" when the school runs
 * a single domain, and the server puts the rest back. That completion and the
 * allowlist meet in this one call, so both directions are pinned here.
 */
describe('when the school has one domain', () => {
  let previous: string | undefined;

  beforeAll(() => {
    previous = process.env.ALLOWED_EMAIL_DOMAINS;
    process.env.ALLOWED_EMAIL_DOMAINS = 'school.pl';
    resetEnvCache();
  });

  afterAll(() => {
    if (previous === undefined) delete process.env.ALLOWED_EMAIL_DOMAINS;
    else process.env.ALLOWED_EMAIL_DOMAINS = previous;
    resetEnvCache();
  });

  it('is configured with exactly the one domain', () => {
    expect(env().ALLOWED_EMAIL_DOMAINS).toEqual(['school.pl']);
  });

  it('mails the link when a student types only the part before "@"', async () => {
    await createStudent();
    await requestPasswordReset({ emailInput: 'jan.kowalski', ip: IP }, tick());

    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe(EMAIL);
    expect(await prisma.passwordReset.count()).toBe(1);
  });

  it('still refuses a full address on another domain rather than rewriting it', async () => {
    await createStudent();

    // The completion must not turn "jan.kowalski@gmail.com" into a school
    // address just because a domain is configured.
    await expectHttpError(
      requestPasswordReset({ emailInput: 'jan.kowalski@gmail.com', ip: IP }, tick()),
      'domain_not_allowed',
      400,
    );
    expect(outbox).toHaveLength(0);
    expect(await prisma.passwordReset.count()).toBe(0);
  });
});

describe('using the reset link', () => {
  const linkFor = async (now: number): Promise<string> => {
    await createStudent();
    await requestPasswordReset({ emailInput: EMAIL, ip: IP }, now);
    return resetTokenFrom(outbox.at(-1)!);
  };

  it('sets the new password and leaves the old one worthless', async () => {
    const now = tick();
    const token = await linkFor(now);

    const student = await completePasswordReset({ token, password: NEW_PASSWORD }, now + 1000);
    expect(student.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(student.passwordHash).not.toContain(NEW_PASSWORD);

    await expect(
      authenticate({ identifier: EMAIL, password: NEW_PASSWORD, ip: IP }, now + 2000),
    ).resolves.toMatchObject({ email: EMAIL });

    await expectHttpError(
      authenticate({ identifier: EMAIL, password: TEST_PASSWORD, ip: IP }, now + 3000),
      'unauthorized',
      401,
    );
  });

  it('burns the link on first use', async () => {
    const now = tick();
    const token = await linkFor(now);

    await completePasswordReset({ token, password: NEW_PASSWORD }, now + 1000);
    await expectHttpError(
      completePasswordReset({ token, password: 'yet another long password' }, now + 2000),
      'invalid_reset_token',
    );

    const stored = await prisma.passwordReset.findFirstOrThrow();
    expect(stored.consumedAt).not.toBeNull();
  });

  it('accepts the link right up to the 30 minute mark', async () => {
    const now = tick();
    const token = await linkFor(now);

    await expect(
      completePasswordReset({ token, password: NEW_PASSWORD }, now + RESET_TTL_MS - 1),
    ).resolves.toMatchObject({ email: EMAIL });
  });

  it('rejects it the millisecond it expires', async () => {
    const now = tick();
    const token = await linkFor(now);

    await expectHttpError(
      completePasswordReset({ token, password: NEW_PASSWORD }, now + RESET_TTL_MS),
      'invalid_reset_token',
    );
  });

  it('rejects a token nobody issued', async () => {
    const now = tick();
    await linkFor(now);

    await expectHttpError(
      completePasswordReset({ token: 'made-up-token', password: NEW_PASSWORD }, now + 1000),
      'invalid_reset_token',
    );
  });

  it('refuses a weak password without spending the link', async () => {
    const now = tick();
    const token = await linkFor(now);

    await expectHttpError(
      completePasswordReset({ token, password: 'short' }, now + 1000),
      'weak_password',
    );
    await expectHttpError(
      completePasswordReset({ token, password: 'password123' }, now + 2000),
      'common_password',
    );

    // A rejected password must not cost the student their link.
    await expect(
      completePasswordReset({ token, password: NEW_PASSWORD }, now + 3000),
    ).resolves.toMatchObject({ email: EMAIL });
  });
});

describe('reset rate limits', () => {
  it('allows one request per minute, keyed on the email', async () => {
    const now = tick();
    await createStudent();
    await requestPasswordReset({ emailInput: EMAIL, ip: IP }, now);

    const err = await expectHttpError(
      // Same minute window, different IP, so only the email key can reject it.
      requestPasswordReset({ emailInput: EMAIL, ip: '198.51.100.7' }, now + 1000),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per minute');
    expect(outbox).toHaveLength(1);
  });

  it('allows five requests per hour and refuses the sixth', async () => {
    const base = tick();
    await createStudent();

    for (let i = 0; i < 5; i += 1) {
      await requestPasswordReset({ emailInput: EMAIL, ip: IP }, base + i * MINUTE);
    }

    const err = await expectHttpError(
      requestPasswordReset({ emailInput: EMAIL, ip: IP }, base + 5 * MINUTE),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per hour');
    expect(outbox).toHaveLength(5);
  });

  it('charges an address with no account too, so timing cannot separate the two', async () => {
    const now = tick();
    await requestPasswordReset({ emailInput: 'ghost@school.pl', ip: IP }, now);

    await expectHttpError(
      requestPasswordReset({ emailInput: 'ghost@school.pl', ip: IP }, now + 1000),
      'too_many_requests',
      429,
    );
  });
});

describe('the reset flow through the browser', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('carries a student from the form to a fresh password and a session', async () => {
    await createStudent();
    const jar = new CookieJar();

    const asked = await jar.fetch(`${server.url}/forgot-password`, form({ email: EMAIL }));
    expect(asked.status).toBe(200);
    expect(await asked.text()).toContain('Sprawdź maila');
    expect(outbox).toHaveLength(1);

    // Follow the link exactly as it arrived in the mail.
    const link = resetUrlFrom(outbox[0]!);
    const page = await jar.fetch(link.toString(), { headers: { accept: 'text/html' } });
    expect(page.status).toBe(200);

    const token = link.searchParams.get('token') as string;
    expect(await page.text()).toContain(`value="${token}"`);

    const set = await jar.fetch(
      `${server.url}/reset-password`,
      form({ token, password: NEW_PASSWORD }),
    );
    expect(set.status).toBe(303);
    expect(set.headers.get('location')).toBe('/account');

    // The redirect lands on the account page, so the reset signed them in.
    const account = await jar.fetch(`${server.url}/account`, { headers: { accept: 'text/html' } });
    expect(account.status).toBe(200);
    expect(await account.text()).toContain('Jan Kowalski');
  });

  it('puts a private address back on the form with the reason', async () => {
    const response = await fetch(
      `${server.url}/forgot-password`,
      form({ email: 'jan.kowalski@gmail.com' }),
    );

    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain('Tylko adresy szkolne');
    // Still the form, not the generic error page.
    expect(html).toContain('name="email"');
    expect(outbox).toHaveLength(0);
  });

  it('shows a spent link as spent, on the reset form itself', async () => {
    await createStudent();
    await requestPasswordReset({ emailInput: EMAIL, ip: '198.51.100.20' });
    const token = resetTokenFrom(outbox.at(-1)!);

    await fetch(`${server.url}/reset-password`, form({ token, password: NEW_PASSWORD }));

    const again = await fetch(
      `${server.url}/reset-password`,
      form({ token, password: 'a different long password' }),
    );
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('Ten link do resetu już nie działa');
  });

  it('answers a JSON caller the same way whether or not the address is known', async () => {
    await createStudent();
    const headers = { 'content-type': 'application/json', accept: 'application/json' };

    const known = await fetch(`${server.url}/forgot-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: EMAIL }),
    });
    expect(known.status).toBe(202);
    expect(await known.json()).toEqual({ status: 'sent' });

    await resetDatabase();

    const unknown = await fetch(`${server.url}/forgot-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'nobody.here@school.pl' }),
    });
    expect(unknown.status).toBe(202);
    expect(await unknown.json()).toEqual({ status: 'sent' });
  });
});
