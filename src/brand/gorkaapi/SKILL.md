---
name: gorkaapi
description: Add "Sign in with GorkaAPI" / "Zaloguj przez GorkaAPI", the school's OAuth 2.0 / OpenID Connect login, to a web app. Builds the server side login, callback and logout routes, a users table keyed by `sub`, and the official sign-in button. Use when the user asks for GorkaAPI login, school login, "logowanie przez GorkaAPI", "zaloguj przez szkołę", or wants to know which student is using their app.
---

# Sign in with GorkaAPI

GorkaAPI is the school's OpenID Connect provider at `{{ISSUER}}`. A student
signs in there with their school account and your app learns who they are:
a stable id, their name, class and role. The app never sees a password and
never needs its own registration, password reset or email verification.

The human docs are at `{{ISSUER}}/docs`. This file is the same knowledge,
written for a coding agent. Follow it instead of writing OAuth from memory.

## What is in this skill

| File | What it is |
| --- | --- |
| `reference/*` | Complete, tested sign-in code for each stack (table below). |
| `reference/button.md` | Markup, variants and rules for the sign-in button. |
| `assets/gorka-button.css` | The button styles. One file, no JavaScript. |
| `assets/gorka-mark.png` | The G mark inside the button. |
| `assets/gorka-logo.png` | The full logo, for footers. |

Every file is also online: `{{ISSUER}}/brand/gorkaapi/reference/<name>` and
`{{ISSUER}}/brand/<asset>`. If you only have this text and not the folder,
fetch them from there.

## The flow

Authorization code with PKCE. The client secret never leaves the server.

1. `GET /login` on the app's server creates a random `state` and a random
   `code_verifier`, stores both server side (session, or a signed HttpOnly
   cookie for 10 minutes), and redirects the browser to the
   `authorization_endpoint` with `response_type=code`, `client_id`,
   `redirect_uri`, `scope`, `state`, `code_challenge` (base64url of the
   SHA-256 of the verifier) and `code_challenge_method=S256`.
2. The student signs in on GorkaAPI and presses "Zezwól" (Allow). GorkaAPI
   redirects to `redirect_uri?code=...&state=...&iss=...`.
3. `GET /callback` checks that `state` matches the stored one and deletes it,
   then POSTs from the server to the `token_endpoint` with
   `grant_type=authorization_code`, `code`, `redirect_uri` and
   `code_verifier`, authenticated with HTTP Basic: base64 of
   `encodeURIComponent(client_id) + ":" + encodeURIComponent(client_secret)`.
4. The server calls the `userinfo_endpoint` with
   `Authorization: Bearer <access_token>`, upserts the user by `sub`, starts a
   fresh session and redirects to the app.
5. `/logout` destroys the app's own session.

Read every endpoint from `{{ISSUER}}/.well-known/openid-configuration`. The
issuer is the only URL to hardcode, exactly `{{ISSUER}}` with no trailing slash.

## Step 0: before writing code

1. **Detect the stack** from the project files (`package.json`,
   `composer.json`, `requirements.txt`, `pyproject.toml`...). Ask only if it
   is truly unclear.
2. **Work out the redirect URIs**: the local one (real port and path of the
   callback route) and the production one if the app is deployed.
3. **Tell the user to register the app**, in one message, with the exact
   URIs filled in:
   > Open `{{ISSUER}}/dev/apps`, sign in, register an app with these
   > redirect URIs: `<local>` and `<production>`. Then paste `client_id` and
   > `client_secret` into `.env` yourself. The secret is shown only once.
