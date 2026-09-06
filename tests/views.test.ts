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
    ['/terms', [200]],
    ['/privacy', [200]],
    ['/cookies', [200]],
    ['/accessibility', [200]],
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

  it('serves Polish by default and English on request', async () => {
    const polish = await fetch(`${server.url}/login`, { headers: { accept: 'text/html' } });
    expect(await polish.text()).toContain('Zaloguj się');

    const english = await fetch(`${server.url}/login?lang=en`, { headers: { accept: 'text/html' } });
    const html = await english.text();
    expect(html).toContain('Sign in');
    expect(html).toContain('lang="en"');
  });
});
