/**
 * Registers a client straight in the database, for local testing before the
 * developer panel exists and for bootstrapping first-party apps on a fresh
 * deployment. Prints the secret once; only its argon2 hash is stored.
 *
 *   npx tsx scripts/seed-test-client.ts <client_id> <redirect_uri> [name]
 */
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { loadDotenvFile } from '../src/config.js';

loadDotenvFile();

const { prisma } = await import('../src/db.js');

const [clientId, redirectUri, name] = process.argv.slice(2);
if (!clientId || !redirectUri) {
  console.error('usage: tsx scripts/seed-test-client.ts <client_id> <redirect_uri> [name]');
  process.exit(1);
}

const secret = randomBytes(32).toString('base64url');
const clientSecretHash = await argon2.hash(secret, { type: argon2.argon2id });

await prisma.oAuthClient.upsert({
  where: { clientId },
  create: {
    clientId,
    clientSecretHash,
    name: name ?? clientId,
    redirectUris: [redirectUri],
    isFirstParty: true,
  },
  update: { clientSecretHash, redirectUris: [redirectUri], name: name ?? clientId },
});

console.log(JSON.stringify({ client_id: clientId, client_secret: secret, redirect_uri: redirectUri }, null, 2));
await prisma.$disconnect();
