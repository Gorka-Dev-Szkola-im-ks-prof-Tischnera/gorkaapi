import type { IncomingMessage, ServerResponse } from 'node:http';
import { Provider, type ClientInstance, type Configuration, type NodeContext } from 'oidc-provider';
import { env, loadJwksFromEnv } from '../config.js';
import { hashClientSecret, verifyClientSecret } from '../lib/client-secret.js';
import { prisma } from '../db.js';
import { isClassVerified, isLibrusRenewalDue } from '../lib/school-proof.js';
import { SESSION_COOKIE, endOfSecond, signedInBeforeRevocation } from '../lib/session.js';
import { logger } from '../logger.js';
import { prismaAdapter } from './adapter.js';
import { renderErrorPage, renderLoggedOutPage, renderLogoutPage, type OidcPageContext } from './pages.js';
import { buildPolicy } from './policy.js';
import { SCOPE_CLAIMS, SUPPORTED_SCOPES } from './scopes.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How long one authorization request stays resumable. Exported because
 * anything that has to survive a student's detour in the middle of a request
 * is sized from it: the registration flow parks a return path in a cookie
 * while they collect a code from their inbox, and a cookie that outlives the
 * interaction it points at only leads them to an expired page.
 */
export const INTERACTION_TTL_SECONDS = 30 * MINUTE;

let cached: Provider | null = null;

export const oidcProvider = (): Provider => {
  if (!cached) cached = buildProvider();
  return cached;
};

const cookieOptions = () =>
  ({ signed: true, httpOnly: true, sameSite: 'lax', secure: env().cookieSecure }) as const;

/**
 * Ends the session oidc-provider keeps in this browser: the one that answers
 * the login prompt when an app sends the student here. It is separate from our
 * own login cookie, and signing out of GorkaAPI has to end both, or the next
 * person at a shared school computer lands on "sign in as <the last student>"
 * one button away from their account.
 *
 * Grants survive, but every token an app got without asking for
 * offline_access is bound to this session and stops working with it: that is
 * oidc-provider's default, and what signing out of the identity provider
 * means. Apps that asked for offline_access keep their refresh tokens.
 */
export const endOidcSession = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const provider = oidcProvider();
  const ctx = provider.createContext(req, res);
  const session = await provider.Session.get(ctx);
  if (session.accountId) await session.destroy();
  ctx.cookies.set(provider.cookieName('session'), null, cookieOptions());
};

/**
 * Makes this browser forget the session without ending it, for handing a
 * shared computer to someone else. The session row lives on untouched, so the
 * previous student's apps keep their tokens, and a second press of the same
 * button still finds the interaction it belongs to.
 */
