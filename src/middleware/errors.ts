import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/http.js';
import { wantsHtml } from '../lib/negotiate.js';
import { logger } from '../logger.js';

/** oidc-provider's error shape. It is not an Error subclass we can import. */
type ProviderError = {
  status?: number;
  statusCode?: number;
  error?: string;
  error_description?: string;
  name?: string;
};

/** These all mean "that interaction is gone", which needs a human explanation. */
const EXPIRED = new Set(['SessionNotFound', 'InvalidRequest']);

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

  // oidc-provider raises its own error objects: a numeric status plus the
  // OAuth error code. Without this they all fell through to a 500, so a student
  // who double-clicked Allow, or came back to a stale /interaction URL, was
  // told "Something went wrong" instead of what actually happened.
  const provider = err as ProviderError;
  const status = provider?.status ?? provider?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500 && provider.error) {
    log.warn({ errorCode: provider.error, status, name: provider.name }, provider.error_description ?? provider.error);

    if (wantsHtml(req)) {
      res.status(status).render('error', {
        title: EXPIRED.has(provider.name ?? '') ? 'This request expired' : 'Cannot continue',
        message: EXPIRED.has(provider.name ?? '')
          ? 'That sign-in request is no longer valid. It may have been completed already, or left open too long. Start again from the app you were signing in to.'
          : (provider.error_description ?? provider.error),
      });
      return;
    }
    res.status(status).json({ error: provider.error, message: provider.error_description ?? provider.error });
    return;
  }

  log.error({ err }, 'unhandled error');
  if (wantsHtml(req)) {
    res.status(500).render('error', {
      title: 'Something went wrong',
      message: 'Sorry, that did not work. Try again in a moment.',
    });
    return;
  }
  res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
};
