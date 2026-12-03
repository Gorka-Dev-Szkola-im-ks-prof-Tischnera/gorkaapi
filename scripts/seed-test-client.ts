/**
 * Registers a client straight in the database, for local testing before the
 * developer panel exists and for bootstrapping first-party apps on a fresh
 * deployment. Prints the secret once; only its hash is stored, in the same
 * format the developer panel writes (src/lib/client-secret.ts).
 *
 * The client is seeded as first party, so it skips the consent screen. Do not
 * point this at somebody else's app.
 *
 *   npx tsx scripts/seed-test-client.ts <client_id> <name> <redirect_uri> [more redirect uris...]
 */
import { randomBytes } from 'node:crypto';
import { loadDotenvFile } from '../src/config.js';
import { hashClientSecret } from '../src/lib/client-secret.js';

loadDotenvFile();

const { prisma } = await import('../src/db.js');
const { validateRedirectUri } = await import('../src/services/apps.js');

const [clientId, name, ...redirectUris] = process.argv.slice(2);
if (!clientId || !name || redirectUris.length === 0) {
  console.error(
    'usage: tsx scripts/seed-test-client.ts <client_id> <name> <redirect_uri> [more redirect uris...]',
  );
  process.exit(1);
}

// The same check POST /dev/apps runs, so a URI seeded here can never be one
// /authorize would refuse to match later.
let checkedUris: string[];
try {
  checkedUris = redirectUris.map(validateRedirectUri);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const secret = randomBytes(32).toString('base64url');
const clientSecretHash = hashClientSecret(secret);

await prisma.oAuthClient.upsert({
  where: { clientId },
  create: {
    clientId,
    clientSecretHash,
    name,
    redirectUris: checkedUris,
    isFirstParty: true,
  },
  // isFirstParty is repeated here on purpose: re-running the script has to leave
  // the row in the state it describes, and a client seeded by hand is first
  // party whether or not the row already existed.
  update: { clientSecretHash, redirectUris: checkedUris, name, isFirstParty: true },
});

console.log(
  JSON.stringify({ client_id: clientId, client_secret: secret, redirect_uris: checkedUris }, null, 2),
);
await prisma.$disconnect();
