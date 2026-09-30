import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Student } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { normaliseEmail } from '../lib/email.js';
import { HttpError, badRequest, tooManyRequests, unauthorized } from '../lib/http.js';
import { mailer, passwordResetEmail } from '../lib/mailer.js';
import { checkPasswordStrength, hashPassword, verifyPassword } from '../lib/password.js';
import {
  LOGIN_RULES,
  REGISTRATION_SEND_RULES,
  consumeRateLimit,
  rateLimitMessage,
} from '../lib/ratelimit.js';
import { revokeOidcForAccount } from '../oidc/adapter.js';
// Registration owns the rule for what counts as a school address, and a reset
// has to apply the same one: every account was created through that gate.
import { resolveSchoolEmail } from './registration.js';

export const RESET_TTL_MS = 30 * 60 * 1000;

/**
 * Verifying a throwaway hash when the account does not exist keeps the reply
 * time flat, so a stopwatch cannot tell a real username from a made-up one.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Zt9k1lJvVQPFYFvBBIhO0Zn1IjJc1FVQBd8FUGF4H0Q';

/** Sign in by username or by school email address. */
export const authenticate = async (
  input: { identifier: string; password: string; ip: string },
  now: number = Date.now(),
): Promise<Student> => {
  const identifier = input.identifier.trim().toLowerCase();

  const limit = await consumeRateLimit('login', [identifier, input.ip], LOGIN_RULES, now);
  if (!limit.allowed) throw tooManyRequests(rateLimitMessage(limit.rule), limit.retryAfterSeconds);

  const email = identifier.includes('@') ? normaliseEmail(identifier) : null;
  const student = await prisma.student.findFirst({
    where: email ? { email } : { username: identifier },
  });

  const ok = await verifyPassword(student?.passwordHash ?? DUMMY_HASH, input.password);
  if (!student || !ok) throw unauthorized('Wrong username or password.');
  if (!student.emailVerifiedAt) {
    throw new HttpError(403, 'email_not_verified', 'Verify your school email address first.');
  }

  return student;
};

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Mails a one-time reset link to the school address on the account.
 *
 * Whether that address is registered is never revealed: an unknown address
 * gets the same silent success, so the endpoint cannot be walked to build a
 * directory of the school. A non-school address is a different matter and is
 * refused out loud, because no account can ever live on one and the allowed
 * domains are public policy rather than a secret.
 */
export const requestPasswordReset = async (
  input: { emailInput: string; ip: string },
  now: number = Date.now(),
): Promise<void> => {
  // Completes the address first when the school has one domain, so the form
  // can go on asking for just the part before "@", then applies the allowlist.
  const email = resolveSchoolEmail(input.emailInput);

  const limit = await consumeRateLimit(
    'password:reset',
    [email, input.ip],
    REGISTRATION_SEND_RULES,
    now,
  );
  if (!limit.allowed) throw tooManyRequests(rateLimitMessage(limit.rule), limit.retryAfterSeconds);

  const student = await prisma.student.findUnique({ where: { email } });
  if (!student) return;

  // Only the newest link may be used; asking again retires the older ones, so
  // five requests do not leave five working links sitting in an inbox.
  await prisma.passwordReset.updateMany({
    where: { studentId: student.id, consumedAt: null },
    data: { consumedAt: new Date(now) },
  });

  const token = randomBytes(32).toString('base64url');
  await prisma.passwordReset.create({
    data: {
      studentId: student.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(now + RESET_TTL_MS),
    },
  });

  // The token travels in the link and is never stored: only its SHA-256 is.
  const url = `${env().ISSUER_URL}/reset-password?token=${encodeURIComponent(token)}`;
  await mailer().send({ to: student.email, ...passwordResetEmail(url) });
};

/** Consumes the reset token and sets the new password. */
export const completePasswordReset = async (
  input: { token: string; password: string },
  now: number = Date.now(),
): Promise<Student> => {
  const strength = checkPasswordStrength(input.password);
  if (!strength.ok) throw badRequest(strength.code, strength.reason);

  const provided = Buffer.from(hashToken(input.token), 'hex');
  const record = await prisma.passwordReset.findUnique({
    where: { tokenHash: hashToken(input.token) },
  });

  // Compare again in constant time so the lookup is not the only check.
  const matches =
    record !== null &&
    provided.length === Buffer.from(record.tokenHash, 'hex').length &&
    timingSafeEqual(provided, Buffer.from(record.tokenHash, 'hex'));

  if (!record || !matches || record.consumedAt || record.expiresAt.getTime() <= now) {
    throw badRequest('invalid_reset_token', 'That reset link is no longer valid. Ask for a new one.');
  }

  const passwordHash = await hashPassword(input.password);
  // A reset is how a student takes back an account someone else got into, so
  // it ends every way in there is: the login cookie on every device, the
  // sessions oidc-provider keeps, and each app's grant with all its tokens.
  // The timestamp is what the cookie, the sessions and the tokens are checked
  // against when used; deleting the rows as well makes it immediate. Apps get
  // the student back after one fresh sign-in.
  const [, , student] = await prisma.$transaction([
    prisma.passwordReset.update({
      where: { id: record.id },
      data: { consumedAt: new Date(now) },
    }),
    // Changing the password retires every other link for that student, so an
    // older mail still in the inbox cannot undo the change a minute later.
    prisma.passwordReset.updateMany({
      where: { studentId: record.studentId, consumedAt: null },
      data: { consumedAt: new Date(now) },
    }),
    prisma.student.update({
      where: { id: record.studentId },
      data: { passwordHash, sessionsRevokedAt: new Date(now) },
    }),
    revokeOidcForAccount(record.studentId),
  ]);

  return student;
};
