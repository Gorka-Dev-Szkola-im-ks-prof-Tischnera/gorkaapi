import type { Request, RequestHandler, Response } from 'express';
import { prisma } from '../db.js';
import type { Student } from '@prisma/client';
import { clearCookie, readCookie, setCookie } from './cookies.js';
import { unauthorized } from './http.js';
import { isLibrusRenewalDue } from './school-proof.js';
import { signToken, verifyToken } from './tokens.js';

export const SESSION_COOKIE = 'gorka_sid';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * `auth` is when the password behind this sign-in was typed, in epoch ms. It
 * rides along unchanged when the cookie is reissued, so it is what a password
 * reset and an app's max_age or prompt=login are measured against. Cookies
 * from before it existed have none, and count as signed in at the epoch.
 */
type SessionPayload = { sub: string; auth?: number; exp: number };

declare module 'express-serve-static-core' {
  interface Request {
    student?: Student;
    /** When the student behind `req.student` last typed their password, if known. */
    studentAuthAt?: number;
  }
}

const issue = (res: Response, studentId: string, auth: number | undefined): void => {
  const token = signToken({
    sub: studentId,
    ...(auth === undefined ? {} : { auth }),
    exp: Date.now() + SESSION_TTL_MS,
  });
  setCookie(res, SESSION_COOKIE, token, { maxAgeMs: SESSION_TTL_MS });
};

/** Right after the password was typed: signing in, registering, a reset. */
export const startSession = (res: Response, studentId: string): void =>
  issue(res, studentId, Date.now());

export const endSession = (res: Response): void => clearCookie(res, SESSION_COOKIE);

/**
 * Whether a sign-in made at `authMs` predates the student's last password
 * reset. oidc-provider keeps whole seconds; its callers pass the last
 * millisecond of that second, so the student's own sign-in right after a
 * reset is never mistaken for an older one.
 */
export const signedInBeforeRevocation = (
  student: Pick<Student, 'sessionsRevokedAt'>,
  authMs: number | undefined,
): boolean =>
  student.sessionsRevokedAt !== null && (authMs ?? 0) < student.sessionsRevokedAt.getTime();

/** An oidc-provider timestamp (epoch seconds) as the latest moment it can mean. */
export const endOfSecond = (epochSeconds: number): number => epochSeconds * 1000 + 999;

const readSession = (req: Request): SessionPayload | null => {
  const raw = readCookie(req, SESSION_COOKIE);
  if (!raw) return null;
  const payload = verifyToken<SessionPayload>(raw);
  return payload && typeof payload.sub === 'string' ? payload : null;
};

/**
 * Loads the signed-in student onto the request when there is one. Rolling:
 * a session past its halfway point is reissued so an active student is never
 * logged out mid-flow, while an idle cookie still expires.
 *
 * The cookie is stateless, so a reset cannot delete it; it is refused here
 * instead, when the sign-in it carries is older than the reset. The same goes
 * for one that outlived the school year its Librus confirmation was for.
 */
export const loadSession = (): RequestHandler => async (req, res, next) => {
  const session = readSession(req);
  if (!session) return next();

  const student = await prisma.student.findUnique({ where: { id: session.sub } });
  if (!student || signedInBeforeRevocation(student, session.auth) || isLibrusRenewalDue(student)) {
    endSession(res);
    return next();
  }

  req.student = student;
  req.studentAuthAt = session.auth;
  if (session.exp - Date.now() < SESSION_TTL_MS / 2) issue(res, student.id, session.auth);
  next();
};

/** Guard for the developer panel and anything else that needs a real student. */
export const requireStudent = (): RequestHandler => (req, _res, next) => {
  if (!req.student) return next(unauthorized('Sign in first'));
  next();
};

/** Same guard for HTML pages: bounce to /login with a return path. */
export const requireStudentPage = (): RequestHandler => (req, res, next) => {
  if (req.student) return next();
  const returnTo = encodeURIComponent(req.originalUrl);
  res.redirect(`/login?returnTo=${returnTo}`);
};
