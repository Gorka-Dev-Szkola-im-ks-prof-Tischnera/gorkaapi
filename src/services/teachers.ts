import type { Prisma, Student, TeacherRequest } from '@prisma/client';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { DEFAULT_LANG, isLang, type Lang } from '../lib/i18n.js';
import { mailer, teacherApprovedEmail } from '../lib/mailer.js';
import { TEACHER_REQUEST_RULES, consumeRateLimit, rateLimitMessage } from '../lib/ratelimit.js';
import { assertAdmin } from '../lib/roles.js';
import { logger } from '../logger.js';
import { notifyAdmins } from './notify.js';

/*
 * "Jestem nauczycielem". Students and teachers have addresses on the same
 * school domain, so nothing about an account proves which one it is. Saying
 * you are a teacher therefore only asks: an ADMIN who knows the school
 * decides, and until then the account stays a STUDENT.
 *
 * The role is more than /panel. Apps receive it in the `role` claim
 * (src/oidc/scopes.ts) and may unlock things of their own with it.
 */

export const TEACHER_NOTE_MAX = 200;

export const teacherRequestOf = (student: Student): Promise<TeacherRequest | null> =>
  prisma.teacherRequest.findUnique({ where: { studentId: student.id } });

/**
 * Somebody who already has a role has nothing to ask. Nor does an account tied
 * to Librus, where only a student account gets in (src/services/librus.ts).
 */
export const mayAskForTeacher = (student: Student): boolean => student.role === 'STUDENT' && !student.librusKey;

/** Asks, or asks again. */
export const requestTeacher = async (student: Student, note: string, lang: Lang): Promise<void> => {
  if (!mayAskForTeacher(student)) return;

  const limit = await consumeRateLimit('teacher:request', [student.id], TEACHER_REQUEST_RULES);
  if (!limit.allowed) {
    throw new HttpError(
      429,
      'too_many_requests',
      rateLimitMessage(limit.rule),
      { retryAfterSeconds: limit.retryAfterSeconds },
      { name: 'ticket' },
    );
  }

  const before = await teacherRequestOf(student);
  await prisma.teacherRequest.upsert({
    where: { studentId: student.id },
    create: { studentId: student.id, note, lang },
    update: { note, lang, status: 'PENDING', decidedAt: null },
  });
  if (before?.status !== 'PENDING') await notifyAdmins('teachers');
};

const person = { select: { displayName: true, username: true, email: true, class: true, createdAt: true } } as const;

export type PendingRequest = Prisma.TeacherRequestGetPayload<{ include: { student: typeof person } }>;

export const listTeacherRequests = async (admin: Student): Promise<PendingRequest[]> => {
  assertAdmin(admin);
  return prisma.teacherRequest.findMany({
    where: { status: 'PENDING' },
    orderBy: { updatedAt: 'asc' },
    include: { student: person },
  });
};

export const countTeacherRequests = (): Promise<number> =>
  prisma.teacherRequest.count({ where: { status: 'PENDING' } });

export type TeacherRow = Pick<Student, 'id' | 'displayName' | 'username' | 'email'>;

/** Everyone with the role, including those who got it by hand in the database. */
export const listTeachers = async (admin: Student): Promise<TeacherRow[]> => {
  assertAdmin(admin);
  return prisma.student.findMany({
    where: { role: 'TEACHER' },
    orderBy: { displayName: 'asc' },
    select: { id: true, displayName: true, username: true, email: true },
  });
};

/**
 * Approves or refuses. Only a request still waiting can be decided, so two
 * admins clicking at once, or a stale page, cannot turn one answer into the
 * other. The role only ever moves up from STUDENT here. False when somebody
 * else was first and nothing changed.
 */
export const decideTeacherRequest = async (admin: Student, id: string, approve: boolean): Promise<boolean> => {
  assertAdmin(admin);
  const request = await prisma.teacherRequest.findUnique({ where: { id }, include: { student: true } });
  if (!request) throw notFound('No request with that id.');

  const decided = await prisma.$transaction(async (tx) => {
    const { count } = await tx.teacherRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: new Date() },
    });
    if (count === 0) return false;
    if (approve) {
      await tx.student.updateMany({ where: { id: request.studentId, role: 'STUDENT' }, data: { role: 'TEACHER' } });
    }
    return true;
  });
  if (!decided || !approve || !request.student.email) return decided;

  try {
    const lang = isLang(request.lang) ? request.lang : DEFAULT_LANG;
    await mailer().send({
      to: request.student.email,
      ...teacherApprovedEmail({ url: `${env().ISSUER_URL}/panel`, lang }),
    });
  } catch (err) {
    logger.error({ err }, 'could not mail a new teacher');
  }
  return true;
};

/** Takes the role away. An ADMIN is left alone: that role is set by hand. */
export const revokeTeacher = async (admin: Student, studentId: string): Promise<void> => {
  assertAdmin(admin);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.student.updateMany({
      where: { id: studentId, role: 'TEACHER' },
      data: { role: 'STUDENT' },
    });
    if (count === 0) throw notFound('No teacher with that id.');
    await tx.teacherRequest.updateMany({
      where: { studentId },
      data: { status: 'REJECTED', decidedAt: new Date() },
    });
  });
};
