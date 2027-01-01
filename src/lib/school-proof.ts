import type { Student } from '@prisma/client';

/*
 * What still proves that an account belongs to someone at this school.
 *
 * A verified school address does, for good. A Librus confirmation does until
 * the school year it was made in is over, because that is as long as the class
 * it read can be trusted (src/services/librus.ts).
 */

type Proof = Pick<Student, 'emailVerifiedAt' | 'librusKey' | 'classVerifiedUntil' | 'graduatedAt'>;

/** Whether `class` came from Librus and is still this school year's. */
export const isClassVerified = (student: Pick<Student, 'classVerifiedUntil'>, now = Date.now()): boolean =>
  student.classVerifiedUntil !== null && student.classVerifiedUntil.getTime() > now;

/**
 * Whether the student has to sign in through Librus again before anything
 * else works. Only for accounts Librus alone vouches for: one with a verified
 * school address keeps working and just loses the "confirmed" mark on its
 * class. Someone marked as a graduate has no class left to confirm.
 */
export const isLibrusRenewalDue = (student: Proof, now = Date.now()): boolean =>
  student.librusKey !== null &&
  student.emailVerifiedAt === null &&
  student.graduatedAt === null &&
  !isClassVerified(student, now);
