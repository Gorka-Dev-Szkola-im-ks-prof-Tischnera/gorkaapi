# Progress

One line per completed stage, with what its gate actually proved.

- **Stage 1 - scaffolding, Prisma schema, env handling, healthz.** Migrations
  applied cleanly to a real PostgreSQL 18 database and `curl localhost:3000/healthz`
  returned `200 {"status":"ok","database":"up","databaseLatencyMs":25}`, so the
  zod env loader, the Prisma client and the express assembly all work end to end.
  `npm run typecheck`, `npm run lint`, `npx vitest run` and `npx prisma validate`
  all passed. `docker compose up` was later run for real, once Docker was
  installed: `gorkaapi-db-1` (postgres:16-alpine) came up healthy, then
  `gorkaapi-app-1` applied `20260905092405_init` on start
  ("All migrations have been successfully applied.") and reported
  `gorkaapi listening` on port 3000. `curl localhost:3000/healthz` returned
  `200 {"status":"ok","database":"up","databaseLatencyMs":0}`, and the
  container's own healthcheck showed `Up (healthy)`.
- **Stage 2 - registration and email verification.** 27 tests pass, covering the
  exact-domain allowlist (including `student@school.pl.attacker.pl`, which an
  `endsWith` check would have accepted), the 10 minute code expiry to the
  millisecond, burning the code on the fifth wrong attempt, and both rate limits
  keyed independently on the normalised email and the caller IP. The flow was
  then driven by hand against the running server with the console mail
  transport: code issued, second send inside the minute refused with
  `429 Retry-After: 41`, subdomain address rejected, wrong code answered with
  "4 attempts left", correct code exchanged for a registration ticket, and the
  account created with `emailVerified: true`. The six digit code appears in the
  console mail body and in no pino line.
- **Stage 3 - node-oidc-provider on a Prisma adapter, with interaction pages.**
  `/.well-known/openid-configuration` returns valid JSON naming
  `/authorize`, `/token`, `/userinfo` and `/jwks`, advertising only `S256`,
  only `code`, and RS256 id tokens. `/jwks` serves the generated key with the
  public half alone: no `d`, `p`, `q`, `dp`, `dq` or `qi`. `/authorize` without
  a `code_challenge` is refused with
  `error=invalid_request&error_description=Authorization+Server+policy+requires+PKCE`,
  and `code_challenge_method=plain` is refused too. 38 tests pass, including
  exact `redirect_uri` matching against six near-miss variants and one complete
  authorization code exchange: login, consent, code, token, userinfo, then a
  replay of the same code rejected as `invalid_grant`. Client secrets are
  verified through an overridden `compareClientSecret` so only the argon2 hash
  is ever stored.
- **Stage 4 - developer app registration endpoints.** `POST /dev/apps` returned
  `client_id app_e005154e41835d7e902b1ef8` with a `client_secret` and the notice
  that it is shown once; the follow-up `GET /dev/apps` returned the same app
  with no secret field at all, and the database row holds
  `$argon2id$v=19$m=65536,t=3,p=4$...` with zero rows matching the plaintext.
  On `/authorize`, the registered `http://localhost:3001/callback` reached the
  interaction while `/callback2`, port 3002, `https://attacker.example/callback`
  and the bare `/` all returned 400 `invalid_redirect_uri` with no Location
  header, so an unregistered URI is never redirected to. 47 tests pass,
  including ownership checks on edit and delete, and secret rotation
  invalidating the previous secret.
- **Stage 5 - the example client app, and the round trip that matters.** With
  the provider on 3000 and `examples/test-client/server.mjs` on 3001: a student
  was registered through `/register/email`, `/register/verify` and
  `/register/complete` using the code the console mail transport printed, an app
  was registered through `POST /dev/apps`, and pressing "Sign in with GorkaAPI"
  drove `/authorize` -> login page -> `/authorize/:uid` -> consent page listing
  the four scopes in plain language -> `/authorize/:uid` -> the client's
  `/callback` -> `POST /token` (200) -> `GET /userinfo` (200). The client
  printed `{"sub":"033b6fe3-...","username":"annan","displayName":"Anna Nowak",
  "email":"anna.nowak@school.pl","email_verified":true,"class":"2c",
  "role":"STUDENT","graduated":false}`, so username, class and email_verified
  all arrive over the real protocol. 47 tests pass.
