/**
 * Writes an RS256 JWKS for signing ID tokens.
 *
 *   npm run jwks:generate            -> ./jwks.json (git-ignored, dev only)
 *   npm run jwks:generate -- --stdout
 *
 * For production, run with --stdout and paste the single line into the JWKS
 * environment variable. The private key never belongs in the repo.
 */
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const toStdout = args.includes('--stdout');
const outIndex = args.indexOf('--out');
const outPath = outIndex >= 0 ? args[outIndex + 1] : undefined;
const target = outPath ?? process.env.JWKS_PATH ?? './jwks.json';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const jwk = privateKey.export({ format: 'jwk' }) as Record<string, unknown>;
const keys = [{ ...jwk, kid: randomUUID(), use: 'sig', alg: 'RS256' }];
const serialised = JSON.stringify(keys);

if (toStdout) {
  process.stdout.write(`${serialised}\n`);
} else {
  writeFileSync(target, `${serialised}\n`, { mode: 0o600 });
  console.log(`wrote ${keys.length} RS256 key to ${target}`);
  console.log('This file is git-ignored. For production run with --stdout and set JWKS.');
}
