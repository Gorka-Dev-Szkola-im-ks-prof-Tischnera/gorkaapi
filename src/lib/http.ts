import type { NextFunction, Request, RequestHandler, RequestParamHandler, Response } from 'express';

/**
 * A finer cause under one `code`, for the HTML pages only: they look up
 * `error.<code>.<name>` with `params` before falling back to `error.<code>`.
 * Unlike `details` it is never serialised, so a JSON caller gets exactly the
 * same `{ error, message }` whether or not a reason is attached.
 */
export type ErrorReason = { name: string; params?: Record<string, string | number> };

/**
 * Thrown by route and service code to produce a specific status without a
 * stack trace. `code` is the stable machine-readable name a JSON caller sees
 * as `error` (and the key errorText() in src/lib/error-text.ts translates for
 * the HTML pages); `message` is the English text for JSON callers; `details`
 * is optional extra JSON, such as attempts left or retryAfterSeconds.
 * src/middleware/errors.ts turns it into the response.
 */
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

/**
 * `reason` says which limit it was ('email', 'ip') when that changes what the
 * student should do about it. errorText() looks for `error.too_many_requests.<reason>`
 * before the generic line.
 */
export const tooManyRequests = (message: string, retryAfterSeconds: number, reason?: string): HttpError =>
  new HttpError(429, 'too_many_requests', message, { retryAfterSeconds, ...(reason ? { reason } : {}) });

/**
 * Express 5 forwards rejected promises to the error handler on its own, but
 * wrapping keeps the intent explicit and works the same for sync throws.
 */
export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };

/**
 * The caller's IP, honouring `trust proxy`; never empty. Behind Railway
 * (TRUST_PROXY=1) this is the address the proxy saw, taken from
 * X-Forwarded-For. With TRUST_PROXY=0 behind a proxy, every caller would look
 * like the proxy and share one rate-limit bucket. Rate limits key on this.
 */
export const clientIp = (req: Request): string => req.ip ?? req.socket.remoteAddress ?? 'unknown';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * For `router.param('id', uuidParam)`: an id that cannot be one of ours is a
 * 404 before it reaches the database, where a NUL in it would be a 500.
 */
export const uuidParam: RequestParamHandler = (_req, _res, next, value) => {
  next(UUID.test(String(value)) ? undefined : notFound('No such id.'));
};

/**
 * The status for a form shown again with what went wrong on it. Such a page
 * never reaches the error handler, so an error we did not raise on purpose is
 * logged here, or nobody would hear about it.
 */
export const formErrorStatus = (req: Request, err: unknown): number => {
  if (err instanceof HttpError) return err.status;
  req.log.error({ err }, 'form failed');
  return 500;
};
