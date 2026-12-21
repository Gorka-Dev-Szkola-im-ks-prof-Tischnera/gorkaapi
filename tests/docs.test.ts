import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import {
  DOCS,
  EXAMPLE_LANGS,
  SAMPLE_NAMES,
  docsPage,
  orderedSections,
  renderInline,
  sampleCode,
  type DocsBlock,
  type DocsPage,
} from '../src/lib/docs.js';
import { MINUTE, REGISTRATION_SEND_IP_RULES } from '../src/lib/ratelimit.js';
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

  it('states every send limit in the limits table, the per-IP minute included', () => {
    // The school's whole NAT shares the IP rules, so an app author debugging
    // a 429 needs both of them, not just the hourly one.
    for (const rule of REGISTRATION_SEND_IP_RULES) {
      const perMinute = rule.windowMs === MINUTE;
      expect(JSON.stringify(DOCS.pl)).toContain(`${rule.limit} ${perMinute ? 'na minutę' : 'na godzinę'}`);
      expect(JSON.stringify(DOCS.en)).toContain(`${rule.limit} ${perMinute ? 'a minute' : 'an hour'}`);
    }
  });

  it('ships every sample it refers to, and none it does not', () => {
    for (const name of SAMPLE_NAMES) {
      expect(sampleCode(name, 'https://gorkaapi.pl').length, name).toBeGreaterThan(20);
    }
    const used = new Set(JSON.stringify(DOCS).match(/"sample":"[^"]+"/g));
    expect(used.size).toBe(SAMPLE_NAMES.length);
  });

  it('ships no client id or secret that looks real', () => {
    // The samples are public on /docs and in the repo. A value with the exact
    // shape the server mints reads as a live credential to secret scanners and
    // teaches students to paste real secrets into examples.
    for (const name of SAMPLE_NAMES) {
      const code = sampleCode(name, 'https://gorkaapi.pl');
      expect(code, name).not.toMatch(/app_[0-9a-f]{24}/);
      expect(code, name).not.toMatch(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{40,}(?![A-Za-z0-9_-])/);
    }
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

  it('puts every section in exactly one sidebar group, in both languages', () => {
    for (const page of [DOCS.pl, DOCS.en]) {
      const grouped = page.groups.flatMap((group) => group.ids).sort();
      expect(grouped).toEqual(page.sections.map((section) => section.id).sort());
      expect(orderedSections(page)).toHaveLength(page.sections.length);
    }
  });

  it('has a heading for every language button to land on', () => {
    const ids = DOCS.en.sections.flatMap((section) =>
      section.blocks.flatMap((block) => (block.kind === 'h3' && block.id ? [block.id] : [])),
    );
    for (const lang of EXAMPLE_LANGS) expect(ids).toContain(lang.id);
  });

  it('never tells anyone to put the secret in the browser', () => {
    // The React example is the one most likely to be "simplified" into a
    // front-end token exchange. It must keep talking to its own backend.
    expect(sampleCode('react-app.jsx', 'x')).not.toMatch(/token_endpoint|client_secret|CLIENT_SECRET/);
  });
});

describe('the AI section', () => {
  it('gives every language a prompt that names the skill and keeps the secret out of the chat', () => {
    for (const lang of ['pl', 'en'] as const) {
      const section = docsPage(lang, 'https://gorkaapi.pl').sections.find((s) => s.id === 'ai');
      const prompt = section?.blocks.find((block) => block.kind === 'prompt');
      expect(prompt?.kind, lang).toBe('prompt');
      if (prompt?.kind !== 'prompt') continue;
      expect(prompt.text).toContain('https://gorkaapi.pl/brand/gorkaapi/SKILL.md');
      expect(prompt.text).toContain('https://gorkaapi.pl/dev/apps');
      expect(prompt.text).toContain('client_secret');
      // The user's own preference for this project: no em dashes in copy.
      expect(JSON.stringify(section)).not.toContain('\u2014');
    }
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
      // Coloured on the server, and still exactly the sample underneath.
      expect(html).toContain(
        `<span class="tok-k">const</span> ISSUER = <span class="tok-s">&#39;${server.url}&#39;</span>;`,
      );
      expect(html).not.toContain('{{ISSUER}}');
      expect(html).not.toMatch(/<script/i);

      // Exactly one checked radio per tab group, so each group opens on a panel.
      const groups = new Set([...html.matchAll(/name="(tabs-[^"]+)"/g)].map((m) => m[1]));
      expect(groups.size).toBe(4);
      expect((html.match(/\schecked\s*\/>/g) ?? []).length).toBe(groups.size);

      // Every id on the page is unique, or the labels would switch the wrong tab.
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);

      // The button preview is the real button, from the file students download.
      expect(html).toContain('href="/brand/gorka-button.css?v=');
      expect(html).toContain('class="gorka-btn gorka-btn--lime"');
      expect(html).toContain('href="/brand/gorkaapi-button.zip" download');

      // The AI section: a prompt that sends the agent to this server's skill,
      // selectable in one click, and the skill itself to download.
      expect(html).toContain('id="ai"');
      expect(html).toContain('class="docs__file docs__prompt"');
      expect(html).toContain(`${server.url}/brand/gorkaapi/SKILL.md`);
      expect(html).toContain('href="/brand/gorkaapi.zip" download');
      expect(html).toContain('href="#ai"');

      // Every in-page link lands somewhere: sidebar, tiles, language buttons.
      for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) {
        expect(ids, `#${target}`).toContain(target);
      }
    }
  });
});
