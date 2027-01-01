import { env } from '../config.js';
import { prisma } from '../db.js';
import { mailer, staffNoticeEmail } from '../lib/mailer.js';
import { STAFF_NOTICE_RULES, consumeRateLimit } from '../lib/ratelimit.js';
import { logger } from '../logger.js';

/** How long a page waits for the mail before it moves on without it. */
const WAIT_MS = 3000;

/**
 * Tells the admins by mail that something is waiting in /panel.
 *
 * Capped hard (STAFF_NOTICE_RULES), because anyone can send a ticket without
 * an account and the mail quota is the one the sign-up codes live on. Nothing
 * is lost over the cap: the mail says how many are waiting, and the panel
 * lists them all. It never throws, so a mail outage cannot lose a ticket,
 * and never holds the page for long: a slow mail finishes in the background.
 */
export const notifyAdmins = async (kind: 'tickets' | 'teachers'): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const enough = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, WAIT_MS);
  });
  await Promise.race([send(kind), enough]);
  clearTimeout(timer);
};

const send = async (kind: 'tickets' | 'teachers'): Promise<void> => {
  try {
    const limit = await consumeRateLimit('staff:notice', [kind], STAFF_NOTICE_RULES);
    if (!limit.allowed) return;

    const [admins, waiting] = await Promise.all([
      prisma.student.findMany({ where: { role: 'ADMIN' }, select: { email: true } }),
      kind === 'tickets'
        ? prisma.ticket.count({ where: { status: 'OPEN' } })
        : prisma.teacherRequest.count({ where: { status: 'PENDING' } }),
    ]);
    if (admins.length === 0) logger.warn({ kind }, 'nobody has the ADMIN role, so nobody was told');

    const url = `${env().ISSUER_URL}${kind === 'tickets' ? '/panel' : '/panel/nauczyciele'}`;
    const mail = staffNoticeEmail(kind, { waiting, url });
    const results = await Promise.allSettled(
      admins.flatMap(({ email }) => (email ? [mailer().send({ to: email, ...mail })] : [])),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) logger.error({ err: failed[0]?.reason, failed: failed.length }, 'could not mail an admin');
  } catch (err) {
    logger.error({ err, kind }, 'could not notify the admins');
  }
};
