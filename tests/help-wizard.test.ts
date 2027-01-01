import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../src/config.js';
import { prisma } from '../src/db.js';
import { translate } from '../src/lib/i18n.js';
import { HOUR, REGISTRATION_SEND_IP_RULES } from '../src/lib/ratelimit.js';
import { resetDatabase } from './helpers/db.js';
import { createClient, pkce } from './helpers/fixtures.js';
import { captureMail, codeFrom, restoreMail, type Outbox } from './helpers/mail.js';
import { CookieJar, form, nextHop, startTestServer, type TestServer } from './helpers/server.js';

/*
 * The /pomoc sign-up wizard (src/routes/help.ts) and what it changed around
 * it: the prefilled send form, the wizard's progress on the code and profile
 * pages, the "Pomoc" links, screen=register, and the send limits as a
 * student sees them.
 */

let server: TestServer;
let outbox: Outbox;

const EMAIL = 'jan.kowalski@school.pl';
const ENCODED = encodeURIComponent(EMAIL);
const REDIRECT_URI = 'http://localhost:3001/callback';

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  outbox = captureMail();
});

afterEach(() => restoreMail());

const get = (path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${server.url}${path}`, { redirect: 'manual', ...init, headers: { accept: 'text/html', ...init.headers } });

const withLang = (path: string, lang: string): string => `${path}${path.includes('?') ? '&' : '?'}lang=${lang}`;

/** The value of the first input called `name`, as the page printed it. */
const inputValue = (html: string, name: string): string | undefined =>
  new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`, 's').exec(html)?.[1];

const PASSWORD = 'a long enough password';
const NAMES = `&imie=${encodeURIComponent('Żaneta')}&nazwisko=${encodeURIComponent('Łęcka-Ćwik')}`;

/**
 * One browser through the wizard's send step, the code and the verify, up to
 * the profile step. `query` is added to the send step's URL (names, a
 * returnTo), the way the wizard's own links would carry it there.
 */
const walkToProfile = async (query = ''): Promise<CookieJar> => {
  const jar = new CookieJar();
  const send = await jar.fetch(`${server.url}/pomoc/wyslij?email=${ENCODED}${query}`);
  expect(send.status).toBe(200);
  const sent = await jar.fetch(`${server.url}/register/email`, form({ email: EMAIL, pomoc: '1' }));
  expect(sent.status).toBe(303);
  const verified = await jar.fetch(
    `${server.url}/register/verify`,
    form({ email: EMAIL, code: codeFrom(outbox.at(-1)!), pomoc: '1' }),
  );
  expect(verified.headers.get('location')).toBe('/register/profile?pomoc=1');
  return jar;
};

const formAction = (response: Response): string =>
  (response.headers.get('content-security-policy') ?? '')
    .split(';')
    .map((directive) => directive.trim())
    .find((directive) => directive.toLowerCase().startsWith('form-action')) ?? '';

