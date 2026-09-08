import { prisma } from '../db.js';

const CACHE_TTL_MS = 30_000;

let cache: { origins: Set<string>; expiresAt: number } | null = null;

/**
 * The origin a redirect URI points at, or `null` when it is not one worth
 * trusting anywhere: unparseable, the opaque `"null"` origin, or (should
 * `validateRedirectUri` in `services/apps.ts` ever be bypassed) one
 * containing whitespace, `;` or `,`. A comma would split a CSP header into
 * two policies, and either character could otherwise inject or truncate a
 * directive. Shared by this module's CORS allowlist and `csp.ts`'s
 * `redirectOrigins`, so the two cannot silently disagree on what counts as a
 * safe origin the way they used to.
 */
export const originOf = (uri: string): string | null => {
  try {
    const { origin } = new URL(uri);
    if (!origin || origin === 'null' || /[\s;,]/.test(origin)) return null;
    return origin;
  } catch {
    return null;
  }
};

/**
 * CORS is allowed only for origins that some registered client actually
 * redirects to, plus anything explicitly listed in EXTRA_CORS_ORIGINS.
 * Cached briefly so a preflight does not hit the database every time.
 */
export const allowedOrigins = async (extra: string[]): Promise<Set<string>> => {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.origins;

  const clients = await prisma.oAuthClient.findMany({ select: { redirectUris: true } });
  const origins = new Set<string>(extra);
  for (const client of clients) {
    for (const uri of client.redirectUris) {
      const origin = originOf(uri);
      if (origin) origins.add(origin);
    }
  }

  cache = { origins, expiresAt: now + CACHE_TTL_MS };
  return origins;
};

/** Called after a client is created or edited so CORS picks it up at once. */
export const invalidateOriginCache = (): void => {
  cache = null;
};
