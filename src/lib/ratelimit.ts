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

/*
 * Every limit comes in two flavours. Identity keys (an email, a username) are
 * strict, because they guard one mailbox or one account. IP keys are loose,
 * because the whole school reaches us from one NAT address: a class of thirty
 * signing up or signing in at once must not trip them, and one student running
 * a script on the school Wi-Fi must not lock the building out.
 *
 * Who uses which set:
 *   POST /register/email, /forgot-password   REGISTRATION_SEND_RULES (email)
 *                                            + REGISTRATION_SEND_IP_RULES (IP)
 *   POST /register/verify                    VERIFY_RULES (email) + VERIFY_IP_RULES (IP)
 *   POST /login, /interaction/:uid/login     LOGIN_RULES (account+IP) + LOGIN_IP_RULES (IP),
 *                                            LOGIN_ACCOUNT_FAIL_RULES (failures only)
 *   POST /token, /token/*                    TOKEN_RULES (IP), in src/app.ts
 * The callers are src/services/registration.ts, src/services/auth.ts and
 * src/app.ts.
 */

/** Sending a code or a reset link, per email address. */
export const REGISTRATION_SEND_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 1, windowMs: MINUTE },
  { name: 'per hour', limit: 5, windowMs: HOUR },
];

/** Sending a code or a reset link, per caller IP. */
export const REGISTRATION_SEND_IP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 30, windowMs: MINUTE },
  { name: 'per hour', limit: 60, windowMs: HOUR },
];

/** Sign-in attempts per (identifier, IP) pair: the brute-force brake. */
export const LOGIN_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 10, windowMs: MINUTE },
  { name: 'per hour', limit: 60, windowMs: HOUR },
];

/** Sign-in attempts per caller IP, whatever the identifier. */
export const LOGIN_IP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 300, windowMs: MINUTE },
  { name: 'per hour', limit: 2000, windowMs: HOUR },
];

/**
 * Failed sign-ins per account, from anywhere. Only failures count and the
 * ceiling sits well above the per-pair one, so a classmate typing wrong
 * passwords from their own device runs into LOGIN_RULES long before the
 * account itself is shut, while a guesser spread over many IPs still is.
 */
export const LOGIN_ACCOUNT_FAIL_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 30, windowMs: MINUTE },
  { name: 'per hour', limit: 100, windowMs: HOUR },
];

/** /token, /token/introspection and /token/revocation, per caller IP. */
export const TOKEN_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 300, windowMs: MINUTE },
  { name: 'per hour', limit: 5000, windowMs: HOUR },
];

/** Checking a six-digit code, per email address. */
export const VERIFY_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 10, windowMs: MINUTE },
  { name: 'per hour', limit: 30, windowMs: HOUR },
];

/** Checking a six-digit code, per caller IP. */
export const VERIFY_IP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 100, windowMs: MINUTE },
  { name: 'per hour', limit: 300, windowMs: HOUR },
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

/**
 * Charges several (keys, rules) groups for one action and reports the first
 * rejection. Every group is charged even after one has rejected, for the same
 * reason consumeRateLimit charges rejected calls.
 */
export const consumeRateLimits = async (
  scope: string,
  groups: readonly { keys: readonly string[]; rules: readonly Rule[]; suffix?: string }[],
  now: number = Date.now(),
): Promise<RateLimitResult> => {
  let rejection: RateLimitResult | null = null;
  for (const group of groups) {
    const result = await consumeRateLimit(
      group.suffix ? `${scope}:${group.suffix}` : scope,
      group.keys,
      group.rules,
      now,
    );
    if (!result.allowed && !rejection) rejection = result;
  }
  return rejection ?? { allowed: true };
};

/** Like consumeRateLimit, but only reads the counters: nothing is charged. */
export const peekRateLimit = async (
  scope: string,
  keys: readonly string[],
  rules: readonly Rule[],
  now: number = Date.now(),
): Promise<RateLimitResult> => {
  for (const key of keys) {
    for (const rule of rules) {
      const windowEnds = windowEndFor(now, rule.windowMs);
      const bucketKey = `${scope}:${rule.windowMs}:${key}`;
      const hit = await prisma.rateLimitHit.findUnique({
        where: { bucketKey_windowEnds: { bucketKey, windowEnds } },
        select: { count: true },
      });
      if (hit && hit.count >= rule.limit) {
        return {
          allowed: false,
          rule,
          retryAfterSeconds: Math.max(1, Math.ceil((windowEnds.getTime() - now) / 1000)),
        };
      }
    }
  }
  return { allowed: true };
};

/** Drops windows that closed over an hour ago. Best effort, never awaited. */
const pruneRateLimits = async (now: number = Date.now()): Promise<number> => {
  const { count } = await prisma.rateLimitHit.deleteMany({
    where: { windowEnds: { lt: new Date(now - HOUR) } },
  });
  return count;
};

export const rateLimitMessage = (rule: Rule): string =>
  `Too many requests. The limit is ${rule.limit} ${rule.limit === 1 ? 'request' : 'requests'} ${rule.name}.`;
