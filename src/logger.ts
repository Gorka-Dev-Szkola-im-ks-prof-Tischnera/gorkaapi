import pino from 'pino';
import { env } from './config.js';

/**
 * Anything listed here is stripped before it reaches a log line. Verification
 * codes, tokens, passwords and client secrets must never be logged.
 */
const REDACTED = [
  'code',
  'password',
  'librusLogin',
  'librusPassword',
  'passwordHash',
  'client_secret',
  'clientSecret',
  'clientSecretHash',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'cookie',
  '*.code',
  '*.password',
  '*.librusLogin',
  '*.librusPassword',
  '*.client_secret',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

export const logger = pino({
  level: env().LOG_LEVEL,
  redact: { paths: REDACTED, censor: '[redacted]' },
  base: { service: 'gorkaapi' },
});

export type Logger = typeof logger;
