import { ZodError } from 'zod';
import { HttpError } from './http.js';
import type { Translator } from './i18n.js';
import { logger } from '../logger.js';

/**
 * Turns an error into something a student can read in their own language.
 * HttpError carries a stable `code`, so the dictionary is keyed on that and
 * the English message in the throw site stays as the developer-facing default
 * (and as what the JSON API returns).
 */
export const errorText = (t: Translator, err: unknown): string => {
  if (err instanceof HttpError) {
    const key = `error.${err.code}`;
    const params = (err.details ?? {}) as Record<string, string | number>;
    const text = t(key, params);
    // translate() echoes the key back when there is no entry for it.
    if (text !== key) return text;
    return err.message;
  }

  // Anything else is an internal failure (Prisma, Resend, a bug). Its message
  // can carry database hostnames, table names and source locations, so it is
  // logged for us and the student gets the generic line instead.
  if (!(err instanceof ZodError)) logger.error({ err }, 'unexpected error on a form page');
  return t('error.generic');
};
