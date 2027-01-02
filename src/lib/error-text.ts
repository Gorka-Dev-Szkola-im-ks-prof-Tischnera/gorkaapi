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
    const details = (err.details ?? {}) as Record<string, unknown>;
    const params: Record<string, string | number> = { ...err.reason?.params };
    for (const [name, value] of Object.entries(details)) {
      if (typeof value === 'string' || typeof value === 'number') params[name] = value;
    }
    // A wait in seconds reads badly as "spróbuj za 3417 s", so every message
    // that wants it gets it as {wait}, already rounded to something human.
    if (typeof details.retryAfterSeconds === 'number') params.wait = waitText(details.retryAfterSeconds);

    // A more specific line first when the error says which case it is, such
    // as a send limit hit by one address rather than by the whole school.
    // `reason` on the error itself is the same idea for codes whose JSON body
    // must not change (see ErrorReason in src/lib/http.ts).
    const reason = err.reason?.name ?? details.reason;
    if (typeof reason === 'string') {
      const specificKey = `${key}.${reason}`;
      const specific = t(specificKey, params);
      if (specific !== specificKey) return specific;
    }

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

/**
 * For a form that asks for a code and the password together: which of the two
 * fields the message belongs under.
 */
export const codeFormErrors = (
  t: Translator,
  err: unknown,
): { error: string | null; passwordError: string | null } => {
  const message = err ? errorText(t, err) : null;
  return err instanceof HttpError && err.code === 'wrong_password'
    ? { error: null, passwordError: message }
    : { error: message, passwordError: null };
};

/** "45 s" under a minute, whole minutes rounded up after that. */
export const waitText = (seconds: number): string => {
  const whole = Math.max(1, Math.ceil(seconds));
  return whole < 60 ? `${whole} s` : `${Math.ceil(whole / 60)} min`;
};