describe('every wizard page', () => {
  // path -> the step its progress bar shows
  const pages: [string, number][] = [
    ['/pomoc', 1],
    ['/pomoc/imie', 2],
    [`/pomoc/imie?email=${ENCODED}`, 2],
    [`/pomoc/adres?imie=${encodeURIComponent('Łukasz')}&nazwisko=${encodeURIComponent('Żółć-Wiśniewski')}`, 3],
    [`/pomoc/adres?email=${ENCODED}`, 3],
    ['/pomoc/adres?wpisz=1', 3],
    ['/pomoc/inny-adres', 3],
    ['/pomoc/nie-znam-adresu', 3],
    ['/pomoc/inny-szkolny', 3],
    [`/pomoc/prywatny?email=${ENCODED}`, 3],
    ['/pomoc/haslo-do-poczty', 1],
    ['/pomoc/haslo-do-poczty?skad=start', 1],
    ['/pomoc/haslo-do-poczty?skad=inny', 3],
    ['/pomoc/haslo-do-poczty?skad=poczta', 4],
    [`/pomoc/poczta?email=${ENCODED}`, 4],
    [`/pomoc/wyslij?email=${ENCODED}`, 5],
    [`/register/code?email=${ENCODED}&pomoc=1`, 6],
  ];

  it.each(pages)('%s renders, with no script, in both languages', async (path, step) => {
    for (const lang of ['pl', 'en'] as const) {
      const response = await get(withLang(path, lang));
      expect(response.status, `${path} (${lang})`).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/html');
      const html = await response.text();
      expect(html, `${path} (${lang}) has a script tag`).not.toMatch(/<script\b/i);
      expect(html.match(/<h1\b/g), `${path} (${lang}) needs exactly one h1`).toHaveLength(1);
      expect(html).toContain(translate(lang, 'help.stepOf', { n: step, total: 7 }));
      // The house style: no em dash anywhere in the copy.
      expect(html).not.toContain('\u2014');
    }
  });

  it('keeps help pages out of shared caches', async () => {
    const response = await get('/pomoc/adres?imie=Jan&nazwisko=Nowak');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('suggests nazwisko.imie from the names, folded to ASCII', async () => {
    const response = await get(
      `/pomoc/adres?imie=${encodeURIComponent('Łukasz')}&nazwisko=${encodeURIComponent('Żółć-Wiśniewski')}`,
    );
    const html = await response.text();
    expect(html).toContain('zolc-wisniewski.lukasz');
    // Editable before anything is sent: the suggestion sits in a field.
    expect(html).toMatch(/<input[^>]*name="email"[^>]*value="zolc-wisniewski\.lukasz@school\.pl"/s);
  });

  it('sends a student with no name back to the name step', async () => {
    const response = await get('/pomoc/adres');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/pomoc/imie');
  });

  it('asks again when the names have no letters in them', async () => {
    const response = await get('/pomoc/adres?imie=123&nazwisko=');
    expect(response.status).toBe(400);
    expect(await response.text()).toContain(translate('pl', 'help.name.error'));
  });

  it('refuses an address from another domain on the steps that need one', async () => {
    for (const path of ['/pomoc/poczta', '/pomoc/wyslij']) {
      const response = await get(`${path}?email=jan%40gmail.com`);
      expect(response.status, path).toBe(400);
      expect(await response.text()).toContain(translate('pl', 'help.address.invalid'));
    }
  });

  it('starts over when the address is missing', async () => {
    const response = await get('/pomoc/wyslij');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/pomoc/imie');
  });

  it('prints back whatever was typed without letting markup through', async () => {
    const attack = encodeURIComponent('"><script>alert(1)</script>@school.pl');
    for (const path of [`/pomoc/poczta?email=${attack}`, `/pomoc/adres?imie=${attack}&nazwisko=${attack}`]) {
      const response = await get(path);
      expect(response.status, path).toBeLessThan(500);
      expect(await response.text(), path).not.toMatch(/<script\b/i);
    }
  });

  it('keeps a typed value inside its attribute, quotes and all', async () => {
    // Not just "no <script>": a value that closes the attribute and opens a
    // tag, or adds an event handler without any tag at all, must come back
    // as text in the field, with its quote escaped.
    const payloads = ['"><img src=x onerror=1>@school.pl', 'x" autofocus onfocus="alert(1)@school.pl'];
    for (const payload of payloads) {
      const response = await get(`/pomoc/poczta?email=${encodeURIComponent(payload)}`);
      expect(response.status, payload).toBe(400);
      const html = await response.text();
      expect(html, payload).not.toContain('<img src=x');
      expect(html, payload).not.toContain('" autofocus onfocus="');
      const value = inputValue(html, 'email') ?? '';
      expect(value, payload).toMatch(/&#34;|&quot;/);
      expect(value, payload).not.toContain('"');
      expect(value, payload).not.toContain('<');
    }
  });

  it('opens the private-mailbox ticket without the school address in it', async () => {
    // Whoever wants a private address may not read the school one, so the
    // reply must go where they say in the form, not to our guess.
    const html = await (await get(`/pomoc/prywatny?email=${ENCODED}`)).text();
    expect(html).toContain('href="/zgloszenia/nowe?kategoria=konto"');
    expect(html).not.toContain('kategoria=konto&amp;email=');
    expect(html).toContain(translate('pl', 'help.private.replyTo'));
  });

  it('links every way off the usual path, and the page that lists them', async () => {
    const other = await (await get(`/pomoc/inny-adres?email=${ENCODED}`)).text();
    for (const path of ['/pomoc/nie-znam-adresu', '/pomoc/inny-szkolny', '/pomoc/prywatny']) {
      expect(other, path).toMatch(new RegExp(`href="${path}(\\?[^"]*)?"`));
    }
    expect(other).toMatch(/href="\/pomoc\/haslo-do-poczty\?[^"]*skad=inny"/);

    const address = await (await get(`/pomoc/adres?email=${ENCODED}`)).text();
    expect(address).toMatch(/href="\/pomoc\/inny-adres(\?[^"]*)?"/);
  });

  it('says what is wrong with an address typed with Polish letters, and folds it', async () => {
    const typed = encodeURIComponent('Łęcka.Żaneta@school.pl');
    for (const path of [`/pomoc/poczta?email=${typed}`, `/pomoc/wyslij?email=${typed}`]) {
      const response = await get(path);
      expect(response.status, path).toBe(400);
      const html = await response.text();
      expect(html, path).toContain(translate('pl', 'help.address.polish'));
      expect(html, path).not.toContain(translate('pl', 'help.address.invalid'));
      // Folded for the student to confirm, not to retype.
      expect(inputValue(html, 'email'), path).toBe('lecka.zaneta@school.pl');
    }
  });

  it('lets a student who knows the address type it instead of a name', async () => {
    const nameHtml = await (await get('/pomoc/imie')).text();
    expect(nameHtml).toContain('href="/pomoc/adres?wpisz=1"');
    expect(nameHtml).toContain(translate('pl', 'help.name.type'));

    const response = await get('/pomoc/adres?wpisz=1');
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<h1>${translate('pl', 'help.address.typeTitle')}</h1>`);
    expect(inputValue(html, 'email')).toBe('');
    // No guess to show, and the form says which version of the page it is.
    expect(html).not.toContain('class="wiz-addr"');
    expect(html).toContain('name="wpisz" value="1"');

    // A mistake there comes back to the same version, not to "Is this yours?".
    const wrong = await get('/pomoc/poczta?email=jan%40gmail.com&wpisz=1');
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain(`<h1>${translate('pl', 'help.address.typeTitle')}</h1>`);
  });

  it('draws the mailbox step with no mail provider in it', async () => {
    // A lookalike of a real sign-in page, inside another site, is exactly
    // what phishing looks like. The envelope is ours; the only provider
    // anything is the link itself.
    const html = await (await get(`/pomoc/poczta?email=${ENCODED}`)).text();
    const envelope = /<svg class="env"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '';
    expect(envelope).not.toBe('');
    expect(envelope).not.toMatch(/microsoft|outlook|office|<img|<image|href=/i);
    expect(html).not.toMatch(/microsoft/i);
    for (const [, src] of html.matchAll(/<img[^>]*src="([^"]*)"/g)) {
      expect(src, 'only our own pictures').toMatch(/^\/img\/gorka_/);
    }
  });

  it('opens the school webmail in a new tab', async () => {
    const html = await (await get(`/pomoc/poczta?email=${ENCODED}`)).text();
    expect(html).toMatch(/<a[^>]*href="https:\/\/outlook\.office\.com\/"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/s);
  });

  it('submits no form off the site', async () => {
    for (const path of ['/pomoc', '/pomoc/inny-szkolny', '/pomoc/prywatny', `/pomoc/wyslij?email=${ENCODED}`]) {
      expect(formAction(await get(path)), path).toBe("form-action 'self'");
    }
  });

  it('opens a ticket about an unusual school address with the address in it', async () => {
    const html = await (await get('/pomoc/inny-szkolny')).text();
    expect(html).toContain('<form method="get" action="/zgloszenia/nowe">');
    expect(inputValue(html, 'kategoria')).toBe('konto');

    const ticket = await (await get('/zgloszenia/nowe?kategoria=konto&email=jan%40stara-szkola.pl')).text();
    expect(inputValue(ticket, 'email')).toBe('jan@stara-szkola.pl');
    expect(ticket).toMatch(/value="konto"[^>]* checked/);
    expect(ticket).toMatch(/<textarea[^>]*>[^<]*jan@stara-szkola\.pl/);
  });
});

describe('prefilling the send form', () => {
  const fieldValue = (html: string): string | undefined =>
    /<input[^>]*name="email"[^>]*value="([^"]*)"/s.exec(html)?.[1];

  it('fills /register in from ?email= when the address is allowed', async () => {
    for (const raw of [EMAIL, 'mailto:Jan.Kowalski@School.pl', ' <jan.kowalski@school.pl>.']) {
      const html = await (await get(`/register?email=${encodeURIComponent(raw)}`)).text();
      expect(fieldValue(html), raw).toBe(EMAIL);
    }
  });

  it('leaves the field empty for any other domain', async () => {
    for (const raw of ['jan@gmail.com', 'jan@school.pl.attacker.pl', 'jan']) {
      const html = await (await get(`/register?email=${encodeURIComponent(raw)}`)).text();
      expect(fieldValue(html) ?? '', raw).toBe('');
      // (The language switch echoes the URL, so the check is on field values.)
      expect(html).not.toMatch(/value="[^"]*(gmail|attacker)/);
    }
  });

  it('tells the profile step what each field takes', async () => {
    const jar = await walkToProfile();
    const html = await (await jar.fetch(`${server.url}/register/profile?pomoc=1`)).text();
    // Six steps about the mailbox password, then this: say it is a new one.
    expect(html).toContain(translate('pl', 'register.profile.password'));
    expect(html).toContain(translate('pl', 'register.profile.passwordHint'));
    expect(html).toContain(translate('pl', 'register.profile.usernameHint'));
    expect(html).toContain(translate('pl', 'register.profile.displayNameHint'));
    // The browser stops the commonest mistakes before a round trip.
    expect(html).toMatch(/<input[^>]*id="username"[^>]*minlength="3"[^>]*maxlength="30"[^>]*pattern="/s);
    expect(html).toMatch(/<input[^>]*id="class"[^>]*maxlength="10"[^>]*pattern="/s);
    expect(html).toMatch(/<input[^>]*id="password"[^>]*minlength="10"/s);
  });

  it('has the wizard send step post the prefilled address to the real form', async () => {
    const html = await (await get(`/pomoc/wyslij?email=${ENCODED}`)).text();
    expect(html).toContain('action="/register/email"');
    expect(html).toContain('name="pomoc" value="1"');
    expect(fieldValue(html)).toBe(EMAIL);
  });
});

describe('the Pomoc links', () => {
  it('sit on the sign-in, register and code pages', async () => {
    for (const path of ['/login', '/register', `/register/code?email=${ENCODED}`]) {
      const html = await (await get(path)).text();
      expect(html, path).toMatch(/<a[^>]*href="\/pomoc(\?[^"]*)?"/);
    }
  });
});

describe('walking the wizard into registration', () => {
  it('keeps the progress bar through the code and profile steps', async () => {
    const jar = new CookieJar();

    const send = await jar.fetch(`${server.url}/pomoc/wyslij?email=${ENCODED}&returnTo=%2Finteraction%2Fabc`);
    expect(send.status).toBe(200);
    // Same bookkeeping as GET /register: the destination is parked for the
    // end of registration, scoped to /register.
    const parked = send.headers.getSetCookie().find((cookie) => cookie.startsWith('gorka_reg_return='));
    expect(parked).toContain('Path=/register');

    const sent = await jar.fetch(`${server.url}/register/email`, form({ email: EMAIL, pomoc: '1' }));
    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(`/register/code?email=${ENCODED}&pomoc=1`);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.subject).toMatch(/^Twój kod do GorkaAPI: \d{6}$/);
    expect(outbox[0]?.html).toBeTruthy();

    const codePage = await (await jar.fetch(`${server.url}/register/code?email=${ENCODED}&pomoc=1`)).text();
    expect(codePage).toContain('krok 6 z 7');
    expect(codePage).toContain('name="pomoc" value="1"');

    const verified = await jar.fetch(
      `${server.url}/register/verify`,
      form({ email: EMAIL, code: codeFrom(outbox[0]!), pomoc: '1' }),
    );
    expect(verified.status).toBe(303);
    expect(verified.headers.get('location')).toBe('/register/profile?pomoc=1');

    const profile = await jar.fetch(`${server.url}/register/profile?pomoc=1`);
    expect(profile.status).toBe(200);
    const profileHtml = await profile.text();
    expect(profileHtml).toContain('krok 7 z 7');
    expect(profileHtml).not.toMatch(/<script\b/i);

    // And finishing it lands back on the app's waiting sign-in request.
    const done = await jar.fetch(
      `${server.url}/register/complete`,
      form({ username: 'jank', displayName: 'Jan Kowalski', class: '3b', password: PASSWORD, pomoc: '1' }),
    );
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe('/interaction/abc');
  });

  it('fills the display name in from the names typed on step 2', async () => {
    const jar = new CookieJar();
    const send = await jar.fetch(`${server.url}/pomoc/wyslij?email=${ENCODED}${NAMES}`);
    const parked = send.headers.getSetCookie().find((cookie) => cookie.startsWith('gorka_reg_name='));
    // Only registration reads it, and no script can.
    expect(parked).toContain('Path=/register');
    expect(parked).toContain('HttpOnly');

    await jar.fetch(`${server.url}/register/email`, form({ email: EMAIL, pomoc: '1' }));
    await jar.fetch(`${server.url}/register/verify`, form({ email: EMAIL, code: codeFrom(outbox[0]!), pomoc: '1' }));

    const html = await (await jar.fetch(`${server.url}/register/profile?pomoc=1`)).text();
    expect(inputValue(html, 'displayName')).toBe('Żaneta Łęcka-Ćwik');
    // The plain flow is not handed a name it never asked for.
    const plain = await (await jar.fetch(`${server.url}/register/profile`)).text();
    expect(inputValue(plain, 'displayName')).toBe('');
  });

  it('forgets the name when registration starts over without the wizard', async () => {
    const response = await get('/register');
    const cleared = response.headers.getSetCookie().find((cookie) => cookie.startsWith('gorka_reg_name='));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect(cleared).toContain('Path=/register');
  });

  it('sends a bad username or class back to the form, in Polish, still on step 7', async () => {
    const jar = await walkToProfile();
    const response = await jar.fetch(
      `${server.url}/register/complete`,
      form({ pomoc: '1', username: 'żaneta', displayName: 'Żaneta Łęcka', class: '3 b', password: PASSWORD }),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('text/html');
    const html = await response.text();
    expect(html).toContain('krok 7 z 7');
    expect(html).toContain('name="pomoc" value="1"');
    // One line for each field that failed, and none for the ones that did not.
    expect(html).toContain(translate('pl', 'error.invalid_username'));
    expect(html).toContain(translate('pl', 'error.invalid_class'));
    expect(html).not.toContain(translate('pl', 'error.weak_password'));
    expect(html).not.toContain('invalid_request');
    // What was typed comes back, bar the password, with the bad fields marked.
    expect(inputValue(html, 'username')).toBe('żaneta');
    expect(inputValue(html, 'displayName')).toBe('Żaneta Łęcka');
    expect(inputValue(html, 'class')).toBe('3 b');
    expect(html).not.toContain(PASSWORD);
    expect(html).toMatch(/<input[^>]*id="username"[^>]*aria-invalid=true/s);
    expect(html).toMatch(/<input[^>]*id="class"[^>]*aria-invalid=true/s);
    expect(html).not.toMatch(/<input[^>]*id="displayName"[^>]*aria-invalid/s);

    // Fixed, the same browser finishes from there.
    const fixed = await jar.fetch(
      `${server.url}/register/complete`,
      form({ pomoc: '1', username: 'zaneta', displayName: 'Żaneta Łęcka', class: '3b', password: PASSWORD }),
    );
    expect(fixed.status).toBe(303);
  });

  it('answers the plain form the same way, without the wizard bar', async () => {
    const response = await get('/register/complete', form({ username: 'a', displayName: 'A', password: 'short' }));
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain(translate('pl', 'register.step', { n: 3 }));
    expect(html).not.toContain('krok 7 z 7');
    expect(html).toContain(translate('pl', 'error.invalid_username'));
    expect(html).toContain(translate('pl', 'error.weak_password'));
  });

  it('keeps the machine-readable 400 for API callers', async () => {
    const response = await fetch(`${server.url}/register/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username: 'żaneta', displayName: 'Ż', password: PASSWORD, registrationToken: 'x' }),
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe('invalid_request');
  });

  it('leaves the ordinary flow without the wizard bar', async () => {
    const jar = new CookieJar();
    const sent = await jar.fetch(`${server.url}/register/email`, form({ email: EMAIL }));
    expect(sent.headers.get('location')).toBe(`/register/code?email=${ENCODED}`);
    const codePage = await (await jar.fetch(`${server.url}${sent.headers.get('location')}`)).text();
    expect(codePage).not.toContain('krok 6 z 7');
  });
});

