import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config.js';
import { clientIp } from './lib/http.js';
import { allowedOrigins } from './lib/origins.js';
import { TOKEN_RULES, consumeRateLimit, rateLimitMessage } from './lib/ratelimit.js';
import { loadSession } from './lib/session.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { a11y } from './middleware/a11y.js';
import { i18n } from './middleware/i18n.js';
import { requestLog } from './middleware/request-log.js';
import { isOidcPath, isTokenEndpoint, oidcProvider } from './oidc/provider.js';
import { accountRouter } from './routes/account.js';
import { authRouter } from './routes/auth.js';
import { brandRouter } from './routes/brand.js';
import { devRouter } from './routes/dev.js';
import { docsRouter } from './routes/docs.js';
import { healthRouter } from './routes/health.js';
import { helpRouter } from './routes/help.js';
import { interactionRouter } from './routes/interaction.js';
import { legalRouter } from './routes/legal.js';
import { proposalsRouter } from './routes/proposals.js';
import { registerRouter } from './routes/register.js';

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Static assets are cached for an hour in production, so the stylesheet and
 * icon URLs have to change when those files do. Without this a deploy leaves
 * every student on the previous design until their cache expires, and
 * browsers hold on to a favicon far longer than that.
 */
const VERSIONED_ASSETS = [
  './public/style.css',
  './public/img/favicon-32.png',
  './public/img/favicon-180.png',
  './public/img/og.jpg',
];

const assetVersion = ((): string => {
  try {
    const hash = createHash('sha256');
    for (const file of VERSIONED_ASSETS) hash.update(readFileSync(here(file)));
    return hash.digest('hex').slice(0, 10);
  } catch {
    return 'dev';
  }
})();

export const createApp = async (): Promise<Express> => {
  const config = env();
  const app = express();

  // Railway terminates TLS one hop in front of the app; without this the
  // rate limiter would see the proxy IP for every caller.
  app.set('trust proxy', config.trustProxy);
  app.set('view engine', 'ejs');
  app.set('views', here('./views'));
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'none'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'https:', 'data:'],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      // Client apps live on other origins and load nothing from us.
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(
    cors({
      credentials: false,
      origin: (origin, callback) => {
        // Same-origin and server-to-server calls send no Origin header.
        if (!origin) return callback(null, true);
        allowedOrigins(config.EXTRA_CORS_ORIGINS)
          .then((origins) => callback(null, origins.has(origin)))
          .catch((err) => callback(err as Error));
      },
    }),
  );

  app.use(requestLog());
  // oidc-provider is a Koa app of its own: it must see the untouched URL, so it
  // is handed only the paths it owns rather than mounted on a prefix, and it
  // must run before the body parsers so it can read its own request bodies.
  const oidcCallback = oidcProvider().callback();
  app.use((req, res, next) => {
    if (!isOidcPath(req.path)) return next();
    if (!isTokenEndpoint(req.path) || req.method !== 'POST') return oidcCallback(req, res);

    // /token, /token/introspection and /token/revocation authenticate the
    // client on every call and need no user, so they are the one place an
    // anonymous caller can make the server do crypto in a loop. Cap them per
    // IP before oidc-provider (and its secret check) ever sees the request.
    consumeRateLimit('token', [clientIp(req)], TOKEN_RULES)
      .then((limit) => {
        if (limit.allowed) return oidcCallback(req, res);
        res.setHeader('Retry-After', String(limit.retryAfterSeconds));
        res.status(429).json({ error: 'too_many_requests', error_description: rateLimitMessage(limit.rule) });
      })
      .catch(next);
  });

  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));
  // redirect: false so /propozycje, which is also a folder of files, reaches
  // its list page instead of being bounced to /propozycje/.
  app.use(express.static(here('./public'), { maxAge: config.isProduction ? '1h' : 0, redirect: false }));

  app.use((req, res, next) => {
    res.locals.assetVersion = assetVersion;
    // Absolute URLs for Open Graph: Discord and Messenger will not follow a
    // relative og:image.
    res.locals.origin = config.ISSUER_URL;
    res.locals.canonicalUrl = `${config.ISSUER_URL}${req.path}`;
    next();
  });

  // Language first: everything rendered below needs t().
  app.use(i18n());
  // Then the accessibility settings, so every page rendered below carries them
  // (the sign-in screen a student is redirected into, not just /accessibility).
  app.use(a11y());
  app.use(loadSession());

  app.use(healthRouter());
  app.use(registerRouter());
  app.use(helpRouter());
  app.use(authRouter());
  app.use(accountRouter());
  app.use(devRouter());
  app.use(interactionRouter());
  app.use(legalRouter());
  app.use(docsRouter());
  app.use(brandRouter());
  app.use(proposalsRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
