// The smallest complete "Sign in with GorkaAPI" client. Copy this file.
//
//   GORKAAPI_ISSUER=http://localhost:3000 \
//   CLIENT_ID=app_... CLIENT_SECRET=... \
//   node examples/test-client/server.mjs
//
// Authorization code flow with PKCE. Four moving parts: send the student to
// /authorize, receive the code on /callback, swap it for tokens at /token,
// then read the profile from /userinfo.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';

const ISSUER = (process.env.GORKAAPI_ISSUER ?? 'http://localhost:3000').replace(/\/+$/, '');
const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.CLIENT_SECRET;
const PORT = Number(process.env.PORT ?? 3001);
const REDIRECT_URI = process.env.REDIRECT_URI ?? `http://localhost:${PORT}/callback`;
const SCOPE = process.env.SCOPE ?? 'openid profile email class';

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('Set CLIENT_ID and CLIENT_SECRET. Get them from POST /dev/apps on the provider.');
  process.exit(1);
}

// Discovery tells us every endpoint, so nothing but the issuer is hardcoded.
const discovery = await fetch(`${ISSUER}/.well-known/openid-configuration`).then((r) => r.json());

// One pending login per browser. A real app would use a session store.
const pending = new Map();
const sessions = new Map();

const cookie = (req, name) =>
  Object.fromEntries(
    (req.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim().split('='))
      .filter(([key]) => key),
  )[name];

const page = (body) =>
  `<!doctype html><meta charset="utf-8"><title>GorkaAPI test client</title>` +
  `<body style="font-family:system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem">${body}</body>`;

const app = express();

app.get('/', (req, res) => {
  const profile = sessions.get(cookie(req, 'demo_sid'));
  if (!profile) {
    res.send(page('<h1>GorkaAPI test client</h1><p><a href="/login">Sign in with GorkaAPI</a></p>'));
    return;
  }
  res.send(
    page(
      `<h1>Signed in</h1><p>This is the /userinfo response:</p>` +
        `<pre>${JSON.stringify(profile, null, 2)}</pre>` +
        `<p><a href="/logout">Sign out</a></p>`,
    ),
  );
});

app.get('/login', (req, res) => {
  // PKCE: keep the verifier, send only its SHA-256 hash.
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');

  pending.set(state, verifier);
  setTimeout(() => pending.delete(state), 10 * 60 * 1000).unref();

  const url = new URL(discovery.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  res.redirect(url.toString());
});

app.get('/callback', async (req, res) => {
  const { code, state, error, error_description: description } = req.query;
  if (error) {
    res.status(400).send(page(`<h1>Sign in failed</h1><p>${error}: ${description ?? ''}</p>`));
    return;
  }

  const verifier = pending.get(state);
  if (!verifier) {
    res.status(400).send(page('<h1>Sign in failed</h1><p>Unknown or expired state.</p>'));
    return;
  }
  pending.delete(state);

  // The code is worthless without both the client secret and the verifier.
  const tokenResponse = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: `Basic ${Buffer.from(`${encodeURIComponent(CLIENT_ID)}:${encodeURIComponent(CLIENT_SECRET)}`).toString('base64')}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }).toString(),
  });

  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok) {
    res.status(400).send(page(`<h1>Token exchange failed</h1><pre>${JSON.stringify(tokens, null, 2)}</pre>`));
    return;
  }

  const userinfo = await fetch(discovery.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  }).then((r) => r.json());

  const sid = randomUUID();
  sessions.set(sid, userinfo);
  console.log('userinfo:', JSON.stringify(userinfo));

  res.setHeader('set-cookie', `demo_sid=${sid}; HttpOnly; Path=/; SameSite=Lax`);
  res.redirect('/');
});

app.get('/logout', (req, res) => {
  sessions.delete(cookie(req, 'demo_sid'));
  res.setHeader('set-cookie', 'demo_sid=; HttpOnly; Path=/; Max-Age=0');
  res.redirect('/');
});

app.listen(PORT, () => {
  console.log(`test client on http://localhost:${PORT}, provider at ${ISSUER}`);
});
