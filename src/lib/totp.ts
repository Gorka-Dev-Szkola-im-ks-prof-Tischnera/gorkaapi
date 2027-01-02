import { createHmac, randomBytes } from 'node:crypto';

/*
 * The six digits an authenticator app shows: TOTP, RFC 6238, with the settings
 * every app assumes when it is told nothing else (SHA-1, 30 seconds).
 */

const STEP_MS = 30_000;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 20 bytes, the length of the SHA-1 output and what RFC 4226 recommends. */
export const newTotpSecret = (): Buffer => randomBytes(20);

/** Base32 without padding: the form apps take a secret in. */
export const base32 = (bytes: Buffer): string => {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? []).map((five) => ALPHABET[parseInt(five.padEnd(5, '0'), 2)]).join('');
};

export const totpStep = (now: number): number => Math.floor(now / STEP_MS);

export const totpCode = (secret: Buffer, step: number): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const number = digest.readUInt32BE(digest[19]! & 0x0f) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
};

/**
 * The step a code belongs to, or null. One step either side of now counts,
 * because phone clocks drift and typing takes time. Only steps after `after`
 * do, so a code someone watched being typed is already spent.
 */
export const matchTotp = (secret: Buffer, code: string, now: number, after = 0): number | null => {
  const current = totpStep(now);
  return [current, current - 1, current + 1].find((step) => step > after && totpCode(secret, step) === code) ?? null;
};

/** What the QR code says. The app shows "GorkaAPI" and the username. */
export const totpUri = (secret: Buffer, username: string): string =>
  `otpauth://totp/GorkaAPI:${encodeURIComponent(username)}?secret=${base32(secret)}&issuer=GorkaAPI`;
