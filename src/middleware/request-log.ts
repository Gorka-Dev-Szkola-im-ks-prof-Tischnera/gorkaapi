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
    req.log.info(
      {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      },
      'request',
    );
  });

  next();
};
