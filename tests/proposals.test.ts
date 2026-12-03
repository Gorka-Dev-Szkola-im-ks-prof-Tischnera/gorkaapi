import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_CSP, PREVIEWS, PROPOSALS, activeProposals } from '../src/routes/proposals.js';
import { startTestServer, type TestServer } from './helpers/server.js';

describe('proposal short links', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });

  it.each(Object.entries(PROPOSALS).map(([slug, p]) => [slug, p.file]))('/%s opens %s inline without the site CSP', async (slug, file) => {
    const res = await fetch(`${server.url}/${slug}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(`inline; filename="${file}"`);
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it.each(Object.keys(PREVIEWS))('%s serves the preview page with scripts from our origin only', async (path) => {
    const res = await fetch(`${server.url}${path}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('content-security-policy')).toBe(PREVIEW_CSP);
    expect(PREVIEW_CSP).toContain("script-src 'self'");
    expect(PREVIEW_CSP).not.toContain('unsafe');
  });

  it('serves everything the card preview loads', async () => {
    const html = await (await fetch(`${server.url}/propozycja003/karta`)).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
    expect(assets).toContain('/propozycje/karta/karta3d.js');
    expect(assets).toContain('/propozycje/karta/przod.png');
    for (const asset of assets) {
      const res = await fetch(`${server.url}${asset}`);
      expect(res.status, asset).toBe(200);
    }
  });

  it.each(['/propozycje', '/propozycje/'])('%s lists every active proposal with its cover and links', async (path) => {
    const res = await fetch(`${server.url}${path}`, { redirect: 'manual' });
    expect(res.status).toBe(200);
    const html = await res.text();
    const active = activeProposals();
    expect(active.length).toBeGreaterThan(0);
    for (const p of active) {
      expect(html).toContain(`href="/${p.slug}"`);
      expect(html).toContain(`/propozycje/okladki/${p.slug}.jpg`);
      if ('preview' in p && p.preview) expect(html).toContain(`href="${p.preview.href}"`);
      const cover = await fetch(`${server.url}/propozycje/okladki/${p.slug}.jpg`);
      expect(cover.status).toBe(200);
    }
  });
});
