import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import {
  DOCS,
  SAMPLE_NAMES,
  docsPage,
  renderInline,
  sampleCode,
  type DocsBlock,
  type DocsPage,
} from '../src/lib/docs.js';
import { startTestServer, type TestServer } from './helpers/server.js';

const shape = (page: DocsPage): string[] =>
  page.sections.flatMap((section) => [
    section.id,
    ...section.blocks.map((block: DocsBlock) => {
      if (block.kind === 'tabs') return `tabs:${block.id}:${block.tabs.map((tab) => tab.id).join(',')}`;
      if (block.kind === 'table') return `table:${block.head.length}x${block.rows.length}`;
      if (block.kind === 'ul' || block.kind === 'ol') return `${block.kind}:${block.items.length}`;
      if (block.kind === 'code') return `code:${block.file.sample}`;
      return block.kind;
    }),
  ]);

describe('the docs content', () => {
  it('has the same sections and blocks in both languages', () => {
    // A section added in one language only would ship half translated.
    expect(shape(DOCS.en)).toEqual(shape(DOCS.pl));
  });

  it('ships every sample it refers to, and none it does not', () => {
    for (const name of SAMPLE_NAMES) {
      expect(sampleCode(name, 'https://gorkaapi.pl').length, name).toBeGreaterThan(20);
    }
    const used = new Set(JSON.stringify(DOCS).match(/"sample":"[^"]+"/g));
    expect(used.size).toBe(SAMPLE_NAMES.length);
  });

  it('fills in the issuer everywhere, in prose and in code', () => {
    const page = docsPage('en', 'https://gorkaapi.pl');
    expect(JSON.stringify(page)).not.toContain('{{ISSUER}}');
    expect(JSON.stringify(page)).toContain('https://gorkaapi.pl/session/end');
    for (const name of SAMPLE_NAMES) {
      expect(sampleCode(name, 'https://gorkaapi.pl')).not.toContain('{{ISSUER}}');
    }
    expect(sampleCode('express.mjs', 'https://gorkaapi.pl')).toContain("const ISSUER = 'https://gorkaapi.pl';");
  });

  it('never tells anyone to put the secret in the browser', () => {
    // The React example is the one most likely to be "simplified" into a
    // front-end token exchange. It must keep talking to its own backend.
    expect(sampleCode('react-app.jsx', 'x')).not.toMatch(/token_endpoint|client_secret|CLIENT_SECRET/);
  });
});

describe('inline markup', () => {
  it('turns backticks into code and escapes everything', () => {
    expect(renderInline('use `<script>` & <b>')).toBe('use <code>&#60;script&#62;</code> &#38; &#60;b&#62;');
  });

  it('links only to this site, anchors and https', () => {
    expect(renderInline('[apps](/dev/apps)')).toBe('<a href="/dev/apps">apps</a>');
    expect(renderInline('[up](#top)')).toBe('<a href="#top">up</a>');
    expect(renderInline('[x](javascript:alert(1))')).not.toContain('<a');
    expect(renderInline('[x](//evil.example)')).not.toContain('<a');
  });
});

describe('GET /docs', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
    await prisma.$disconnect();
  });

  it('renders both languages with working tabs and this server as the issuer', async () => {
    for (const [lang, heading] of [
      ['pl', 'Dokumentacja API'],
      ['en', 'API documentation'],
    ] as const) {
      const response = await fetch(`${server.url}/docs?lang=${lang}`, { headers: { accept: 'text/html' } });
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain(heading);
      expect(html).toContain(`const ISSUER = &#39;${server.url}&#39;;`);
      expect(html).not.toContain('{{ISSUER}}');
      expect(html).not.toMatch(/<script/i);

      // Exactly one checked radio per tab group, so each group opens on a panel.
      const groups = new Set([...html.matchAll(/name="(tabs-[^"]+)"/g)].map((m) => m[1]));
      expect(groups.size).toBe(3);
      expect((html.match(/\schecked\s*\/>/g) ?? []).length).toBe(groups.size);

      // Every id on the page is unique, or the labels would switch the wrong tab.
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
