import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ejs from 'ejs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { startTestServer, type TestServer } from './helpers/server.js';

const VIEWS = 'src/views';

const everyTemplate = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return everyTemplate(path);
    return entry.name.endsWith('.ejs') ? [path] : [];
  });

/**
 * A template with a syntax error only fails when someone actually reaches that
 * page. That is how a stray `<%-` inside an EJS comment shipped and turned the
 * second step of registration into a 500 for every student.
 */
describe('every template compiles', () => {
  const templates = everyTemplate(VIEWS);

  it('finds the views', () => {
    expect(templates.length).toBeGreaterThan(8);
  });

  it.each(templates)('%s parses', (path) => {
    const source = readFileSync(path, 'utf8');
    expect(() => ejs.compile(source, { filename: path })).not.toThrow();
  });
});

/**
 * The school email field is the one piece of markup that changes shape with
 * the configuration, and the page it sits on has no script to fall back on,
 * so both shapes are rendered here rather than trusted.
 */
describe('the school email field', () => {
  const render = (domain: string | null): string =>
    ejs.render(
      readFileSync(join(VIEWS, 'partials/email-field.ejs'), 'utf8'),
      {
        t: (key: string) => key,
        id: 'email',
        name: 'email',
        label: 'School email',
        value: '',
        domain,
      },
      { filename: join(VIEWS, 'partials/email-field.ejs') },
    );

  it('prints the one domain beside the box and asks only for the local part', () => {
    const html = render('lo2rabka.nowotarski.edu.pl');
    expect(html).toContain('@lo2rabka.nowotarski.edu.pl');
    expect(html).toContain('placeholder="email.placeholder"');
    expect(html).toContain('aria-describedby="email-domain"');
    expect(html).toContain('type="text"');
  });

  it('falls back to a whole address when several domains are allowed', () => {
    const html = render(null);
    expect(html).toContain('type="email"');
    expect(html).not.toContain('combo');
  });
});

describe('a page heading', () => {
  it('colours the word between asterisks and escapes everything', () => {
    const file = join(VIEWS, 'partials/heading.ejs');
    const render = (text: string): string => ejs.render(readFileSync(file, 'utf8'), { text }, { filename: file });
    expect(render('Zaloguj *się*')).toContain('<h1>Zaloguj <em>się</em></h1>');
    expect(render('*<b>*')).toContain('<h1><em>&lt;b&gt;</em></h1>');
  });
});

describe('every page renders', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
    await prisma.$disconnect();
  });

  // path -> the statuses that mean "this page is working"
  const pages: [string, number[]][] = [
    ['/', [200]],
    ['/login', [200]],
    ['/register', [200]],
    ['/register/code?email=jan.kowalski%40school.pl', [200]],
    ['/register/profile', [303]],
    ['/forgot-password', [200]],
    ['/reset-password?token=whatever', [200]],
    ['/account', [302, 303]],
    ['/dev/apps', [303]],
    ['/zgloszenia', [303]],
    ['/zgloszenia/nowe', [200]],
    ['/panel', [302, 303]],
    ['/account/nauczyciel', [302, 303]],
    ['/account/email', [302, 303]],
    ['/account/weryfikacja', [302, 303]],
    ['/login/code', [303]],
    ['/terms', [200]],
    ['/privacy', [200]],
    ['/cookies', [200]],
    ['/accessibility', [200]],
    ['/docs', [200]],
    ['/nie-ma-takiej-strony', [404]],
  ];

  it.each(pages)('%s renders without a server error', async (path, allowed) => {
    for (const lang of ['pl', 'en']) {
      const url = `${server.url}${path}${path.includes('?') ? '&' : '?'}lang=${lang}`;
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { accept: 'text/html' },
      });
      expect(response.status, `${path} (${lang}) returned ${response.status}`).toBeLessThan(500);
      expect(allowed, `${path} (${lang}) returned ${response.status}`).toContain(response.status);
    }
  });

  it('sends people building with AI from the front page to the skill', async () => {
    for (const [lang, label] of [
      ['pl', 'Skopiuj skill dla AI'],
      ['en', 'Copy the AI skill'],
    ] as const) {
      const html = await (await fetch(`${server.url}/?lang=${lang}`, { headers: { accept: 'text/html' } })).text();
      expect(html).toMatch(/<a class="btn-secondary btn-secondary--ai" href="\/docs#ai">/);
      expect(html).toContain(label);
    }
  });

  it('serves Polish by default and English on request', async () => {
    const polish = await fetch(`${server.url}/login`, { headers: { accept: 'text/html' } });
    expect(await polish.text()).toContain('Zaloguj się');

    const english = await fetch(`${server.url}/login?lang=en`, { headers: { accept: 'text/html' } });
    const html = await english.text();
    expect(html).toContain('Sign in');
    expect(html).toContain('lang="en"');
  });
});
