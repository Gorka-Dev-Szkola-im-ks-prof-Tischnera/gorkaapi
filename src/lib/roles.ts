import type { RequestHandler } from 'express';
import type { Student } from '@prisma/client';
import { forbidden } from './http.js';

/*
 * Who may open /panel (src/routes/panel.ts).
 *
 *   TEACHER  reads, answers and closes tickets, and sees the list of every app
 *            without being able to change one
 *   ADMIN    the same, plus deleting tickets and deciding who is a teacher
 *
 * The role is read from the database on every request (loadSession), so a role
 * given or taken away works from the next click, with no new sign-in.
 */

type WithRole = Pick<Student, 'role'>;

export const isAdmin = (student: WithRole | null | undefined): boolean => student?.role === 'ADMIN';

export const isStaff = (student: WithRole | null | undefined): boolean =>
  student?.role === 'TEACHER' || isAdmin(student);

/** Service code calls these too, so a route that forgets its guard stays shut. */
export const assertStaff = (student: WithRole | null | undefined): void => {
  if (!isStaff(student)) throw forbidden('Only teachers and admins may do that.');
};

export const assertAdmin = (student: WithRole | null | undefined): void => {
  if (!isAdmin(student)) throw forbidden('Only an admin may do that.');
};

/** Guards for pages behind requireStudentPage(): a student gets a plain 403. */
export const requireStaff = (): RequestHandler => (req, _res, next) => {
  assertStaff(req.student);
  next();
};

export const requireAdmin = (): RequestHandler => (req, _res, next) => {
  assertAdmin(req.student);
  next();
};