- **Stage 6 - Railway config and the gorkaapi-docs repo.** All four gate
  conditions met.
  - `docker build -t gorkaapi .` succeeded on Docker 29.7.2, through every
    stage: `npm ci`, `prisma generate`, `npm run build`, `npm prune --omit=dev`
    and the second `prisma generate`, exporting `gorkaapi:latest` at 607 MB.
  - The image runs as a non-root user: `docker run --rm gorkaapi id` printed
    `uid=1000(node) gid=1000(node)`, `whoami` is `node`, `HOME=/home/node`,
    writing to `/app` is refused, and inside the running compose container the
    app process itself (PID 7, under tini as PID 1) is owned by `node`.
    `docker image inspect` records `User=node`.
  - Every variable in `.env.example` is documented in the README, checked
    mechanically by `npm run check:env-docs` (15/15, and it fails on drift in
    either direction).
  - The docs repo at `../gorkaapi-docs` holds three examples that were each run
    for real against the provider on port 3000 and each printed Anna Nowak's
    `/userinfo` back: plain Express on 3001, Next.js App Router on 3002 (which
    also passes `next build`), and plain PHP on 3003 under `php -S`.

  Getting here needed Docker installed on the machine, which took two elevated
  installs the user approved by hand: Docker Desktop 4.89, and then WSL 2.7.13,
  because Docker Desktop 4.89 has dropped the Hyper-V backend and refuses to
  start without WSL. Before Docker existed, the Dockerfile's steps were
  reproduced by hand in a clean tree, which caught a real bug: the original
  Dockerfile pruned away the Prisma CLI that the start command needs, so
  `prisma` is now a runtime dependency and the client is regenerated after the
  prune. The real build confirms that fix works.

  One open point, not a gate failure: `node:20-alpine` now resolves to v20.20.2,
  and oidc-provider 9.12 logs `WARNING: Unsupported runtime. Use Node.js v22.x
  LTS` on start. Node 20 is past end of life. The stack in goal.txt specifies
  Node 20, so the base image was left alone; moving to `node:22-alpine` is a
  one-line change if wanted.

## After the six stages

- **Design system applied.** The house style guide (nine locked colours, Overload
  for display, Archivo for text, DM Mono for kickers, 3px ink borders with a hard
  offset shadow, 44px minimum controls) is implemented in one hand-written
  stylesheet, no framework. The consent screen is deliberately the quietest page
  in the app, as the guide demands: paper header, one yellow accent on the app
  name, no spray and no stickers, because it is a security decision.
- **Landing page.** Front page at `/` with the window chrome, marquee, sticker
  slab, Overload headline, spray in the corners and the how-it-works and
  developer panels. The developer snippet shows the real discovery document, not
  a marketing SDK that does not exist.
- **Polish by default, English available.** `?lang=en` switches and is remembered
  in a cookie; `Accept-Language` is honoured after that; the footer carries the
  switch. HTML is localised, the JSON API stays English for developers.
- **Deployed to Railway.** Project `gorkaAPI`, service `gorkaapi` plus a Postgres
  plugin. The Dockerfile built, `prisma migrate deploy` applied `init` on start,
  and `/healthz` answers `200 {"status":"ok","database":"up"}` at
  https://gorkaapi.pl — with fresh production JWKS and session secret, never
  the development ones. (It was first published on the generated
  `gorkaapi-production.up.railway.app` address, which no longer resolves.)

