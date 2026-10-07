import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * A finer cause under one `code`, for the HTML pages only: they look up
 * `error.<code>.<name>` with `params` before falling back to `error.<code>`.
 * Unlike `details` it is never serialised, so a JSON caller gets exactly the
 * same `{ error, message }` whether or not a reason is attached.
 */
export type ErrorReason = { name: string; params?: Record<string, string | number> };

/** Thrown by route code to produce a specific status without a stack trace. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly reason?: ErrorReason,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (code: string, message: string, details?: unknown): HttpError =>
  new HttpError(400, code, message, details);

export const unauthorized = (message = 'Authentication required'): HttpError =>
  new HttpError(401, 'unauthorized', message);

export const forbidden = (message = 'Not allowed'): HttpError =>
  new HttpError(403, 'forbidden', message);

export const notFound = (message = 'Not found'): HttpError =>
  new HttpError(404, 'not_found', message);

export const tooManyRequests = (message: string, retryAfterSeconds: number): HttpError =>
  new HttpError(429, 'too_many_requests', message, { retryAfterSeconds });

/**
 * Express 5 forwards rejected promises to the error handler on its own, but
 * wrapping keeps the intent explicit and works the same for sync throws.
 */
export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };

/** The caller's IP, honouring `trust proxy`; never empty. */
export const clientIp = (req: Request): string => req.ip ?? req.socket.remoteAddress ?? 'unknown';
