import type { Adapter, AdapterFactory, AdapterPayload } from 'oidc-provider';
import { prisma } from '../db.js';

/*
 * Storage for oidc-provider. The library asks for one adapter per model name
 * (Session, Interaction, Grant, AuthorizationCode, AccessToken,
 * RefreshToken, Client, ...). Two kinds are handed out by prismaAdapter at
 * the bottom of this file:
 *
 *   - Client -> PrismaClientAdapter, a read-only view of oauth_clients, the
 *     developer panel's table.
 *   - everything else -> PrismaPayloadAdapter, one shared table
 *     (oidc_payloads, model OidcPayload) instead of a table per model. A row
 *     is identified by (type, payloadId); the payload itself is JSON. Three
 *     extra indexed columns exist only for the lookups oidc-provider makes:
 *     grantId (revoke everything minted from one grant), uid (oidc-provider
 *     looks sessions up by it) and userCode (device flow, disabled here but
 *     part of the adapter contract).
 *
 * Expiry is lazy: an expired row is treated as missing when it is read, and
 * deleted then. Rows nobody reads again stay until something prunes them.
 * pruneExpiredOidcPayloads below does that, but nothing calls it yet, so on a
 * long-running deployment it has to be run by hand or scheduled.
 */

/**
 * Models whose rows hang off a Grant, so revoking the grant has to take them
 * all with it. Mirrors the list oidc-provider's own memory adapter keeps.
 */
const GRANTABLE = new Set([
  'AccessToken',
  'AuthorizationCode',
  'RefreshToken',
  'DeviceCode',
  'BackchannelAuthenticationRequest',
  'PreAuthorizedCode',
]);

const epochSeconds = (): number => Math.floor(Date.now() / 1000);

/** Everything oidc-provider stores, in one table keyed by (type, payloadId). */
class PrismaPayloadAdapter implements Adapter {
  constructor(private readonly model: string) {}

  async upsert(id: string, payload: AdapterPayload, expiresIn: number): Promise<void> {
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null;
    const data = {
      payload: payload as object,
      expiresAt,
      grantId: GRANTABLE.has(this.model) ? ((payload.grantId as string | undefined) ?? null) : null,
      userCode: (payload.userCode as string | undefined) ?? null,
      uid: (payload.uid as string | undefined) ?? null,
    };

    await prisma.oidcPayload.upsert({
      where: { type_payloadId: { type: this.model, payloadId: id } },
      create: { type: this.model, payloadId: id, ...data },
      update: data,
    });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.oidcPayload.findUnique({
      where: { type_payloadId: { type: this.model, payloadId: id } },
    });
    return this.hydrate(row);
  }

  async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.oidcPayload.findFirst({ where: { type: this.model, userCode } });
    return this.hydrate(row);
  }

  async findByUid(uid: string): Promise<AdapterPayload | undefined> {
    const row = await prisma.oidcPayload.findFirst({ where: { type: this.model, uid } });
    return this.hydrate(row);
  }

  /**
   * Marks a single-use artefact as spent. oidc-provider reads `consumed` off
   * the payload, so it has to go inside the JSON as well as in its own column,
   * which is what makes replaying an authorization code detectable.
   */
  async consume(id: string): Promise<void> {
    const row = await prisma.oidcPayload.findUnique({
      where: { type_payloadId: { type: this.model, payloadId: id } },
    });
    if (!row) return;

    const payload = { ...(row.payload as Record<string, unknown>), consumed: epochSeconds() };
    await prisma.oidcPayload.update({
      where: { id: row.id },
      data: { payload: payload as object, consumedAt: new Date() },
    });
  }

  async destroy(id: string): Promise<void> {
    await prisma.oidcPayload.deleteMany({ where: { type: this.model, payloadId: id } });
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    await prisma.oidcPayload.deleteMany({ where: { grantId } });
  }

  /** Expired rows are treated as absent, and swept up as we notice them. */
  private hydrate(
    row: { id: string; payload: unknown; expiresAt: Date | null } | null,
  ): AdapterPayload | undefined {
    if (!row) return undefined;
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
      void prisma.oidcPayload.deleteMany({ where: { id: row.id } }).catch(() => undefined);
      return undefined;
    }
    return row.payload as AdapterPayload;
  }
}

/**
 * Clients are not oidc-provider's to own: they live in the developer panel's
 * own table. Only find() is ever called for them, because registration goes
 * through POST /dev/apps rather than dynamic client registration.
 *
 * client_secret carries the stored hash, not the secret. Provider.Client's
 * compareClientSecret is overridden in provider.ts to verify against it.
 *
 * is_first_party is not standard client metadata. It is declared in
 * extraClientMetadata so oidc-provider keeps it on the client instance, where
 * loadExistingGrant reads it to decide whether the consent screen is skipped.
 */
class PrismaClientAdapter implements Adapter {
  async find(clientId: string): Promise<AdapterPayload | undefined> {
    const client = await prisma.oAuthClient.findUnique({ where: { clientId } });
    if (!client) return undefined;

    return {
      client_id: client.clientId,
      client_secret: client.clientSecretHash,
      client_name: client.name,
      ...(client.logoUrl ? { logo_uri: client.logoUrl } : {}),
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_basic',
      application_type: 'web',
      scope: 'openid profile email class offline_access',
      is_first_party: client.isFirstParty,
    };
  }

  async upsert(): Promise<void> {
    throw new Error('Clients are managed through POST /dev/apps, not through the OIDC adapter');
  }

  async findByUserCode(): Promise<undefined> {
    return undefined;
  }

  async findByUid(): Promise<undefined> {
    return undefined;
  }

  async consume(): Promise<void> {
    /* clients are not single use */
  }

  async destroy(): Promise<void> {
    /* deletion goes through DELETE /dev/apps/:id */
  }

  async revokeByGrantId(): Promise<void> {
    /* clients have no grants of their own */
  }
}

export const prismaAdapter: AdapterFactory = (model: string): Adapter =>
  model === 'Client' ? new PrismaClientAdapter() : new PrismaPayloadAdapter(model);

/**
 * Removes every oidc row whose expiry has passed. Safe to run any time.
 * Not scheduled anywhere yet (see the note at the top of this file).
 */
export const pruneExpiredOidcPayloads = async (): Promise<number> => {
  const { count } = await prisma.oidcPayload.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  return count;
};

/**
 * Every oidc-provider row that speaks for one student: their sessions here,
 * the grants they gave apps, and every code and token minted from those. The
 * interactions go too, because one that already holds a login result would
 * start a fresh session the moment it resumed.
 *
 * Returned unawaited so it can ride in the same transaction as whatever made
 * the revocation necessary.
 */
export const revokeOidcForAccount = (accountId: string) =>
  prisma.oidcPayload.deleteMany({
    where: {
      OR: [
        { payload: { path: ['accountId'], equals: accountId } },
        { type: 'Interaction', payload: { path: ['session', 'accountId'], equals: accountId } },
        { type: 'Interaction', payload: { path: ['result', 'login', 'accountId'], equals: accountId } },
      ],
    },
  });
