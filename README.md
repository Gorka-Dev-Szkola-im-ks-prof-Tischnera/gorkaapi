# GorkaAPI

OAuth 2.0 / OpenID Connect identity provider for one Polish high school.
Students verify once with their school email address, then sign in to apps
built by other students at the school with a single button.

Backend only. The server-rendered pages carry the minimum CSS needed to be
usable; a designed UI will be dropped on top later.

## Stack

TypeScript (ESM, Node 20) - Express 5 - node-oidc-provider - Prisma +
PostgreSQL - argon2id - zod - EJS - Resend - pino - Vitest.

## Quick start

```bash
npm install
cp .env.example .env          # then edit DATABASE_URL and SESSION_SECRET
npm run jwks:generate         # writes ./jwks.json, git-ignored
npx prisma migrate dev
npm run dev
curl localhost:3000/healthz
```

With Docker instead:

```bash
export JWKS="$(npm run --silent jwks:generate -- --stdout)"
docker compose up --build
curl localhost:3000/healthz
```

## Trying the whole thing end to end

With the provider running on port 3000:

```bash
# 1. Register a student. The console mail transport prints the code to the log.
curl -X POST localhost:3000/register/email -H 'Content-Type: application/json'   -d '{"email":"anna.nowak@school.pl"}'
curl -X POST localhost:3000/register/verify -H 'Content-Type: application/json'   -d '{"email":"anna.nowak@school.pl","code":"<from the log>"}'
curl -c jar.txt -X POST localhost:3000/register/complete -H 'Content-Type: application/json'   -d '{"registrationToken":"<from verify>","username":"annan","displayName":"Anna Nowak","class":"2c","password":"a long enough password"}'

# 2. Register an app. The client_secret is shown once.
curl -b jar.txt -X POST localhost:3000/dev/apps   -H 'Content-Type: application/json' -H 'Accept: application/json'   -d '{"name":"Test client","redirectUris":["http://localhost:3001/callback"]}'

# 3. Start the reference client and open http://localhost:3001
CLIENT_ID=app_... CLIENT_SECRET=... npm run example:client
```

Pressing "Sign in with GorkaAPI" runs the real flow: `/authorize`, the login and
consent pages, the redirect back with a code, the token exchange, and finally
the `/userinfo` response printed on the page.

## Scripts

| Script                  | What it does                                        |
| ----------------------- | --------------------------------------------------- |
| `npm run dev`           | Watch mode on `src/index.ts`                         |
| `npm run build`         | `tsc` to `dist/` plus the EJS views and stylesheet    |
| `npm start`             | Run the compiled server                               |
| `npm run typecheck`     | `tsc --noEmit`                                        |
| `npm run lint`          | ESLint over the whole repo                            |
| `npm test`              | Vitest, needs the test database to exist              |
| `npm run example:client`| The reference client app on port 3001                 |
| `npm run jwks:generate` | Write `jwks.json`; `-- --stdout` prints it instead    |
| `npm run migrate:deploy`| Apply migrations, what the container runs on start    |
| `npm run check:env-docs`| Fail if `.env.example` and this README have drifted   |

## Environment variables

Every variable also appears in `.env.example`. `.env` itself is never
committed.

| Variable                | Required            | Default              | Meaning |
| ----------------------- | ------------------- | -------------------- | ------- |
| `NODE_ENV`              | no                  | `development`        | `development`, `test` or `production`. Drives cookie and mail-transport defaults. |
| `PORT`                  | no                  | `3000`               | HTTP listen port. Railway injects this. |
| `DATABASE_URL`          | yes                 | -                    | Postgres connection string for Prisma. |
| `ISSUER_URL`            | yes                 | -                    | Public base URL, no trailing slash. Becomes the OIDC `issuer` and the base of every discovery URL, so it must match the origin clients actually reach. |
| `SESSION_SECRET`        | yes                 | -                    | 32+ characters. Signs the login session cookie and seeds the oidc-provider cookie keys. |
| `ALLOWED_EMAIL_DOMAINS` | yes                 | -                    | Comma separated domains allowed to register, matched by exact equality on the part after `@`. |
| `JWKS`                  | in production       | empty                | RS256 signing keys as a one-line JSON array. Produced by `npm run jwks:generate -- --stdout`. |
| `JWKS_PATH`             | no                  | `./jwks.json`        | File the keys are read from when `JWKS` is empty. Development only. |
| `MAIL_TRANSPORT`        | no                  | `console` off prod   | `console` logs the email, `resend` sends it. |
| `RESEND_API_KEY`        | when transport=resend| empty               | Resend API key. Startup fails without it when the transport is `resend`. |
| `MAIL_FROM`             | no                  | `GorkaAPI <noreply@localhost>` | From address on verification and reset email. |
| `TRUST_PROXY`           | no                  | `0`                  | Express `trust proxy`. `1` on Railway, `0` with no proxy in front. Wrong values break IP rate limiting. |
| `LOG_LEVEL`             | no                  | `info`               | pino level: `trace` to `fatal`, or `silent`. |
| `COOKIE_SECURE`         | no                  | true in production   | Forces `Secure` on cookies. Set `false` only to run production mode over plain HTTP locally. |
| `EXTRA_CORS_ORIGINS`    | no                  | empty                | Extra allowed CORS origins on top of registered client redirect URI origins. |

## Health

`GET /healthz` returns `200 {"status":"ok","database":"up",...}` when the
database answers, and `503` when it does not. Railway is configured to use it
as the deploy health check.

## Deploying to Railway

`railway.json` builds from the `Dockerfile` and health-checks `/healthz`.
The image is multi-stage: the build stage compiles TypeScript and generates the
Prisma client, the runtime stage carries only production dependencies and runs
as the unprivileged `node` user that `node:20-alpine` already provides.

Migrations run on **start**, not on build, because the database is not reachable
from the builder:

```
npx prisma migrate deploy && node dist/index.js
```

### What you have to do in the Railway dashboard by hand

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

> **The container image has never been built.** Docker is not installed on the
> machine this was developed on, so `docker build` and `docker compose up` have
> not been run even once. The build steps were verified by hand outside Docker
> and the app runs correctly from `dist/`, but the Dockerfile itself is
> unproven. Run `docker build -t gorkaapi .` locally before trusting a deploy.

## Repository layout

```
prisma/          schema and migrations
scripts/         jwks generation, build helpers
src/
  app.ts         express assembly: helmet, cors, logging, routes
  config.ts      dotenv loading and the memoised env
  env.ts         zod schema for the environment
  db.ts          prisma client and the health ping
  lib/           domain helpers with no express in them
  middleware/    request logging, error shaping
  routes/        http surface
  oidc/          node-oidc-provider setup and the Prisma adapter
  views/         EJS pages
  public/        the one small stylesheet
examples/test-client/   the reference client app on port 3001
tests/           vitest suites
```
