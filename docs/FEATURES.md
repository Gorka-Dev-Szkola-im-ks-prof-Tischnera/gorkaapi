# How the features work

The detail behind the short list in the [README](../README.md). Read
[ARCHITECTURE.md](ARCHITECTURE.md) first if you want the map of a whole
sign-in; this file explains individual features and the reasons behind them.

## First-party apps

A client row carries `isFirstParty`, set by hand and never by the developer
panel: `POST /dev/apps` always registers a third-party app, and only an admin
can delete a first-party one.

The flag does exactly one thing. It reaches node-oidc-provider as the extra
client metadata property `is_first_party`, and `loadExistingGrant` uses it to
build the grant itself instead of sending the student to the consent screen.
Nothing else changes: the student still signs in on the login page, the same
scopes are granted, and `/userinfo` answers with the same claims it would have
after a click on "Zezwól".

Skipping consent is only honest when the app and the account are the same
product. Asking a student to approve GorkaAPI reading their own GorkaAPI
account is a button with nothing behind it. Anything somebody else wrote keeps
the screen.

What it never skips is the confirmation. A student who already has a session
here would otherwise go from a click on someone else's page to an app holding
their identity without seeing a single GorkaAPI screen, so `confirm_login` in
`src/oidc/policy.ts` puts one in front of it: this app, this account, continue
or cancel. It stands down only when the student has just made the same decision
on another of our pages, by typing their password on the login screen or by
pressing "Zezwól" on the consent screen, so a sign-in is one screen long and
never two in a row.

Seed one, with as many redirect URIs as it needs:

```bash
npx tsx scripts/seed-test-client.ts gorkaguesser 'GorkaGuesser' \
  https://gorkaguesser.pl/api/auth/gorkaapi/callback \
  http://localhost:3000/api/auth/gorkaapi/callback
```

Every URI goes through the same validation `POST /dev/apps` applies, so one
`/authorize` could never match is refused here rather than at sign-in time. The
secret is printed once and only its hash is stored. Re-running the
command is safe: it replaces the secret, the name and the whole redirect URI
list, and leaves the client marked first party either way.

The redirect URIs have a second job. Signing in is a form POST, and the browser
holds the whole redirect chain that follows it against the `form-action` of the
page the form was on, so the login and consent pages name the requesting
client's redirect origins in their own Content-Security-Policy. Without that
Chrome drops the last hop silently: the login succeeds, and the window just sits
there. `src/lib/csp.ts` is the one place that widens the directive, and it only
ever adds origins that are already registered for the client being signed in to.

## Signing up in the middle of an authorization request

Plenty of students meet GorkaAPI for the first time on an app's sign-in prompt,
so "Załóż konto" there has to be part of the request rather than a way out of
it. The link carries `?returnTo=/interaction/<uid>`, `/register` parks that
path in the `gorka_reg_return` cookie for as long as an interaction lives, and
the last step of registration redirects to it instead of to `/account`. From
there `/interaction/<uid>` finds the session registration just started and
carries the request on, so nobody is asked for the password they chose ten
seconds ago. What they do still see is `confirm_login`, which is the point:
registration never names the app, so that screen is the first time the student
is told who is about to be handed the account they have just made. The link
back to `/login` from the first step carries the same path, for a student who
turns out to have an account already.

Only paths on this site are ever followed, so `?returnTo=` cannot bounce anyone
off to another origin. Nothing about this is specific to registration: any page
that takes a `?returnTo=` uses the same rule, in `src/lib/return-to.ts`.

## One domain, half a field

The school runs a single mail domain and every address is
`nazwisko.imie@lo2rabka.nowotarski.edu.pl`, so when `ALLOWED_EMAIL_DOMAINS`
holds exactly one domain the sign-up and password reset pages ask for the part
before `@` and print the rest beside the box. `nazwisko.imie` is all a student
types. The server appends the domain, which is what keeps the page working
with no client side script: the CSP allows none, and typing is not something
that should need JavaScript.

The same completion applies to the JSON API, so
`{"email":"nowak.jan"}` and `{"email":"nowak.jan@lo2rabka.nowotarski.edu.pl"}`
are the same request.

Completion never widens what is accepted:

