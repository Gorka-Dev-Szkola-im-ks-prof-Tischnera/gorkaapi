import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { errorText } from '../lib/error-text.js';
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
    res.status(404).render('error', {
      title: req.t('error.notFoundTitle'),
      message: req.t('error.notFound'),
    });
    return;
  }
  res.status(404).json({ error: 'not_found', message: 'Not found' });
};

/**
 * The one place a failure becomes a response. Route code throws; this decides
 * what the caller sees, in this order:
 *
 *   ZodError        400 JSON { error: 'invalid_request', details: [...] }.
 *                   Routes that serve forms catch their own validation
 *                   errors first and re-render the form instead.
 *   HttpError       its own status and code (src/lib/http.ts). A browser gets
 *                   the error page with the message translated by errorText();
 *                   a JSON caller gets { error, message, details? } in English.
 *                   429 also sets Retry-After.
 *   oidc-provider   any 4xx error object it raises (status + OAuth error code).
 *                   SessionNotFound and InvalidRequest mean the interaction
 *                   expired or was already used (a double click, a stale tab),
 *                   so a browser is told that instead of a raw error code.
 *   anything else   500, generic message, full error in the log only.
 *
 * Logging: 4xx is logged at warn with just the code and status, 5xx at error
 * with the error object. Stacks never reach the response.
 */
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

    // A browser gets the styled error page in its own language; a JSON caller
    // keeps the stable English message and the machine-readable code.
    if (wantsHtml(req)) {
      res.status(err.status).render('error', {
        title: req.t('error.cannotContinue'),
        message: errorText(req.t, err),
      });
      return;
    }

    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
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
      const expired = EXPIRED.has(provider.name ?? '');
      res.status(status).render('error', {
        title: req.t(expired ? 'error.expiredTitle' : 'error.cannotContinue'),
        message: expired ? req.t('error.expired') : (provider.error_description ?? provider.error),
        expired,
      });
      return;
    }
    res.status(status).json({ error: provider.error, message: provider.error_description ?? provider.error });
    return;
  }

  log.error({ err }, 'unhandled error');
  if (wantsHtml(req)) {
    res.status(500).render('error', {
      title: req.t('error.title'),
      message: req.t('error.generic'),
    });
    return;
  }
  res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
};
