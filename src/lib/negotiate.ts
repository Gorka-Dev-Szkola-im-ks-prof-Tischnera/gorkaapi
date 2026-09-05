import type { Request } from 'express';

/**
 * The register and login endpoints serve two callers: the plain HTML forms in
 * views/, and anything speaking JSON. A form post is answered with a redirect,
 * everything else with JSON.
 */
export const wantsHtml = (req: Request): boolean => {
  if (req.is('application/json')) return false;
  const accept = req.headers.accept ?? '';
  if (accept.includes('application/json')) return false;
  return accept.includes('text/html') || req.is('application/x-www-form-urlencoded') === 'application/x-www-form-urlencoded';
};
