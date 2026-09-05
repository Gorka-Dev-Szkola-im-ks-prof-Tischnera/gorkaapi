import argon2 from 'argon2';
import { Provider, type ClientInstance, type Configuration } from 'oidc-provider';
import { env, loadJwksFromEnv } from '../config.js';
import { prisma } from '../db.js';
import { logger } from '../logger.js';
import { prismaAdapter } from './adapter.js';
import { SCOPE_CLAIMS, SUPPORTED_SCOPES } from './scopes.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let cached: Provider | null = null;

export const oidcProvider = (): Provider => {
  if (!cached) cached = buildProvider();
  return cached;
};

/** Test seam: drop the memoised provider so a new configuration takes effect. */
export const resetProvider = (): void => {
  cached = null;
};

const buildProvider = (): Provider => {
  const config = env();

  const configuration: Configuration = {
    adapter: prismaAdapter,
    jwks: { keys: loadJwksFromEnv() },

    // The spec's four scopes, plus offline_access so a client can ask for a
    // refresh token explicitly.
    scopes: [...SUPPORTED_SCOPES],
    claims: SCOPE_CLAIMS,

    routes: {
      authorization: '/authorize',
      token: '/token',
      userinfo: '/userinfo',
      jwks: '/jwks',
      end_session: '/session/end',
      revocation: '/token/revocation',
      introspection: '/token/introspection',
    },

    // Authorization code + PKCE for everyone, no exceptions. The default only
    // requires it of public clients, which would let a confidential client
    // skip it.
    pkce: { required: () => true, methods: ['S256'] },
    responseTypes: ['code'],
    clientAuthMethods: ['client_secret_basic', 'client_secret_post', 'none'],

    features: {
      devInteractions: { enabled: false },
      revocation: { enabled: true },
      introspection: { enabled: true },
      rpInitiatedLogout: { enabled: true },
      userinfo: { enabled: true },
      registration: { enabled: false },
      deviceFlow: { enabled: false },
      clientCredentials: { enabled: false },
    },

    cookies: {
      keys: [config.SESSION_SECRET],
      long: { signed: true, httpOnly: true, sameSite: 'lax', secure: config.cookieSecure },
      short: { signed: true, httpOnly: true, sameSite: 'lax', secure: config.cookieSecure },
    },

    ttl: {
      AccessToken: 1 * HOUR,
      AuthorizationCode: 5 * MINUTE,
      IdToken: 1 * HOUR,
      RefreshToken: 30 * DAY,
      Grant: 30 * DAY,
      Interaction: 30 * MINUTE,
      Session: 14 * DAY,
    },

    // "Refresh tokens enabled": every client registered here is allowed the
    // refresh_token grant, so issue one without demanding offline_access.
    issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed?.('refresh_token') ?? true,
    rotateRefreshToken: true,

    /**
     * CORS on the OIDC endpoints is allowed only from an origin one of the
     * client's own registered redirect URIs points at. Same rule the rest of
     * the app applies, restated here because oidc-provider asks for its own.
     */
    clientBasedCORS: (_ctx, origin, client) => {
      if (origin === 'null') return false;
      return client.redirectUris.some((uri) => {
        try {
          return new URL(uri).origin === origin;
        } catch {
          return false;
        }
      });
    },

    findAccount: async (_ctx, sub) => {
      const student = await prisma.student.findUnique({ where: { id: sub } });
      if (!student) return undefined;

      return {
        accountId: student.id,
        claims: (_use, scope) => {
          const granted = new Set(scope.split(' ').filter(Boolean));
          return {
            sub: student.id,
            ...(granted.has('profile')
              ? { username: student.username, displayName: student.displayName }
              : {}),
            ...(granted.has('email')
              ? { email: student.email, email_verified: student.emailVerifiedAt !== null }
              : {}),
            ...(granted.has('class')
              ? {
                  class: student.class,
                  role: student.role,
                  graduated: student.graduatedAt !== null,
                }
              : {}),
          };
        },
      };
    },

    renderError: async (ctx, out) => {
      const context = ctx as { type: string; body: string };
      context.type = 'html';
      context.body = errorPage(out);
    },
  };

  const provider = new Provider(config.ISSUER_URL, configuration);

  // Railway puts a proxy in front, and oidc-provider needs to agree with
  // express about which hop to believe.
  provider.proxy = config.trustProxy !== false;

  /**
   * Client secrets are stored as argon2 hashes, never in the clear, so the
   * default constant-time string compare cannot work. The adapter puts the
   * hash in client_secret and this verifies against it.
   */
  provider.Client.prototype.compareClientSecret = async function compareClientSecret(
    this: ClientInstance,
    actual: string,
  ): Promise<boolean> {
    if (!this.clientSecret) return false;
    try {
      return await argon2.verify(this.clientSecret, actual);
    } catch {
      return false;
    }
  };

  provider.on('server_error', (_ctx: unknown, err: unknown) => {
    logger.error({ err }, 'oidc provider error');
  });
  provider.on('grant.error', (_ctx: unknown, err: unknown) => {
    logger.warn({ err: (err as Error).message }, 'oidc grant rejected');
  });
  provider.on('authorization.error', (_ctx: unknown, err: unknown) => {
    logger.warn({ err: (err as Error).message }, 'oidc authorization rejected');
  });

  return provider;
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });

/** oidc-provider renders its own errors, so it gets the same plain page. */
const errorPage = (out: Record<string, string>): string => {
  const rows = Object.entries(out)
    .map(([key, value]) => `<li><strong>${escapeHtml(key)}</strong>: ${escapeHtml(String(value))}</li>`)
    .join('');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Sign in failed &middot; GorkaAPI</title>',
    '<link rel="stylesheet" href="/style.css"></head><body><main>',
    '<h1>Sign in failed</h1>',
    `<ul>${rows}</ul>`,
    '<p><a href="/login">Back to sign in</a></p>',
    '</main></body></html>',
  ].join('');
};

/** Every path oidc-provider owns, so express can hand only those to it. */
export const OIDC_PATH_PREFIXES = [
  '/.well-known/openid-configuration',
  '/.well-known/oauth-authorization-server',
  '/authorize',
  '/token',
  '/userinfo',
  '/jwks',
  '/session',
];

export const isOidcPath = (path: string): boolean =>
  OIDC_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
