import { Router } from 'express';
import { env } from '../config.js';
import {
  EXAMPLE_LANGS,
  docsPage,
  orderedSections,
  renderInline,
  sampleHtml,
  subheadings,
  type SampleName,
} from '../lib/docs.js';

/**
 * The developer documentation. One page, server rendered like the rest of the
 * site and with no JavaScript: code is coloured here rather than in the
 * browser, and the few tabs are radio buttons and CSS, so `script-src 'none'`
 * stays. Every URL in it is this server's own issuer.
 */
export const docsRouter = (): Router => {
  const router = Router();

  router.get('/docs', (req, res) => {
    const issuer = env().ISSUER_URL;
    const page = docsPage(req.lang, issuer);
    res.render('docs', {
      page,
      sections: orderedSections(page),
      subheadings,
      exampleLangs: EXAMPLE_LANGS,
      issuer,
      student: req.student ?? null,
      rich: renderInline,
      code: (name: SampleName) => sampleHtml(name, issuer),
    });
  });

  return router;
};
