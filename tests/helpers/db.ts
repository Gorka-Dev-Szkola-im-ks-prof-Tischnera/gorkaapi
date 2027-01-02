import { prisma } from '../../src/db.js';

/** Wipes every table the suites touch. Order matters: children first. */
export const resetDatabase = async (): Promise<void> => {
  await prisma.$transaction([
    prisma.oidcPayload.deleteMany(),
    prisma.rateLimitHit.deleteMany(),
    prisma.verificationCode.deleteMany(),
    prisma.passwordReset.deleteMany(),
    prisma.oAuthClient.deleteMany(),
    prisma.ticket.deleteMany(),
    prisma.teacherRequest.deleteMany(),
    prisma.secondStep.deleteMany(),
    prisma.student.deleteMany(),
  ]);
};
