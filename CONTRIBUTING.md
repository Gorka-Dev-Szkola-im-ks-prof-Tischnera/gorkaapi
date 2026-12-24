# Contributing to GorkaAPI

GorkaAPI is the sign-in server every Górka Dev app depends on, so changes are
reviewed with that in mind. Small, focused pull requests get merged fastest.

## Set up

You need Node.js 22 (`nvm use`) and PostgreSQL.

```bash
npm install
cp .env.example .env          # set SESSION_SECRET, see the README
npm run jwks:generate
npm run migrate:deploy
npm run dev                   # http://localhost:3000
```

With `MAIL_TRANSPORT=console` (the default outside production) the
verification and reset codes are printed in the server log, so you never need
a Resend key to work on the project.

For the tests, create a second database once:

```bash
createdb gorkaapi_test
DATABASE_URL='postgresql://postgres:postgres@localhost:5432/gorkaapi_test?schema=public' \
  npx prisma migrate deploy
```

If your Postgres credentials differ, copy `.env.test.example` to `.env.test`.
The test server binds port 4310.

## Branches and pull requests

1. Open an issue first for anything larger than a bug fix, so nobody builds
   the same thing twice.
2. Branch from `main`: `fix/short-description`, `feat/short-description` or
   `docs/short-description`.
3. Before you push, run all four checks:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run check:env-docs
   ```

4. Open the pull request against `main` and fill in the template. Add a
   screenshot for any change to a page, in Polish and with `?lang=en`.
5. GitHub then runs the same four checks by itself, builds the server and
   opens the sign-in page on it, see
   [.github/workflows/ci.yml](.github/workflows/ci.yml). If a step is red, open
   its log; on your first pull request a maintainer has to start the run.

## House rules

- No client-side JavaScript. The CSP is `script-src 'none'`. Forms post and
  redirect; tabs and menus are radio buttons and CSS.
- Every user-facing string exists in Polish and English. UI text is in
  `src/lib/i18n.ts`, the `/docs` prose in `src/lib/docs.ts`, the legal pages in
  `src/lib/legal.ts`. `tests/docs.test.ts` and `tests/legal.test.ts` fail if
  the two languages drift apart.
- Never run `prisma migrate dev` or `prisma db push` against a shared or
  production database. A schema change is a new folder in
  `prisma/migrations/` with hand-checked SQL, applied with
  `npm run migrate:deploy`.
- A new environment variable goes in `src/env.ts`, `.env.example` and the
  README table. `npm run check:env-docs` checks the last two.
- Use obviously fake data in tests, docs and screenshots: `przykladowy.jan`,
  `app_xxxxxxxxxxxxxxxxxxxxxxxx`. Never commit `.env`, `jwks*.json`, cookie
  jars or a real client secret.
- No em dash characters in code, comments, docs or commit messages. Use a
  comma, a colon or parentheses.

## Adding things

- A code sample on `/docs`: add `<name>.txt` to `src/docs/samples/` (use
  `{{ISSUER}}` for the provider URL), add `<name>` to `SAMPLE_NAMES` in
  `src/lib/docs.ts` and use it in both languages there, and
  run it through a real sign-in against a local provider before committing.
  `tests/highlight.test.ts` checks that the highlighter returns it unchanged.
- A new scope or claim: `src/oidc/scopes.ts`, the consent wording under
  `scope.<name>` in `src/lib/i18n.ts`, and the scope and claim tables in
  `src/lib/docs.ts`.
- A page: a router in `src/routes/`, a view in `src/views/`, strings in both
  languages, and a test in `tests/views.test.ts` or a new suite.
- A first-party app (skips the consent screen): only a maintainer adds one, with
  `scripts/seed-test-client.ts`. See [docs/FEATURES.md](docs/FEATURES.md#first-party-apps).

## Where to read next

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): one sign-in, file by file.
- [docs/FEATURES.md](docs/FEATURES.md): why individual features work the way
  they do.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
