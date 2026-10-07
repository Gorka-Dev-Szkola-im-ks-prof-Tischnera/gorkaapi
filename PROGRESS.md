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


- **Signing out, switching accounts and resetting a password close every door.**
  Prompted by an outside review, then by a code review of the fix itself.
  A password reset changed the hash and nothing else: the stateless `gorka_sid`
  cookie on another device kept rolling, and oidc-provider's 14 day session,
  every app grant and every refresh token kept working. It now stamps
  `sessionsRevokedAt` on the student and deletes, in the same transaction,
  every oidc row whose payload names them. Deleting is not enough on its own,
  because oidc-provider saves every session it loaded at the end of the
  request, so one in flight during the reset writes its row back. The stamp is
  therefore also checked where each thing is used: `loadSession` for our cookie
  (which now records `auth`, when the password was typed), a `revoked_session`
  check on the login prompt for oidc sessions, and `findAccount` for codes and
  refresh tokens, by their `authTime`.

  "Wyloguj się" cleared only our own cookie, so on a shared school computer the
  next app sign-in still offered "Tak, zaloguj mnie" as the last student. It
  now ends the oidc session too, and cannot fail halfway: our cookie goes
  first. `/session/end` from an app now clears our cookie as well. The confirm
  screen gets "Inne konto", which only makes the browser forget both sessions
  and sends the app's request back unchanged, so the previous student's apps
  keep their tokens and a double click still works. Our cookie now answers an
  app's login prompt reason by reason: `prompt=login` only when the password
  was typed after the app asked (a registration mid-request), `max_age` only
  when the password is young enough, and it passes the real sign-in time on as
  `ts`, so `auth_time` is honest. It is also reissued only past its halfway
  point, as its comment always said.

  The docs said a refresh token lasts 30 days. Without `offline_access` (which
  oidc-provider drops unless `prompt=consent` is sent too) it is bound to the
  student's session and ends with it; the page now says so, and a test pins it.

  The Next.js example kept the whole userinfo profile in a signed cookie with
  no expiry inside the signature, signed with the same helper as the PKCE
  cookie, so a copied `gorka_pkce` value read back as a truthy "user" with no
  `sub`. The browser now holds a random session id, the profile stays on the
  server in a Map that sweeps expired entries, and a POST-only logout route
  ends it. It was built with `next build` on Next.js 15 and driven through a
  real sign-in against a local provider: "Hello Jan Kowalski", an opaque 43
  character cookie, and after logout the same cookie replayed by hand no
  longer signs anyone in.

  221 tests pass. The 18 in `tests/sessions.test.ts` were each checked by
  switching the fix they cover back off and watching that test go red.
- **The register form refuses in the page's language.** On the Polish panel,
  `http://zla.example.pl/cb` was refused with "Plain http is only allowed on
  localhost. Use https for zla.example.pl.", because all eight redirect URI
  refusals share the code `invalid_redirect_uri` and there was no entry for it,
  and the form's own checks showed zod's English message. Each refusal now
  carries a reason (`wildcard`, `not_absolute`, `fragment`, `scheme`,
  `plain_http`, `none`, `too_many`, `duplicate`) and `errorText` tries
  `error.invalid_redirect_uri.<reason>` first. The reason rides on a new
  `HttpError.reason` field rather than `details`, because `details` is sent to
  JSON callers and this had to leave the API as it was. The form's name, logo
  and missing-field checks map to their own Polish and English lines instead
  of `issue.message`.

  227 tests pass. New ones post the real form with `?lang=pl` for every reason
  and every form check, and assert the alert is the Polish line and not the
  English one, so a missing Polish entry cannot hide behind the fallback; all
  of them fail on the old code. A JSON test pins the exact
  `{ error, message }` body for all eight reasons and passes before and after.
  `npm run typecheck` also failed before this change, on a regex capture in
  `tests/dev-apps.test.ts` typed `string | undefined`; it now passes.
