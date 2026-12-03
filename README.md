# GorkaAPI

OAuth 2.0 / OpenID Connect identity provider for one Polish high school.
Students verify once with their school email address, then sign in to apps
built by other students at the school with a single button.

It is a complete site, not only an API: server-rendered pages for signing
up, signing in and approving apps, a developer panel where students register
their apps, an integration guide at `/docs`, and legal and accessibility
pages, all in Polish and English and with no client-side JavaScript.

New here? Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first: it maps a
whole sign-in onto the files that handle each step.

## Stack

TypeScript (ESM) on Node.js 22 (20.19 is the minimum; see `.nvmrc`) -
Express 5 - node-oidc-provider - Prisma + PostgreSQL - argon2id - zod - EJS -
Resend - pino - Vitest.

## Quick start

You need Node.js and a PostgreSQL server you can create databases on.

```bash
npm install                   # also generates the Prisma client
cp .env.example .env          # then set DATABASE_URL and SESSION_SECRET
# SESSION_SECRET is empty on purpose; generate one with:
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
npm run jwks:generate         # writes ./jwks.json, git-ignored
npm run migrate:deploy        # applies prisma/migrations to DATABASE_URL
npm run dev
curl localhost:3000/healthz
```

Use `migrate:deploy`, not `migrate:dev`, unless you are writing a new
migration: `prisma migrate dev` needs permission to create a shadow database
and will offer to generate a migration from any difference it finds.

With Docker instead:

```bash
export JWKS="$(npm run --silent jwks:generate -- --stdout)"
export SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")"
docker compose up --build
curl localhost:3000/healthz
```

## Trying the whole thing end to end

With the provider running on port 3000:

```bash
# 1. Register a student. The console mail transport prints the code to the log.
#    With one domain in ALLOWED_EMAIL_DOMAINS (as in .env.example) the part
#    before "@" is enough; the server adds the school domain.
curl -X POST localhost:3000/register/email -H 'Content-Type: application/json'   -d '{"email":"przykladowy.jan"}'
curl -X POST localhost:3000/register/verify -H 'Content-Type: application/json'   -d '{"email":"przykladowy.jan","code":"<from the log>"}'
# jar.txt now holds a live session cookie. It is git-ignored; delete it when done.
curl -c jar.txt -X POST localhost:3000/register/complete -H 'Content-Type: application/json'   -d '{"registrationToken":"<from verify>","username":"janp","displayName":"Jan Przykładowy","class":"2c","password":"a long enough password"}'

# 2. Register an app. The client_secret is shown once.
curl -b jar.txt -X POST localhost:3000/dev/apps   -H 'Content-Type: application/json' -H 'Accept: application/json'   -d '{"name":"Test client","redirectUris":["http://localhost:3001/callback"]}'

# 3. Start the reference client and open http://localhost:3001
CLIENT_ID=app_... CLIENT_SECRET=... npm run example:client
```

If the provider is not on port 3000, also set `GORKAAPI_ISSUER` for the
client. Its other settings are listed in `examples/test-client/README.md`.

Pressing "Sign in with GorkaAPI" runs the real flow: `/authorize`, the login and
consent pages, the redirect back with a code, the token exchange, and finally
the `/userinfo` response printed on the page.

### First-party apps

A client row carries `isFirstParty`, set by hand and never by the developer
panel: `POST /dev/apps` always registers a third-party app, and only an admin
can delete a first-party one.

The flag does exactly one thing. It reaches node-oidc-provider as the extra
client metadata property `is_first_party`, and `loadExistingGrant` uses it to
build the grant itself instead of sending the student to the consent screen.
Nothing else changes: the student still signs in on the login page, the same
scopes are granted, and `/userinfo` answers with the same claims it would have
after a click on "Zezwól".

Skipping consent is only honest when the app and the account are the same
product. Asking a student to approve GorkaAPI reading their own GorkaAPI
account is a button with nothing behind it. Anything somebody else wrote keeps
the screen.

What it never skips is the confirmation. A student who already has a session
here would otherwise go from a click on someone else's page to an app holding
their identity without seeing a single GorkaAPI screen, so `confirm_login` in
`src/oidc/policy.ts` puts one in front of it: this app, this account, continue
or cancel. It stands down only when the student has just made the same decision
on another of our pages, by typing their password on the login screen or by
pressing "Zezwól" on the consent screen, so a sign-in is one screen long and
never two in a row.

Seed one, with as many redirect URIs as it needs:

