import { randomBytes } from 'node:crypto';
import { hashClientSecret } from '../lib/client-secret.js';
import type { OAuthClient, Student } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/http.js';
import { invalidateOriginCache } from '../lib/origins.js';
import { assertStaff } from '../lib/roles.js';

/*
 * The developer panel's model: apps (OAuth clients) that students register
 * for their own projects. Both the HTML panel and the JSON API in
 * src/routes/dev.ts call these functions.
 *
 * Who may touch an app (ownedApp below): its owner, or any ADMIN. Everyone
 * else gets 403, and an unknown id 404. A TEACHER may look at every app in
 * /panel/apki (listAllApps) but not change one.
 *
 * First-party apps (isFirstParty, set by hand or by scripts/seed-test-client.ts)
 * skip the consent screen, so only an ADMIN may delete one.
 *
 * Secrets: generated here, returned to the caller exactly once (create and
 * rotate), and stored only as a hash (src/lib/client-secret.ts). Rotation
 * replaces the hash in one write, so the old secret stops working at once and
 * there is no overlap window; the app has to be redeployed with the new one.
 *
 * oidc-provider does not cache clients: PrismaClientAdapter in
 * src/oidc/adapter.ts reads oauth_clients on every lookup, so an update takes
 * effect on the next request. Writes that can change redirect URIs call
 * invalidateOriginCache(), because the CORS allow list (src/lib/origins.ts)
 * is cached and built from them.
 */

export const MAX_REDIRECT_URIS = 10;

/** Public shape of an app. Never carries the secret or its hash. */
export type AppView = {
  id: string;
  clientId: string;
  name: string;
  logoUrl: string | null;
  redirectUris: string[];
  isFirstParty: boolean;
  createdAt: string;
};

const toAppView = (client: OAuthClient): AppView => ({
  id: client.id,
  clientId: client.clientId,
  name: client.name,
  logoUrl: client.logoUrl,
  redirectUris: client.redirectUris,
  isFirstParty: client.isFirstParty,
  createdAt: client.createdAt.toISOString(),
});

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

type RedirectUriReason =
  | 'wildcard'
  | 'not_absolute'
  | 'fragment'
  | 'scheme'
  | 'plain_http'
  | 'none'
  | 'too_many'
  | 'duplicate';

/**
 * Every refusal keeps the one code and the English message JSON callers have
 * always had. The reason is for the panel, which says the same thing in the
 * page's language from `error.invalid_redirect_uri.<reason>`.
 */
const invalidRedirectUri = (
  reason: RedirectUriReason,
  message: string,
  params?: Record<string, string | number>,
): HttpError =>
  new HttpError(400, 'invalid_redirect_uri', message, undefined, { name: reason, params });

/**
 * Whether plain http is fine for this host: the loopback, or an IPv4 address
 * in a private range (10/8, 172.16/12, 192.168/16) or 127/8. Students test on
 * a phone against the laptop next to it, or on a Raspberry Pi in the
 * classroom, at an address like http://192.168.1.20:3000, and none of those
 * can get a certificate. A code sent back over such an address never leaves
 * the local network; a public address still needs https, or the code would
 * cross the internet in clear text.
 *
 * `url.hostname` comes out of the URL parser already normalised, so
 * `http://0300.0250.1.1` arrives here as `192.168.1.1` and a name such as
 * `192.168.1.1.example.com` does not look like an address at all.
 */
export const isLocalHttpHost = (hostname: string): boolean => {
  if (LOOPBACK_HOSTS.has(hostname)) return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
};

/**
 * Redirect URIs are matched byte for byte at /authorize, so anything that
 * cannot be matched that way is refused here rather than confusing someone
 * later: no wildcards, no fragments, and plain HTTP only on the loopback or a
 * private network address.
 */
export const validateRedirectUri = (raw: string): string => {
  const value = raw.trim();
  if (value.includes('*')) {
    throw invalidRedirectUri('wildcard', `Wildcards are not allowed: ${value}`, { uri: value });
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidRedirectUri('not_absolute', `Not an absolute URL: ${value}`, { uri: value });
  }

  if (url.hash) {
    throw invalidRedirectUri('fragment', `A redirect URI cannot have a fragment: ${value}`, {
      uri: value,
    });
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw invalidRedirectUri('scheme', `Only http and https are supported: ${value}`, {
      uri: value,
    });
  }
  if (url.protocol === 'http:' && !isLocalHttpHost(url.hostname)) {
    throw invalidRedirectUri(
      'plain_http',
      `Plain http is only allowed on localhost and local network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Use https for ${url.hostname}.`,
      { host: url.hostname },
    );
  }

  return value;
};

const validateRedirectUris = (uris: string[]): string[] => {
  if (uris.length === 0) {
    throw invalidRedirectUri('none', 'Register at least one redirect URI.');
  }
  if (uris.length > MAX_REDIRECT_URIS) {
    throw invalidRedirectUri('too_many', `At most ${MAX_REDIRECT_URIS} redirect URIs.`, {
      max: MAX_REDIRECT_URIS,
    });
  }

  const checked = uris.map(validateRedirectUri);
  const unique = new Set(checked);
  if (unique.size !== checked.length) {
    throw invalidRedirectUri('duplicate', 'The same redirect URI is listed twice.');
  }
  return checked;
};

