import { Prisma, type Student } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import {
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  generateCode,
  hashCode,
  isCodeShaped,
  verifyCode,
} from '../lib/codes.js';
import { checkSchoolEmail } from '../lib/email.js';
import { HttpError, badRequest, tooManyRequests } from '../lib/http.js';
import type { Lang } from '../lib/i18n.js';
import { mailer, verificationEmail } from '../lib/mailer.js';
import { checkPasswordStrength, hashPassword } from '../lib/password.js';
import {
  VERIFY_IP_RULES,
  VERIFY_RULES,
  consumeRateLimits,
  consumeSendLimits,
  rateLimitMessage,
} from '../lib/ratelimit.js';
import { signToken, verifyToken } from '../lib/tokens.js';
import { confirmPassword } from './auth.js';
import type { LibrusProof } from './librus.js';

/*
 * Registration in three steps, each its own HTTP call (src/routes/register.ts
 * serves both the HTML forms and the JSON API on top of these):
 *
 *   1. sendVerificationCode: school address in, six digit code out by mail.
 *   2. checkVerificationCode: address + code in, registration ticket out.
 *   3. completeRegistration: ticket + username, name, class, password in,
 *      Student row out. The route then starts a login session.
 *
 * The ticket is how step 3 knows step 2 happened without a server-side
 * session: a payload { email, purpose: 'register', exp } signed with
 * HMAC-SHA256 under SESSION_SECRET (src/lib/tokens.ts), valid for
 * REGISTRATION_TICKET_TTL_MS. `purpose` stops any other signed payload, such
 * as the login cookie, being replayed as a ticket.
 *
 * Someone who signs in through Librus for the first time skips to step 3 with
 * a ticket of the other kind (librusTicket, made in src/services/librus.ts),
 * which carries what Librus confirmed in place of an address.
 *
 * Codes are stored only as argon2id hashes (src/lib/codes.ts) with an
 * attempts counter. Five wrong guesses burn the code, and asking for a new
 * code marks every older one consumed, so at most one code per address is
 * ever live. Together with the per-address rate limit that keeps guessing a
 * million-value code out of reach.
 */

export const REGISTRATION_TICKET_TTL_MS = 30 * 60 * 1000;

type EmailTicket = { email: string; purpose: 'register'; exp: number };

/** What Librus confirmed, as it travels in the ticket. `validUntil` is epoch ms. */
type LibrusTicket = Omit<LibrusProof, 'validUntil'> & {
  validUntil: number;
  purpose: 'register-librus';
  exp: number;
};

const emailTakenError = (existingAccount = false): HttpError =>
  new HttpError(
    409,
    'email_taken',
    'That address already has an account. Sign in instead.',
    undefined,
    existingAccount ? { name: 'adding' } : undefined,
  );

/**
 * Resolves the caller's address, or throws the right 400 for a bad one.
 * Shared with the password reset flow, which has to accept exactly the same
 * addresses this gate let in.
 */
export const resolveSchoolEmail = (input: string): string => {
  const checked = checkSchoolEmail(input, env().ALLOWED_EMAIL_DOMAINS);
  if (checked.ok) return checked.email;
  if (checked.reason === 'domain_not_allowed') {
    const domains = env().ALLOWED_EMAIL_DOMAINS.join(', ');
    throw badRequest(
      'domain_not_allowed',
      `School addresses only. Allowed domains: ${domains}.`,
      { domains },
    );
  }
  throw badRequest('invalid_email', 'That does not look like an email address.');
};

/**
 * Step 1: POST /register/email. `lang` picks the language of the mail. With
 * `existingAccount` the address is for an account that has none yet
 * (addSchoolEmail), and the mail says so.
 */
