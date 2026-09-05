import { prisma } from '../db.js';

export type Rule = {
  /** Human name used in the 429 message, e.g. "per minute". */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
};

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; rule: Rule; retryAfterSeconds: number };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** The two limits the registration endpoints must enforce. */
export const REGISTRATION_SEND_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 1, windowMs: MINUTE },
  { name: 'per hour', limit: 5, windowMs: HOUR },
];

export const LOGIN_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 10, windowMs: MINUTE },
  { name: 'per hour', limit: 60, windowMs: HOUR },
];

export const TOKEN_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 60, windowMs: MINUTE },
  { name: 'per hour', limit: 600, windowMs: HOUR },
];

export const VERIFY_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 10, windowMs: MINUTE },
  { name: 'per hour', limit: 30, windowMs: HOUR },
];

const windowEndFor = (now: number, windowMs: number): Date =>
  new Date((Math.floor(now / windowMs) + 1) * windowMs);

/**
 * Fixed window counters kept in Postgres, so the limits survive a restart and
 * hold across Railway replicas. Every call counts, including the rejected
 * ones, which is what stops a caller hammering a closed window.
 *
 * `keys` are all the identities to charge for one action. Registration charges
 * both the normalised email and the caller IP, so neither alone is a way past.
 */
export const consumeRateLimit = async (
  scope: string,
  keys: readonly string[],
  rules: readonly Rule[],
  now: number = Date.now(),
): Promise<RateLimitResult> => {
  let rejection: { rule: Rule; retryAfterSeconds: number } | null = null;

  for (const key of keys) {
    for (const rule of rules) {
      const windowEnds = windowEndFor(now, rule.windowMs);
      const bucketKey = `${scope}:${rule.windowMs}:${key}`;

      const hit = await prisma.rateLimitHit.upsert({
        where: { bucketKey_windowEnds: { bucketKey, windowEnds } },
        create: { bucketKey, windowEnds, count: 1 },
        update: { count: { increment: 1 } },
        select: { count: true },
      });

      if (hit.count > rule.limit && !rejection) {
        rejection = {
          rule,
          retryAfterSeconds: Math.max(1, Math.ceil((windowEnds.getTime() - now) / 1000)),
        };
      }
    }
  }

  if (Math.random() < 0.02) void pruneRateLimits(now).catch(() => undefined);

  return rejection ? { allowed: false, ...rejection } : { allowed: true };
};

/** Drops windows that closed over an hour ago. Best effort, never awaited. */
export const pruneRateLimits = async (now: number = Date.now()): Promise<number> => {
  const { count } = await prisma.rateLimitHit.deleteMany({
    where: { windowEnds: { lt: new Date(now - HOUR) } },
  });
  return count;
};

export const rateLimitMessage = (rule: Rule): string =>
  `Too many requests. The limit is ${rule.limit} ${rule.limit === 1 ? 'request' : 'requests'} ${rule.name}.`;
