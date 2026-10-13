---
name: gorkaapi-button
description: Add a "Sign in with GorkaAPI" / "Zaloguj przez GorkaAPI" button in the official GorkaAPI style (ink button, magenta offset shadow, animated G mark) to a web app, and wire it to a working GorkaAPI OAuth 2.0 / OpenID Connect login. Use when the user asks for a GorkaAPI login button, GorkaAPI sign-in, "Zaloguj przez GorkaAPI", or school login with GorkaAPI.
---

# GorkaAPI sign-in button

GorkaAPI is the school's OpenID Connect provider at `{{ISSUER}}`. This skill
puts its sign-in button on a page, in the house style, and makes sure the
button leads to a real, safe login.

Full developer docs: `{{ISSUER}}/docs`. Code for every backend
(Node, React, Next.js, PHP, Python): `{{ISSUER}}/docs#examples`.

## What is in this skill

| File | What it is |
| --- | --- |
| `assets/gorka-button.css` | The button. One file, no JavaScript, every class prefixed `gorka-btn`. |
| `assets/gorka-mark.png` | The G mark that sits inside the button. |
| `assets/gorka-logo.png` | The full GorkaAPI logo, for footers or "powered by" lines. |

The same files are always online at `{{ISSUER}}/brand/gorka-button.css`,
`{{ISSUER}}/brand/gorka-mark.png` and `{{ISSUER}}/brand/gorka-logo.png`.

## Steps

1. **Find out how the app signs people in.** Look for an existing login
   route (`/login`, `/api/auth/login`, `/auth/gorka`...). If there is none,
   build the backend first from `{{ISSUER}}/docs#examples` for the stack the
   project uses. Do not invent the OAuth flow from memory.
2. **Copy the assets** into the project's static folder (`public/`,
   `static/`, `assets/`...). Keep the file names. Prefer local copies over
   linking to `{{ISSUER}}/brand/...`, so the page does not depend on us.
3. **Load the CSS** once, globally: a `<link rel="stylesheet">`, an import in
   the root layout, or the contents pasted into the global stylesheet.
4. **Add the button** with the markup below, `href` pointing at the login route.
5. **Check it** against the list at the bottom.

## Markup

Plain HTML, PHP templates, Jinja, EJS, Blade:

```html
<a class="gorka-btn" href="/login">
  <img class="gorka-btn__mark" src="/gorka-mark.png" alt="" width="220" height="245" />
  <span>Zaloguj przez GorkaAPI</span>
</a>
```

React and Next.js (use `className`, close the `img`):

```jsx
export function GorkaButton({ href = '/api/auth/login', children = 'Zaloguj przez GorkaAPI' }) {
  return (
    <a className="gorka-btn" href={href}>
      <img className="gorka-btn__mark" src="/gorka-mark.png" alt="" width={220} height={245} />
      <span>{children}</span>
    </a>
  );
}
```

In Next.js use a plain `<a>`, not `<Link>`: the login route answers with a
redirect to another site, and client side navigation would try to fetch it.

## Variants

Add these next to `gorka-btn`. They combine.

| Class | Use it for |
| --- | --- |
| *(none)* | Default. Ink button, magenta shadow. Use this on light pages. |
| `gorka-btn--light` | White button, purple shadow. On dark or colourful backgrounds. |
| `gorka-btn--lime` | Lime button, purple shadow. A louder call to action. |
| `gorka-btn--sm` | Smaller, 44px tall. Navbars and headers. |
| `gorka-btn--block` | Full width. Login cards and mobile layouts. |
| `gorka-btn--icon` | Only the G. Must have `aria-label="Zaloguj przez GorkaAPI"`. |
| `gorka-btn--pop` | Pops in on page load. Use on at most one button per page. |
| `aria-busy="true"` | The G spins. Set it on click if the redirect can take a moment. |

Retheme by overriding the custom properties on `.gorka-btn`
(`--gorka-bg`, `--gorka-fg`, `--gorka-shadow`), but keep the GorkaAPI
colours unless the user explicitly asks otherwise.

## Rules

- **The button only navigates.** It links to the app's own server route,
  which redirects to `{{ISSUER}}/authorize` with `state` and a PKCE
  `code_challenge` (`S256`). Never exchange the code, call `/token` or put
  `client_secret` in browser code, a mobile app or the repo.
- **Label:** "Zaloguj przez GorkaAPI" on Polish pages, "Sign in with GorkaAPI"
  on English ones. Do not shorten it to "Login" or rename the service.
- **The mark is decorative.** Keep `alt=""` on it inside the button; the text
  already says what the button does. On `gorka-btn--icon` the label goes in
  `aria-label`.
- **Do not edit the PNGs**: no recolouring, stretching, cropping or
  shadows. Scale them with `width` only.
- **Leave the animations alone.** They already turn off for users with
  `prefers-reduced-motion: reduce`.
- **Leave room for the shadow.** The button carries its own margin for the
  offset shadow; do not set `margin: 0` or `overflow: hidden` on its
  direct parent.
- **One per screen.** If the page has other sign-in options, the GorkaAPI
  button goes first and the others use the app's normal button style.

## Check before you finish

- [ ] The CSS loads on every page that shows the button (no unstyled link).
- [ ] The G image loads (no broken image icon, check the path).
- [ ] Clicking it reaches `{{ISSUER}}/authorize` and, after consent, comes
      back to the registered `redirect_uri`.
- [ ] Tab reaches the button and it shows a cyan focus ring.
- [ ] No `client_secret` anywhere in front end code or committed files.
- [ ] The label is the full "Zaloguj przez GorkaAPI" / "Sign in with GorkaAPI".
