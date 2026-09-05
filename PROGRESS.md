# Progress

One line per completed stage, with what its gate actually proved.

- **Stage 1 - scaffolding, Prisma schema, env handling, healthz.** Migrations
  applied cleanly to a real PostgreSQL 18 database and `curl localhost:3000/healthz`
  returned `200 {"status":"ok","database":"up","databaseLatencyMs":25}`, so the
  zod env loader, the Prisma client and the express assembly all work end to end.
  `npm run typecheck`, `npm run lint`, `npx vitest run` and `npx prisma validate`
  all passed. The `docker compose up` half of the gate was **not** met: Docker
  is not installed on this machine and could not be installed without
  administrator rights (see stage 6). Migrations and `/healthz` were proved
  against a local PostgreSQL 18 on port 5433 instead. `docker-compose.yml` is
  committed but has never been run.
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
- **Stage 6 - Railway config and the gorkaapi-docs repo. GATE NOT MET.**
  Three of the four gate conditions passed. `docker build` did not run at all.

  Passed:
  - Every variable in `.env.example` is documented in the README, checked
    mechanically by `npm run check:env-docs` (15/15, and it fails on drift in
    either direction).
  - The docs repo at `../gorkaapi-docs` holds three examples that were each run
    for real against the provider on port 3000 and each printed Anna Nowak's
    `/userinfo` back: plain Express on 3001, Next.js App Router on 3002 (which
    also passes `next build`, so its TypeScript is checked), and plain PHP on
    3003 under `php -S`.

  Not met:
  - **`docker build` succeeds** - not demonstrated. Docker is not installed on
    this machine. `winget install Docker.DockerDesktop` downloaded the 596 MB
    installer and launched it, but it then sat for 41 minutes using 0.3 CPU
    seconds with no child processes, blocked on a UAC elevation prompt that a
    non-interactive session cannot answer. The attempt was killed and the
    download removed; nothing was left installed. **Someone with administrator
    rights has to run `docker build -t gorkaapi . && docker compose up` to close
    this.**
  - **The image runs as a non-root user** - not demonstrated, because nothing
    was ever run. What *is* verified is the image content it depends on:
    `node:20-alpine` was pulled straight from the Docker Registry v2 API over
    HTTPS with no daemon, and its layers show `node:x:1000:1000::/home/node`
    in `/etc/passwd`, `node:x:1000:node` in `/etc/group`, and an empty `User`
    field in the image config (so the base defaults to root, which is why the
    `USER node` line matters). That proves `USER node` resolves to uid 1000; it
    does not prove a running container reports that uid.

  What was done instead of a real build, and what it caught: the Dockerfile's
  steps were reproduced by hand in a clean tree (`npm ci`, `prisma generate`,
  `npm run build`, `npm prune --omit=dev`, `prisma generate` again), and the
  pruned production output was started the way the container CMD does it,
  `prisma migrate deploy` then `node dist/index.js`, answering
  `200 {"status":"ok","database":"up"}` on `/healthz` and serving discovery,
  `/jwks` and the EJS pages from `dist/`. That found a genuine bug: the original
  Dockerfile pruned away the Prisma CLI that the start command needs, so
  `prisma` is now a runtime dependency and the client is regenerated after the
  prune. This is useful evidence about the build steps. It is not the gate.
