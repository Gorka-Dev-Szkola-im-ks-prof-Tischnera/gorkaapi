<!-- Maintainer notes. Contributors do not need any of this to develop. -->
# Deploying to Railway

For maintainers with access to the production Railway project. Everything
you need to develop locally is in the main [README](../README.md).

`railway.json` builds from the `Dockerfile` and health-checks `/healthz`.
The image is multi-stage: the build stage compiles TypeScript and generates the
Prisma client, the runtime stage carries only production dependencies and runs
as the unprivileged `node` user that the `node:*-alpine` base image already
provides.

Migrations run on **start**, not on build, because the database is not reachable
from the builder:

```
npx prisma migrate deploy && node dist/index.js
```

## Deployed

Live at **https://gorkaapi.pl**: Railway project `gorkaAPI`, service
`gorkaapi`, with a Postgres plugin. The old
`gorkaapi-production.up.railway.app` address is gone, so anything still
pointing at it is broken rather than merely out of date.

That URL is also the value of `ISSUER_URL`, and every client has to be
configured with the same string byte for byte. It is published inside the
discovery document and inside every id token, so a client comparing `iss`
against a different spelling of the same server rejects perfectly good tokens.

Deploy an update with:

```bash
railway up --service gorkaapi
```

The production signing keys were generated at deploy time and are held only in
the `JWKS` variable on Railway and in the git-ignored `jwks.production.json`.
Losing both invalidates every id token ever issued.

## What you have to do in the Railway dashboard by hand

1. Add a **PostgreSQL** plugin and reference its connection string as
   `DATABASE_URL` (`${{Postgres.DATABASE_URL}}`).
2. Generate signing keys locally and paste the single line into the `JWKS`
   variable:

   ```bash
   npm run jwks:generate -- --stdout
   ```

   Keep a copy somewhere safe. Losing it invalidates every id token ever issued.
3. Set `ISSUER_URL` to the public URL Railway gives the service, with no
   trailing slash. It must match exactly what clients reach, or every discovery
   URL will point somewhere wrong.
4. Set `TRUST_PROXY=1`. Railway terminates TLS one hop in front of the app, and
   without this every caller looks like the proxy to the rate limiter.
5. Set `SESSION_SECRET` to 32+ random bytes, `ALLOWED_EMAIL_DOMAINS` to the
   school's domains, `MAIL_TRANSPORT=resend` and `RESEND_API_KEY`, and
   `MAIL_FROM` to an address on a domain verified in Resend.
6. Leave `PORT` alone: Railway injects it.
7. Optional: set `LIBRUS_SCHOOL_NAME` and `LIBRUS_KEY_SECRET` to turn on
   "Zaloguj się przez Librusa". Read
   [Before turning it on](FEATURES.md#before-turning-it-on) first.