```bash
npx tsx scripts/seed-test-client.ts gorkaguesser 'GorkaGuesser' \
  https://gorkaguesser.pl/api/auth/gorkaapi/callback \
  http://localhost:3000/api/auth/gorkaapi/callback
```

Every URI goes through the same validation `POST /dev/apps` applies, so one
`/authorize` could never match is refused here rather than at sign-in time. The
secret is printed once and only its hash is stored. Re-running the
command is safe: it replaces the secret, the name and the whole redirect URI
list, and leaves the client marked first party either way.

The redirect URIs have a second job. Signing in is a form POST, and the browser
holds the whole redirect chain that follows it against the `form-action` of the
page the form was on, so the login and consent pages name the requesting
client's redirect origins in their own Content-Security-Policy. Without that
Chrome drops the last hop silently: the login succeeds, and the window just sits
there. `src/lib/csp.ts` is the one place that widens the directive, and it only
ever adds origins that are already registered for the client being signed in to.

### Signing up in the middle of an authorization request

Plenty of students meet GorkaAPI for the first time on an app's sign-in prompt,
so "Załóż konto" there has to be part of the request rather than a way out of
it. The link carries `?returnTo=/interaction/<uid>`, `/register` parks that
path in the `gorka_reg_return` cookie for as long as an interaction lives, and
the last step of registration redirects to it instead of to `/account`. From
there `/interaction/<uid>` finds the session registration just started and
carries the request on, so nobody is asked for the password they chose ten
seconds ago. What they do still see is `confirm_login`, which is the point:
registration never names the app, so that screen is the first time the student
is told who is about to be handed the account they have just made. The link
back to `/login` from the first step carries the same path, for a student who
turns out to have an account already.

Only paths on this site are ever followed, so `?returnTo=` cannot bounce anyone
off to another origin. Nothing about this is specific to registration: any page
that takes a `?returnTo=` uses the same rule, in `src/lib/return-to.ts`.

## Scripts

| Script                  | What it does                                        |
| ----------------------- | --------------------------------------------------- |
| `npm run dev`           | Watch mode on `src/index.ts`                         |
| `npm run build`         | `tsc` to `dist/`, then copies `src/views`, `src/public`, `src/docs` and `src/brand` next to it |
| `npm start`             | Run the compiled server                               |
| `npm run typecheck`     | `tsc --noEmit`                                        |
| `npm run lint`          | ESLint over the whole repo                            |
| `npm test`              | Vitest against the test database, see "Tests"         |
| `npm run example:client`| The reference client app on port 3001                 |
| `npm run jwks:generate` | Write `jwks.json`; `-- --stdout` prints it instead    |
| `npm run prisma:generate`| Regenerate the Prisma client after editing the schema |
| `npm run migrate:deploy`| Apply migrations, what the container runs on start    |
| `npm run migrate:dev`   | Only for authoring a new migration (needs a shadow database) |
| `npm run check:env-docs`| Fail if `.env.example` and this README have drifted   |

## Tests

The suite talks to a real PostgreSQL database and starts a real server, so it
needs a little setup once:

```bash
createdb gorkaapi_test        # or CREATE DATABASE gorkaapi_test; in psql
DATABASE_URL='postgresql://postgres:postgres@localhost:5432/gorkaapi_test?schema=public' \
  npx prisma migrate deploy
npm test
```

- `tests/setup.ts` fills in every variable the server needs. Its default
  database is `postgres:postgres@localhost:5432/gorkaapi_test`; if yours
  differs, copy `.env.test.example` to `.env.test` and change it there.
- The suite deletes rows freely. Never point it at a database you care about.
- The test server binds port 4310, so that port has to be free.
- Run the migration command again whenever a new folder appears in
  `prisma/migrations/`.

