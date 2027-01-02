import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import type { Student } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, badRequest, tooManyRequests } from '../lib/http.js';
import { SECOND_STEP_RULES, consumeRateLimit, rateLimitMessage } from '../lib/ratelimit.js';
import { signedInBeforeRevocation } from '../lib/session.js';
import { signToken, verifyToken, type SignedPayload } from '../lib/tokens.js';
import { base32, matchTotp, newTotpSecret, totpUri } from '../lib/totp.js';
import { confirmPassword } from './auth.js';

/*
 * The optional second step of signing in: six digits from an authenticator
 * app, asked for after the password, after Librus and after a password reset
 * alike. A way in that skipped it would be the way in an attacker takes, so
 * the routes start sessions through finishSignIn() (src/routes/second-step.ts)
 * and never on their own.
 *
 * Someone who passed the first step only carries a signed ticket until the
 * code comes. It names the student under `student`, not `sub`, because any
 * signed payload with a `sub` would pass for a login cookie (lib/session.ts).
 */

export const SECOND_STEP_TTL_MS = 10 * 60 * 1000;
const SETUP_TTL_MS = 30 * 60 * 1000;
const RECOVERY_CODES = 8;
/** No 0 and O, 1 and I or L: these get copied by hand from a piece of paper. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

type Ticket = SignedPayload & { student: string; passedAt: number; purpose: 'second-step' };
type Setup = SignedPayload & { student: string; secret: string; purpose: 'second-step-setup' };

/** AES-256-GCM under a key of its own, so the table alone gives nobody any codes. */
const key = (): Buffer => Buffer.from(hkdfSync('sha256', env().SESSION_SECRET, '', 'gorkaapi second step', 32));

const seal = (secret: Buffer): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  return Buffer.concat([iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString('base64url');
};

/** Null when SESSION_SECRET has changed since. Recovery codes still work then. */
const unseal = (sealed: string): Buffer | null => {
  const bytes = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(-16));
  try {
    return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
  } catch {
    return null;
  }
};

/** 50 bits of chance each, so a plain hash is enough: there is no list to try. */
const newRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODES }, () => {
    const code = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join('');
    return `${code.slice(0, 5)}-${code.slice(5)}`;
  });

const plain = (code: string): string => code.replace(/[\s-]/g, '').toUpperCase();

const hashRecoveryCode = (code: string): string => createHash('sha256').update(plain(code)).digest('hex');

const wrongCode = (): HttpError => new HttpError(401, 'wrong_second_step', 'Wrong code, or one that was already used.');

/** Spends one code, from the app or a recovery one. Each works once. */
const spendCode = async (studentId: string, typed: string, now: number): Promise<void> => {
  // Charged before anything is checked, so parallel guesses all count.
  const limit = await consumeRateLimit('second-step', [studentId], SECOND_STEP_RULES, now);
  if (!limit.allowed) {
    throw tooManyRequests(rateLimitMessage(limit.rule), limit.retryAfterSeconds, 'second_step');
  }

  const row = await prisma.secondStep.findUnique({ where: { studentId } });
  if (!row) throw badRequest('second_step_off', 'The second step is turned off for this account.');

  // Each write repeats its condition, so of two requests with one code only
  // one gets through.
  let spent: number;
  if (/^\d{6}$/.test(plain(typed))) {
    const secret = unseal(row.secret);
    const step = secret && matchTotp(secret, plain(typed), now, row.lastStep);
    if (step === null) throw wrongCode();
    spent = (
      await prisma.secondStep.updateMany({ where: { studentId, lastStep: { lt: step } }, data: { lastStep: step } })
    ).count;
  } else {
    const hash = hashRecoveryCode(typed);
    spent = await prisma.$executeRaw`
      UPDATE "second_steps" SET "recoveryCodes" = array_remove("recoveryCodes", ${hash})
      WHERE "studentId" = ${studentId} AND ${hash} = ANY("recoveryCodes")`;
  }
  if (spent !== 1) throw wrongCode();
};

/** What /account says about it. */
export const secondStepOf = async (studentId: string): Promise<{ recoveryCodesLeft: number } | null> => {
  const row = await prisma.secondStep.findUnique({ where: { studentId }, select: { recoveryCodes: true } });
  return row && { recoveryCodesLeft: row.recoveryCodes.length };
};