- **First-party apps skip the consent screen.** A client row with `isFirstParty`
  reaches oidc-provider as the extra client metadata property `is_first_party`,
  and `loadExistingGrant` builds the grant itself rather than prompting. The
  login page is untouched, so the student still proves who they are; only the
  approval click goes away, and only for apps we ship ourselves. The auto-grant
  adds the same scopes and claims the Allow button would have, so `/userinfo`
  answers identically on both paths: the test signs in as a first-party client,
  keeps every page the browser stops on between the login POST and the redirect
  back to the client (there are none), and then asserts the whole `sub`,
  `username`, `displayName`, `email`, `email_verified`, `class`, `role`,
  `graduated` response. A second test holds a normal client on the consent
  screen, and flipping `extraClientMetadata.properties` back to `[]` makes the
  first test fail on the consent page it then sees, so it is testing the real
  thing. 90 tests pass. `scripts/seed-test-client.ts` now takes
  `<client_id> <name> <redirect_uri> [more redirect uris...]` and validates each
  URI with the same `validateRedirectUri` the developer panel uses.

  Three things about the library were read out of `node_modules/oidc-provider`
  rather than assumed: extra client metadata is not added to
  `RECOGNIZED_METADATA`, which is the list `models/client.js` camelCases, so the
  property really does stay `is_first_party` on the client instance; the grant
  must be saved before it is returned, because `actions/authorization/load_grant.js`
  records `grant.jti` on the session and the authorization code is stamped with
  it; and the consent prompt compares against `requestParamOIDCScopes`, so that
  is the set the auto-grant grants, intersected with the client's own scope
  allow list.

Bugs found while doing the above, each fixed:
- `SessionNotFound` from oidc-provider returned a 500 "Something went wrong".
  A double-clicked Allow, or a stale `/interaction` URL, now returns 400 and a
  page that explains the request expired.
- The consent screen read `req.student`, which is empty when the student signed
  in through the interaction itself, so it never showed who was consenting. It
  now reads the interaction's own session.
- Static assets are cached for an hour in production but the stylesheet URL was
  not versioned, so a deploy would have left every student on the previous
  design until their cache expired. The URL now carries a hash of the file.

- **Password reset by school email.** "Forgot your password?" on the sign-in page
  asks for the school address and mails a one-time link to it; the link opens the
  new-password form and, once set, signs the student straight in. The token is
  32 random bytes and only its SHA-256 is stored, so a dump of `password_resets`
  cannot be turned back into a working link. 20 new tests cover it, and three of
  them pin behaviour that was missing before: the form takes school addresses
  only (a private address is refused on the form itself, with the allowed domains
  named, rather than a "check your mail" for a link that could never arrive),
  asking a second time retires the first link so five requests do not leave five
  working links in an inbox, and using a link retires every other outstanding one
  for that student so an older mail cannot undo the change a minute later.
  A rejected password does not spend the link: strength is checked before the
  token is looked at, so a student who types something too short still gets to
  try again from the same mail. Whether an address has an account is still never
  revealed: an unknown school address gets the same silent success and is charged
  the same rate limit, and `error.invalid_reset_token` now has a Polish entry, so
  a spent link no longer explains itself in English on an otherwise Polish page.
- **Creating an account no longer drops the authorization request.** "Załóż
  konto" on an app's sign-in prompt was a one-way door: registration ended on
  `/account`, and the app that sent the student sat waiting for an answer
  nobody could send it any more. The link now carries
  `?returnTo=/interaction/<uid>`, `/register` parks that path in
  `gorka_reg_return` (scoped to `/register`, and it lives exactly as long as an
  interaction does, both sized from the same exported TTL), and the last step
  redirects there rather than to `/account`. The session it started on the way
  out is what carries the interaction on, through the branch that already
  handled a student who was signed in all along, and the request stops on
  `confirm_login`. That is the right place for it to stop: nothing in the three
  registration steps names the app, so the confirmation is the first screen
  that tells the student who is about to be handed the account they have just
  made. The first registration step links back to `/login` with the same path
  attached, so "I do have an account after all" is not a second dead end.

  Where a `?returnTo=` may point is now decided in one place,
  `src/lib/return-to.ts`, instead of in each route: paths on this site only,
  and `//evil.example` and `/\evil.example` are both refused because a browser
  resolves both of them to somebody else's origin.

  142 tests pass. The new one walks the whole thing: `/authorize` with no
  account in the database at all, the create-account link off the login page,
  all three registration steps with the code read out of the captured mail, the
  confirmation screen naming both the app and the account that did not exist a
  minute ago, and then the redirect chain out to the client, whose code
  exchanges for a matching `/userinfo`. Pointing the last step back at
  `/account` makes it fail, so it is testing the fix and not the plumbing. A
  second test starts a registration from a prompt, abandons it, starts another
  from the front page, and asserts that one still ends on `/account`: a stale
  cookie must not hijack a registration that was nobody's request.