Before opening a pull request, run `npm run typecheck`, `npm run lint`,
`npm test` and `npm run check:env-docs`.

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
| `ALLOWED_EMAIL_DOMAINS` | yes                 | -                    | Comma separated domains allowed to register, matched by exact equality on the part after `@`. One domain also switches the forms to asking for the local part only, see "One domain, half a field". |
| `JWKS`                  | in production       | empty                | RS256 signing keys as a one-line JSON array. Produced by `npm run jwks:generate -- --stdout`. |
| `JWKS_PATH`             | no                  | `./jwks.json`        | File the keys are read from when `JWKS` is empty. Development only. |
| `MAIL_TRANSPORT`        | no                  | `console` off prod   | `console` logs the email, `resend` sends it. |
| `RESEND_API_KEY`        | when transport=resend| empty               | Resend API key. Startup fails without it when the transport is `resend`. |
| `MAIL_FROM`             | no                  | `GorkaAPI <noreply@localhost>` | From address on verification and reset email. Must be on a domain **you** own and have verified in Resend, never the school's domain. See "Sending real email". |
| `TRUST_PROXY`           | no                  | `0`                  | Express `trust proxy`. `1` on Railway, `0` with no proxy in front. Wrong values break IP rate limiting. |
| `LOG_LEVEL`             | no                  | `info`               | pino level: `trace` to `fatal`, or `silent`. |
| `COOKIE_SECURE`         | no                  | true in production   | Forces `Secure` on cookies. Set `false` only to run production mode over plain HTTP locally. |
| `SCHOOL_WEBMAIL_URL`    | no                  | `https://outlook.office.com/` | Where students read their school mail. Shown on the "enter your code" page so they look in the right inbox. |
| `EXTRA_CORS_ORIGINS`    | no                  | empty                | Extra allowed CORS origins on top of registered client redirect URI origins. |

## One domain, half a field

The school runs a single mail domain and every address is
`nazwisko.imie@lo2rabka.nowotarski.edu.pl`, so when `ALLOWED_EMAIL_DOMAINS`
holds exactly one domain the sign-up and password reset pages ask for the part
before `@` and print the rest beside the box. `nazwisko.imie` is all a student
types. The server appends the domain, which is what keeps the page working
with no client side script: the CSP allows none, and typing is not something
that should need JavaScript.

The same completion applies to the JSON API, so
`{"email":"nowak.jan"}` and `{"email":"nowak.jan@lo2rabka.nowotarski.edu.pl"}`
are the same request.

Completion never widens what is accepted:

- anything that already contains an `@` is left exactly as it was sent, so a
  full address on another domain is still rejected by the allowlist rather
  than rewritten into a school one,
- the completed address goes through the same `parseEmail`, exact-match
  allowlist and normalisation as a typed one,
- with two or more domains nothing is completed at all, and the forms ask for
  the whole address, because `nowak.jan` would be a different person on each.

## Health

`GET /healthz` returns `200 {"status":"ok","database":"up",...}` when the
database answers, and `503` when it does not. Railway is configured to use it
as the deploy health check.

## Developer docs

`/docs` is the integration guide for students building apps, in Polish and
English: the flow, registering an app, scopes and claims, what to store and
how, refresh tokens and sign-out, id token verification, endpoints, limits,
common errors and a pre-launch checklist.

The prose lives in `src/lib/docs.ts`, in both languages, and
`tests/docs.test.ts` fails if the two drift apart. The code does not: every
sample is a file in `src/docs/samples`, shared by both languages, with
`{{ISSUER}}` replaced by `ISSUER_URL` at render time. The runnable ones
(Express, React with a small Express backend behind a Vite proxy, Next.js App
Router, plain PHP, Flask, and the refresh and revoke helpers) were each driven
through a real sign-in against a local provider. Change a sample, run it again.

The page is laid out like a docs site: a sticky sidebar of sections (a
collapsible menu on a phone), the reading column, and a quick links column on
wide screens. Code is coloured on the server by `src/lib/highlight.ts`, a small
tokenizer for the languages the samples use, and `tests/highlight.test.ts`
checks that every sample comes back character for character once the colour
is stripped. The few tabs left are radio buttons and CSS, so the page carries
no script and `script-src 'none'` stays.

## Legal pages and accessibility

Four documents are served from `src/lib/legal.ts`, in Polish and English, all
through one view:

| Path             | What it is                                       |
| ---------------- | ------------------------------------------------ |
| `/terms`         | Terms of service                                  |
| `/privacy`       | Privacy policy                                    |
| `/cookies`       | Cookie policy: every cookie by name and lifetime  |
| `/accessibility` | Accessibility statement plus the settings form    |

Adding or editing a section is an edit to `src/lib/legal.ts` in both languages
and nothing else. `tests/legal.test.ts` fails if the two languages drift apart.

The accessibility settings (less motion, higher contrast, flat layout, page
scale) post to `/accessibility`, land in the `gorka_a11y` cookie, and come back
as classes on `<body>` that `src/public/style.css` acts on. No JavaScript is
involved anywhere, which is deliberate: `script-src 'none'` stays.

