import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { CODE_TTL_MS, MAX_ATTEMPTS } from '../src/lib/codes.js';
import { HttpError } from '../src/lib/http.js';
import { HOUR, MINUTE, REGISTRATION_SEND_IP_RULES, type Rule } from '../src/lib/ratelimit.js';
import {
  checkVerificationCode,
  completeRegistration,
  sendVerificationCode,
} from '../src/services/registration.js';
import { resetDatabase } from './helpers/db.js';
import { createStudent } from './helpers/fixtures.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';

const EMAIL = 'jan.kowalski@school.pl';
const IP = '203.0.113.10';

let outbox: Outbox;

/** Distinct clocks per test keep the fixed-window buckets from colliding. */
let clock = Date.parse('2026-01-01T09:00:00.000Z');
const tick = (): number => (clock += 7 * HOUR);

const hourlyIpRule = (): Rule => REGISTRATION_SEND_IP_RULES.find((rule) => rule.windowMs === HOUR)!;

/**
 * Puts `count` sends on an IP's hourly send bucket directly, rather than
 * making hundreds of real sends to get there.
 */
const fillBucket = async (ip: string, count: number, now: number): Promise<void> => {
  const windowEnds = new Date((Math.floor(now / HOUR) + 1) * HOUR);
  await prisma.rateLimitHit.create({
    data: { bucketKey: `register:send:${HOUR}:${ip}`, windowEnds, count },
  });
};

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

describe('sending a verification code', () => {
  it('emails a six digit code and stores only a hash of it', async () => {
    const now = tick();
    const result = await sendVerificationCode(
      { emailInput: 'Jan.Kowalski+test@School.pl', ip: IP },
      now,
    );

    expect(result.email).toBe(EMAIL);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe(EMAIL);

    const code = codeFrom(outbox[0]!);
    expect(code).toMatch(/^\d{6}$/);

    const stored = await prisma.verificationCode.findFirstOrThrow({ where: { email: EMAIL } });
    expect(stored.codeHash).not.toContain(code);
    expect(stored.codeHash.startsWith('$argon2id$')).toBe(true);
    expect(stored.expiresAt.getTime()).toBe(now + CODE_TTL_MS);
  });

  it('rejects the subdomain bypass before any code is generated', async () => {
    await expectHttpError(
      sendVerificationCode({ emailInput: 'student@school.pl.attacker.pl', ip: IP }, tick()),
      'domain_not_allowed',
      400,
    );
    expect(outbox).toHaveLength(0);
    expect(await prisma.verificationCode.count()).toBe(0);
  });

  it('invalidates the previous code when a new one is asked for', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const first = codeFrom(outbox[0]!);

    // A minute later, so the per-minute send limit does not fire.
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now + MINUTE + 1000);

    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code: first, ip: IP }, now + MINUTE + 2000),
      'invalid_code',
    );
  });
});

describe('code expiry', () => {
  it('accepts the code inside the 10 minute window', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);

    const result = await checkVerificationCode(
      { emailInput: EMAIL, code, ip: IP },
      now + CODE_TTL_MS - 1000,
    );
    expect(result.email).toBe(EMAIL);
    expect(result.registrationToken).toContain('.');
  });

  it('rejects the same code the millisecond it expires', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);

    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + CODE_TTL_MS),
      'code_expired',
    );
  });
});

describe('attempt burning', () => {
  it('burns the code on the fifth wrong attempt and refuses the right one after', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
      const err = await expectHttpError(
        checkVerificationCode({ emailInput: EMAIL, code: wrong, ip: IP }, now + attempt),
        'invalid_code',
      );
      expect(err.message).toContain(`${MAX_ATTEMPTS - attempt} attempts left`);
    }

    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code: wrong, ip: IP }, now + MAX_ATTEMPTS),
      'code_burned',
    );

    const stored = await prisma.verificationCode.findFirstOrThrow({ where: { email: EMAIL } });
    expect(stored.attempts).toBe(MAX_ATTEMPTS);
    expect(stored.consumedAt).not.toBeNull();

    // The correct code is worthless now: the record is gone from the pool.
    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + MAX_ATTEMPTS + 1),
      'code_not_found',
    );
  });

  it('counts every wrong guess even when they arrive at the same time', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);
    const wrong = code === '000000' ? '111111' : '000000';

    // Fired together, these all read the record before any of them writes.
    // A read-then-write counter left attempts at 1 and the code alive.
    await Promise.all(
      Array.from({ length: MAX_ATTEMPTS + 2 }, (_, i) =>
        checkVerificationCode({ emailInput: EMAIL, code: wrong, ip: IP }, now + i).catch(() => undefined),
      ),
    );

    const stored = await prisma.verificationCode.findFirstOrThrow({ where: { email: EMAIL } });
    expect(stored.attempts).toBeGreaterThanOrEqual(MAX_ATTEMPTS);
    expect(stored.consumedAt).not.toBeNull();

    const err = await checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + 20).then(
      () => null,
      (e: unknown) => e as HttpError,
    );
    expect(err?.status).toBe(400);
  });

  it('refuses to reuse a code that already worked', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);

    await checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + 1000);
    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + 2000),
      'code_not_found',
    );
  });
});