export const sendVerificationCode = async (
  input: { emailInput: string; ip: string; lang?: Lang; existingAccount?: boolean },
  now: number = Date.now(),
): Promise<{ email: string; expiresAt: Date }> => {
  const email = resolveSchoolEmail(input.emailInput);

  // Strict per address, much looser per IP: the school sits behind one NAT
  // address (see REGISTRATION_SEND_IP_RULES). The address goes first, and the
  // school's shared IP budget pays only for a send the address limit let
  // through (consumeSendLimits), so double clicks and early resends cost the
  // class nothing. Charged before the "account already exists" check on
  // purpose: otherwise this endpoint would answer "is X registered?" as fast
  // as anyone could ask. The label says which of the two ran out.
  const limit = await consumeSendLimits('register:send', email, input.ip, now);
  if (!limit.allowed) {
    throw tooManyRequests(rateLimitMessage(limit.rule, limit.label), limit.retryAfterSeconds, limit.label);
  }

  const existing = await prisma.student.findUnique({ where: { email } });
  if (existing) throw emailTakenError(input.existingAccount);

  // Only the newest code may be used; asking again invalidates the old one.
  await prisma.verificationCode.updateMany({
    where: { email, consumedAt: null },
    data: { consumedAt: new Date(now) },
  });

  const code = generateCode();
  const expiresAt = new Date(now + CODE_TTL_MS);
  await prisma.verificationCode.create({
    data: { email, codeHash: await hashCode(code), expiresAt },
  });

  const body = verificationEmail(code, {
    to: email,
    ttlMs: CODE_TTL_MS,
    lang: input.lang,
    existingAccount: input.existingAccount,
  });
  await mailer().send({ to: email, ...body });

  return { email, expiresAt };
};

type CodeInput = { emailInput: string; code: string; ip: string };

/** Spends the code mailed to an address and returns that address. */
const spendVerificationCode = async (input: CodeInput, now: number): Promise<string> => {
  const email = resolveSchoolEmail(input.emailInput);

  const limit = await consumeRateLimits(
    'register:verify',
    [
      { keys: [email], rules: VERIFY_RULES },
      { keys: [input.ip], rules: VERIFY_IP_RULES },
    ],
    now,
  );
  if (!limit.allowed) throw tooManyRequests(rateLimitMessage(limit.rule), limit.retryAfterSeconds);

  if (!isCodeShaped(input.code)) {
    throw badRequest('invalid_code', 'The code is six digits.');
  }

  const record = await prisma.verificationCode.findFirst({
    where: { email, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) {
    throw badRequest('code_not_found', 'No active code for that address. Ask for a new one.');
  }
  if (record.expiresAt.getTime() <= now) {
    throw badRequest('code_expired', 'That code has expired. Ask for a new one.');
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    await prisma.verificationCode.update({
      where: { id: record.id },
      data: { consumedAt: new Date(now) },
    });
    throw badRequest('code_burned', 'Too many wrong attempts. Ask for a new code.');
  }

  if (!(await verifyCode(record.codeHash, input.code))) {
    // Increment in the database rather than writing back attempts + 1: with
    // a read-then-write, parallel wrong guesses all saw the same count and
    // got more than MAX_ATTEMPTS tries between them.
    const { attempts } = await prisma.verificationCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
      select: { attempts: true },
    });
    const burned = attempts >= MAX_ATTEMPTS;
    if (burned) {
      await prisma.verificationCode.update({
        where: { id: record.id },
        data: { consumedAt: new Date(now) },
      });
      throw badRequest('code_burned', 'Too many wrong attempts. Ask for a new code.');
    }
    throw badRequest('invalid_code', `Wrong code. ${MAX_ATTEMPTS - attempts} attempts left.`, {
      left: MAX_ATTEMPTS - attempts,
    });
  }

  // Claim the code with one conditional write, so it is spent exactly once
  // and a right guess racing the wrong ones that burned it does not count.
  const claimed = await prisma.verificationCode.updateMany({
    where: { id: record.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } },
    data: { consumedAt: new Date(now) },
  });
  if (claimed.count !== 1) {
    throw badRequest('code_burned', 'Too many wrong attempts. Ask for a new code.');
  }

  return email;
};

export type VerifyResult = { email: string; registrationToken: string };