- **Sign-in audit, phase 1: close the contract and the guards.** `confirm_login`
  being `requestable: false` means `prompt=none` has always returned
  `interaction_required` unconditionally, silently, for every client; that is
  now written down in the README, in the doc block above `buildPolicy`, and
  pinned by a test that signs in once, then issues `prompt=none` and asserts
  the client gets `error=interaction_required` with no `code`. Separately,
  `validateRedirectUri` now refuses a redirect URI host containing whitespace,
  `;` or `,` at registration time (`new URL('https://a;b.com/cb').origin` is
  `'https://a;b.com'` and used to sail through), instead of relying only on the
  same filter already living in `csp.ts`, whose comment claimed a fact that a
  one-line repro disproves; the comment now says what the filter actually
  guards against and the filter itself stays as a backstop. Two new POST
  routes, `/interaction/:uid/continue` and `/interaction/:uid/confirm`, are now
  guarded by an `expectPrompt(name)` middleware so consent's route can never
  mint a code by answering `confirm_login` or vice versa; that used to hold by
  convention only, and a live-server repro showed `/confirm` minting a code
  while `confirm_login` was still pending. 168 tests pass, including the three
  new ones above; `npm run lint`, `npm run typecheck` (only the pre-existing
  `tests/dev-apps.test.ts:266` failure) and `npm run check:env-docs` are clean.
- **Sign-in audit, phase 2: the CSP module stops doing string surgery.**
  `allowFormActionTo` used to re-parse a header helmet had just serialised,
  edit it by regex, and write it back, with three fail-open paths
  (`!sources.length`, a non-string header, a missed `findIndex`) any one of
  which silently restored the exact invisible-login bug this header exists to
  fix, with nothing to catch it. `src/lib/csp.ts` now exports `cspDirectives`,
  the one policy object `src/app.ts`'s global `helmet()` call and a new
  route-scoped `helmet.contentSecurityPolicy(...)` instance in
  `src/routes/interaction.ts` both build on, so a bad origin now becomes a
  loud helmet validation error instead of a quietly injected header.
  `src/routes/interaction.ts` gained one loader,
  `router.use('/interaction/:uid', ...)`, that calls
  `interactionDetails` once and looks up the client once for the whole
  prefix (GET, `/login`, `/continue`, `/confirm`, `/abort` all share it, so
  `/abort` now runs `interactionDetails` too, which it never needed before
  but is harmless since `interactionFinished` needs the interaction anyway),
  in place of five separate `interactionDetails` calls and two separate
  client lookups whose fallback expressions had already drifted from each
  other. The two login-page renders were unified into one `renderLogin`
  helper so both always carry `registerHref`, which `login.ejs` has required
  since PR #4. One sharp edge, found by running the suite rather than by
  reading the diff: the loader named the client `res.locals.client`, and EJS
  treats a data key literally named `client` as its own "compile a
  standalone function" option (`_OPTS_PASSABLE_WITH_DATA` in `ejs/lib/ejs.js`),
  which silently drops the `include()` helper every page on this router
  calls in its first line; every request under `/interaction/:uid` 500'd
  until it was renamed to `oauthClient`. 168 tests pass; `npm run lint`,
  `npm run typecheck` (only the pre-existing `tests/dev-apps.test.ts:266`
  failure) and `npm run check:env-docs` are clean.
