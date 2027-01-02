import { createHmac } from 'node:crypto';
import type { Student } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, tooManyRequests } from '../lib/http.js';
import { LibrusError, readLibrusPerson, type LibrusFailure, type LibrusPerson } from '../lib/librus.js';
import {
  LIBRUS_RULES,
  REGISTRATION_SEND_IP_RULES,
  consumeRateLimits,
  rateLimitMessage,
} from '../lib/ratelimit.js';
import { foldName, foldTypedAddress } from '../lib/wizard.js';
import { logger } from '../logger.js';
import { librusTicket } from './registration.js';

/*
 * "Zaloguj się przez Librusa": the electronic register confirms that someone
 * is a student here, and in which class.
 *
 * Librus is asked once a school year, not on every visit. The login and the
 * password go to Librus and are forgotten when the answer comes back
 * (src/lib/librus.ts). What an account keeps is the class, two dates and
 * librusKey, an HMAC of the login. The HMAC needs LIBRUS_KEY_SECRET to compute:
 * a Librus login is seven digits and a letter, so a plain hash of one could be
 * undone by trying them all.
 */

const config = (): { schoolName: string; keySecret: string } => {
  const { librus } = env();
  if (!librus) throw new HttpError(404, 'not_found', 'Signing in through Librus is turned off.');
  return librus;
};

export const isLibrusEnabled = (): boolean => env().librus !== null;

const librusKey = (login: string): string =>
  createHmac('sha256', config().keySecret).update(login.trim().toLowerCase()).digest('base64url');

/** Lowercase letters and digits only, Polish ones folded: "Rabka-Zdrój" and "Rabka Zdroj" are one place. */
const plain = (value: string): string => foldTypedAddress(value).replace(/[^a-z0-9]/g, '');

const DAY = 24 * 60 * 60 * 1000;

/** How long a class read from last year's record counts while Librus catches up. */
const STALE_CLASS_DAYS = 14;

/**
 * Until when a class read now can be trusted: midnight (Polish time) before
 * 1 September after the school year it belongs to.
 *
 * At the turn of the year Librus may still answer with last year's class for
 * some days. Trusting that until next September would be wrong for a whole
 * year, and refusing it would lock the student out over Librus being late, so
 * it counts for two weeks and is then asked again.
 */
export const classValidUntil = (yearEnd: string | null, now: number): Date => {
  const today = new Date(now);
  const endYear = yearEnd
    ? Number(yearEnd.slice(0, 4))
    : today.getUTCFullYear() + (today.getUTCMonth() >= 8 ? 1 : 0);
  return new Date(Math.max(Date.UTC(endYear, 7, 31, 22), now + STALE_CLASS_DAYS * DAY));
};

export type LibrusProof = {
  key: string;
  firstName: string;
  lastName: string;
  /** In our spelling, e.g. "3t". */
  class: string;
  validUntil: Date;
};

const FAILURES: Record<LibrusFailure, { status: number; code: string; message: string }> = {
  credentials: { status: 401, code: 'librus_credentials', message: 'Librus refused that login or password.' },
  captcha: {
    status: 503,
    code: 'librus_captcha',
    message: 'Librus wants a captcha. Sign in once on its own site, then come back.',
  },
  busy: { status: 503, code: 'librus_busy', message: 'Librus is asking for a moment of rest. Try again shortly.' },
  unavailable: { status: 503, code: 'librus_unavailable', message: 'Librus is not answering. Try again later.' },
};

const proofFrom = (person: LibrusPerson, now: number): LibrusProof => {
  if (plain(person.schoolName) !== plain(config().schoolName)) {
    // The one thing worth logging: a typo in LIBRUS_SCHOOL_NAME looks like this.
    logger.warn({ school: person.schoolName }, 'librus account from another school');
    throw new HttpError(403, 'librus_wrong_school', 'That Librus account belongs to another school.');
  }
  const schoolClass = plain(person.className).slice(0, 10);
  if (!person.isStudent || !schoolClass) {
    throw new HttpError(403, 'librus_not_student', 'Use a student account. A parent or teacher account has no class.');
  }
  return {
    key: librusKey(person.login),
    firstName: person.firstName,
    lastName: person.lastName,
    class: schoolClass,
    validUntil: classValidUntil(person.yearEnd, now),
  };
};

