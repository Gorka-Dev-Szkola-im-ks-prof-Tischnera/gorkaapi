import type { Request, RequestHandler, Response } from 'express';
import { prisma } from '../db.js';
import type { Student } from '@prisma/client';
import { clearCookie, readCookie, setCookie } from './cookies.js';
import { unauthorized } from './http.js';
import { signToken, verifyToken } from './tokens.js';

export const SESSION_COOKIE = 'gorka_sid';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * `ver` is the student's sessionVersion when the cookie was issued. Cookies
 * from before the field existed have none and count as version 0.
 */
type SessionPayload = { sub: string; ver?: number; exp: number };

declare module 'express-serve-static-core' {
  interface Request {
    student?: Student;
  }
}

export const startSession = (res: Response, student: Pick<Student, 'id' | 'sessionVersion'>): void => {
  const token = signToken({
    sub: student.id,
    ver: student.sessionVersion,
    exp: Date.now() + SESSION_TTL_MS,
  });
  setCookie(res, SESSION_COOKIE, token, { maxAgeMs: SESSION_TTL_MS });
};

export const endSession = (res: Response): void => clearCookie(res, SESSION_COOKIE);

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
 * The cookie is stateless, so the version is what makes it revocable: bumping
 * sessionVersion on the student turns every cookie issued before that into a
 * signed-out visitor, however long it still had to run.
 */
export const loadSession = (): RequestHandler => async (req, res, next) => {
  const session = readSession(req);
  if (!session) return next();

  const student = await prisma.student.findUnique({ where: { id: session.sub } });
  if (!student || (session.ver ?? 0) !== student.sessionVersion) {
    endSession(res);
    return next();
  }

  req.student = student;
  startSession(res, student);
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
