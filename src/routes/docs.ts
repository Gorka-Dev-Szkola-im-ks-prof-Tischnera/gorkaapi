import { Router } from 'express';
import { env } from '../config.js';
import { docsPage, renderInline, sampleCode, type SampleName } from '../lib/docs.js';

/**
 * The developer documentation. One page, server rendered like the rest of the
 * site and with no JavaScript: the language tabs are radio buttons and CSS, so
 * `script-src 'none'` stays. Every URL in it is this server's own issuer.
 */
export const docsRouter = (): Router => {
  const router = Router();

  router.get('/docs', (req, res) => {
    const issuer = env().ISSUER_URL;
    res.render('docs', {
      page: docsPage(req.lang, issuer),
      rich: renderInline,
      code: (name: SampleName) => sampleCode(name, issuer),
    });
  });

  return router;
};