## Sending real email

Two different domains are involved, and confusing them is the easy mistake:

| | Domain | Who controls it | What it is for |
| --- | --- | --- | --- |
| **From** | `gorkaapi.pl` | you | `MAIL_FROM`, verified in Resend |
| **To** | `lo2rabka.nowotarski.edu.pl` | the school | `ALLOWED_EMAIL_DOMAINS`, who may register |

You do **not** need any access to the school's DNS or its Microsoft 365 tenant.
You are sending mail *to* addresses there, which needs no permission, exactly
like any other message. What you need is a domain of your own to send *from*.

Setup, once:

1. Register a domain you control. `gorkaapi.pl` is the one this service uses;
   any domain works for your own deployment.
2. Create a Resend account and add that domain under **Domains**.
3. Add the SPF, DKIM and DMARC records Resend gives you to **your** domain's
   DNS. This is the step that proves you own it.
4. Set the environment:

   ```
   MAIL_TRANSPORT=resend
   RESEND_API_KEY=re_...
   MAIL_FROM=GorkaAPI <noreply@gorkaapi.pl>
   ```

Until step 3 is done, Resend will only let you send to your own address, and
`MAIL_TRANSPORT=console` remains the way to develop.

### Will it reach the students?

They read mail in Microsoft 365, which is strict with domains it has not seen
before. Nothing here is unusual for transactional mail, but expect to check:

- SPF, DKIM and DMARC all passing. Resend's dashboard shows this.
- The first few messages may land in **Junk**. The "enter your code" page
  already tells students to look there.
- Volume is tiny, one message per registration, which is the easiest case for
  a new sending domain.

If mail is blocked outright rather than junked, a teacher with tenant access
can allowlist the domain, but try proper DNS authentication first.

## Deploying

The production instance runs on Railway from the `Dockerfile`, with
migrations applied on container start. Maintainer notes, including what has
to be set by hand in the Railway dashboard, are in
[docs/DEPLOYING.md](docs/DEPLOYING.md).

## Repository layout

```
prisma/                 schema.prisma and SQL migrations
scripts/                jwks generation, build asset copy, env docs check, first-party client seed
src/
  index.ts              starts the HTTP server
  app.ts                express assembly: helmet/CSP, cors, oidc-provider mount, routes
  config.ts, env.ts     dotenv loading and the zod-validated environment
  db.ts                 prisma client and the health ping
  oidc/                 node-oidc-provider config, prompt policy, scopes, Prisma adapter
  routes/               HTTP surface, one router per area (see each file's docblock)
  services/             registration, sign-in/reset and app management logic
  lib/                  helpers with no express routing in them (sessions, cookies,
                        rate limits, mail, i18n, docs and legal content, CSP)
  middleware/           request logging, error shaping, language, accessibility settings
  views/                EJS pages and partials
  public/               style.css, self-hosted fonts, images, and the /propozycje files
  docs/samples/         code samples shown on /docs
  brand/                "Sign in with GorkaAPI" button kit and the agent SKILL.md files (/brand)
  types/                hand-written type declarations for oidc-provider and ejs
design/karta-ucznia/    sources for the student card proposal served at /propozycja003
docs/                   ARCHITECTURE.md, DEPLOYING.md, and docs/archive/ (history)
examples/test-client/   the reference client app on port 3001
tests/                  vitest suites and helpers
```

Routes that are easy to miss: `/brand/*` (button CSS, logos and a zip of the
agent skills), `/propozycje` and `/propozycja001` to `/propozycja003` (PDF
proposals for other school projects, `src/routes/proposals.ts`), and
`?lang=en` on any page to switch to English.

## Contributing

Issues and pull requests are welcome. A few house rules the code relies on:

- No client-side JavaScript. The CSP is `script-src 'none'`; forms post and
  redirect.
- Every user-facing string exists in Polish and English (`src/lib/i18n.ts`,
  `src/lib/docs.ts`, `src/lib/legal.ts`).
- Never run `prisma migrate dev` or `prisma db push` against a shared
  database. New migrations are new folders under `prisma/migrations/`.
- If you change a sample in `src/docs/samples/`, run it against a local
  provider before committing.
- Never commit `.env`, `jwks*.json`, cookie jars or real client secrets. Use
  obviously fake values (`app_xxxxxxxxxxxxxxxxxxxxxxxx`) in docs and tests.

Found a security problem? Do not open a public issue; contact the maintainers
privately.
