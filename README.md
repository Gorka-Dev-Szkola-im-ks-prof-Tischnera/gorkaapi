<p align="center">
  <img src="docs/images/logo.png" width="160" alt="GorkaAPI wordmark: purple letters with a black outline and a yellow open source sticker">
</p>

<h1 align="center">GorkaAPI</h1>

<p align="center">One school account for every app the students build: an OAuth 2.0 and OpenID Connect sign-in server for Szkoła im. ks. prof. Tischnera in Rabka-Zdrój.</p>

<p align="center">
  <a href=".nvmrc"><img src="https://img.shields.io/badge/Node.js-22-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22"></a>
  <a href="tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="https://openid.net/connect/"><img src="https://img.shields.io/badge/OpenID_Connect-F78C40?style=flat-square&logo=openid&logoColor=white" alt="OpenID Connect"></a>
  <a href="prisma/schema.prisma"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>
  <a href="https://gorkaapi.pl"><img src="https://img.shields.io/website?url=https%3A%2F%2Fgorkaapi.pl%2Fhealthz&style=flat-square&label=gorkaapi.pl" alt="gorkaapi.pl status"></a>
</p>

<p align="center">
  <a href="https://gorkaapi.pl"><b>Open gorkaapi.pl</b></a> ·
  <a href="https://gorkaapi.pl/docs"><b>Integration guide</b></a> ·
  <a href="https://gorkaapi.pl/dev/apps"><b>Register your app</b></a>
</p>

<p align="center">
  <img src="docs/images/hero.webp" width="800" alt="GorkaAPI landing page: a glossy purple G, the headline Jedno konto. Cała szkoła., and the buttons Zaloguj się and Podłącz swoją apkę">
</p>

## What it is

A student verifies once, with a code sent to their school address or by signing
in to Librus. After that, any app another student builds can show a "Zaloguj
przez GorkaAPI" button and get back who they are: name, class and a verified
school email, never the password.

1. The student presses the sign-in button in an app such as **Plan lekcji**.
2. GorkaAPI shows its own login page, or **Załóż konto** for a first visit
   (school email, 6-digit code, then username, display name, class and password).
3. The consent screen names the app and lists, in plain Polish, what it will
   see. The student presses **Zezwól**.
4. The app receives an authorization code, exchanges it for tokens and reads
   the student's claims from `/userinfo` or the id token.

To put the button in your own app, sign in, open **Twoje apki** at `/dev/apps`,
register the app and follow the samples on `/docs`.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/screen-consent.webp" alt="Consent window for the app Plan lekcji: the heading Co zobaczy apka, each permission in Polish with the student's own name, e-mail and class beside it, and the buttons Zezwól, Nie zezwalam and Anuluj"></td>
    <td width="50%"><img src="docs/images/screen-dev-apps.webp" alt="Developer panel Twoje apki with two registered apps, each showing its client_id, redirect URI and the buttons Wymień sekret and Usuń apkę, next to the Zarejestruj nową apkę form"></td>
  </tr>
  <tr>
    <td align="center">Consent screen at <code>/interaction/&lt;uid&gt;</code></td>
    <td align="center">Developer panel at <code>/dev/apps</code></td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/screen-docs.webp" width="800" alt="Integration guide at /docs: a section sidebar, the Dokumentacja API heading, shortcut cards for quick start, code samples and common errors, and the issuer URL in the right column">
  <br><sub>Integration guide at <code>/docs</code>, with samples for Node.js, React, Next.js, PHP and Python</sub>
</p>

Screenshots were taken on a local instance with a made-up student
(Jan Przykładowy, class 3b) and two demo apps.

## Features

