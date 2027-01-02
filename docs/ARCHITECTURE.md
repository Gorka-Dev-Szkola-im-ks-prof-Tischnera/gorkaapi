# How GorkaAPI fits together

A map for new contributors. It tells you which file owns which step of a
sign-in, so you know where to look before you change anything. The details
live in the comments of the files named here.

## The two halves of the server

`src/app.ts` builds one Express app out of two very different parts:

1. **oidc-provider** (the `oidc-provider` package, configured in
   `src/oidc/provider.ts`). It is a Koa app of its own and owns the standard
   OAuth 2.0 / OpenID Connect endpoints: `/authorize`, `/token` (plus
   `/token/introspection` and `/token/revocation`), `/userinfo`, `/jwks`,
   `/session/end` and `/.well-known/openid-configuration`. `isOidcPath()`
   decides which requests go to it. It runs before the body parsers because it
   reads its own request bodies.
2. **Our own Express routes** (`src/routes/*.ts`). Everything a human sees:
   registration, the login and consent pages, the account page, the developer
   panel, the docs site, legal pages. Each router file has a docblock saying
   what it serves.

oidc-provider never draws a page for a human. When it needs one it redirects
the browser to `/interaction/<uid>`, which is ours, and waits for us to call
`provider.interactionFinished(...)` with the answer.

## One sign-in, step by step

```
Student's app                 GorkaAPI                                   Database
-------------                 --------                                   --------
redirect to /authorize  --->  oidc-provider checks client, redirect_uri,
                              PKCE (S256 required for every client)
                              runs the prompt policy (src/oidc/policy.ts)
                                login?  confirm_login?  consent?
                              any prompt needed -> 302 /interaction/<uid>
                                     |
                                     v
                              src/routes/interaction.ts
                                GET  /interaction/:uid     picks the page
                                POST .../login             password -> services/auth.ts
                                GET, POST .../code         code from an authenticator app
                                POST .../continue          "yes, sign me in"
                                POST .../confirm           consent -> saves a Grant
                                POST .../abort             access_denied
                                POST .../switch            "another account"
                              interactionFinished(result) -> back to /authorize
                              no prompt left -> code issued
<--- redirect_uri?code=...&state=...&iss=...
POST /token (code + verifier)  rate limited per IP in app.ts, then
                              oidc-provider checks the client secret
                              (compareClientSecret, src/lib/client-secret.ts)
<--- access_token, id_token, refresh_token
GET /userinfo                 findAccount() in provider.ts -> claims by scope   students
```

### The three prompts

`buildPolicy()` in `src/oidc/policy.ts` is oidc-provider's default policy plus
one prompt of ours:

- **login**: nobody is signed in to the oidc session, or the app asked for
  `prompt=login` / `max_age`, or the session predates the student's last
  password reset (the `revoked_session` check).
- **confirm_login** (ours): a signed-in student still has to press a button on
  a GorkaAPI page before any app gets their identity. It is skipped when they
  just typed their password or just approved the consent screen in this same
  request, so the flow stays one screen long.
- **consent**: the app asks for scopes the student has not granted it yet.
  First-party apps (`OAuthClient.isFirstParty`) skip it: `loadExistingGrant`
  in `provider.ts` creates the grant for them, never wider than the app's
  registered scopes.

Scopes and the claims each one releases are in `src/oidc/scopes.ts`;
`findAccount` in `provider.ts` builds the claims from the `Student` row.

## Two sessions, and why both exist

There are two independent "signed in" states in the browser:

| Cookie | Owner | What it is for | Lifetime |
| --- | --- | --- | --- |
| `gorka_sid` | us, `src/lib/session.ts` | Our own pages: `/account`, `/dev/apps`. A stateless signed token (`src/lib/tokens.ts`) carrying the student id and when they typed their password. | 12 hours, rolling |
| `_session` (and its `.sig`) | oidc-provider | Answers the login prompt when an app sends the student to `/authorize`. Stored in `oidc_payloads`. | 14 days |

How they meet:

- If you are signed in to GorkaAPI (`gorka_sid`) and an app sends you to
  `/authorize`, `GET /interaction/:uid` uses that cookie to answer the login
  prompt (`cookieAnswersLogin`), so you are not asked for the password again.
- Signing in on the interaction login page answers the oidc session only.
- `POST /logout` (account page) ends both. `/session/end` from an app ends the
  oidc session and, when the student confirms, clears `gorka_sid` too
  (`end_session.success` listener in `provider.ts`).
