import { prisma } from '../db.js';

const CACHE_TTL_MS = 30_000;

let cache: { origins: Set<string>; expiresAt: number } | null = null;

// Unlike src/lib/csp.ts's redirectOrigins, this does not filter out an origin
// containing whitespace, ';' or ','. validateRedirectUri now refuses such a
// host at registration, so this should be unreachable, but the two origin
// helpers ought to share one filtered implementation rather than agreeing on
// that by accident.
const originOf = (uri: string): string | null => {
  try {
    return new URL(uri).origin;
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