/** For a student who passed the first step: the ticket to the second one, or null when they have none. */
export const secondStepTicket = async (studentId: string, now: number = Date.now()): Promise<string | null> => {
  if (!(await secondStepOf(studentId))) return null;
  const ticket: Ticket = { student: studentId, passedAt: now, purpose: 'second-step', exp: now + SECOND_STEP_TTL_MS };
  return signToken(ticket);
};

const readTicket = (token: string | null, now: number): Ticket | null => {
  const ticket = token ? verifyToken<Ticket>(token, undefined, now) : null;
  return ticket?.purpose === 'second-step' ? ticket : null;
};

export const isSecondStepPending = (token: string | null, now: number = Date.now()): boolean =>
  readTicket(token, now) !== null;

/** The second step itself. */
export const passSecondStep = async (
  input: { ticket: string | null; code: string },
  now: number = Date.now(),
): Promise<Student> => {
  const ticket = readTicket(input.ticket, now);
  const student = ticket && (await prisma.student.findUnique({ where: { id: ticket.student } }));
  // A reset in the meantime means the password behind this ticket is gone.
  if (!student || signedInBeforeRevocation(student, ticket.passedAt)) {
    throw new HttpError(401, 'second_step_expired', 'That took too long. Sign in again.');
  }
  await spendCode(student.id, input.code, now);
  return student;
};

export type SecondStepSetup = { token: string; secret: string; uri: string };

const setupFrom = (student: Student, secret: Buffer, token: string): SecondStepSetup => ({
  token,
  secret: base32(secret),
  uri: totpUri(secret, student.username),
});

/**
 * A new secret to scan. Nothing is saved until a code made from it comes back,
 * so it travels in the form, signed and tied to this student.
 */
export const startSecondStepSetup = (student: Student, now: number = Date.now()): SecondStepSetup => {
  const secret = newTotpSecret();
  const payload: Setup = {
    student: student.id,
    secret: secret.toString('base64url'),
    purpose: 'second-step-setup',
    exp: now + SETUP_TTL_MS,
  };
  return setupFrom(student, secret, signToken(payload));
};

/** The same setup again after a failed try, so the app does not have to be set up twice. */
export const resumeSecondStepSetup = (
  student: Student,
  token: string,
  now: number = Date.now(),
): (SecondStepSetup & { bytes: Buffer }) | null => {
  const payload = verifyToken<Setup>(token, undefined, now);
  if (payload?.purpose !== 'second-step-setup' || payload.student !== student.id) return null;
  const bytes = Buffer.from(payload.secret, 'base64url');
  return { ...setupFrom(student, bytes, token), bytes };
};

/*
 * Each of the next three asks for the password as well. A session left open on
 * a school computer must not be enough to lock its owner out, or to take the
 * protection off.
 */

/** Turns it on and returns the recovery codes, which are never shown again. */
export const turnOnSecondStep = async (
  student: Student,
  input: { setup: string; code: string; password: string; ip: string },
  now: number = Date.now(),
): Promise<string[]> => {
  const setup = resumeSecondStepSetup(student, input.setup, now);
  if (!setup) throw badRequest('second_step_setup_expired', 'That QR code expired. Scan the new one.');
  await confirmPassword(student, input.password, input.ip, now);
  const step = matchTotp(setup.bytes, plain(input.code), now);
  if (step === null) throw wrongCode();

  const codes = newRecoveryCodes();
  const { count } = await prisma.secondStep.createMany({
    data: {
      studentId: student.id,
      secret: seal(setup.bytes),
      lastStep: step,
      recoveryCodes: codes.map(hashRecoveryCode),
    },
    skipDuplicates: true,
  });
  if (count !== 1) throw new HttpError(409, 'second_step_on', 'The second step is already on.');
  return codes;
};

type Proof = { code: string; password: string; ip: string };

export const renewRecoveryCodes = async (
  student: Student,
  input: Proof,
  now: number = Date.now(),
): Promise<string[]> => {
  await confirmPassword(student, input.password, input.ip, now);
  await spendCode(student.id, input.code, now);
  const codes = newRecoveryCodes();
  await prisma.secondStep.update({
    where: { studentId: student.id },
    data: { recoveryCodes: codes.map(hashRecoveryCode) },
  });
  return codes;
};

export const turnOffSecondStep = async (student: Student, input: Proof, now: number = Date.now()): Promise<void> => {
  await confirmPassword(student, input.password, input.ip, now);
  await spendCode(student.id, input.code, now);
  await prisma.secondStep.deleteMany({ where: { studentId: student.id } });
};