describe('the end of the wizard', () => {
  it('lands on the finish page when no app is waiting, with the way back to Górka Guesser', async () => {
    const jar = await walkToProfile(NAMES);
    const done = await jar.fetch(
      `${server.url}/register/complete`,
      form({ pomoc: '1', username: 'zaneta', displayName: 'Żaneta Łęcka-Ćwik', class: '3b', password: PASSWORD }),
    );
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe('/pomoc/gotowe');
    // The name goes with the other registration cookies.
    const cleared = done.headers.getSetCookie().find((cookie) => cookie.startsWith('gorka_reg_name='));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);

    const page = await jar.fetch(`${server.url}/pomoc/gotowe`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('href="https://gorkaguesser.pl/login"');
    expect(html).toContain(translate('pl', 'help.done.next'));
    expect(html).toContain('href="/account"');
    expect(html).toContain(translate('pl', 'help.stepsDone'));
    expect(html).toContain('zaneta');
    expect(html).not.toMatch(/<script\b/i);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toContain('\u2014');
  });

  it('sends anyone who is not signed in back to the start', async () => {
    const response = await get('/pomoc/gotowe');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/pomoc');
  });

  it('still ends the plain form on the account page', async () => {
    const jar = await walkToProfile();
    const done = await jar.fetch(
      `${server.url}/register/complete`,
      form({ username: 'jank', displayName: 'Jan Kowalski', password: PASSWORD }),
    );
    expect(done.headers.get('location')).toBe('/account');
  });
});

