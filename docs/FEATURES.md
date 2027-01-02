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

## Leaving a form for the app

Signing in, "Zezwól" and "Nie teraz" are form POSTs, and Chrome holds the whole
redirect chain after a form against the `form-action` of the page it was on.
The chain does not stop at the redirect URI: an app's callback usually redirects
again, to another origin or to a deep link such as `listingapp://auth`. Chrome
dropped that hop silently, so the app had its code but the student still saw our
page, pressed the button again and was told the request had expired.

So those POSTs do not redirect. They answer with `src/views/continue.ejs`, whose
meta refresh opens the next URL. That is a new navigation with no form behind
it, it needs no script, and `form-action` stays at `'self'` on the password
page. See `finishFromForm` in `src/routes/interaction.ts`.

The page has nothing to press on it. The address it opens works once, and a
second click that landed while the browser was already on its way there (the
old button sat under the one just pressed) cancelled that trip, opened the
spent address again and turned a good sign-in into an error. A plain link for a
browser that ignores the refresh appears after ten seconds.

"To nie Ty? Zmień konto" on the consent screen is the same way out as "Inne
konto" on the confirmation screen (`POST /interaction/:uid/switch`): this
browser forgets both sessions and the request starts over at the password page.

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

## Signing in through Librus

"Zaloguj się przez Librusa" on `/login`, `/register` and `/forgot-password`
opens `/librus`. The student types their Librus login and password there, the
server signs in to Librus Synergia with them, and Librus answers with their
name, class and school. It is the strongest proof of class there is here: a
class typed into the sign-up form is only what the student says.

**What is kept.** The class, the day it was confirmed, the day it runs out, and
`librusKey`: an HMAC-SHA256 of the login under `LIBRUS_KEY_SECRET`. The login
and the password are local variables of one call in `src/lib/librus.ts`. They
are not in the database, the logs, the error messages or the names of the
rate-limit buckets, and `tests/librus.test.ts` reads every table to check. The
code asks Librus for three records (`Me`, `Classes`, `Schools`) and signs out.

**Once a school year.** A confirmation counts until 1 September. After that:

- An account made through Librus has to go through it again before it can sign
  in, on our pages and in every app, refresh tokens included. The account, its
  username and its `sub` stay the same.
- An account with a verified school address keeps working. Its `class_verified`
  claim turns `false` until the student presses "Potwierdź klasę przez Librusa"
  on `/account`.
- If Librus still shows last year's class in September, the confirmation counts
  for two weeks and is then asked for again.

**Who gets in.** A student account of the school in `LIBRUS_SCHOOL_NAME`, with
a class. Parent accounts show the child's data, so they are recognised (by
account group and by name) and refused. An existing account can be tied to a
Librus account only if the surname is in its school address and neither is tied
to another one, because on a shared computer the account on screen may be the
previous student's.

**Both at once.** `/account` lists what vouches for a student: the school
address, Librus, and the code from an app described below.

- *Librus for an account made by mail.* "Połącz z Librusem" on `/account`. A
  student who starts with "Zaloguj się przez Librusa" instead finds "Mam już
  konto GorkaAPI" on the last step of sign-up. They sign in, and one button
  connects the two, without typing the Librus password again.
- *A school address for an account made through Librus.* "Dodaj e-mail" on
  `/account`. It takes the code mailed to that address and the GorkaAPI
  password. Without the password, whoever sits down next at a computer left
  signed in could add their own mailbox and reset the password through it.

After that either one is a way back into the account, and it no longer expires
in September. An address is added once and cannot be swapped. Two accounts that
both exist already cannot be joined, because each has a `sub` that apps know.

**What apps see.** `class_verified` in the `class` scope. An account made
through Librus has no `email` and no `email_verified` until the student adds an
address, so an app that insists on them turns those students away.

**Elsewhere here.** Without an address, answers to tickets are read on
`/zgloszenia` only. An account tied to Librus cannot ask for the teacher role,
because only student accounts get in.

### Before turning it on