- Authorization code flow with PKCE (`S256`) required for every client, run by
  [node-oidc-provider](https://github.com/panva/node-oidc-provider).
- Scopes `openid`, `profile`, `email`, `class` and `offline_access`; the `class`
  scope adds `class`, `class_verified`, `role` and `graduated` claims.
- Access and id tokens last 1 hour, refresh tokens 30 days and rotate on use.
- Sign-up only for addresses on `ALLOWED_EMAIL_DOMAINS`. With one domain the
  form asks for `nazwisko.imie` and adds the domain itself.
- Optional sign-in through Librus: it confirms the class once a school year, and
  the Librus login and password are never stored
  ([how it works](docs/FEATURES.md#signing-in-through-librus)). An account can
  have both a school address and Librus.
- Optional two-step verification with codes from an authenticator app, asked for
  on every way in ([how it works](docs/FEATURES.md#two-step-verification)).
- A step-by-step sign-up help wizard at `/pomoc` that suggests the school
  address from a name, and `screen=register` on `/authorize` for apps whose
  own button says "Create account".
- Developer panel: register an app (up to 10 redirect URIs), rotate its secret,
  delete it. The secret is shown once and stored only as a hash.
- Integration guide at `/docs` with runnable samples, and a "Sign in with
  GorkaAPI" button kit plus agent skill files under `/brand`.
- Every page in Polish and English (`?lang=en`), with an accessibility settings
  form (less motion, higher contrast, flat layout, page scale).
- No client-side JavaScript: the CSP is `script-src 'none'` and every form posts
  and redirects.
- Passwords hashed with argon2id; rate limits on sign-in, sign-up and the token
  endpoints.

How each of these works, and why, is in [docs/FEATURES.md](docs/FEATURES.md).
Known limitations: the panel at `/panel` covers tickets and teachers only
(first-party apps are seeded from the command line, and the first `ADMIN` is set
by hand in the database, see [docs/FEATURES.md](docs/FEATURES.md#tickets-and-the-panel)), and a student cannot yet see or revoke the apps they approved
from `/account`.

## Run it locally

You need Node.js 22 (`nvm use` reads `.nvmrc`) and a PostgreSQL server where
you can create databases.

```bash
npm install                   # also generates the Prisma client
cp .env.example .env
# SESSION_SECRET is empty on purpose. Generate one and paste it into .env:
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
npm run jwks:generate         # writes ./jwks.json (git-ignored)
npm run migrate:deploy        # applies prisma/migrations to DATABASE_URL
npm run dev
curl localhost:3000/healthz   # {"status":"ok","database":"up",...}
```

Use `migrate:deploy`, not `migrate:dev`. `prisma migrate dev` needs a shadow
database and offers to generate a new migration from any difference it finds.

With Docker instead:

```bash
export JWKS="$(npm run --silent jwks:generate -- --stdout)"
export SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")"
docker compose up --build
```

The compose file defaults `MAIL_FROM` to `noreply@localhost`. If you switch a
fork to `MAIL_TRANSPORT=resend`, set `MAIL_FROM` to a domain you verified in
Resend yourself.

### Try a whole sign-in

With the provider running on port 3000 and `MAIL_TRANSPORT=console`, the
verification code is printed to the server log:

```bash
# 1. Register a student. With one domain in ALLOWED_EMAIL_DOMAINS (as in
#    .env.example) the part before "@" is enough.
curl -X POST localhost:3000/register/email -H 'Content-Type: application/json' \
  -d '{"email":"przykladowy.jan"}'
curl -X POST localhost:3000/register/verify -H 'Content-Type: application/json' \
  -d '{"email":"przykladowy.jan","code":"<from the log>"}'
# jar.txt now holds a live session cookie. It is git-ignored; delete it when done.
curl -c jar.txt -X POST localhost:3000/register/complete -H 'Content-Type: application/json' \
  -d '{"registrationToken":"<from verify>","username":"janp","displayName":"Jan Przykładowy","class":"3b","password":"a long enough password"}'

# 2. Register an app. The client_secret is shown once.
curl -b jar.txt -X POST localhost:3000/dev/apps \
  -H 'Content-Type: application/json' -H 'Accept: application/json' \
  -d '{"name":"Test client","redirectUris":["http://localhost:3001/callback"]}'

# 3. Start the reference client and open http://localhost:3001
CLIENT_ID=app_... CLIENT_SECRET=... npm run example:client
```

If the provider is not on port 3000, set `GORKAAPI_ISSUER` for the client too,
and register a redirect URI on the client's own port. The client's settings are
in [examples/test-client/README.md](examples/test-client/README.md). Pressing
"Sign in with GorkaAPI" there runs the real flow and prints the `/userinfo`
response.

The same steps work in a browser: `/register`, then `/dev/apps`.

## Tech stack

| Part | What is used |
| --- | --- |
| Runtime | Node.js 22, TypeScript (ESM) |
| HTTP | Express 5, helmet, cors |
| OAuth 2.0 / OIDC | node-oidc-provider 9 |
| Database | PostgreSQL via Prisma 6 |
| Passwords | argon2id |
| Validation | zod |
| Pages | EJS, one stylesheet, self-hosted fonts |
| Mail | Resend, or the console in development |
| Logs | pino |
| Tests | Vitest against a real database |
| Hosting | Docker image on Railway |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Watch mode on `src/index.ts` |
| `npm run build` | `tsc` to `dist/`, then copies `src/views`, `src/public`, `src/docs` and `src/brand` next to it |
| `npm start` | Run the compiled server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint over the whole repo |
| `npm test` | Vitest against the test database, see "Tests" |
| `npm run example:client` | The reference client app on port 3001 |
| `npm run jwks:generate` | Write `jwks.json`; `-- --stdout` prints it instead |
| `npm run prisma:generate` | Regenerate the Prisma client after editing the schema |
| `npm run migrate:deploy` | Apply migrations, what the container runs on start |
| `npm run migrate:dev` | Only for authoring a new migration (needs a shadow database) |
| `npm run check:env-docs` | Fail if `.env.example` and the table below have drifted |

## Tests

The suite talks to a real PostgreSQL database and starts a real server:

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

## Environment variables

Every variable also appears in `.env.example`. `.env` itself is never
committed.

| Variable                | Required            | Default              | Meaning |
| ----------------------- | ------------------- | -------------------- | ------- |
| `NODE_ENV`              | no                  | `development`        | `development`, `test` or `production`. Drives cookie and mail-transport defaults. |
| `PORT`                  | no                  | `3000`               | HTTP listen port. Railway injects this. |
| `DATABASE_URL`          | yes                 | -                    | Postgres connection string for Prisma. |
| `ISSUER_URL`            | yes                 | -                    | Public base URL, no trailing slash. Becomes the OIDC `issuer` and the base of every discovery URL, so it must match the origin clients actually reach. |
| `SESSION_SECRET`        | yes                 | -                    | 32+ characters. Signs the login session cookie, seeds the oidc-provider cookie keys and encrypts the secrets of two-step verification. Changing it signs everyone out and stops codes from authenticator apps working. |
| `ALLOWED_EMAIL_DOMAINS` | yes                 | -                    | Comma separated domains allowed to register, matched by exact equality on the part after `@`. One domain also switches the forms to asking for the local part only, see [docs/FEATURES.md](docs/FEATURES.md#one-domain-half-a-field). |
| `JWKS`                  | in production       | empty                | RS256 signing keys as a one-line JSON array. Produced by `npm run jwks:generate -- --stdout`. |
| `JWKS_PATH`             | no                  | `./jwks.json`        | File the keys are read from when `JWKS` is empty. Development only. |
| `MAIL_TRANSPORT`        | no                  | `console` off prod   | `console` logs the email, `resend` sends it. |
| `RESEND_API_KEY`        | when transport=resend| empty               | Resend API key. Startup fails without it when the transport is `resend`. |
| `MAIL_FROM`             | no                  | `GorkaAPI <noreply@localhost>` | From address on verification and reset email. Must be on a domain **you** own and have verified in Resend, never the school's domain. See [docs/FEATURES.md](docs/FEATURES.md#sending-real-email). |
| `TRUST_PROXY`           | no                  | `0`                  | Express `trust proxy`. `1` on Railway, `0` with no proxy in front. Wrong values break IP rate limiting. |
| `LOG_LEVEL`             | no                  | `info`               | pino level: `trace` to `fatal`, or `silent`. |
| `COOKIE_SECURE`         | no                  | true in production   | Forces `Secure` on cookies. Set `false` only to run production mode over plain HTTP locally. |
| `SCHOOL_WEBMAIL_URL`    | no                  | `https://outlook.office.com/` | Where students read their school mail. Shown on the "enter your code" page so they look in the right inbox. |
| `EXTRA_CORS_ORIGINS`    | no                  | empty                | Extra allowed CORS origins on top of registered client redirect URI origins. |
| `GORKAGUESSER_URL`      | no                  | `https://gorkaguesser.pl` | Górka Guesser's base URL (a trailing slash is dropped). The finish page of the `/pomoc` sign-up wizard links back to `<this>/login`. |
| `LIBRUS_SCHOOL_NAME`    | no                  | empty                | Turns on "Zaloguj się przez Librusa": the school's name as Librus spells it (case, accents and punctuation are ignored). Students of any other school are refused. Set together with `LIBRUS_KEY_SECRET`. |
| `LIBRUS_KEY_SECRET`     | with the one above  | empty                | 32+ characters. Key of the hash an account keeps instead of the Librus login. Never change it: accounts made through Librus would no longer be recognised. |


## Project structure

```
prisma/                 schema.prisma and hand-written SQL migrations
scripts/                jwks generation, build asset copy, env docs check, first-party client seed
src/
  app.ts                express assembly: helmet/CSP, cors, oidc-provider mount, routes
  oidc/                 provider config, prompt policy, scopes, Prisma adapter
  routes/               one router per area (register, auth, dev, interaction, docs, ...)
  services/             registration, sign-in and reset, app management
  lib/                  sessions, cookies, rate limits, mail, i18n, docs and legal text, CSP
  middleware/           request log, errors, language, accessibility settings
  views/                EJS pages and partials
  public/               style.css, fonts, images, the /propozycje PDFs
  docs/samples/         code samples shown on /docs
  brand/                sign-in button kit and agent SKILL.md files, served at /brand
  types/                hand-written types for oidc-provider and ejs
design/                 sources of the PDF proposals, one folder each:
  gorka-community/      /propozycja001, Górka Community
  gazetka/              /propozycja002, Gazetka Górka (announcement screen)
  karta-ucznia/         /propozycja003, student card
  trailer-szkoly/       /propozycja004, school trailer
docs/                   ARCHITECTURE.md, FEATURES.md, DEPLOYING.md, images/, archive/
examples/test-client/   reference client app on port 3001
tests/                  Vitest suites
```

New to the code? [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one
sign-in through the files that handle each step. Routes that are easy to miss:
`/brand/*` (button CSS, logos, a zip of the agent skills) and `/propozycje`
with `/propozycja001` to `/propozycja004` (PDF proposals for other school
projects, `src/routes/proposals.ts`).

The production instance runs on Railway from the `Dockerfile`. Deploy notes
for maintainers are in [docs/DEPLOYING.md](docs/DEPLOYING.md); contributors do
not need them.

## Project status

Active, December 2026. GorkaAPI is a student project from the Technikum at
Szkoła im. ks. prof. Tischnera in Rabka-Zdrój, maintained by
[Górka Dev](https://github.com/Gorka-Dev-Szkola-im-ks-prof-Tischnera), the
school's student developer group. First version by
[ReimaginedPixel](https://github.com/ReimaginedPixel).

The project belongs to the school, not to one person, so it can keep running
after its author graduates. If you are leaving school, hand over access to the
Railway project, the `gorkaapi.pl` domain, the Resend account and the signing
keys to the next Górka Dev maintainer, and add them to the list below.

Maintainers: [ReimaginedPixel](https://github.com/ReimaginedPixel) (since 2026)

## Contributing

1. Report a bug or suggest a change in [Issues](../../issues).
2. Fork the repo, create a branch such as `fix/short-description`, and open a
   pull request against `main`.
3. Say what changed and add a screenshot for any change to a page.

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the house rules (no client
JavaScript, every string in Polish and English, no `prisma migrate dev`) and
the checks to run before a pull request. Found a security problem? Do not open
an issue; follow [SECURITY.md](SECURITY.md).

Want to join Górka Dev? Open an issue with the label `dołączam`.

## License

Code: [MIT](LICENSE), ReimaginedPixel and contributors 2026. Archivo and
DM Mono in `src/public/fonts/` and the fonts in `design/*/fonts/` are under
the SIL Open Font License 1.1 and Overload is CC0. The 3D sticker images in
`src/public/img/` and the school photo in `design/karta-ucznia/` are not
covered by the MIT license; ask the maintainers before reusing them.