- **Sign-in audit, phase 3: the email completion feature reaches every form
  that takes a school address, and the single-domain shape is actually
  tested.** `/register` had the completing `.combo` field, help text and all;
  `/forgot-password` had the same field but no explanation anywhere on the
  page, a required box labelled "School email" that silently wanted half an
  address; `/login` had neither, by a decision recorded in this task: adding
  completion to `authenticate()` would let one student's username block
  another student's sign-in, since the username and email-local-part
  character sets overlap exactly. The explanation now lives in
  `partials/email-field.ejs` itself, tied to the input by the
  `aria-describedby` the combo suffix chip already carried, so every page
  using the field inherits it instead of opting in with its own help
  paragraph; `register-email.ejs` keeps a help paragraph only for the
  multi-domain case, where the field has nothing to complete and listing the
  allowed domains is the only way a student learns them; `login.ejs` gets a
  hint line under "Username or school email" so a student who typed only
  `nowak.jan` at registration knows this box wants the whole address.
  `authenticate()` itself is untouched.

  `soleDomain(env().ALLOWED_EMAIL_DOMAINS)` is a process-lifetime constant
  that three call sites in two routers were recomputing and forwarding on
  every request, one of them into the `sent: true` arm of
  `forgot-password.ejs`, which renders no form and could never have read it.
  `app.ts` now sets `res.locals.allowedDomains` and `res.locals.emailDomain`
  once, next to `assetVersion` and `origin`, which it already does the same
  thing for; `emailStep` and `forgotStep` dropped those fields, and
  `soleDomain` is no longer imported into any route file.

  Every existing route test runs with two configured domains
  (`tests/setup.ts`), so `soleDomain` was always null there and every one of
  them rendered the plain `<input type="email">` fallback. The single-domain
  shape, the only one the school actually deploys, was covered only by leaf
  unit tests of `completeSchoolEmail` and one hand-built `ejs.render` of the
  partial in isolation, nothing proving the pieces compose. New file
  `tests/single-domain.test.ts` boots its own app with exactly one configured
  domain (env reset, provider reset, fresh `createApp()`, all three restored
  in `afterAll` so the next file does not inherit it) and asserts `/register`
  and `/forgot-password` both render `.combo`, and that posting `nowak.jan`
  to either one reaches the service as
  `nowak.jan@lo2rabka.nowotarski.edu.pl`, the second case read back out of
  the captured mail since a password reset request answers identically
  whether or not the address has an account. 171 tests pass; `npm run lint`,
  `npm run typecheck` (only the pre-existing `tests/dev-apps.test.ts:266`
  failure) and `npm run check:env-docs` are clean.
- **Sign-in audit, phase 4a: three dead or duplicated writes.** `origins.ts`
  and `csp.ts` each had their own copy of "the origin a redirect URI points
  at", and disagreed on it: `origins.ts`'s let the opaque `"null"` origin and
  a host containing `;`/`,`/whitespace into the CORS allowlist, `csp.ts`
  filtered both out of the CSP header. `originOf` is now exported once from
  `origins.ts`, filtered, and `csp.ts`'s `redirectOrigins` calls it, so the
  CORS path now gets the same filter the CSP path already had.
  `confirm_login`'s `Prompt` had a `details` callback computing
  `{ accountId, clientId }` that nothing ever read (`interaction.ts` already
  gets both from `details.session`/`details.params.client_id` the same way
  for every prompt, not just this one), so it is deleted; the library
  defaults it to a no-op when omitted. `CONFIRM_RESULT`'s `{ by: 'password' }`
  / `{ by: 'button' }` payload was written into the interaction result twice
  and read nowhere, not even a log line: the payload is now a plain `true`
  the policy check already only tested for truthiness, and `confirmedBy` is
  logged instead, at both sites that were already logging something. Finally,
  the confirm/consent screens' `signedInStudent ?? req.student ?? null`
  fallback is gone: interaction login never sets the `req.student` cookie
  (checked through the whole flow, only `_interaction` and `_session` show up
  in the jar), so the fallback could only ever have shown a different
  person's name on a security screen, never fixed a real gap.