- There is no official Librus API for this. The steps are the ones
  [librus-api](https://github.com/Mati365/librus-api) uses, and they break when
  Librus changes its pages. The school address keeps working either way.
- The Librus terms may not allow it, and students under 18 type a school
  password into a page that is not Librus. Ask the school first.
- The name, the blue and the logo on the button (`img/librus.svg`) belong to
  Librus. They are there to say which login is asked for, and the page under it
  says GorkaAPI is not theirs. If they object, take the logo off.
- Librus can ask for a captcha when many sign-ins come from one server. The
  student is then told to sign in once on Librus's own page.

## Two-step verification

Optional, at `/account/weryfikacja`. The student scans a QR code with an
authenticator app, and from then on types six digits after the first step.

**Where it is asked for.** After the password, after Librus, after a password
reset, and on an app's sign-in (`/interaction/<uid>/code`). A way in that
skipped it would be the one an attacker takes, so routes start a session through
`finishSignIn()` in `src/routes/second-step.ts` and never with `startSession()`
directly. Somebody already signed in to GorkaAPI is not asked again when they
open an app.

**What is kept.** One row in `second_steps`: the secret, encrypted with
AES-256-GCM under a key made from `SESSION_SECRET`, the last code used, so none
works twice, and hashes of the recovery codes not used yet. Turning it off
deletes the row.

**Recovery codes.** Eight, shown once. Each replaces the app one time.

**Changing it.** Turning it on, turning it off and getting new recovery codes
all take the password and a code. An open session is not enough.

**Guessing.** 5 tries a minute, 20 an hour and 60 a day for each account.

**From code.** `POST /login` with JSON answers 401 `second_step_required` and
sets a cookie. Send `{"code": "123456"}` to `POST /login/code` with that cookie.

**A lost phone and no recovery codes.** Make sure in person that it is them,
then turn it off in the database. They sign in with the password alone and can
turn it on again:

```sql
DELETE FROM "second_steps" USING "students"
WHERE "students"."id" = "second_steps"."studentId"
  AND "students"."username" = 'their username';
```

Changing `SESSION_SECRET` makes every stored secret unreadable. Codes from apps
stop working, recovery codes still do, so tell students before you change it.

## The sign-up help wizard

`/pomoc` walks a student through creating an account one small page at a time,
for whoever would otherwise give up on the bare three-field form. It starts
with the question that decides everything ("Czy masz swojego maila? I czy
pamiętasz hasło?"), then:

1. `/pomoc/imie` asks for a first and last name, and `/pomoc/adres` suggests
   `nazwisko.imie@<domain>` from them, in a field the student can edit. The
   suggestion is built on the server (`suggestLocalPart` in
   `src/lib/wizard.ts`): lowercase, Polish letters folded to ASCII (`ł` too,
   which Unicode does not decompose), spaces removed, the hyphen of a
   double-barrelled surname kept. Names are never stored on the server.
   "Znam swój adres, wpiszę go" on the name step skips the guess
   (`/pomoc/adres?wpisz=1`: an empty field and no preview). An address edited
   back to Polish spelling (`łęcka.żaneta`) is answered with what is wrong
   and the folded address in the field, ready to confirm.
2. "Masz innego?" branches to: not knowing the address (ask the IT teacher or
   the wychowawca), a school address of another shape (a ticket with
   that address in it), and wanting a private address (why the school one is
   needed, and a ticket for a real reason, which carries no address: the reply
   goes where the student says in the form, not to a school mailbox they may
   not read).
   A forgotten mailbox password points at the IT teacher too: the school sets
   it, not us.
3. `/pomoc/poczta` opens `SCHOOL_WEBMAIL_URL` in a new tab, with a generic
   envelope, not any mail provider's logo.
4. `/pomoc/wyslij` is the ordinary first step of registration, prefilled, and
   posts to `/register/email` with `pomoc=1`. The code and profile pages that
   follow keep the wizard's progress bar while that flag is on. It also parks
   the typed name in `gorka_reg_name` (httpOnly, path `/register`, 30 minutes,
   cleared with the other registration cookies), so the profile step opens
   with "Wyświetlana nazwa" already filled in.
5. The profile step says what each field takes (a new GorkaAPI password, not
   the mailbox one; the username rules; what the display name is for), checks
   the same rules in the browser, and a submit that still fails comes back as
   the same page in Polish with the bad fields marked, never as JSON.
6. With an app waiting (`returnTo`), the new account goes straight back into
   its sign-in request. Without one, which is how Górka Guesser's "Pokaż krok
   po kroku" link arrives, the wizard ends on `/pomoc/gotowe`: a stamped
   school ID, and a button back to `GORKAGUESSER_URL/login`.

Everything the wizard knows travels in the query string (`imie`, `nazwisko`,
`email`, `returnTo`), cleaned on every request by `readWizardContext`, because
there is no script to keep state in and no reason to store a half-typed name.
An `?email=` only ever gets through if the form would have accepted it anyway
(`prefillEmail`: junk such as `mailto:`, spaces, angle brackets and a trailing
full stop is stripped, then the usual allowlist check). `/register?email=`
uses the same rule.

The wizard's tickets are our own (see [Tickets and the panel](#tickets-and-the-panel)):
its links open `/zgloszenia/nowe?kategoria=konto`, with `&email=` only where the
address is the subject of the ticket. Names never go along.

The animations (a note sliding onto a desk, cards sliding in, the envelope
opening) are CSS keyframes declared only under
`prefers-reduced-motion: no-preference` and only when the "mniej ruchu"
setting is off, so either switch leaves still, finished pages.

### screen=register

An app that has its own "Załóż konto" button can add `screen=register` to its
`/authorize` request (`extraParams` in `src/oidc/provider.ts`). The sign-in
page then leads with creating an account and the wizard, and folds the sign-in
form into a `<details>` for whoever pressed the wrong button. Any other value,
or none, gives the ordinary page.

### Send limits that fit one school behind one IP

Codes and reset links are limited per address (1 a minute, 5 an hour), which
is what protects a mailbox, and per IP at 60 a minute and 400 an hour. The IP
cap is high on purpose: the whole building reaches us from one NAT address,
and a few classes signing up in one lesson must not trip it. The address is
checked first and the IP is charged only for what the address let through
(`consumeSendLimits` in `src/lib/ratelimit.ts`), so double clicks and early
resends do not spend the school's shared budget. The 429 page says which
limit ran out, so "this address was used a moment ago" (worded so it never
claims a mail went out, because the address is charged before we know whether
it has an account) and "half the school is signing up right now, wait a
moment" are different messages. The per-address one links straight to the
code page ("Mam już kod, wpiszę go"), since that code is probably in the
inbox already.

## Tickets and the panel

`/zgloszenia/nowe` is open to everyone, because half of the people who need it
cannot sign in, which is what they are writing about. A signed-in student picks
a topic and writes; someone without an account also gives a first name and an
address for the answer. Each ticket is a thread (`Ticket`, `TicketMessage`), and
its status says whose turn it is: `OPEN` is the team's, `ANSWERED` the author's,
`CLOSED` nobody's. Every message moves it, so an author who writes in a closed
ticket opens it again.

| Who | Sees | May |
| --- | --- | --- |
| author with an account | their own tickets, at `/zgloszenia` | answer, close |
| author without one | one ticket, through the key in its link | answer, close |
| `TEACHER` | every ticket and every app, at `/panel` | answer, close, open again |
| `ADMIN` | the same, and `/panel/nauczyciele` | the same, delete tickets, give and take the teacher role |

- A guest's link carries `?klucz=`, an HMAC over the ticket id that works for a
  year (`src/lib/tickets.ts`). It is shown once the ticket is sent, and comes
  again in every mail with an answer. A wrong key, another student's ticket and
  a ticket that does not exist are the same 404.
- Answers go out by mail, signed by the team and never by a name. If the mail
  fails, the answer is still saved and the panel says it was not sent; sending
  the same answer again within two minutes retries the mail.
- Admins get a mail when something waits, at most 4 an hour and 20 a day for
  each kind, because the mail quota is the one the sign-up codes live on. It
  says how many wait, not who wrote or what.
- A form sent twice by a double click is one ticket: there is no script to
  disable the button, so the same text from the same person within two minutes
  is taken as a repeat, under a Postgres advisory lock.

"Jestem nauczycielem", on the account page and on the last step of registration,
only asks. Students and teachers share one mail domain, so an address proves
nothing, and the role also reaches every app in the `role` claim. An `ADMIN`
approves the request in the panel, and the role works from the next click.
Nobody becomes an `ADMIN` from a page; the first one is set in the database:

```sql
UPDATE students SET role = 'ADMIN' WHERE email = 'imie.nazwisko@example.com';
```

Without one, tickets still arrive and teachers still answer them, but nobody is
told by mail and nobody can approve a teacher.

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

## Sign-in in a popup

An app can open the sign-in in a small window, the way "Sign in with Google"
does, instead of sending the whole tab away. The work is all on the app's
side (`/docs#popup`, and the popup link in `examples/test-client`): a script
opens `/login?popup=1` in a window, and the app's `/callback`, seeing the
flag it saved, answers with a page that calls `window.opener.postMessage`
and closes itself.

What GorkaAPI has to do is not get in the way. Helmet's default
`Cross-Origin-Opener-Policy: same-origin` put the popup in a new browsing
context group as soon as it reached us, so `window.opener` was null on the
way back and the app saw its popup as closed at once. `openerPolicy` in
`src/app.ts` sends `unsafe-none` on every page a sign-in can pass through and
keeps `same-origin` on the account page and `/dev`, where nobody arrives in
a popup and a fresh client secret is shown.

## oidc-provider's own pages

oidc-provider draws three pages itself: its error page (a redirect URI that
is not registered, a missing `code_challenge`, an unknown `client_id`) and
the question and the confirmation of RP-initiated logout. Its defaults are
English, styled through a Google Fonts import our CSP blocks, and the error
page printed the raw OAuth error at a student who only pressed a button in
somebody's app. `src/oidc/pages.ts` renders `src/views/oidc-page.ejs`
instead: one line in plain language picked from the error, "your account is
fine, tell the app's author", and the raw error folded under "details for
the app's author". For that, the page locals, i18n and a11y middleware also
run on oidc-provider's paths, ahead of it.

## Plain http on the local network

Redirect URIs may use plain `http://` on the loopback and on private IPv4
addresses (`10/8`, `172.16/12`, `192.168/16`, `127/8`), so a student can try
an app from a phone against the laptop on the same Wi-Fi. A code sent to such
an address does not leave the local network. Every other host, `.local` names
included, still needs `https://` (`isLocalHttpHost` in `src/services/apps.ts`).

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