export const forgetOidcSession = (req: IncomingMessage, res: ServerResponse): void => {
  const provider = oidcProvider();
  provider.createContext(req, res).cookies.set(provider.cookieName('session'), null, cookieOptions());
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

    // Authorization parameters of our own that oidc-provider should keep on
    // the interaction instead of dropping. `screen=register` asks the login
    // prompt to open on the sign-up path (src/routes/interaction.ts); it only
    // changes which page is shown first, so any other value is just ignored
    // there rather than refused here.
    extraParams: ['screen'],

    // The library's prompts plus our own confirmation screen. See policy.ts:
    // a signed-in student must still press a button on a GorkaAPI page before
    // an app is handed their identity.
    interactions: { policy: buildPolicy() },

    // Authorization code + PKCE for everyone, no exceptions. The default only
    // requires it of public clients, which would let a confidential client
    // skip it.
    pkce: { required: () => true, methods: ['S256'] },
    responseTypes: ['code'],
    clientAuthMethods: ['client_secret_basic', 'client_secret_post', 'none'],

    features: {
      devInteractions: { enabled: false },
      revocation: { enabled: true },
      introspection: {
        enabled: true,
        // The library default lets any confidential client introspect any
        // token. Here every student can register an app, so app A could take
        // a token issued to A and check (or have B's API accept) it as if it
        // were B's. A client may only introspect its own tokens; anything
        // else answers { active: false }.
        allowedPolicy: async (_ctx: unknown, client: ClientInstance, token: { clientId?: string }) =>
          token.clientId === client.clientId,
      },
      rpInitiatedLogout: {
        enabled: true,
        logoutSource: async (ctx: unknown, form: string) => {
          const context = ctx as OidcPageContext;
          context.type = 'html';
          context.body = await renderLogoutPage(context, form);
        },
        postLogoutSuccessSource: async (ctx: unknown) => {
          const context = ctx as OidcPageContext;
          context.type = 'html';
          context.body = await renderLoggedOutPage(context);
        },
      },
      userinfo: { enabled: true },
      registration: { enabled: false },
      deviceFlow: { enabled: false },
      clientCredentials: { enabled: false },
    },

    cookies: {
      keys: [config.SESSION_SECRET],
      long: cookieOptions(),
      short: cookieOptions(),
    },

    ttl: {
      AccessToken: 1 * HOUR,
      AuthorizationCode: 5 * MINUTE,
      IdToken: 1 * HOUR,
      RefreshToken: 30 * DAY,
      Grant: 30 * DAY,
      Interaction: INTERACTION_TTL_SECONDS,
      Session: 14 * DAY,
    },

    // "Refresh tokens enabled": every client registered here is allowed the
    // refresh_token grant, so issue one without demanding offline_access.
    issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed?.('refresh_token') ?? true,
    rotateRefreshToken: true,

    // is_first_party is ours, not the spec's. Declaring it here is the only
    // reason the adapter's value survives: anything oidc-provider does not
    // recognise is stripped off the client. Unrecognised names are also the
    // ones it leaves alone, so it stays snake_case on the client instance.
    extraClientMetadata: { properties: ['is_first_party'] },

    /**
     * Apps the school ships itself do not ask a student to approve GorkaAPI
     * reading their own GorkaAPI account: the account and the app are the same
     * thing, so the consent screen would be a button with nothing behind it.
     * Proving who you are is the part that matters, and the login prompt is
     * untouched.
     *
     * Everything down to the first-party check is the library default. The
     * grant has to be saved before it is returned, because the authorization
     * code is stamped with the grant id the session takes from `grant.jti`,
     * and a grant has no jti until it has been written.
     */
    loadExistingGrant: async (ctx) => {
      const { client, session, result } = ctx.oidc;
      const grantId = result?.consent?.grantId ?? session?.grantIdFor(client.clientId);
      if (grantId) return ctx.oidc.provider.Grant.find(grantId);

      if (!client.is_first_party || !session?.accountId) return undefined;

      const grant = new ctx.oidc.provider.Grant({
        clientId: client.clientId,
        accountId: session.accountId,
      });

      // Exactly what the consent page would have granted, so /userinfo answers
      // the same either way. requestParamOIDCScopes is the set the consent
      // prompt itself compares against, already narrowed to supported scopes;
      // intersecting it with the client's own allow list means a first-party
      // client can still never auto-grant itself more than it is registered for.
      const allowed = new Set((client.scope ?? '').split(' ').filter(Boolean));
      grant.addOIDCScope(
        [...ctx.oidc.requestParamOIDCScopes].filter((scope) => allowed.has(scope)).join(' '),
      );
      const claims = [...ctx.oidc.requestParamClaims];
      if (claims.length) grant.addOIDCClaims(claims);

      await grant.save();
      return grant;
    },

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

    findAccount: async (_ctx, sub, token) => {
      const student = await prisma.student.findUnique({ where: { id: sub } });
      if (!student) return undefined;

      // A code or refresh token carries the time of the sign-in it came from.
      // One from before a password reset is refused here, whatever rows a
      // request in flight during the reset managed to write back.
      const authTime = (token as { authTime?: unknown } | undefined)?.authTime;
      if (typeof authTime === 'number' && signedInBeforeRevocation(student, endOfSecond(authTime))) {
        return undefined;
      }
      // Nor does a refresh token carry an account past the school year its
      // Librus confirmation was for. Without a token this is a browser on its
      // way through /authorize, where the login prompt asks for a new one.
      if (token && isLibrusRenewalDue(student)) return undefined;

      return {
        accountId: student.id,
        claims: (_use, scope) => {
          const granted = new Set(scope.split(' ').filter(Boolean));
          return {
            sub: student.id,
            ...(granted.has('profile')
              ? { username: student.username, displayName: student.displayName }
              : {}),
            // An account made through Librus has no address to give.
            ...(granted.has('email') && student.email
              ? { email: student.email, email_verified: student.emailVerifiedAt !== null }
              : {}),
            ...(granted.has('class')
              ? {
                  class: student.class,
                  class_verified: isClassVerified(student),
                  role: student.role,
                  graduated: student.graduatedAt !== null,
                }
              : {}),
          };
        },
      };
    },

    // Its own pages, in the student's language and our look: src/oidc/pages.ts.
    renderError: async (ctx, out) => {
      const context = ctx as OidcPageContext;
      context.type = 'html';
      context.body = await renderErrorPage(context, out);
    },
  };

  const provider = new Provider(config.ISSUER_URL, configuration);

  // Railway puts a proxy in front, and oidc-provider needs to agree with
  // express about which hop to believe.
  provider.proxy = config.trustProxy !== false;

  /**
   * Client secrets are stored hashed, never in the clear, so the default
   * constant-time string compare cannot work. The adapter puts the hash in
   * client_secret and this verifies against it. See lib/client-secret.ts for
   * why that hash is SHA-256 and not argon2.
   */
  provider.Client.prototype.compareClientSecret = async function compareClientSecret(
    this: ClientInstance,
    actual: string,
  ): Promise<boolean> {
    if (!this.clientSecret) return false;
    const { ok, legacy } = await verifyClientSecret(this.clientSecret, actual);
    // An old argon2 row is upgraded the first time its owner proves the secret,
    // so the expensive path disappears without anyone rotating. Only the exact
    // hash we just verified is replaced, so a rotation racing this wins.
    if (ok && legacy) {
      await prisma.oAuthClient
        .updateMany({
          where: { clientId: this.clientId, clientSecretHash: this.clientSecret },
          data: { clientSecretHash: hashClientSecret(actual) },
        })
        .catch((err: unknown) => logger.warn({ err }, 'client secret re-hash failed'));
    }
    return ok;
  };

  // An app sending the student to /session/end is asking for them to be
  // signed out of GorkaAPI, and our own login cookie is part of that: left
  // behind, it answers the next app's login prompt as this student.
  provider.on('end_session.success', (ctx: NodeContext & { oidc: { params: { logout?: unknown } } }) => {
    if (!ctx.oidc.params.logout) return;
    ctx.cookies.set(SESSION_COOKIE, null, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/',
      signed: false,
    });
  });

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

/** Every path oidc-provider owns, so express can hand only those to it. */
const OIDC_PATH_PREFIXES = [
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

/** The client-authenticated endpoints: /token and everything under it. */
export const isTokenEndpoint = (path: string): boolean => path === '/token' || path.startsWith('/token/');
