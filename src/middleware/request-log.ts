import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { logger } from '../logger.js';

declare module 'express-serve-static-core' {
  interface Request {
    id: string;
    log: typeof logger;
  }
}

/**
 * One structured line per request. Query strings are dropped because
 * verification codes and authorization codes travel in them.
 */
export const requestLog = (): RequestHandler => (req, res, next) => {
  const id = req.get('x-request-id') ?? randomUUID();
  req.id = id;
  req.log = logger.child({ requestId: id });
  res.setHeader('x-request-id', id);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    // How many proxies actually sit in front of us. The count, never the
    // addresses: TRUST_PROXY has to match this or the IP rate limit keys on
    // the proxy instead of the student, and one shared address would lock the
    // whole school out after five signups.
    const forwarded = (req.get('x-forwarded-for') ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

    // True when express resolved the caller to the left-most forwarded address,
    // which is the student rather than a proxy. If this is ever false in
    // production, TRUST_PROXY does not match the real topology.
    const ipIsClient = forwarded.length === 0 || req.ip === forwarded[0];

    req.log.info(
      {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        forwardedHops: forwarded.length,
        ipIsClient,
      },
      'request',
    );
  });

  next();
};
