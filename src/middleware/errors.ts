import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/http.js';
import { logger } from '../logger.js';

export const notFoundHandler: RequestHandler = (req, res) => {
  if (req.accepts('html') && !req.path.startsWith('/dev/') && !req.path.startsWith('/register/')) {
    res.status(404).render('error', { title: 'Not found', message: 'This page does not exist.' });
    return;
  }
  res.status(404).json({ error: 'not_found', message: 'Not found' });
};

/** Shapes every failure into `{ error, message }` and keeps stacks off the wire. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const log = req.log ?? logger;

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'invalid_request',
      message: 'Request validation failed',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof HttpError) {
    if (err.status === 429) {
      const retryAfter = (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
      if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
    }
    if (err.status >= 500) log.error({ err }, 'request failed');
    // Named errorCode, not code: "code" is on the pino redact list because
    // it is what a verification code arrives as.
    else log.warn({ errorCode: err.code, status: err.status }, err.message);
    res.status(err.status).json({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
    return;
  }

  log.error({ err }, 'unhandled error');
  res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
};