- **Sign-in audit, phase 4b: the redirect-chase loop that hangs instead of
  failing.** Eight copies of the same "follow redirects until the client's
  own origin" loop lived in `tests/oidc.test.ts`; three of them had no guard
  for a response that stops on a page instead of redirecting. `next.headers
  .get('location')` is `null` there, and `new URL(null, base)` resolves to
  `<base>/null`, still same-origin, so the loop does not throw, it hangs
  until the 60 second test timeout and reports a timeout instead of the page
  it actually stopped on. `tests/helpers/server.ts` gained
  `followToClient(jar, url)`, which throws naming the path and status the
  moment a hop is not a redirect (or a redirect with no `Location`), and
  every one of the eight copies was replaced with a call to it. One further
  copy, in the first-party test that deliberately captures whatever page
  renders along the way instead of failing outright, already had its own
  guard and was left as is: throwing there would lose the page content the
  test wants to show on failure. 171 tests pass (unchanged in count, this
  phase touched no behaviour); `npm run lint` and `npm run typecheck` (only
  the pre-existing `tests/dev-apps.test.ts:266` failure) are clean.
- **Sign-in audit, phase 4c: drift on the new screens.** `confirm-login.ejs`
  and `interaction.ejs` (the consent screen) both opened on `<h2>` with no
  `<h1>` anywhere on the page; every other page uses `<h1>`, and `h1`/`h2`
  are styled very differently (a 30-40px display face vs. a 20px section
  title), so the two security screens, of all pages, were the ones rendering
  smaller and off-brand. Both now use `<h1>`. The two screens also disagreed
  on what they showed about the account: consent showed display name and
  class, confirm showed display name, username and class. The chip row is
  now `partials/student-chips.ejs`, shared by both, showing all three, since
  a security decision screen benefits from more identifying detail, not
  less. `.combo__suffix`'s `user-select: all` is gone: a document selection
  cannot extend into an adjacent `<input>`'s value, so it never selected
  "the whole address" the way its comment claimed, only the `@domain` text
  itself, while the property made the right half of a 52px control that
  looks like one input a dead zone for taps. The suffix is now a second
  `<label for>` instead, a real (if `aria-hidden`, since the accessible
  description already lives in the hint paragraph from phase 3) tap target
  that focuses the field the way the visible label above it already does.
  Finally, `maxlength` drifted on its first commit: `64` on the arm holding a
  local part (correct, RFC 5321) but nothing on the arm holding a whole
  address, which now carries `254`. 172 tests pass (one more than before:
  `views.test.ts` picked up the new partial in its "every template compiles"
  sweep); `npm run lint` and `npm run typecheck` (only the pre-existing
  `tests/dev-apps.test.ts:266` failure) are clean. Both screens and the
  single-domain combo field were also checked by hand against a running
  server.
