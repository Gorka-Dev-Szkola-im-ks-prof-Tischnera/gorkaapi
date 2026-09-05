import { existsSync } from 'node:fs';
import { loadEnv, loadJwks, type Env } from './env.js';

/**
 * Loads a dotenv file into process.env before the schema runs. Uses the
 * built-in loader (Node >= 20.12) so we do not need a dotenv dependency.
 * Real environment variables always win: loadEnvFile does not overwrite them.
 */
export const loadDotenvFile = (path?: string): void => {
  const file = path ?? (process.env.NODE_ENV === 'test' ? '.env.test' : '.env');
  if (!existsSync(file)) return;
  process.loadEnvFile(file);
};

let cached: Env | null = null;

export const env = (): Env => {
  if (!cached) cached = loadEnv();
  return cached;
};

/** Test helper: forget the memoised env so a new one is parsed. */
export const resetEnvCache = (): void => {
  cached = null;
};

/** The RS256 signing keys, read from JWKS or the file JWKS_PATH points at. */
export const loadJwksFromEnv = (): unknown[] => loadJwks(env());
