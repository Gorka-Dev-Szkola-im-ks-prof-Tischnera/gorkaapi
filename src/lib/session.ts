import type { Request, RequestHandler, Response } from 'express';
import { prisma } from '../db.js';
import type { Student } from '@prisma/client';
import { clearCookie, readCookie, setCookie } from './cookies.js';
import { unauthorized } from './http.js';
import { signToken, verifyToken } from './tokens.js';

export const SESSION_COOKIE = 'gorka_sid';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

type SessionPayload = { sub: string; exp: number };

declare module 'express-serve-static-core' {
  interface Request {
    student?: Student;
  }
}

export const startSession = (res: Response, studentId: string): void => {
  const token = signToken({ sub: studentId, exp: Date.now() + SESSION_TTL_MS });
  setCookie(res, SESSION_COOKIE, token, { maxAgeMs: SESSION_TTL_MS });
};

export const endSession = (res: Response): void => clearCookie(res, SESSION_COOKIE);

export const sessionStudentId = (req: Request): string | null => {
  const raw = readCookie(req, SESSION_COOKIE);
  if (!raw) return null;
  const payload = verifyToken<SessionPayload>(raw);
  return payload && typeof payload.sub === 'string' ? payload.sub : null;
};

/**
 * Loads the signed-in student onto the request when there is one. Rolling:
 * a session past its halfway point is reissued so an active student is never
 * logged out mid-flow, while an idle cookie still expires.
 */
export const loadSession = (): RequestHandler => async (req, res, next) => {
  const studentId = sessionStudentId(req);
  if (!studentId) return next();

  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student) {
    endSession(res);
    return next();
  }

  req.student = student;
  startSession(res, student.id);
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
