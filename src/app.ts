import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { Router, type Express } from 'express';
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
import { librusRouter } from './routes/librus.js';
import { panelRouter } from './routes/panel.js';
import { proposalsRouter } from './routes/proposals.js';
import { registerRouter } from './routes/register.js';
import { schoolEmailRouter } from './routes/school-email.js';
import { secondStepRouter } from './routes/second-step.js';
import { ticketsRouter } from './routes/tickets.js';

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Static assets are cached for an hour in production, so the stylesheet URL
 * has to change when the stylesheet does. Without this a deploy leaves every
 * student on the previous design until their cache expires.
 */
const assetVersion = ((): string => {
  try {
    return createHash('sha256').update(readFileSync(here('./public/style.css'))).digest('hex').slice(0, 10);
  } catch {
    return 'dev';
  }
})();

/**
 * Pages that hold something only the signed-in student should reach: the
 * account page, the developer panel, where a fresh client secret is shown
 * once, and the teachers' panel. No sign-in ever passes through them, so they
 * keep the full isolation.
 */
const isIsolatedPath = (path: string): boolean =>
  path === '/' || /^\/(account|dev|panel)(\/|$)/.test(path);

/**
 * Cross-Origin-Opener-Policy for one path.
 *
 * An app may open the sign-in in a small popup window, the way "Sign in with
 * Google" does, and wait for its own callback page in that popup to report
 * back through `window.opener`. Under helmet's default `same-origin` the
 * browser moves the popup into a new browsing context group the moment it
 * lands on GorkaAPI: `window.opener` becomes null for good (even once the
 * popup is back on the app's origin) and the app sees `popup.closed === true`
 * at once, so it cannot tell a finished sign-in from a cancelled one.
 *
 * Every page a student can reach in the middle of a sign-in therefore sends
 * `unsafe-none`: /authorize and its redirects, the login and consent screens,
 * sign-up, the help wizard and the tickets it links to, password reset and the
 * legal pages linked from the footer. That costs nothing those pages rely on: they run no script, cannot
 * be framed (`frame-ancestors 'none'`) and show nothing a cross-origin opener
 * could read through a window reference anyway.
 */
export const openerPolicy = (path: string): 'same-origin' | 'unsafe-none' =>
  isIsolatedPath(path) ? 'same-origin' : 'unsafe-none';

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
      // Set per path below, see openerPolicy.
      crossOriginOpenerPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use((req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', openerPolicy(req.path));
    next();
  });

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

  // Page locals, then language (everything rendered needs t()), then the
  // accessibility settings, so every page carries them (the sign-in screen a
  // student is redirected into, not just /accessibility).
  const pageSetup = Router();
  pageSetup.use((req, res, next) => {
    res.locals.assetVersion = assetVersion;
    // Absolute URLs for Open Graph: Discord and Messenger will not follow a
    // relative og:image.
    res.locals.origin = config.ISSUER_URL;
    res.locals.canonicalUrl = `${config.ISSUER_URL}${req.path}`;
    next();
  });
  pageSetup.use(i18n(), a11y());

  // oidc-provider draws pages of its own (errors, logout) through our views,
  // src/oidc/pages.ts, so its paths get the same setup first. None of it reads
  // the request body. Everything else gets it after the static files, below.
  app.use((req, res, next) => (isOidcPath(req.path) ? pageSetup(req, res, next) : next()));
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

  app.use(pageSetup);
  app.use(loadSession());

  app.use(healthRouter());
  app.use(registerRouter());
  app.use(helpRouter());
  app.use(authRouter());
  app.use(secondStepRouter());
  app.use(librusRouter());
  app.use(accountRouter());
  app.use(schoolEmailRouter());
  app.use(devRouter());
  app.use(ticketsRouter());
  app.use(panelRouter());
  app.use(interactionRouter());
  app.use(legalRouter());
  app.use(docsRouter());
  app.use(brandRouter());
  app.use(proposalsRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
