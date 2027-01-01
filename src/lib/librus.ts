import { env } from '../config.js';

/*
 * The only code that talks to Librus Synergia.
 *
 * It signs in as the student, reads three small records (who they are, their
 * class, their school), signs out again and returns. The login, the password
 * and the session cookies live in local variables of one call to
 * readLibrusPerson(): nothing here writes them to the database, a log line or
 * an error message, and nothing keeps them for a second call.
 *
 * Ported from myLibri (mobile/src/lib/librus/client.ts and cookies.ts), which
 * walks the same steps as Mati365/librus-api:
 *
 *   1. GET  synergia.librus.pl/loguj/portalRodzina   -> api.librus.pl/OAuth/Authorization
 *   2. POST api.librus.pl/OAuth/Authorization        {action: login, login, pass}
 *      -> {"goTo": "/OAuth/Authorization/Grant?..."} or a redirect there
 *   3. GET  goTo, following redirects back to synergia (sets the session cookie)
 *   4. GET  synergia.librus.pl/gateway/api/2.0/Me, Classes, Schools
 *
 * Step 2 only answers with JSON when the cookies set during step 1's
 * redirects come back with it, so redirects are followed by hand, one hop at
 * a time, with the small cookie jar below. There is no official API for this:
 * when Librus changes its pages, the fix belongs in this file.
 *
 * A package would do the same job, but it would also be handed every
 * student's Librus password, and so would everything it depends on.
 */

const PORTAL_LOGIN = 'https://synergia.librus.pl/loguj/portalRodzina';
const PORTAL_LOGOUT = 'https://synergia.librus.pl/wyloguj';
const AUTHORIZE = 'https://api.librus.pl/OAuth/Authorization?client_id=46';
const GATEWAY = 'https://synergia.librus.pl/gateway/api/2.0';
const MAX_HOPS = 10;

/** For the whole conversation, so a slow Librus cannot hold a request for long. */
const TIMEOUT_MS = 25_000;

/** What the student can do about it, which is all the callers need to know. */
export type LibrusFailure =
  /** Librus said the login or password is wrong. */
  | 'credentials'
  /** Librus wants a captcha solved on its own page first. */
  | 'captcha'
  /** Librus asked us to slow down. */
  | 'busy'
  /** Maintenance, a network error, or an answer we do not recognise. */
  | 'unavailable';

/** `message` is for our logs: an address and a status, never what was typed. */
export class LibrusError extends Error {
  constructor(
    readonly kind: LibrusFailure,
    message: string,
  ) {
    super(message);
    this.name = 'LibrusError';
  }
}

export type LibrusPerson = {
  /** The login as Librus spells it, lowercased. Hash it, never store it. */
  login: string;
  firstName: string;
  lastName: string;
  /** As Librus writes it, e.g. "3T". Empty when the account has no class. */
  className: string;
  schoolName: string;
  /** "2027-06-25": the last day of the school year this class belongs to. */
  yearEnd: string | null;
  /** False for a parent's account, which shows the child's data. */
  isStudent: boolean;
};

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

let fetchOverride: Fetch | null = null;

/** Test seam: a pretend Librus in place of the network. */
export const setLibrusFetch = (impl: Fetch | null): void => {
  fetchOverride = impl;
};

// --- cookies ----------------------------------------------------------------

type Cookie = { name: string; value: string; domain: string; hostOnly: boolean; path: string };

/**
 * Just enough of a cookie jar for one sign-in. Both Librus hosts set a cookie
 * called DZIENNIKSID with different values, so cookies are kept per host.
 */
class CookieJar {
  private cookies: Cookie[] = [];

  store(url: URL, lines: readonly string[]): void {
    for (const line of lines) {
      const [pair = '', ...attributes] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;

      const cookie: Cookie = {
        name: pair.slice(0, eq).trim(),
        value: pair.slice(eq + 1).trim(),
        domain: url.hostname,
        hostOnly: true,
        path: url.pathname.slice(0, url.pathname.lastIndexOf('/')) || '/',
      };
      let expired = false;
      for (const attribute of attributes) {
        const at = attribute.indexOf('=');
        const key = (at < 0 ? attribute : attribute.slice(0, at)).trim().toLowerCase();
        const value = at < 0 ? '' : attribute.slice(at + 1).trim();
        if (key === 'domain' && value) {
          cookie.domain = value.replace(/^\./, '').toLowerCase();
          cookie.hostOnly = false;
        } else if (key === 'path' && value.startsWith('/')) cookie.path = value;
        else if (key === 'max-age') expired = Number(value) <= 0;
        else if (key === 'expires') expired ||= Date.parse(value) <= Date.now();
      }

      if (!cookie.hostOnly && !underDomain(url.hostname, cookie.domain)) continue;
      this.cookies = this.cookies.filter(
        (old) => !(old.name === cookie.name && old.domain === cookie.domain && old.path === cookie.path),
      );
      if (!expired) this.cookies.push(cookie);
    }
  }

