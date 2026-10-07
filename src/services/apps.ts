import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { OAuthClient, Student } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/http.js';
import { invalidateOriginCache } from '../lib/origins.js';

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

export const toAppView = (client: OAuthClient): AppView => ({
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
 * Redirect URIs are matched byte for byte at /authorize, so anything that
 * cannot be matched that way is refused here rather than confusing someone
 * later: no wildcards, no fragments, and plain HTTP only on the loopback.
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
  if (url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw invalidRedirectUri(
      'plain_http',
      `Plain http is only allowed on localhost. Use https for ${url.hostname}.`,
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
      clientSecretHash: await argon2.hash(clientSecret, { type: argon2.argon2id }),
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
 * that change the app do — a confirmation page must never show somebody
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
    data: { clientSecretHash: await argon2.hash(clientSecret, { type: argon2.argon2id }) },
  });

  return { app: toAppView(client), clientSecret };
};