- A password reset sets `Student.sessionsRevokedAt`. Every check that asks
  "is this sign-in still good?" (`loadSession`, the `revoked_session` policy
  check, `findAccount`) compares the sign-in time against it with
  `signedInBeforeRevocation`.
- A student with two-step verification on gets neither until the code is right.
  In between, the browser holds only `gorka_step`, a signed ticket good for 10
  minutes that no other page accepts (`src/routes/second-step.ts`).
- An account that only Librus vouches for stops being signed in when its school
  year is over. The same three places, plus `authenticate`, ask
  `isLibrusRenewalDue` (`src/lib/school-proof.ts`).

## Where things are stored

`prisma/schema.prisma` is the source of truth. In short:

- `Student`: accounts. Passwords are argon2id hashes (`src/lib/password.ts`).
  `email` is null for an account made through Librus until its owner adds one.
  `librusKey` is an HMAC of the Librus login, never the login.
- `SecondStep`: one row for each student with two-step verification on, with
  the encrypted secret and hashed recovery codes
  (`src/services/second-step.ts`).
- `OAuthClient`: apps registered in the developer panel
  (`src/services/apps.ts`). The client secret is stored as `sha256:<hex>`;
  see `src/lib/client-secret.ts` for why not argon2.
- `OidcPayload`: everything oidc-provider persists (sessions, grants, codes,
  tokens, interactions) in one table, keyed by `(type, payloadId)`. The
  adapter is `src/oidc/adapter.ts`.
- `VerificationCode`, `PasswordReset`: the registration and reset flows
  (`src/services/registration.ts`, `src/services/auth.ts`). Only hashes are
  stored.
- `Ticket`, `TicketMessage`: tickets to the team, each one a thread
  (`src/services/tickets.ts`). A student's tickets go with their account.
- `TeacherRequest`: who asked for the teacher role and what an admin decided
  (`src/services/teachers.ts`).
- `RateLimitHit`: fixed-window counters (`src/lib/ratelimit.ts`).

Migrations in `prisma/migrations/` are applied with `prisma migrate deploy`
at container start (see the Dockerfile).

## Registration in one paragraph

`src/routes/register.ts` and `src/services/registration.ts`. The student types
their school address (or only the part before `@` when there is one allowed
domain, `src/lib/email.ts`), gets a six digit code by mail
(`src/lib/mailer.ts`, console transport in development), and exchanges the
code for a short-lived signed registration ticket. The ticket, not the code,
is what `/register/complete` accepts together with the username, display name,
class and password. If the student came from an app, a return path cookie
sends them back to the waiting `/interaction/<uid>` afterwards
(`src/lib/return-to.ts`).

"Zaloguj się przez Librusa" (`src/routes/librus.ts`, `src/services/librus.ts`)
is the other way to the last step: Librus confirms the student, and the ticket
carries the class instead of an address. Only `src/lib/librus.ts` talks to
Librus. `/account/email` (`src/routes/school-email.ts`) adds a school address to
such an account later. More in
[FEATURES.md](FEATURES.md#signing-in-through-librus).

The help wizard at `/pomoc` (`src/routes/help.ts`, with the logic that needs
no HTTP in `src/lib/wizard.ts`) is a row of GET pages in front of that same
flow: it suggests the address from a name, explains the dead ends, and ends on
a prefilled copy of the first step that posts to `/register/email` with
`pomoc=1`. When no app is waiting for the new account, registration then ends
on the wizard's `/pomoc/gotowe` instead of `/account`. More in
[FEATURES.md](FEATURES.md#the-sign-up-help-wizard).

## Pages, languages and the rest

- Views are EJS in `src/views/`, styled by `src/public/style.css`. The CSP has
  `script-src 'none'`: there is no client-side JavaScript on the site (the
  only exception is the static 3D card preview under `src/public/propozycje`).
- Every user-facing string goes through `t()` from `src/lib/i18n.ts` (Polish
  default, English with `?lang=en`). The JSON API stays English.
- `/docs` is generated from `src/lib/docs.ts` plus the files in
  `src/docs/samples/`. Legal pages come from `src/lib/legal.ts`. Both are
  bilingual and the tests check that the two languages stay in step.
- `/brand/*` serves the "Sign in with GorkaAPI" button kit and the AI agent
  skill files from `src/brand/` (`src/routes/brand.ts`).
- `/zgloszenia` is where tickets are written, `/panel` where teachers and admins
  answer them (`src/routes/tickets.ts`, `src/routes/panel.ts`). Who may do what
  is in `src/lib/roles.ts`, checked by the routes and again by the services.
- Errors: `src/middleware/errors.ts` turns `HttpError`, zod errors and
  oidc-provider errors into JSON or the error page.
