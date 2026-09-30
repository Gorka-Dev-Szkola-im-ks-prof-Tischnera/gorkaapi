import { originOf } from './origins.js';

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
    const origin = originOf(uri);
    if (origin) origins.add(origin);
  }
  return [...origins];
};