/** Step 2: POST /register/verify. */
export const checkVerificationCode = async (
  input: CodeInput,
  now: number = Date.now(),
): Promise<VerifyResult> => {
  const email = await spendVerificationCode(input, now);
  const ticket: EmailTicket = { email, purpose: 'register', exp: now + REGISTRATION_TICKET_TTL_MS };
  return { email, registrationToken: signToken(ticket) };
};

/**
 * Gives an account made through Librus its school address, so either one can
 * vouch for its owner. Asks for the password too: with only the open session
 * to go by, whoever sits down at a school computer next could add their own
 * mailbox and reset the password through it.
 */
export const addSchoolEmail = async (
  student: Student,
  input: CodeInput & { password: string },
  now: number = Date.now(),
): Promise<void> => {
  // First, because a wrong password must not cost the student the code.
  await confirmPassword(student, input.password, input.ip, now);
  const email = await spendVerificationCode(input, now);
  try {
    await prisma.student.updateMany({
      where: { id: student.id, email: null },
      data: { email, emailVerifiedAt: new Date(now) },
    });
  } catch (err) {
    // Someone registered with it since the code went out.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw emailTakenError(true);
    throw err;
  }
};

/** The ticket for a Librus account nobody has registered with yet. */
export const librusTicket = (proof: LibrusProof, now: number): string => {
  const ticket: LibrusTicket = {
    ...proof,
    validUntil: proof.validUntil.getTime(),
    purpose: 'register-librus',
    exp: now + REGISTRATION_TICKET_TTL_MS,
  };
  return signToken(ticket);
};

const readRegistrationTicket = (token: string, now: number): EmailTicket | LibrusTicket => {
  const payload = verifyToken<EmailTicket | LibrusTicket>(token, undefined, now);
  if (payload?.purpose !== 'register' && payload?.purpose !== 'register-librus') {
    throw badRequest('invalid_ticket', 'That registration session expired. Start again.');
  }
  return payload;
};

/** What Librus confirmed, when the ticket came from there. */
export const librusProofFrom = (token: string | null, now: number = Date.now()): LibrusProof | null => {
  const payload = token ? verifyToken<EmailTicket | LibrusTicket>(token, undefined, now) : null;
  if (payload?.purpose !== 'register-librus') return null;
  const { key, firstName, lastName, class: schoolClass, validUntil } = payload;
  return { key, firstName, lastName, class: schoolClass, validUntil: new Date(validUntil) };
};

export type CompleteInput = {
  registrationToken: string;
  username: string;
  password: string;
  displayName: string;
  studentClass?: string | undefined;
};

/** Step 3: POST /register/complete. */
export const completeRegistration = async (
  input: CompleteInput,
  now: number = Date.now(),
): Promise<Student> => {
  const ticket = readRegistrationTicket(input.registrationToken, now);

  const strength = checkPasswordStrength(input.password);
  if (!strength.ok) throw badRequest(strength.code, strength.reason);

  const username = input.username.trim().toLowerCase();

  if (ticket.purpose === 'register') {
    if (await prisma.student.findUnique({ where: { email: ticket.email } })) throw emailTakenError();
  } else if (await prisma.student.findUnique({ where: { librusKey: ticket.key } })) {
    throw new HttpError(409, 'librus_taken', 'That Librus account already has a GorkaAPI account.');
  }
  if (await prisma.student.findUnique({ where: { username } })) {
    throw new HttpError(409, 'username_taken', 'That username is taken.');
  }

  return prisma.student.create({
    data: {
      // The class typed in the form only counts when Librus has not said.
      ...(ticket.purpose === 'register'
        ? {
            email: ticket.email,
            emailVerifiedAt: new Date(now),
            class: input.studentClass?.trim().toLowerCase() || null,
          }
        : {
            librusKey: ticket.key,
            class: ticket.class,
            classVerifiedAt: new Date(now),
            classVerifiedUntil: new Date(ticket.validUntil),
          }),
      username,
      passwordHash: await hashPassword(input.password),
      displayName: input.displayName.trim(),
    },
  });
};
