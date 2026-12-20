// The smallest complete "Sign in with GorkaAPI" client. Copy this file.
//
//   GORKAAPI_ISSUER=http://localhost:3000 \
//   CLIENT_ID=app_... CLIENT_SECRET=... \
//   node examples/test-client/server.mjs
//
// Authorization code flow with PKCE. Four moving parts: send the student to
// /authorize, receive the code on /callback, swap it for tokens at /token,
// then read the profile from /userinfo.
//
// Everything here runs on the server. CLIENT_SECRET must never reach a
// browser, a mobile app or a public repository: anyone holding it can act as
// your app. Settings can also come from a file, see .env.example next to this.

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

// In-memory stores keep the example to one file. They are lost on restart and
// not shared between processes; a real app keeps both in its session store
// or database.
//   pending:  state -> PKCE verifier (and whether the login runs in a popup),
//             for logins that have not come back yet.
//   sessions: our own cookie value -> the profile we got from /userinfo.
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

// The signed-out page offers both ways in. The plain link leaves this page
// for GorkaAPI and comes back. The popup link opens the same /login in a small
// window, the way "Sign in with Google" does, and this page waits for the
// callback in that window to report back. Without JavaScript, or with popups
// blocked, the popup link simply works like the plain one.
const POPUP_SCRIPT = `<script>
  const link = document.querySelector('[data-gorka-popup]');
  link.addEventListener('click', (event) => {
    const width = 480, height = 720;
    const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
    const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
    const url = new URL(link.href);
    url.searchParams.set('popup', '1');
    const popup = window.open(url, 'gorkaapi', \`popup,width=\${width},height=\${height},left=\${left},top=\${top}\`);
    if (!popup) return; // blocked: follow the link the normal way
    event.preventDefault();
    popup.focus();
  });
  window.addEventListener('message', (event) => {
    // Only our own callback page may report, and it posts to our origin only.
    if (event.origin !== window.location.origin || event.data?.type !== 'gorkaapi:login') return;
    if (event.data.ok) window.location.reload();
    else document.querySelector('#status').textContent = 'Sign in failed: ' + event.data.error;
  });
</script>`;

// What /callback answers inside the popup instead of a redirect: tell the
// page that opened it how the login went, then close. The session cookie was
// already set on this response, so the opener only has to reload. If the
// opener is gone (the student closed the app's tab, or a phone opened the
// "popup" as a tab of its own), carry on in this window instead.
const popupDone = (result) => {
  // JSON inside <script>: escape "<" so a value can never close the tag.
  const json = JSON.stringify({ type: 'gorkaapi:login', ...result }).replace(/</g, '\\u003c');
  return (
    `<!doctype html><meta charset="utf-8"><title>GorkaAPI test client</title>` +
    `<p>${result.ok ? 'Zalogowano.' : 'Nie udało się zalogować.'} To okno zamknie się samo.</p>` +
    `<script>
      const result = ${json};
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(result, window.location.origin);
        window.close();
      } else {
        window.location.replace('/');
      }
    </script>`
  );
};

const app = express();

app.get('/', (req, res) => {
  const profile = sessions.get(cookie(req, 'demo_sid'));
  if (!profile) {
    res.send(
      page(
        '<h1>GorkaAPI test client</h1>' +
          '<p><a href="/login">Sign in with GorkaAPI</a></p>' +
          '<p><a href="/login" data-gorka-popup>Sign in with GorkaAPI in a popup</a></p>' +
          `<p id="status" role="status"></p>${POPUP_SCRIPT}`,
      ),
    );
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

// Step 1: send the browser to the provider.
app.get('/login', (req, res) => {
  // PKCE: a fresh random verifier per login, kept here. Only its SHA-256 hash
  // (the challenge) travels in the URL. At /token we must show the verifier
  // itself, so a code stolen on the way back is useless to anyone else.
  // GorkaAPI accepts only S256 and requires PKCE from every client.
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  // state: an unguessable value we check on the way back. It ties the callback
  // to a login this server started, which stops another site from feeding
  // the student a code of its choosing (login CSRF). Here it doubles as the
  // key under which the verifier waits.
  const state = randomBytes(16).toString('base64url');

  pending.set(state, { verifier, popup: req.query.popup === '1' });
  setTimeout(() => pending.delete(state), 10 * 60 * 1000).unref();

  // redirect_uri must match one registered on the app character for
  // character, or the provider shows an error instead of redirecting.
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

// Step 2: the provider sends the browser back here with ?code=...&state=...,
// or with ?error=access_denied when the student pressed cancel.
app.get('/callback', async (req, res) => {
  const { code, state, error, error_description: description } = req.query;

  // An unknown state means this server did not start the login (or it is
  // older than ten minutes). Refuse it; never fall back to "accept anyway".
  // Deleting it right away makes each state single use.
  const login = pending.get(state);
  pending.delete(state);

  if (error) {
    if (login?.popup) return res.send(popupDone({ ok: false, error: String(error) }));
    res.status(400).send(page(`<h1>Sign in failed</h1><p>${error}: ${description ?? ''}</p>`));
    return;
  }
  if (!login) {
    res.status(400).send(page('<h1>Sign in failed</h1><p>Unknown or expired state.</p>'));
    return;
  }
  const { verifier } = login;

  // Step 3: swap the code for tokens, server to server. The code is worthless
  // without both the client secret and the verifier.
  //
  // The client authenticates with client_secret_basic: an Authorization:
  // Basic header holding client_id:client_secret, each URL-encoded first as
  // the OAuth spec requires. Every app is registered with this method
  // (src/oidc/adapter.ts), so sending the secret as form fields instead
  // (client_secret_post) is refused.
  // redirect_uri is sent again and must equal the one used in step 1.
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

  // tokens holds access_token (1 hour), id_token (a signed JWT about the
  // student; verify it with the provider's /jwks before trusting it on its
  // own) and refresh_token (for a new access_token later, without sending the
  // student through the login again). This example only needs the profile, so
  // it reads /userinfo once and keeps nothing else.
  //
  // What a real app stores: the student's `sub` as the stable key for its own
  // user row (usernames and emails can change), and the refresh token only if
  // it needs to call GorkaAPI again while the student is away, kept server
  // side like a password.

  // Step 4: who signed in. The claims depend on the scopes the student approved.
  const userinfo = await fetch(discovery.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  }).then((r) => r.json());

  // From here on it is this app's own session, independent of GorkaAPI's.
  const sid = randomUUID();
  sessions.set(sid, userinfo);
  console.log('userinfo:', JSON.stringify(userinfo));

  res.setHeader('set-cookie', `demo_sid=${sid}; HttpOnly; Path=/; SameSite=Lax`);
  if (login.popup) return res.send(popupDone({ ok: true }));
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
