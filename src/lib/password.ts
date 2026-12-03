import argon2 from 'argon2';

/*
 * Password rules: 10 to 200 characters, not on the short common list below,
 * and not one character repeated. No composition rules (digits, symbols):
 * length does more, and rules like that push students to "Haslo123!".
 * The upper bound only stops someone posting megabytes to make argon2 work.
 *
 * Hashing is argon2id with the parameters OWASP recommends as a minimum:
 * 19 MiB memory, 2 iterations, 1 lane. verifyPassword reads the parameters
 * from the stored hash, so raising them later only affects new hashes.
 */

export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;

/**
 * A deliberately small list: the point is to stop the handful of passwords a
 * bored classmate would try first, not to replace a real breach corpus.
 */
const COMMON_PASSWORDS = new Set(
  [
    'password',
    'password1',
    'password123',
    'passw0rd123',
    '1234567890',
    '12345678901',
    '123456789012',
    'qwertyuiop',
    'qwerty12345',
    'letmein123',
    'iloveyou123',
    'admin12345',
    'administrator',
    'welcome123',
    'football123',
    'dragon12345',
    'sunshine123',
    'princess123',
    'monkey12345',
    'abcd123456',
    'zaq12wsx',
    'zaq1@wsx',
    'qwertyuiop1',
    'haslo12345',
    'zxcvbnm123',
    'gorkaapi123',
    'schoolpass',
    'student123',
    'uczen12345',
    'trustno1234',
  ].map((value) => value.toLowerCase()),
);

export type PasswordCheck =
  | { ok: true }
  | { ok: false; code: 'weak_password' | 'common_password'; reason: string };

export const checkPasswordStrength = (password: string): PasswordCheck => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: 'weak_password',
      reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: 'weak_password',
      reason: `Password must be at most ${MAX_PASSWORD_LENGTH} characters`,
    };
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return {
      ok: false,
      code: 'common_password',
      reason: 'That password is too common, pick another one',
    };
  }
  if (/^(.)\1+$/.test(password)) {
    return {
      ok: false,
      code: 'common_password',
      reason: 'That password is too common, pick another one',
    };
  }
  return { ok: true };
};

export const hashPassword = (password: string): Promise<string> =>
  argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });

export const verifyPassword = async (hash: string, password: string): Promise<boolean> => {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
};