4. **Never ask for the secret in the chat**, never print it, never put it in
   a file other than `.env` (or the host's secret settings in production).
   Code reads it from the environment.

## Step 1: copy the reference for the stack

| Stack | Reference files | Where they go in the project |
| --- | --- | --- |
| Node.js, Express | `express.mjs` | `server.mjs` |
| React (Vite) | `react-server.mjs`, `react-app.jsx`, `react-vite.js` | `server/index.mjs`, `src/App.jsx`, `vite.config.js` |
| Next.js App Router | `next-lib.ts`, `next-login.ts`, `next-callback.ts`, `next-logout.ts`, `next-page.tsx` | `lib/gorkaapi.ts`, `app/api/auth/login/route.ts`, `app/api/auth/callback/route.ts`, `app/api/auth/logout/route.ts`, `app/page.tsx` |
| PHP 8, no framework | `php.php` | `index.php` |
| Python, Flask | `python.py` | `app.py` |

Each reference is a complete, working app that was run through a real
sign-in. Adapt ports, paths, the redirect URI, the session store and the page
that shows the user. Keep every line that the rules below talk about.

**Other stacks** (SvelteKit, Nuxt, Astro, Django, Laravel, Go, Rails...):
port `express.mjs` step by step, or use a maintained OIDC client library that
supports PKCE `S256` (`openid-client`, `Authlib`, `league/oauth2-client`...),
point it at the issuer and read the profile from `/userinfo`.

**No backend yet** (static site, plain React or Vue SPA, mobile app, Discord
bot, game): it still needs a small server for the login. Use the React
pattern: the server does the sign-in, the front end only calls `/api/me`. On
serverless hosts (Vercel, Netlify, Cloudflare) use the Next.js pattern: its
signed cookie for `state` and the verifier needs no server memory, but its
in-memory session `Map` does not survive between invocations, so back
`createSession`, `readSession` and `destroySession` with a database table or
Redis there.

## Step 2: environment

```bash
# .env  (add .env to .gitignore FIRST, before creating the file)
GORKA_CLIENT_ID=           # from {{ISSUER}}/dev/apps, the user fills this in
GORKA_CLIENT_SECRET=       # shown once in the panel, the user fills this in
SESSION_SECRET=            # 32+ random characters
REDIRECT_URI=http://localhost:3000/api/auth/callback
```

- Commit a `.env.example` with the same names and empty values.
- `SESSION_SECRET` can be generated with
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
- Never prefix these with `NEXT_PUBLIC_`, `VITE_`, `PUBLIC_` or `EXPO_PUBLIC_`:
  that ships them to the browser.

## Step 3: scopes, claims and the users table

Ask for the minimum. Each scope is a line on the consent screen.
A good default is `openid profile class`. Add `email` only if the app sends
email.

| Scope | Claims in `/userinfo` |
| --- | --- |
| `openid` (required) | `sub` |
| `profile` | `username`, `displayName` |
| `email` | `email`, `email_verified`; both missing when the student made the account through Librus and has not added an address |
| `class` | `class` (e.g. `"2c"`, can be `null`, changes every September), `class_verified` (boolean, `true` when Librus confirmed the class this school year), `role` (`STUDENT`, `TEACHER`, `ADMIN`), `graduated` (boolean) |
| `offline_access` | none; allows a refresh token that outlives the student's session |

- **`sub` is the key.** A UUID that never changes. Store it in a unique column
  (`gorka_sub`) and upsert on every sign-in. Never key users by email or
  username: those can change and the student would lose their data.
- **The profile comes from `/userinfo`**, not from the `id_token`. The
  `id_token` only holds `sub`, `iss`, `aud`, `iat` and `exp`.
- Ready schemas with the upsert: `store-postgres.sql` (also SQLite),
  `store-mysql.sql`, `store-prisma`.
- There is no API to list students or classes and no API to write data to
  GorkaAPI. Everything the app needs beyond the claims lives in its own
  database. Do not invent endpoints.

## Step 4: the button

Copy `assets/gorka-button.css` and `assets/gorka-mark.png` into the static
folder, load the CSS once globally, and link the button to the login route:

```html
<a class="gorka-btn" href="/login">
  <img class="gorka-btn__mark" src="/gorka-mark.png" alt="" width="220" height="245" />
  <span>Zaloguj przez GorkaAPI</span>
</a>
```

In React use `className` and close the `img`. In Next.js use a plain `<a>`,
not `<Link>`: the login route answers with a redirect to another site.
Variants (`gorka-btn--light`, `--lime`, `--sm`, `--block`, `--icon`, `--pop`)
and the brand rules are in `reference/button.md`.

If the user wants the sign-in in a small window instead of leaving the page
("like Google", "popup", "okienko"), copy `popup.js` to the static folder as
`gorka-popup.js`, load it once and add `data-gorka-popup` to the button. On
the server, `/login` saves `popup` next to `state`, and `/callback` answers
the popup with the page in `popup-callback.html` instead of a redirect;
`popup-express.mjs` is the whole Express example with both changes. Only
`{ ok }` or an error code goes through `postMessage`, to the app's own
origin; never tokens.

## Rules

- **The secret stays on the server.** `client_secret` lives only in a server
  environment variable. Never in front-end code, a mobile app, the repo,
  logs or the chat.
- **The browser never calls `/token` or `/userinfo`.** Both happen on the
  server. A CORS error on `/token` means the exchange is in the wrong place.
- **Fresh `state` and `code_verifier` for every login.** Compare `state` on
  the callback and delete both after use. PKCE is required and only `S256`
  is accepted; `plain` is rejected.
- **The same `redirect_uri` byte for byte** in the panel, on `/authorize` and
  on `/token`. A trailing slash, `http` vs `https`, the port, and `localhost`
  vs `127.0.0.1` all make it a different URI.
- **Session cookie:** `HttpOnly`, `SameSite=Lax` (not `Strict`: the callback
  arrives from another site and `Strict` drops the cookie, giving "bad
  state"), `Secure` in production. Regenerate the session after sign-in.
- **Tokens stay on the server**, never in `localStorage`. Most apps do not
  need to keep tokens at all: store the profile in the session and drop them.
- **Escape `displayName`** when rendering it. A student typed it.
- **The consent screen can appear on any sign-in.** Write the callback so
  `?error=access_denied` (the student pressed "Anuluj") shows a friendly
  message instead of crashing.

## Refresh tokens (only if needed)

Only needed when the app calls `/userinfo` while the student is away. Request
`offline_access` together with `prompt=consent`. Refresh tokens last 30 days
and rotate on every use: save the new one before the next refresh. Sending an
already used refresh token is treated as theft and revokes the whole grant,
so refresh in one place only. Code: `refresh.mjs`, `refresh.php`,
`refresh.py`.

## Numbers

`code` 5 minutes, one use. `access_token` 1 hour. `refresh_token` 30 days.
Student session on GorkaAPI 14 days. Up to 10 redirect URIs per app.

## Common errors

| Error | Fix |
| --- | --- |
| `invalid_request` mentioning PKCE or `code_challenge_method` | Send `code_challenge` and `code_challenge_method=S256` (the hash, not the verifier). |
| `invalid_redirect_uri`, a 400 page with no redirect | The URI differs from the panel. Compare character by character. |
| `invalid_grant` on `/token` | Code reused or older than 5 minutes, wrong verifier, or a different `redirect_uri` than on `/authorize`. |
| `invalid_client` (401) | Wrong id or secret, or the secret was rotated. Use Basic auth. |
| `401 invalid_token` from `/userinfo` | Expired token, or the `id_token` was sent instead of the `access_token`. |
| "Bad state" after the redirect | Cookie lost: `SameSite=Strict`, mixed `localhost` and `127.0.0.1`, or an in-memory session wiped by a restart. |
| `429 too_many_requests` | Wait for `Retry-After`. |

## Check before you finish

- [ ] `.env` is in `.gitignore` and no file outside `.env` contains the secret.
- [ ] No `client_secret`, `/token` call or `GORKA_CLIENT_SECRET` in front-end code.
- [ ] The button reaches `{{ISSUER}}/authorize`, comes back to the callback,
      and the app shows the student's name.
- [ ] "Anuluj" on the consent screen lands on a friendly message.
- [ ] Opening the callback URL again (used code) shows an error page, not a crash.
- [ ] Logout clears the session.
- [ ] Users are saved by `sub`.
- [ ] You told the user the exact redirect URIs to register, local and production.