- **Sign-in audit, phase 4d: the hand-written `oidc-provider` types stop
  advertising exports the package does not have.** `src/types/oidc-provider
  .d.ts` declared `export class Check` and `export class Prompt` at the top
  level of the `declare module` block; the installed package's real top-level
  exports are `ExternalSigningKey, Provider, default, errors,
  interactionPolicy`, no `Check` or `Prompt` among them. `interactionPolicy
  .Check`/`.Prompt` is the only real path to either, so a hand-written
  `import { Check, Prompt } from 'oidc-provider'` used to typecheck clean and
  then fail at boot with `SyntaxError: The requested module 'oidc-provider'
  does not provide an export named 'Check'`, exactly the failure a
  hand-written boundary declaration exists to prevent. Both classes are now
  declared module-private (`PromptCheck`, `InteractionPrompt`), reachable
  only through `interactionPolicy`; the module still exports a `Prompt`
  *type* (an alias for `InteractionPrompt`), which is all `src/oidc/policy.ts`
  ever needed, and does not export `Check` at all, matching the runtime.
  Verified: `import { Check } from 'oidc-provider'` now fails at
  `npm run typecheck` with "has no exported member 'Check'", and
  `new Prompt(...)` through the same fake import fails with "'Prompt' only
  refers to a type". Two more fixes in the same file: `PolicyContext.oidc
  .session`/`.client` are now optional, matching `policy.ts`'s own
  `oidc.session?.accountId` and `oidc.client?.clientId`, since the property
  the two disagreed on, `session`, is the one `confirm_login`'s security
  decision turns on; and `Check`'s constructor is now two overloads instead
  of one loose union, matching the real constructor
  (`lib/helpers/interaction_policy/check.js`), which shifts every argument
  left by one when `error` is a function, a shape the old single signature
  could not tell apart from the one where `error` is a string. 172 tests
  pass; `npm run lint` and `npm run typecheck` (only the pre-existing
  `tests/dev-apps.test.ts:266` failure) are clean.
- **The i18n key-parity test stops being a tautology.** "has an English entry
  for every Polish key, and the reverse" checked two hardcoded probe keys and
  asserted `2 > 0`, because `pl` and `en` were module-private and
  `translate()` was the only export, so the test could not enumerate them.
  `translate` also masks a missing key twice
  (`DICTS[lang][key] ?? DICTS.en[key] ?? key`), so a hole on the Polish side
  would have shipped English text on the default language of a Polish
  school, invisibly. `src/lib/i18n.ts` now exports `keys(lang)`, and the test
  compares the full key sets both ways. Parity currently holds: 191 keys
  each, zero divergence. 172 tests pass; `npm run lint` and
  `npm run typecheck` (only the pre-existing `tests/dev-apps.test.ts:266`
  failure) are clean.
- **The other branch of "no consent needed" gets its own test.** Every
  existing test that reaches `confirm_login` without a consent screen in the
  way does so through a first-party client, where `loadExistingGrant`
  auto-creates the grant on the spot and never sets `oidc.result.consent`
  either. A third-party client can reach the same "nothing to ask" state a
  different way: a grant saved by a past approval, found on a later request
  through `session.grantIdFor(clientId)` rather than created in-request, and
  the built-in `op_scopes_missing` check waves consent through once that
  grant already covers what is being requested. `confirm_login`'s own check
  only reads `oidc.result?.consent`, so nothing before this proved it does
  not also wave itself through on this path. New test: a third-party client,
  one full approve-and-exchange, then a second `/authorize` with the same
  scopes, asserting it lands on the confirm screen (not straight through,
  not back on consent). It passes, confirming the check already handles
  this branch correctly; the gap was in coverage, not behaviour. 173 tests
  pass; `npm run lint`, `npm run typecheck` (only the pre-existing
  `tests/dev-apps.test.ts:266` failure) and `npm run check:env-docs` are
  clean.

- **Developer docs at `/docs`.** One bilingual page covering the flow, app
  registration, scopes and claims, what to store (with PostgreSQL, MySQL and
  Prisma upserts keyed on `sub`), refresh, revoke and sign-out, id token
  verification, endpoints, limits, common errors and a launch checklist, with
  examples for Express, React, Next.js, PHP and Python behind CSS-only tabs.
  Every runnable sample was driven through a full sign-in against a local
  provider and printed Anna Nowak back: Express on 3001, React through a Vite
  proxy to its Express backend (and `vite build` passes), Next.js 15 after
  `next build`, PHP 8.4 under `php -S`, Flask. The refresh helpers were run in
  Node, PHP and Python on one rotating chain, and revoke left the last token
  dead. Two facts on the page were found by running rather than assumed: the
  id token carries only `sub`, `aud`, `iss`, `iat` and `exp`, and reusing a
  spent refresh token revokes the whole grant, including the tokens it had just
  produced. `/session/end` takes no `post_logout_redirect_uri` yet, because no
  client registers one, and the page says so.