describe('the send limits, as a student sees them', () => {
  // The start of the per-address line, which goes on to name the wait.
  const perAddress = 'Ten adres był użyty przed chwilą';

  it('says the address was just used, on the wizard step it came from, and links the code page', async () => {
    const first = await get('/register/email', form({ email: EMAIL, pomoc: '1' }));
    expect(first.status).toBe(303);

    const again = await get('/register/email', form({ email: EMAIL, pomoc: '1' }));
    expect(again.status).toBe(429);
    const html = await again.text();
    expect(html).toContain(perAddress);
    expect(html).toContain('krok 5 z 7');
    expect(html).not.toMatch(/<script\b/i);
    // The code is most likely in the inbox: the page that takes it is one tap away.
    expect(html).toContain(`href="/register/code?email=${ENCODED}&amp;pomoc=1"`);
    expect(html).toContain(translate('pl', 'register.email.haveCode'));
  });

  it('links the code page from the plain form too, without the wizard flag', async () => {
    await get('/register/email', form({ email: EMAIL }));
    const again = await get('/register/email', form({ email: EMAIL }));
    expect(again.status).toBe(429);
    const html = await again.text();
    expect(html).toContain(`href="/register/code?email=${ENCODED}"`);
    expect(html).not.toContain('pomoc=1');
  });

  it('says so on the code page when "send a new code" is pressed too soon', async () => {
    await get('/register/email', form({ email: EMAIL }));
    const resend = await get('/register/email', form({ email: EMAIL, step: 'code', pomoc: '1' }));
    expect(resend.status).toBe(429);
    const html = await resend.text();
    expect(html).toContain(perAddress);
    expect(html).toContain('krok 6 z 7');
  });

  it('blames the network, not the address, when the school IP is out of sends', async () => {
    const hourly = REGISTRATION_SEND_IP_RULES.find((rule) => rule.windowMs === HOUR)!;
    const windowEnds = new Date((Math.floor(Date.now() / HOUR) + 1) * HOUR);
    // The test server sees loopback; which spelling depends on the platform.
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      await prisma.rateLimitHit.create({
        data: { bucketKey: `register:send:${HOUR}:${ip}`, windowEnds, count: hourly.limit },
      });
    }

    const response = await get('/register/email', form({ email: 'nowa.osoba@school.pl' }));
    expect(response.status).toBe(429);
    const html = await response.text();
    expect(html).toContain('Z tej sieci');
    // Nothing went to this address, so there is no code to go and type.
    expect(html).not.toContain('/register/code?');
    expect(outbox).toHaveLength(0);
  });
});

