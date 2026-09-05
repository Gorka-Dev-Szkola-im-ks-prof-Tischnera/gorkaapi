import { existsSync, readFileSync } from 'node:fs';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { loadDotenvFile } from '../src/config.js';

process.env.NODE_ENV = 'test';

// A local .env.test wins, then these defaults fill in whatever it left out,
// so a fresh clone can run the suite with only a test database to point at.
loadDotenvFile('.env.test');

process.env.DATABASE_URL ??=
  'postgresql://postgres:postgres@localhost:5432/gorkaapi_test?schema=public';
process.env.ISSUER_URL ??= 'http://localhost:4310';
process.env.PORT ??= '4310';
process.env.SESSION_SECRET ??= 'test-secret-test-secret-test-secret-0123456789';
process.env.ALLOWED_EMAIL_DOMAINS ??= 'school.pl,gorka.edu.pl';
process.env.MAIL_TRANSPORT ??= 'console';
process.env.MAIL_FROM ??= 'GorkaAPI <noreply@school.pl>';
process.env.LOG_LEVEL ??= 'silent';
process.env.COOKIE_SECURE ??= 'false';
process.env.TRUST_PROXY ??= '0';

// Signing keys: reuse the developer's jwks.json when it is there, otherwise
// mint a throwaway pair so CI needs no setup step.
if (!process.env.JWKS) {
  const path = process.env.JWKS_PATH ?? './jwks.json';
  if (existsSync(path)) {
    process.env.JWKS = readFileSync(path, 'utf8');
  } else {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = privateKey.export({ format: 'jwk' }) as Record<string, unknown>;
    process.env.JWKS = JSON.stringify([{ ...jwk, kid: randomUUID(), use: 'sig', alg: 'RS256' }]);
  }
}
