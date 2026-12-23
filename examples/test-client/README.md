# GorkaAPI test client

The whole client is `server.mjs`. It is the reference every other app copies.

## Run it

1. Register an app in the developer panel and keep the secret:

   ```bash
   curl -X POST http://localhost:3000/dev/apps \
     -H 'Content-Type: application/json' -H 'Accept: application/json' \
     -b cookies.txt \
     -d '{"name":"Test client","redirectUris":["http://localhost:3001/callback"]}'
   ```

2. Start the client next to a provider running on port 3000:

   ```bash
   CLIENT_ID=app_... CLIENT_SECRET=... node examples/test-client/server.mjs
   ```

   Or copy `.env.example` here to `.env`, fill it in, and run
   `node --env-file=examples/test-client/.env examples/test-client/server.mjs`.
   If the provider is not on port 3000, set `GORKAAPI_ISSUER` to match.

3. Open <http://localhost:3001> and press "Sign in with GorkaAPI".
   The second link runs the same sign-in in a popup window and reloads the
   page once the popup reports back (`/docs#popup` explains how).

It reads its dependency from the repository root, so no separate install is
needed while it lives here. Copied out on its own, `npm install express` is the
only thing it wants.

## Environment

| Variable          | Default                          | Meaning                                   |
| ----------------- | -------------------------------- | ----------------------------------------- |
| `GORKAAPI_ISSUER` | `http://localhost:3000`          | Provider base URL. Everything else is discovered from it. |
| `CLIENT_ID`       | required                         | From `POST /dev/apps`.                    |
| `CLIENT_SECRET`   | required                         | Shown once, at registration.              |
| `PORT`            | `3001`                           | Port this client listens on.              |
| `REDIRECT_URI`    | `http://localhost:3001/callback` | Must be registered on the app, byte for byte. |
| `SCOPE`           | `openid profile email class`     | What to ask the student to approve.       |
