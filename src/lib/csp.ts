import type { Response } from 'express';

const CSP_HEADER = 'Content-Security-Policy';

/**
 * Lets a page's forms submit to the given origins as well as to us.
 *
 * Only for a form whose own `action` is on another site (the ticket form on
 * /pomoc/inny-szkolny). It is not enough for a form that ends in a redirect to
 * an app: Chrome checks `form-action` on every hop of the chain, including the
 * ones after the app's callback, which we cannot know. Those forms are answered
 * with a page instead, see finishFromForm in src/routes/interaction.ts.
 *
 * The directive is rewritten in place rather than rebuilt, so helmet stays the
 * one place the policy is defined.
 */
export const allowFormActionTo = (res: Response, sources: readonly string[]): void => {
  if (!sources.length) return;

  const header = res.getHeader(CSP_HEADER);
  if (typeof header !== 'string') return;

  const directives = header.split(';');
  const index = directives.findIndex((directive) => /^\s*form-action\b/i.test(directive));

  if (index === -1) directives.push(`form-action 'self' ${sources.join(' ')}`);
  else directives[index] = `${directives[index]} ${sources.join(' ')}`;

  res.setHeader(CSP_HEADER, directives.join(';'));
};
