import { prisma } from '../db.js';

export type Rule = {
  /** Human name used in the 429 message, e.g. "per minute". */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
};

export type RateLimitResult =
  | { allowed: true }
  | {
      allowed: false;
      rule: Rule;
      retryAfterSeconds: number;
      /**
       * Which group of consumeRateLimits() said no, when the caller named it
       * ('email', 'ip'). Lets the page tell "this address has had enough
       * codes" apart from "this whole network has", which need different
       * advice.
       */
      label?: string;
    };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/*
 * Every limit comes in two flavours. Identity keys (an email, a username) are
 * strict, because they guard one mailbox or one account. IP keys are loose,
 * because the whole school reaches us from one NAT address: a class of thirty
 * signing up or signing in at once must not trip them, and one student running
 * a script on the school Wi-Fi must not lock the building out.
 *
 * Who uses which set:
 *   POST /register/email, /forgot-password   REGISTRATION_SEND_RULES (email), then
 *                                            REGISTRATION_SEND_IP_RULES (IP), through
 *                                            consumeSendLimits()
 *   POST /register/verify                    VERIFY_RULES (email) + VERIFY_IP_RULES (IP)
 *   POST /login, /interaction/:uid/login     LOGIN_RULES (account+IP) + LOGIN_IP_RULES (IP),
 *                                            LOGIN_ACCOUNT_FAIL_RULES (failures only)
 *   POST /login/code, /interaction/:uid/code,
 *   /account/weryfikacja                     SECOND_STEP_RULES (student)
 *   POST /account/email                      as POST /register/email
 *   POST /account/email/code                 as POST /register/verify, plus LOGIN_RULES
 *   POST /librus                             LIBRUS_RULES (hashed Librus login) +
 *                                            REGISTRATION_SEND_IP_RULES (IP)
 *   POST /token, /token/*                    TOKEN_RULES (IP), in src/app.ts
 *   POST /zgloszenia/nowe                    TICKET_RULES (student or guest address)
 *                                            + TICKET_IP_RULES (IP, guests only)
 *   POST /zgloszenia/:id                     TICKET_REPLY_RULES (ticket)
 *   POST /account/nauczyciel                 TEACHER_REQUEST_RULES (student)
 *   mail to the admins about any of these    STAFF_NOTICE_RULES (kind of notice)
 * The callers are src/services/registration.ts, src/services/auth.ts,
 * src/services/second-step.ts, src/services/librus.ts, src/services/tickets.ts,
 * src/services/teachers.ts, src/services/notify.ts and src/app.ts.
 */

/** Sending a code or a reset link, per email address. */
export const REGISTRATION_SEND_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 1, windowMs: MINUTE },
  { name: 'per hour', limit: 5, windowMs: HOUR },
];

/**
 * Sending a code or a reset link, per caller IP.
 *
 * Deliberately far above the per-address rules: every student in the building
 * shares one NAT address, and the day a teacher has a few classes sign up in
 * one lesson is exactly the day this must not trip. 60 an hour used to, after
 * two classes. The per-address rules above are what protects a mailbox; this
 * is only the ceiling on one device mailing the whole school, so it has to
 * stay at least 300 an hour.
 */
export const REGISTRATION_SEND_IP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 60, windowMs: MINUTE },
  { name: 'per hour', limit: 400, windowMs: HOUR },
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

/**
 * Asking Librus about one login. Strict, because Librus locks an account after
 * a few wrong passwords, and once a year is all anyone needs.
 */
export const LIBRUS_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 3, windowMs: MINUTE },
  { name: 'per hour', limit: 10, windowMs: HOUR },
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

/**
 * Codes from an authenticator app, per student, whoever types them. Three
 * codes out of a million are good at any moment, so a whole month of guessing
 * has about one chance in 180, and it takes the password to guess at all.
 */
export const SECOND_STEP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 5, windowMs: MINUTE },
  { name: 'per hour', limit: 20, windowMs: HOUR },
  { name: 'per day', limit: 60, windowMs: DAY },
];

/** New tickets, per student, or per address for someone without an account. */
export const TICKET_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 4, windowMs: MINUTE },
  { name: 'per hour', limit: 10, windowMs: HOUR },
];

/**
 * New tickets from people without an account, per caller IP. There is no
 * captcha (the CSP allows no script), so this is what stops a flood. The whole
 * school shares it, and a class that cannot sign up still fits.
 */
export const TICKET_IP_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 15, windowMs: MINUTE },
  { name: 'per hour', limit: 60, windowMs: HOUR },
];

/** An author's messages in one ticket. */
export const TICKET_REPLY_RULES: readonly Rule[] = [
  { name: 'per minute', limit: 6, windowMs: MINUTE },
  { name: 'per hour', limit: 40, windowMs: HOUR },
];

export const TEACHER_REQUEST_RULES: readonly Rule[] = [{ name: 'per day', limit: 5, windowMs: DAY }];

/** Mails to the admins, per kind of notice. See src/services/notify.ts. */
export const STAFF_NOTICE_RULES: readonly Rule[] = [
  { name: 'per hour', limit: 4, windowMs: HOUR },
  { name: 'per day', limit: 20, windowMs: DAY },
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
 * reason consumeRateLimit charges rejected calls. A group's `label` comes back
 * on the rejection it caused.
 */
export const consumeRateLimits = async (
  scope: string,
  groups: readonly {
    keys: readonly string[];
    rules: readonly Rule[];
    suffix?: string;
    label?: string;
  }[],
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
    if (!result.allowed && !rejection) {
      rejection = group.label ? { ...result, label: group.label } : result;
    }
  }
  return rejection ?? { allowed: true };
};

/**
 * The send limits for one code or reset link: the address first, then the
 * caller's IP, and the IP only for a send the address let through.
 *
 * Unlike consumeRateLimits(), a rejection stops the charging. The IP budget
 * is the whole school's, shared by everyone behind its one NAT address, and a
 * send the address limit refuses never mails anyone: a double click on slow
 * school Wi-Fi, an impatient "send a new code", a retry of an address that
 * already has an account. Charging the school for those used to eat into a
 * class's minute for nothing. The address is still charged on every call,
 * refused ones included, so hammering one address stays as expensive as
 * before, and the IP still pays for every send that gets past it, which is
 * what caps one device mailing the whole school.
 */
export const consumeSendLimits = async (
  scope: string,
  email: string,
  ip: string,
  now: number = Date.now(),
): Promise<RateLimitResult> => {
  const byAddress = await consumeRateLimit(scope, [email], REGISTRATION_SEND_RULES, now);
  if (!byAddress.allowed) return { ...byAddress, label: 'email' };
  const byIp = await consumeRateLimit(scope, [ip], REGISTRATION_SEND_IP_RULES, now);
  if (!byIp.allowed) return { ...byIp, label: 'ip' };
  return { allowed: true };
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

/** What the labels of the send limits mean, for the English API message. */
const LABEL_TEXT: Record<string, string> = {
  email: ' for this email address',
  ip: ' from this IP address',
};

export const rateLimitMessage = (rule: Rule, label?: string): string =>
  `Too many requests. The limit is ${rule.limit} ${rule.limit === 1 ? 'request' : 'requests'} ${rule.name}` +
  `${(label && LABEL_TEXT[label]) ?? ''}.`;