  header(url: URL): string {
    return this.cookies
      .filter(
        (cookie) =>
          (cookie.hostOnly ? url.hostname === cookie.domain : underDomain(url.hostname, cookie.domain)) &&
          underPath(url.pathname, cookie.path),
      )
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join('; ');
  }
}

const underDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

const underPath = (path: string, prefix: string): boolean =>
  path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);

// --- the conversation ---------------------------------------------------------

type Answer = { status: number; location: string | null; body: string; url: URL };

/**
 * Where a redirect leads, if it is somewhere we are willing to go. Librus
 * sometimes redirects to plain http:// although every host of its serves
 * HTTPS, so that is upgraded. Anything outside librus.pl is refused: the jar
 * holds a student's live session.
 */
const librusUrl = (target: string, base?: URL): URL => {
  let url: URL;
  try {
    url = new URL(target, base);
  } catch {
    throw new LibrusError('unavailable', 'redirect to something that is not a URL');
  }
  if (!underDomain(url.hostname, 'librus.pl')) {
    throw new LibrusError('unavailable', `redirect away from Librus, to ${url.hostname}`);
  }
  url.protocol = 'https:';
  return url;
};

const isRedirect = (answer: Answer): boolean =>
  answer.status >= 300 && answer.status < 400 && answer.location !== null;

/** What to log about an answer. No query string and no body: either can carry a token. */
const describe = (answer: Answer): string => `HTTP ${answer.status} from ${answer.url.host}${answer.url.pathname}`;

/**
 * The x-baner header Librus's own sign-in page sends with the form: a random
 * number and the time, every character shifted by 20 code points.
 */
const banner = (): string =>
  [Math.random(), Date.now()]
    .map((value) => [...String(value)].map((ch) => String.fromCharCode(ch.charCodeAt(0) + 20)).join(''))
    .join('_');

class LibrusSession {
  private readonly jar = new CookieJar();
  private readonly signal = AbortSignal.timeout(TIMEOUT_MS);

  private async request(url: URL, init: RequestInit = {}): Promise<Answer> {
    const cookie = this.jar.header(url);
    const send = fetchOverride ?? fetch;
    try {
      const response = await send(url.toString(), {
        ...init,
        redirect: 'manual',
        signal: this.signal,
        headers: {
          // Says who is asking. We never pretend to be a browser.
          'User-Agent': `GorkaAPI (+${env().ISSUER_URL})`,
          ...(init.headers as Record<string, string> | undefined),
          ...(cookie ? { Cookie: cookie } : {}),
        },
      });
      this.jar.store(url, response.headers.getSetCookie());
      // Always read: an unread body keeps its socket busy until it is collected.
      const body = await response.text();
      return { status: response.status, location: response.headers.get('location'), body, url };
    } catch (err) {
      // Only its name and code. The error itself can quote the request.
      const { name, cause } = err as Error & { cause?: { code?: string } };
      throw new LibrusError('unavailable', `${url.host}${url.pathname}: ${cause?.code ?? name}`);
    }
  }

  private async follow(start: URL, headers: Record<string, string> = {}): Promise<Answer> {
    let url = start;
    for (let hop = 0; hop < MAX_HOPS; hop += 1) {
      const answer = await this.request(url, { headers });
      if (!isRedirect(answer)) return answer;
      url = librusUrl(answer.location as string, url);
    }
    throw new LibrusError('unavailable', 'too many redirects');
  }