describe('GORKAGUESSER_URL', () => {
  let before: string | undefined;

  beforeEach(() => {
    before = process.env.GORKAGUESSER_URL;
  });

  afterEach(() => {
    if (before === undefined) delete process.env.GORKAGUESSER_URL;
    else process.env.GORKAGUESSER_URL = before;
    resetEnvCache();
  });

  it('points the finish page at the configured site, with its trailing slash dropped', async () => {
    process.env.GORKAGUESSER_URL = 'https://x.test/';
    resetEnvCache();

    const jar = await walkToProfile();
    const done = await jar.follow(
      `${server.url}/register/complete`,
      form({ username: 'jank', displayName: 'Jan Kowalski', class: '3b', password: PASSWORD, pomoc: '1' }),
    );
    expect(new URL(done.url).pathname).toBe('/pomoc/gotowe');
    expect(await done.text()).toContain('href="https://x.test/login"');
  });
});

describe('the wizard motion', () => {
  /*
   * Every wizard animation has to switch off with prefers-reduced-motion and
   * with the "mniej ruchu" setting, so each one must be declared inside
   * @media (prefers-reduced-motion: no-preference) and under a
   * body:not(.a11y-motion) selector, and nowhere else. A tiny brace walker
   * is enough for our own stylesheet.
   */
  type Use = { at: string[]; selector: string; value: string };

  const animationUses = (css: string): Use[] => {
    const uses: Use[] = [];
    const stack: string[] = [];
    let buffer = '';
    const declaration = (): void => {
      const text = buffer.trim();
      buffer = '';
      const match = /^(animation(?:-name)?)\s*:\s*([\s\S]+)$/.exec(text);
      if (!match) return;
      uses.push({ at: stack.filter((item) => item.startsWith('@')), selector: stack.at(-1) ?? '', value: match[2]! });
    };
    for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
      if (ch === '{') {
        stack.push(buffer.trim());
        buffer = '';
      } else if (ch === ';') {
        declaration();
      } else if (ch === '}') {
        declaration();
        stack.pop();
      } else {
        buffer += ch;
      }
    }
    return uses;
  };

  const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
  const wizardUses = animationUses(css).filter((use) => /\bwiz-/.test(use.value));

  it('finds the wizard animations it is checking', () => {
    // The note, the envelope, the stamp: if this drops to nothing, the
    // walker broke, not the rule.
    expect(wizardUses.length).toBeGreaterThanOrEqual(10);
  });

  it('declares every one of them only when motion is welcome', () => {
    for (const use of wizardUses) {
      expect(use.at, use.selector).toContain('@media (prefers-reduced-motion: no-preference)');
      for (const selector of use.selector.split(',')) {
        expect(selector.trim(), use.selector).toMatch(/^body:not\(\.a11y-motion\)\s/);
      }
    }
  });

  it('defines every wizard keyframe it names', () => {
    const defined = new Set([...css.matchAll(/@keyframes\s+(wiz-[\w-]+)/g)].map((match) => match[1]));
    for (const use of wizardUses) {
      for (const name of use.value.match(/\bwiz-[\w-]+/g) ?? []) expect(defined, name).toContain(name);
    }
  });
});

