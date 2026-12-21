import { createHash, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';

/**
 * Client secrets are 32 random bytes minted by the server, not passwords a
 * person picked, so there is no dictionary to slow down and a memory-hard KDF
 * buys nothing. It did cost a lot: every /token, /token/introspection and
 * /token/revocation call ran a 64 MiB argon2 verify on the libuv threadpool,
 * which anyone who knows a (public) client_id could trigger in a loop with a
 * wrong secret and stall student sign-in for the whole school. A SHA-256
 * digest of a 256-bit random value is just as infeasible to reverse and costs
 * microseconds.
 */
const PREFIX = 'sha256:';

const digest = (secret: string): Buffer => createHash('sha256').update(secret, 'utf8').digest();

export const hashClientSecret = (secret: string): string => `${PREFIX}${digest(secret).toString('hex')}`;

export type ClientSecretCheck = { ok: boolean; legacy: boolean };

/**
 * Constant-time check of a presented secret against what is stored. Rows
 * written before the switch still hold an argon2id hash; those keep working
 * (flagged `legacy` so the caller can upgrade them) until they are re-hashed
 * or the secret is rotated.
 */
export const verifyClientSecret = async (stored: string, actual: string): Promise<ClientSecretCheck> => {
  if (stored.startsWith(PREFIX)) {
    const expected = Buffer.from(stored.slice(PREFIX.length), 'hex');
    const presented = digest(actual);
    const ok = expected.length === presented.length && timingSafeEqual(expected, presented);
    return { ok, legacy: false };
  }
  if (stored.startsWith('$argon2')) {
    try {
      return { ok: await argon2.verify(stored, actual), legacy: true };
    } catch {
      return { ok: false, legacy: true };
    }
  }
  return { ok: false, legacy: false };
};
