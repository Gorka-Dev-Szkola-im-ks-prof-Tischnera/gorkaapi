import type { Server } from 'node:http';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config.js';

export type TestServer = {
  url: string;
  close(): Promise<void>;
};

/**
 * Boots the real express app. The port is fixed rather than ephemeral because
 * oidc-provider builds its redirect URLs from ISSUER_URL, and the two have to
 * agree for the authorization round trip to come back to us.
 */
export const startTestServer = async (): Promise<TestServer> => {
  const app = await createApp();
  const port = env().PORT;

  const server: Server = await new Promise((resolve, reject) => {
    const s = app.listen(port, () => resolve(s));
    s.on('error', reject);
  });

  return {
    url: env().ISSUER_URL,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
};

/**
 * The smallest cookie jar that can carry a browser-shaped flow: the login
 * session, the oidc-provider session and the interaction cookie all have to
 * survive several redirects for the authorization code to be issued.
 */
export class CookieJar {
  private readonly jar = new Map<string, string>();

  header(): string | undefined {
    if (this.jar.size === 0) return undefined;
    return [...this.jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  absorb(response: Response): void {
    for (const raw of response.headers.getSetCookie()) {
      const [pair = ''] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      // An empty value with an expiry in the past is a deletion.
      if (value === '' || /expires=Thu, 01 Jan 1970/i.test(raw)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }

  async fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const cookie = this.header();
    const response = await fetch(input, {
      ...init,
      redirect: 'manual',
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(cookie ? { cookie } : {}),
      },
    });
    this.absorb(response);
    return response;
  }

  /** Follows redirects by hand so every hop's cookies are captured. */
  async follow(input: string, init: RequestInit = {}, maxHops = 10): Promise<Response> {
    let response = await this.fetch(input, init);
    let hops = 0;
    let current = input;

    while (response.status >= 300 && response.status < 400 && hops < maxHops) {
      const location = response.headers.get('location');
      if (!location) break;
      current = new URL(location, current).toString();
      response = await this.fetch(current, { headers: init.headers as Record<string, string> });
      hops += 1;
    }

    return response;
  }
}

/**
 * Follows redirects, via `jar`, while they stay on this server, starting
 * from `url`, and returns the first that lands somewhere else, typically the
 * client's own `redirect_uri`.
 *
 * A response that stops on a page instead of redirecting was never meant to
 * be the end of the chase, so this throws naming where it stopped rather
 * than continuing: `next.headers.get('location')` is `null` on a page that
 * was not a redirect, and `new URL(null, base)` resolves to `<base>/null`,
 * itself same-origin, so a hand-rolled copy of this loop without an explicit
 * check does not throw there, it hangs until the test times out and reports
 * a timeout instead of the page it actually stopped on.
 */
export const followToClient = async (jar: CookieJar, url: string): Promise<URL> => {
  const home = env().ISSUER_URL;
  let location = new URL(url, home);

  while (location.origin === home) {
    const next = await jar.fetch(location.toString());
    if (next.status < 300 || next.status >= 400) {
      throw new Error(`stopped on a page at ${location.pathname} with status ${next.status}`);
    }
    const nextLocation = next.headers.get('location');
    if (!nextLocation) {
      throw new Error(`redirect at ${location.pathname} carried no Location header`);
    }
    location = new URL(nextLocation, location);
  }

  return location;
};

export const form = (values: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
  body: new URLSearchParams(values).toString(),
});
