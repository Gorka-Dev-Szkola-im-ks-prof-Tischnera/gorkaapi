import { readFileSync } from 'node:fs';
import { z } from 'zod';

const csv = (value: string): string[] =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

const booleanish = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no']))
  .transform((value) => value === 'true' || value === '1' || value === 'yes');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  ISSUER_URL: z
    .string()
    .url()
    .transform((value) => value.replace(/\/+$/, '')),
  SESSION_SECRET: z
    .string()
    .min(
      32,
      'SESSION_SECRET must be at least 32 characters. Generate one with: ' +
        `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`,
    ),
  ALLOWED_EMAIL_DOMAINS: z
    .string()
    .min(1, 'ALLOWED_EMAIL_DOMAINS is required')
    .transform((value) => csv(value).map((domain) => domain.toLowerCase())),
  JWKS: z.string().optional().default(''),
  JWKS_PATH: z.string().optional().default('./jwks.json'),
  MAIL_TRANSPORT: z.enum(['console', 'resend']).optional(),
  RESEND_API_KEY: z.string().optional().default(''),
  MAIL_FROM: z.string().min(1).default('GorkaAPI <noreply@localhost>'),
  TRUST_PROXY: z.string().optional().default('0'),
  LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
    .default('info'),
  COOKIE_SECURE: z.union([booleanish, z.literal('')]).optional(),
  SCHOOL_WEBMAIL_URL: z.string().url().default('https://outlook.office.com/'),
  EXTRA_CORS_ORIGINS: z
    .string()
    .optional()
    .default('')
    .transform((value) => csv(value)),
});

export type Env = Omit<z.infer<typeof schema>, 'COOKIE_SECURE' | 'MAIL_TRANSPORT'> & {
  isProduction: boolean;
  isTest: boolean;
  cookieSecure: boolean;
  mailTransport: 'console' | 'resend';
  trustProxy: boolean | number | string;
};

/** `trust proxy` takes a boolean, a hop count, or an IP/subnet string. */
const parseTrustProxy = (raw: string): boolean | number | string => {
  const value = raw.trim();
  if (value === '' || value === '0' || value.toLowerCase() === 'false') return false;
  if (value.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
};

export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const value = parsed.data;
  const isProduction = value.NODE_ENV === 'production';
  const mailTransport = value.MAIL_TRANSPORT ?? (isProduction ? 'resend' : 'console');

  if (mailTransport === 'resend' && !value.RESEND_API_KEY) {
    throw new Error('Invalid environment configuration:\n  RESEND_API_KEY: required when MAIL_TRANSPORT=resend');
  }

  const { COOKIE_SECURE, MAIL_TRANSPORT: _ignored, ...rest } = value;

  return {
    ...rest,
    isProduction,
    isTest: value.NODE_ENV === 'test',
    cookieSecure: typeof COOKIE_SECURE === 'boolean' ? COOKIE_SECURE : isProduction,
    mailTransport,
    trustProxy: parseTrustProxy(value.TRUST_PROXY),
  };
};

/**
 * The RS256 keys used to sign ID tokens. Production must pass them in JWKS;
 * development falls back to the file written by `npm run jwks:generate`.
 */
export const loadJwks = (env: Pick<Env, 'JWKS' | 'JWKS_PATH' | 'isProduction'>): unknown[] => {
  // No file fallback in production: a misconfigured deploy would otherwise
  // sign ID tokens with whatever development key happened to be on disk.
  if (env.isProduction && !env.JWKS.trim()) {
    throw new Error('No signing keys found. Production must pass them in JWKS; JWKS_PATH is for development only.');
  }
  const raw = env.JWKS.trim() ? env.JWKS : readFileSyncOrEmpty(env.JWKS_PATH);
  if (!raw) {
    throw new Error(
      `No signing keys found. Set JWKS, or run "npm run jwks:generate" to write ${env.JWKS_PATH}.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('JWKS is not valid JSON. It must be a JSON array of JWKs.');
  }
  const keys = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { keys?: unknown[] }).keys)
      ? (parsed as { keys: unknown[] }).keys
      : null;
  if (!keys || keys.length === 0) {
    throw new Error('JWKS must be a non-empty JSON array of JWKs, or an object with a "keys" array.');
  }
  return keys;
};

const readFileSyncOrEmpty = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};
