import { randomInt } from 'node:crypto';
import argon2 from 'argon2';

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 5;

/** Uniform 6 digit code from the CSPRNG, leading zeros kept. */
export const generateCode = (): string => String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');

/**
 * argon2id rather than a plain digest. A 6 digit code has only a million
 * possibilities, so a stolen table of SHA-256 hashes would be reversed
 * instantly; a memory-hard hash makes that pointless.
 */
export const hashCode = (code: string): Promise<string> => argon2.hash(code, { type: argon2.argon2id });

/** argon2.verify compares in constant time and never throws on a mismatch. */
export const verifyCode = async (hash: string, code: string): Promise<boolean> => {
  try {
    return await argon2.verify(hash, code);
  } catch {
    return false;
  }
};

const CODE_SHAPE = /^[0-9]{6}$/;

export const isCodeShaped = (value: string): boolean => CODE_SHAPE.test(value);