describe('rate limits', () => {
  it('allows one send per minute, keyed on the email', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);

    const err = await expectHttpError(
      // Same minute window, different IP, so only the email key can reject it.
      sendVerificationCode({ emailInput: EMAIL, ip: '198.51.100.7' }, now + 1000),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per minute');
  });

  it('lets a whole class sign up from the one school IP in the same minute', async () => {
    // The school reaches us through one NAT address, so the per-IP limit has
    // to be far looser than the per-address one.
    const now = tick();
    for (let i = 0; i < 30; i += 1) {
      await sendVerificationCode({ emailInput: `student.${i}@school.pl`, ip: IP }, now + i);
    }
    expect(outbox).toHaveLength(30);
  });

  it('still caps sends per IP, so one device cannot mail the whole school', async () => {
    const base = tick();
    // A full hourly IP bucket, as if the hour's sends had already gone out.
    await fillBucket(IP, hourlyIpRule().limit, base);

    const err = await expectHttpError(
      sendVerificationCode({ emailInput: 'one.more@school.pl', ip: IP }, base),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per hour');
    expect(err.message).toContain('from this IP address');
    expect(err.details).toMatchObject({ reason: 'ip' });
    expect(outbox).toHaveLength(0);
  });

  it('lets the whole school sign up in one hour: at least 300 sends from one IP', async () => {
    // Several classes in one lesson, all behind the school NAT. The per-IP
    // ceiling is what one device could abuse, so it is high, but it is the
    // per-address limits that protect a mailbox.
    expect(hourlyIpRule().limit).toBeGreaterThanOrEqual(300);

    const base = tick();
    await fillBucket(IP, 299, base);
    await sendVerificationCode({ emailInput: 'student.300@school.pl', ip: IP }, base);
    expect(outbox).toHaveLength(1);
  });

  it('limits one address even when every request comes from a new IP', async () => {
    const base = tick();
    for (let i = 0; i < 5; i += 1) {
      await sendVerificationCode({ emailInput: EMAIL, ip: `198.51.100.${i + 1}` }, base + i * MINUTE);
    }

    const err = await expectHttpError(
      sendVerificationCode({ emailInput: EMAIL, ip: '198.51.100.99' }, base + 5 * MINUTE),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per hour');
    expect(err.message).toContain('for this email address');
    expect(err.details).toMatchObject({ reason: 'email' });
    expect(outbox).toHaveLength(5);
  });

  it('does not charge the school IP for sends the address limit refused', async () => {
    // Double clicks on slow school Wi-Fi, an impatient "send a new code":
    // none of these mail anyone, so none of them may eat into the budget the
    // whole school shares behind its one NAT address.
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    for (let i = 1; i <= 5; i += 1) {
      await expectHttpError(sendVerificationCode({ emailInput: EMAIL, ip: IP }, now + i * 1000), 'too_many_requests', 429);
    }
    expect(outbox).toHaveLength(1);

    const count = async (windowMs: number, key: string): Promise<number | undefined> => {
      const windowEnds = new Date((Math.floor(now / windowMs) + 1) * windowMs);
      const hit = await prisma.rateLimitHit.findUnique({
        where: { bucketKey_windowEnds: { bucketKey: `register:send:${windowMs}:${key}`, windowEnds } },
      });
      return hit?.count;
    };
    expect(await count(HOUR, IP)).toBe(1);
    expect(await count(MINUTE, IP)).toBe(1);
    // The address itself still pays for every try, refused ones included.
    expect(await count(MINUTE, EMAIL)).toBe(6);
  });

  it('still charges the IP for an address that already has an account, once', async () => {
    // Otherwise "is X registered?" could be asked of a thousand addresses
    // without the per-IP ceiling ever noticing.
    const now = tick();
    await createStudent({ email: EMAIL });
    await expectHttpError(sendVerificationCode({ emailInput: EMAIL, ip: IP }, now), 'email_taken', 409);
    await expectHttpError(sendVerificationCode({ emailInput: EMAIL, ip: IP }, now + 1000), 'too_many_requests', 429);
    const windowEnds = new Date((Math.floor(now / HOUR) + 1) * HOUR);
    const hit = await prisma.rateLimitHit.findUnique({
      where: { bucketKey_windowEnds: { bucketKey: `register:send:${HOUR}:${IP}`, windowEnds } },
    });
    expect(hit?.count).toBe(1);
  });

  it('allows five sends per hour and refuses the sixth', async () => {
    const base = tick();
    for (let i = 0; i < 5; i += 1) {
      await sendVerificationCode({ emailInput: EMAIL, ip: IP }, base + i * MINUTE);
    }

    const err = await expectHttpError(
      sendVerificationCode({ emailInput: EMAIL, ip: IP }, base + 5 * MINUTE),
      'too_many_requests',
      429,
    );
    expect(err.message).toContain('per hour');
    expect(outbox).toHaveLength(5);
  });

  it('reports a Retry-After that lands inside the window', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);

    const err = await expectHttpError(
      sendVerificationCode({ emailInput: EMAIL, ip: IP }, now + 1000),
      'too_many_requests',
    );
    const retryAfter = (err.details as { retryAfterSeconds: number }).retryAfterSeconds;
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('rate limits verification attempts as well as sends', async () => {
    const now = tick();
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox[0]!);
    const wrong = code === '000000' ? '111111' : '000000';

    // The verify limit is 10 per minute, so the eleventh call is the one
    // that must be refused outright.
    for (let i = 0; i < 10; i += 1) {
      await checkVerificationCode({ emailInput: EMAIL, code: wrong, ip: IP }, now + i).catch(
        () => undefined,
      );
    }

    await expectHttpError(
      checkVerificationCode({ emailInput: EMAIL, code: wrong, ip: IP }, now + 11),
      'too_many_requests',
      429,
    );
  });
});