- anything that already contains an `@` is left exactly as it was sent, so a
  full address on another domain is still rejected by the allowlist rather
  than rewritten into a school one,
- the completed address goes through the same `parseEmail`, exact-match
  allowlist and normalisation as a typed one,
- with two or more domains nothing is completed at all, and the forms ask for
  the whole address, because `nowak.jan` would be a different person on each.

## Developer docs

`/docs` is the integration guide for students building apps, in Polish and
English: the flow, registering an app, scopes and claims, what to store and
how, refresh tokens and sign-out, id token verification, endpoints, limits,
common errors and a pre-launch checklist.

The prose lives in `src/lib/docs.ts`, in both languages, and
`tests/docs.test.ts` fails if the two drift apart. The code does not: every
sample is a file in `src/docs/samples`, shared by both languages, with
`{{ISSUER}}` replaced by `ISSUER_URL` at render time. The runnable ones
(Express, React with a small Express backend behind a Vite proxy, Next.js App
Router, plain PHP, Flask, and the refresh and revoke helpers) were each driven
through a real sign-in against a local provider. Change a sample, run it again.

The page is laid out like a docs site: a sticky sidebar of sections (a
collapsible menu on a phone), the reading column, and a quick links column on
wide screens. Code is coloured on the server by `src/lib/highlight.ts`, a small
tokenizer for the languages the samples use, and `tests/highlight.test.ts`
checks that every sample comes back character for character once the colour
is stripped. The few tabs left are radio buttons and CSS, so the page carries
no script and `script-src 'none'` stays.

## Legal pages and accessibility

Four documents are served from `src/lib/legal.ts`, in Polish and English, all
through one view:

| Path             | What it is                                       |
| ---------------- | ------------------------------------------------ |
| `/terms`         | Terms of service                                  |
| `/privacy`       | Privacy policy                                    |
| `/cookies`       | Cookie policy: every cookie by name and lifetime  |
| `/accessibility` | Accessibility statement plus the settings form    |

Adding or editing a section is an edit to `src/lib/legal.ts` in both languages
and nothing else. `tests/legal.test.ts` fails if the two languages drift apart.

The accessibility settings (less motion, higher contrast, flat layout, page
scale) post to `/accessibility`, land in the `gorka_a11y` cookie, and come back
as classes on `<body>` that `src/public/style.css` acts on. No JavaScript is
involved anywhere, which is deliberate: `script-src 'none'` stays.

## Sending real email

Two different domains are involved, and confusing them is the easy mistake:

| | Domain | Who controls it | What it is for |
| --- | --- | --- | --- |
| **From** | `gorkaapi.pl` | you | `MAIL_FROM`, verified in Resend |
| **To** | `lo2rabka.nowotarski.edu.pl` | the school | `ALLOWED_EMAIL_DOMAINS`, who may register |

You do **not** need any access to the school's DNS or its Microsoft 365 tenant.
You are sending mail *to* addresses there, which needs no permission, exactly
like any other message. What you need is a domain of your own to send *from*.

Setup, once:

1. Register a domain you control. `gorkaapi.pl` is the one this service uses;
   any domain works for your own deployment.
2. Create a Resend account and add that domain under **Domains**.
3. Add the SPF, DKIM and DMARC records Resend gives you to **your** domain's
   DNS. This is the step that proves you own it.
4. Set the environment:

   ```
   MAIL_TRANSPORT=resend
   RESEND_API_KEY=re_...
   MAIL_FROM=GorkaAPI <noreply@gorkaapi.pl>
   ```

Until step 3 is done, Resend will only let you send to your own address, and
`MAIL_TRANSPORT=console` remains the way to develop.

### Will it reach the students?

They read mail in Microsoft 365, which is strict with domains it has not seen
before. Nothing here is unusual for transactional mail, but expect to check:

- SPF, DKIM and DMARC all passing. Resend's dashboard shows this.
- The first few messages may land in **Junk**. The "enter your code" page
  already tells students to look there.
- Volume is tiny, one message per registration, which is the easiest case for
  a new sending domain.

If mail is blocked outright rather than junked, a teacher with tenant access
can allowlist the domain, but try proper DNS authentication first.