  async signIn(login: string, password: string): Promise<void> {
    refuseIfDown(await this.follow(new URL(PORTAL_LOGIN)));

    const answer = await this.request(new URL(AUTHORIZE), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, */*',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://api.librus.pl',
        Referer: AUTHORIZE,
        'x-baner': banner(),
      },
      body: new URLSearchParams({ action: 'login', login, pass: password }).toString(),
    });
    refuseIfDown(answer);
    refuseIfCaptcha(answer);

    // The next step arrives as JSON, or as a redirect the way a browser gets
    // it. A redirect that carries ?error= is a refusal, not a step.
    let next = isRedirect(answer) && !/[?&]error=/.test(answer.location ?? '') ? answer.location : null;
    if (!next) {
      const body = json(answer);
      if (!body) throw new LibrusError('unavailable', `sign-in form: ${describe(answer)}`);
      if (typeof body.goTo !== 'string') throw new LibrusError('credentials', 'sign-in refused');
      next = body.goTo;
    }

    refuseIfCaptcha(await this.follow(librusUrl(next, answer.url)));
  }

  /** One record from the gateway. Only a working session gets an answer. */
  async read(endpoint: 'Me' | 'Classes' | 'Schools'): Promise<Json> {
    const answer = await this.follow(new URL(`${GATEWAY}/${endpoint}`), { Accept: 'application/json' });
    refuseIfDown(answer);
    // 403 and 404 mean this account has no such record: a teacher has no class.
    if (answer.status === 403 || answer.status === 404) return {};
    const body = answer.status === 200 ? json(answer) : null;
    if (!body) throw new LibrusError('unavailable', `${endpoint}: ${describe(answer)}`);
    return body;
  }

  /** Best effort, and nobody waits for it: the cookies are forgotten either way. */
  signOut(): void {
    void this.request(new URL(PORTAL_LOGOUT)).catch(() => undefined);
  }
}

const refuseIfDown = (answer: Answer): void => {
  if (answer.status === 429) throw new LibrusError('busy', describe(answer));
  if (answer.status >= 500) throw new LibrusError('unavailable', describe(answer));
};

const refuseIfCaptcha = (answer: Answer): void => {
  if (/captcha/i.test(answer.body)) throw new LibrusError('captcha', describe(answer));
};

// --- reading the answers --------------------------------------------------------

type Json = Record<string, unknown>;

const json = (answer: Answer): Json | null => {
  try {
    const parsed: unknown = JSON.parse(answer.body);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Json) : null;
  } catch {
    return null;
  }
};

const record = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});

const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

/** The account groups Librus gives to parents. */
const PARENT_GROUPS = new Set(['5', '6']);

/**
 * `Me` holds two people: `User` is the student the register is about, and
 * `Account` is whoever signed in. On a student's own account they are the
 * same person; on a parent's they are not.
 */
const isStudentAccount = (account: Json, user: Json): boolean => {
  if (PARENT_GROUPS.has(text(account.GroupId))) return false;
  // First given name only, in case one of the two carries the middle name.
  const who = (person: Json): string =>
    `${text(person.FirstName).split(/\s+/)[0]} ${text(person.LastName)}`.trim().toLocaleLowerCase('pl');
  return who(user) !== '' && (who(account) === '' || who(account) === who(user));
};

export const parsePerson = (typedLogin: string, me: Json, classes: Json, schools: Json): LibrusPerson => {
  const person = record(me.Me);
  const account = record(person.Account);
  const user = record(person.User);
  const schoolClass = record(classes.Class);
  const yearEnd = text(schoolClass.EndSchoolYear).slice(0, 10);

  return {
    login: (text(account.Login) || typedLogin.trim()).toLowerCase(),
    firstName: text(user.FirstName),
    lastName: text(user.LastName),
    className: `${text(schoolClass.Number)}${text(schoolClass.Symbol)}`,
    schoolName: text(record(schools.School).Name),
    yearEnd: Number.isNaN(Date.parse(yearEnd)) ? null : yearEnd,
    isStudent: isStudentAccount(account, user),
  };
};

/** Signs in, reads who this is, signs out. Throws LibrusError and nothing else. */
export const readLibrusPerson = async (login: string, password: string): Promise<LibrusPerson> => {
  const session = new LibrusSession();
  await session.signIn(login, password);
  try {
    const me = await session.read('Me');
    const classes = await session.read('Classes');
    const schools = await session.read('Schools');
    return parsePerson(login, me, classes, schools);
  } finally {
    session.signOut();
  }
};