const generateClientId = (): string => `app_${randomBytes(12).toString('hex')}`;
const generateSecret = (): string => randomBytes(32).toString('base64url');

export type CreateAppInput = {
  name: string;
  redirectUris: string[];
  logoUrl?: string | undefined;
};

/** The one moment the secret exists in plain text outside the caller's hands. */
export const createApp = async (
  owner: Student,
  input: CreateAppInput,
): Promise<{ app: AppView; clientSecret: string }> => {
  const redirectUris = validateRedirectUris(input.redirectUris);
  const clientSecret = generateSecret();

  const client = await prisma.oAuthClient.create({
    data: {
      clientId: generateClientId(),
      clientSecretHash: hashClientSecret(clientSecret),
      name: input.name.trim(),
      logoUrl: input.logoUrl?.trim() || null,
      redirectUris,
      ownerStudentId: owner.id,
    },
  });

  invalidateOriginCache();
  return { app: toAppView(client), clientSecret };
};

export const listApps = async (owner: Student): Promise<AppView[]> => {
  const clients = await prisma.oAuthClient.findMany({
    where: { ownerStudentId: owner.id },
    orderBy: { createdAt: 'desc' },
  });
  return clients.map(toAppView);
};

export type AppOverview = AppView & {
  /** Null when the owner's account is gone, or for a seeded first-party app. */
  owner: Pick<Student, 'displayName' | 'username' | 'class'> | null;
};

/** Every app and who made it, to look at. For teachers and admins. */
export const listAllApps = async (staff: Student): Promise<AppOverview[]> => {
  assertStaff(staff);
  const clients = await prisma.oAuthClient.findMany({
    orderBy: { createdAt: 'desc' },
    include: { owner: { select: { displayName: true, username: true, class: true } } },
  });
  return clients.map((client) => ({ ...toAppView(client), owner: client.owner }));
};

/** Loads an app the caller is allowed to touch, or throws 404/403. */
const ownedApp = async (owner: Student, id: string): Promise<OAuthClient> => {
  const client = await prisma.oAuthClient.findUnique({ where: { id } });
  if (!client) throw notFound('No app with that id.');
  if (client.ownerStudentId !== owner.id && owner.role !== 'ADMIN') {
    throw forbidden('That app belongs to someone else.');
  }
  return client;
};

/**
 * One app, for a screen that has to name what it is about to do to it.
 * Goes through `ownedApp`, so it answers 404 and 403 exactly as the routes
 * that change the app do: a confirmation page must never show somebody
 * else's app, however briefly.
 */
export const getApp = async (owner: Student, id: string): Promise<AppView> =>
  toAppView(await ownedApp(owner, id));

export type UpdateAppInput = {
  name?: string | undefined;
  logoUrl?: string | null | undefined;
  redirectUris?: string[] | undefined;
};

export const updateApp = async (
  owner: Student,
  id: string,
  input: UpdateAppInput,
): Promise<AppView> => {
  const existing = await ownedApp(owner, id);

  if (input.name === undefined && input.logoUrl === undefined && input.redirectUris === undefined) {
    throw badRequest('nothing_to_update', 'Send at least one of name, logoUrl or redirectUris.');
  }

  const client = await prisma.oAuthClient.update({
    where: { id: existing.id },
    data: {
      ...(input.name === undefined ? {} : { name: input.name.trim() }),
      ...(input.logoUrl === undefined ? {} : { logoUrl: input.logoUrl?.trim() || null }),
      ...(input.redirectUris === undefined
        ? {}
        : { redirectUris: validateRedirectUris(input.redirectUris) }),
    },
  });

  invalidateOriginCache();
  return toAppView(client);
};

export const deleteApp = async (owner: Student, id: string): Promise<void> => {
  const existing = await ownedApp(owner, id);
  if (existing.isFirstParty && owner.role !== 'ADMIN') {
    throw new HttpError(403, 'first_party', 'First-party apps can only be removed by an admin.');
  }

  // The adapter never writes 'Client' rows (it throws on upsert), so this
  // deleteMany is a safety net for any left by an older version. Tokens the
  // app already holds stay in oidc_payloads until they expire, but stop
  // working at once: oidc-provider cannot load the client they belong to.
  await prisma.$transaction([
    prisma.oidcPayload.deleteMany({ where: { type: 'Client', payloadId: existing.clientId } }),
    prisma.oAuthClient.delete({ where: { id: existing.id } }),
  ]);

  invalidateOriginCache();
};

/** Issues a new secret and drops the old hash in the same write. */
export const rotateSecret = async (
  owner: Student,
  id: string,
): Promise<{ app: AppView; clientSecret: string }> => {
  const existing = await ownedApp(owner, id);
  const clientSecret = generateSecret();

  const client = await prisma.oAuthClient.update({
    where: { id: existing.id },
    data: { clientSecretHash: hashClientSecret(clientSecret) },
  });

  return { app: toAppView(client), clientSecret };
};
