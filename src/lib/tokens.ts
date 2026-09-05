import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config.js';

/**
 * Small signed-payload helper used for the registration ticket and the login
 * session cookie. HMAC-SHA256 over a compact JSON payload, base64url encoded.
 * Not a JWT: nothing outside this service ever reads these.
 */
export type SignedPayload = Record<string, unknown> & { exp: number };

const b64url = (input: Buffer | string): string => Buffer.from(input).toString('base64url');

const sign = (data: string, secret: string): string =>
  createHmac('sha256', secret).update(data).digest('base64url');

export const signToken = (payload: SignedPayload, secret: string = env().SESSION_SECRET): string => {
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
};

export const verifyToken = <T extends SignedPayload>(
  token: string,
  secret: string = env().SESSION_SECRET,
  now: number = Date.now(),
): T | null => {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;

  const body = token.slice(0, dot);
  const provided = Buffer.from(token.slice(dot + 1), 'base64url');
  const expected = Buffer.from(sign(body, secret), 'base64url');

  if (provided.length !== expected.length) return null;
  if (!timingSafeEqual(provided, expected)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;

  const typed = payload as T;
  if (typeof typed.exp !== 'number' || typed.exp <= now) return null;
  return typed;
};