describe('screen=register on the authorization request', () => {
  const authorize = (extra: Record<string, string> = {}): string =>
    `${server.url}/authorize?${new URLSearchParams({
      client_id: 'test-client',
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: 'openid profile email',
      state: 'state-123',
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      ...extra,
    }).toString()}`;

  beforeEach(async () => {
    await createClient({ name: 'Górka Guesser' });
  });

  it('is accepted, and leads the page with signing up', async () => {
    const jar = new CookieJar();
    const first = await jar.fetch(authorize({ screen: 'register' }));
    expect(first.status).toBe(303);
    expect(first.headers.get('location')).toMatch(/^\/interaction\//);

    const page = await jar.follow(authorize({ screen: 'register' }));
    expect(page.status).toBe(200);
    const interactionPath = new URL(page.url).pathname;
    const html = await page.text();
    const returnTo = encodeURIComponent(interactionPath);

    expect(html).toContain('<h1>Załóż <em>konto</em></h1>');
    expect(html).toContain(`href="/register?returnTo=${returnTo}"`);
    expect(html).toContain(`href="/pomoc?returnTo=${returnTo}"`);
    // The sign-in form is still there, folded away for whoever has an account.
    expect(html).toContain('<details class="disclosure"');
    expect(html).toContain(`action="${interactionPath}/login"`);
    expect(html).not.toMatch(/<script\b/i);
  });

  it('can be cancelled from the sign-in window, which tells the app', async () => {
    const jar = new CookieJar();
    const page = await jar.follow(authorize());
    const abort = `${new URL(page.url).pathname}/abort`;
    expect(await page.text()).toContain(`<form method="post" action="${abort}">`);

    // The form answers with a page that moves on, and oidc-provider's resume
    // step sends the browser back to the app's redirect URI.
    const resume = await nextHop(await jar.fetch(`${server.url}${abort}`, form({})));
    const back = new URL((await nextHop(await jar.fetch(resume!)))!);
    expect(back.href.startsWith(REDIRECT_URI)).toBe(true);
    expect(back.searchParams.get('error')).toBe('access_denied');
  });

  it('changes nothing without it, or with a value it does not know', async () => {
    const variants: Record<string, string>[] = [{}, { screen: 'login' }, { screen: 'nonsense' }];
    for (const extra of variants) {
      const page = await new CookieJar().follow(authorize(extra));
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html, JSON.stringify(extra)).toContain('<h1>Zaloguj <em>się</em></h1>');
      // The window's header names the app that is waiting.
      expect(html).toMatch(/Logujesz się do<\/span>\s*<strong>Górka Guesser<\/strong>/);
      expect(html).not.toContain('class="disclosure"');
      expect(html).toMatch(/<a[^>]*href="\/pomoc\?returnTo=/);
    }
  });
});
