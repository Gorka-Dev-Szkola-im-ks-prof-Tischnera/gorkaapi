/**
 * The whole app's baseline policy. Exported so a route that needs to widen
 * one directive for its own pages, such as the interaction router's
 * `form-action`, still shares every other directive with the global one
 * instead of restating it.
 */
export const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'none'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'https:', 'data:'],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
};

/** The distinct origins a set of registered redirect URIs points at. */
export const redirectOrigins = (uris: readonly string[]): string[] => {
  const origins = new Set<string>();
  for (const uri of uris) {
    try {
      const { origin } = new URL(uri);
      // validateRedirectUri (src/services/apps.ts) refuses a host containing
      // whitespace, ';' or ',' at registration, so an origin reaching here
      // should already be clean. This filter is the backstop: a comma would
      // split the header into two policies, and either character could
      // otherwise inject or truncate a directive, silently reopening the
      // invisible-login bug this header exists to fix.
      if (origin && origin !== 'null' && !/[\s;,]/.test(origin)) origins.add(origin);
    } catch {
      /* An unparseable redirect URI cannot be redirected to either. */
    }
  }
  return [...origins];
};