const askLibrus = async (
  input: { login: string; password: string; ip: string },
  now: number,
): Promise<LibrusProof> => {
  // Otherwise this form would be a way to guess Librus passwords with our
  // address on them. Keyed by the HMAC: bucket names are rows in a table.
  const limit = await consumeRateLimits(
    'librus',
    [
      { keys: [librusKey(input.login)], rules: LIBRUS_RULES },
      { keys: [input.ip], rules: REGISTRATION_SEND_IP_RULES, suffix: 'ip' },
    ],
    now,
  );
  if (!limit.allowed) throw tooManyRequests(rateLimitMessage(limit.rule), limit.retryAfterSeconds);

  try {
    return proofFrom(await readLibrusPerson(input.login.trim(), input.password), now);
  } catch (err) {
    if (!(err instanceof LibrusError)) throw err;
    if (err.kind !== 'credentials') logger.warn({ kind: err.kind, detail: err.message }, 'librus did not answer');
    const failure = FAILURES[err.kind];
    throw new HttpError(failure.status, failure.code, failure.message);
  }
};

const confirmClass = (studentId: string, proof: LibrusProof, now: number): Promise<Student> =>
  prisma.student.update({
    where: { id: studentId },
    data: {
      librusKey: proof.key,
      class: proof.class,
      classVerifiedAt: new Date(now),
      classVerifiedUntil: proof.validUntil,
    },
  });

export type LibrusInput = { login: string; password: string; ip: string };

export type LibrusSignIn =
  | { kind: 'known'; student: Student }
  /** First visit: the ticket stands in for a verified address at /register/complete. */
  | { kind: 'new'; registrationToken: string };

/** Signs in whoever this Librus account belongs to, refreshing their class. */
export const signInWithLibrus = async (input: LibrusInput, now: number = Date.now()): Promise<LibrusSignIn> => {
  const proof = await askLibrus(input, now);
  const owner = await prisma.student.findUnique({ where: { librusKey: proof.key } });
  return owner
    ? { kind: 'known', student: await confirmClass(owner.id, proof, now) }
    : { kind: 'new', registrationToken: librusTicket(proof, now) };
};

/**
 * Whether a Librus name can belong to a school address (nazwisko.imie). Only
 * the surname, either half of a double-barrelled one, because the rest of an
 * address varies.
 */
const fitsAddress = (lastName: string, email: string): boolean => {
  const local = email.slice(0, email.lastIndexOf('@'));
  return foldName(lastName)
    .split('-')
    .some((part) => part.length > 1 && local.includes(part));
};

/**
 * Confirms the class of the account that is signed in, and ties the Librus
 * account to it. The proof comes from linkLibrus() below or, when Librus has
 * answered a moment ago, from the registration ticket (src/routes/librus.ts).
 *
 * On a shared school computer the account on screen can be the previous
 * student's, and tying the wrong Librus account to it would let one of them
 * into the other's account from then on. So the Librus account has to be the
 * one already tied to it, or a new one whose surname is in the address.
 */
export const tieLibrus = async (
  student: Student,
  proof: LibrusProof,
  now: number = Date.now(),
): Promise<Student> => {
  if (student.librusKey !== proof.key) {
    const owner = await prisma.student.findUnique({ where: { librusKey: proof.key } });
    if (owner) {
      throw new HttpError(409, 'librus_taken', 'That Librus account is tied to another GorkaAPI account.');
    }
    if (student.librusKey !== null || !student.email || !fitsAddress(proof.lastName, student.email)) {
      throw new HttpError(409, 'librus_other_person', 'That Librus account belongs to someone else.');
    }
  }
  return confirmClass(student.id, proof, now);
};

/** The same, asking Librus first. */
export const linkLibrus = async (
  student: Student,
  input: LibrusInput,
  now: number = Date.now(),
): Promise<Student> => tieLibrus(student, await askLibrus(input, now), now);
