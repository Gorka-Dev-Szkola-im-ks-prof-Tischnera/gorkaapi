import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { HttpError } from '../src/lib/http.js';
import { HOUR, MINUTE } from '../src/lib/ratelimit.js';
import { authenticate } from '../src/services/auth.js';
import { resetDatabase } from './helpers/db.js';
import { TEST_PASSWORD, createStudent } from './helpers/fixtures.js';

const SCHOOL_IP = '203.0.113.10';

/** Distinct clocks per test keep the fixed-window buckets from colliding. */
let clock = Date.parse('2026-03-01T09:00:00.000Z');
const tick = (): number => (clock += 7 * HOUR);

const failure = (promise: Promise<unknown>): Promise<HttpError | null> =>
  promise.then(
    () => null,
    (e: unknown) => e as HttpError,
  );

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('sign-in rate limits', () => {
  it('does not let a classmate lock the owner out by typing their username', async () => {
    const now = tick();
    await createStudent();

    // Far past the old 10-per-minute identifier limit, from the attacker's IP.
    for (let i = 0; i < 15; i += 1) {
      await failure(authenticate({ identifier: 'jank', password: 'wrong password!', ip: '198.51.100.7' }, now + i));
    }

    // The attacker's own (username, IP) pair is now shut...
    const blocked = await failure(
      authenticate({ identifier: 'jank', password: TEST_PASSWORD, ip: '198.51.100.7' }, now + 20),
    );
    expect(blocked?.status).toBe(429);

    // ...but the owner, on their own device, still gets in.
    await expect(
      authenticate({ identifier: 'jank', password: TEST_PASSWORD, ip: SCHOOL_IP }, now + 30),
    ).resolves.toMatchObject({ username: 'jank' });
  });

  it('lets a whole class sign in from the one school IP in the same minute', async () => {
    const now = tick();
    for (let i = 0; i < 30; i += 1) {
      await createStudent({ email: `s${i}@school.pl`, username: `s${i}` });
    }
    for (let i = 0; i < 30; i += 1) {
      await expect(
        authenticate({ identifier: `s${i}`, password: TEST_PASSWORD, ip: SCHOOL_IP }, now + i),
      ).resolves.toMatchObject({ username: `s${i}` });
    }
  });

  it('still shuts an account that is being guessed from many IPs', async () => {
    const base = tick();
    await createStudent();

    // 100 failures in the hour, five per IP, spread over minutes.
    for (let i = 0; i < 100; i += 1) {
      const err = await failure(
        authenticate(
          { identifier: 'jank', password: 'wrong password!', ip: `198.51.100.${Math.floor(i / 5)}` },
          base + Math.floor(i / 20) * MINUTE + i,
        ),
      );
      expect(err?.status).toBe(401);
    }

    const err = await failure(
      authenticate({ identifier: 'jank', password: TEST_PASSWORD, ip: '192.0.2.50' }, base + 10 * MINUTE),
    );
    expect(err?.status).toBe(429);
  });

  it('does not count successful sign-ins against the account', async () => {
    const now = tick();
    await createStudent();
    for (let i = 0; i < 10; i += 1) {
      // Different devices, so only the account-wide bucket is shared.
      await authenticate({ identifier: 'jank', password: TEST_PASSWORD, ip: `198.51.100.${i}` }, now + i);
    }
    const count = await prisma.rateLimitHit.count({ where: { bucketKey: { startsWith: 'login:fail:' } } });
    expect(count).toBe(0);
  });
});
