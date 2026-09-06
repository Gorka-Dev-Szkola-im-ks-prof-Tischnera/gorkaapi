import { Router } from 'express';
import {
  A11Y_COOKIE,
  A11Y_COOKIE_MAX_AGE_MS,
  A11Y_DEFAULTS,
  A11Y_ZOOM_STEPS,
  a11yFromForm,
  serializeA11y,
} from '../lib/a11y.js';
import { setCookie } from '../lib/cookies.js';
import { LEGAL_PATHS, legalDoc, type LegalSlug } from '../lib/legal.js';

const SLUGS = Object.keys(LEGAL_PATHS) as LegalSlug[];

/**
 * The four documents every service should have and this one did not: terms,
 * privacy policy, cookie policy, accessibility statement.
 *
 * All four render from one view. The accessibility page additionally carries
 * the settings form, which posts back here — there is no JavaScript on this
 * site and there is not going to be, so a form post and a redirect is the
 * whole mechanism.
 */
export const legalRouter = (): Router => {
  const router = Router();

  for (const slug of SLUGS) {
    router.get(LEGAL_PATHS[slug], (req, res) => {
      res.render('legal', {
        doc: legalDoc(req.lang, slug),
        // Links to the other three, so no page is a dead end.
        related: SLUGS.filter((other) => other !== slug).map((other) => ({
          href: LEGAL_PATHS[other],
          label: req.t(`legal.${other}`),
        })),
        zoomSteps: A11Y_ZOOM_STEPS,
        saved: req.query.saved === '1',
        wide: true,
      });
    });
  }

  /**
   * Save the accessibility settings.
   *
   * A POST followed by a 303 rather than answering in place: the reader has to
   * come back through a GET for the new body classes to be on the page they
   * are looking at, and a refresh must not re-post the form.
   *
   * No CSRF token, for the same reason `/logout` has none: the cookie is
   * SameSite=Lax, which a cross-site POST cannot carry, and the worst a forged
   * request could do is straighten somebody's cards.
   */
  router.post('/accessibility', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = body.action === 'reset' ? A11Y_DEFAULTS : a11yFromForm(body);
    setCookie(res, A11Y_COOKIE, serializeA11y(settings), { maxAgeMs: A11Y_COOKIE_MAX_AGE_MS });
    res.redirect(303, `${LEGAL_PATHS.accessibility}?saved=1`);
  });

  return router;
};