describe('completing registration', () => {
  const register = async (now: number) => {
    await sendVerificationCode({ emailInput: EMAIL, ip: IP }, now);
    const code = codeFrom(outbox.at(-1)!);
    return checkVerificationCode({ emailInput: EMAIL, code, ip: IP }, now + 1000);
  };

  it('creates a verified student and stores only a password hash', async () => {
    const now = tick();
    const { registrationToken } = await register(now);

    const student = await completeRegistration(
      {
        registrationToken,
        username: 'JanK',
        password: 'correct horse battery',
        displayName: 'Jan Kowalski',
        studentClass: '3B',
      },
      now + 2000,
    );

    expect(student.email).toBe(EMAIL);
    expect(student.username).toBe('jank');
    expect(student.class).toBe('3b');
    expect(student.role).toBe('STUDENT');
    expect(student.emailVerifiedAt).not.toBeNull();
    expect(student.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(student.passwordHash).not.toContain('correct horse battery');
  });

  it('rejects a password that is too short or too common', async () => {
    const now = tick();
    const { registrationToken } = await register(now);

    await expectHttpError(
      completeRegistration(
        { registrationToken, username: 'shorty', password: 'short', displayName: 'S' },
        now + 2000,
      ),
      'weak_password',
    );
    // A too-short password and a too-common one carry different codes, so the
    // student gets a message that says which problem they actually have.
    await expectHttpError(
      completeRegistration(
        { registrationToken, username: 'commonly', password: 'password123', displayName: 'S' },
        now + 2000,
      ),
      'common_password',
    );
  });

  it('rejects a forged registration ticket', async () => {
    await expectHttpError(
      completeRegistration(
        {
          registrationToken: 'eyJlbWFpbCI6ImFAc2Nob29sLnBsIn0.not-a-real-signature',
          username: 'forger',
          password: 'a long enough password',
          displayName: 'Forger',
        },
        tick(),
      ),
      'invalid_ticket',
    );
  });

  it('refuses a second account on the same address', async () => {
    const now = tick();
    const { registrationToken } = await register(now);
    await completeRegistration(
      {
        registrationToken,
        username: 'first',
        password: 'a long enough password',
        displayName: 'First',
      },
      now + 2000,
    );

    await expectHttpError(
      completeRegistration(
        {
          registrationToken,
          username: 'second',
          password: 'a long enough password',
          displayName: 'Second',
        },
        now + 3000,
      ),
      'email_taken',
      409,
    );
  });
});
