import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { zip } from '../src/lib/zip.js';
import { BRAND_FILES, SKILL_REFERENCES, brandFile, skillReference, skillZip } from '../src/routes/brand.js';
import { startTestServer, type TestServer } from './helpers/server.js';

const hasUnzip = (() => {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('the zip writer', () => {
  it.skipIf(!hasUnzip)('writes an archive unzip can test and extract byte for byte', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gorka-zip-'));
    try {
      const png = readFileSync(new URL('../src/brand/gorka-mark.png', import.meta.url));
      const archive = join(dir, 'a.zip');
      writeFileSync(archive, zip([
        { name: 'kit/ąę.txt', data: Buffer.from('zażółć\n') },
        { name: 'kit/assets/mark.png', data: png },
      ]));
      execFileSync('unzip', ['-tq', archive]);
      execFileSync('unzip', ['-q', archive, '-d', join(dir, 'out')]);
      expect(readFileSync(join(dir, 'out/kit/ąę.txt'), 'utf8')).toBe('zażółć\n');
      expect(readFileSync(join(dir, 'out/kit/assets/mark.png')).equals(png)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the button kit', () => {
  it('names this server in the skill and the stylesheet', () => {
    const skill = brandFile('gorkaapi-button/SKILL.md', 'https://gorkaapi.pl').toString('utf8');
    expect(skill).toMatch(/^---\nname: gorkaapi-button\ndescription: .+\n---\n/);
    expect(skill).toContain('https://gorkaapi.pl/docs#examples');
    expect(skill).not.toContain('{{ISSUER}}');
    expect(brandFile('gorka-button.css', 'https://gorkaapi.pl').toString('utf8')).toContain(
      'https://gorkaapi.pl/brand/gorka-button.css',
    );
  });

  it('keeps every class it documents in the stylesheet', () => {
    // The skill and the docs both promise these. A rename in the CSS alone
    // would leave students with buttons that silently lose their style.
    const css = brandFile('gorka-button.css', 'x').toString('utf8');
    const skill = brandFile('gorkaapi-button/SKILL.md', 'x').toString('utf8');
    for (const name of ['light', 'lime', 'sm', 'block', 'icon', 'pop']) {
      expect(css).toContain(`.gorka-btn--${name}`);
      expect(skill).toContain(`gorka-btn--${name}`);
    }
    expect(css).toContain('.gorka-btn__mark');
    expect(css).toContain("[aria-busy='true']");
    expect(css).toContain('prefers-reduced-motion: no-preference');
  });

  it('packs the skill folder with all of its files', () => {
    const archive = skillZip('gorkaapi-button', 'https://gorkaapi.pl').toString('latin1');
    for (const name of [
      'gorkaapi-button/SKILL.md',
      'gorkaapi-button/assets/gorka-button.css',
      'gorkaapi-button/assets/gorka-mark.png',
      'gorkaapi-button/assets/gorka-logo.png',
    ]) {
      expect(archive).toContain(name);
    }
  });
});

describe('the gorkaapi skill', () => {
  const skill = brandFile('gorkaapi/SKILL.md', 'https://gorkaapi.pl').toString('utf8');

  it('is a skill agents can load, naming this server', () => {
    expect(skill).toMatch(/^---\nname: gorkaapi\ndescription: .+\n---\n/);
    expect(skill).toContain('https://gorkaapi.pl/.well-known/openid-configuration');
    expect(skill).toContain('https://gorkaapi.pl/dev/apps');
    expect(skill).not.toContain('{{ISSUER}}');
  });

  it('points only at reference files it ships, and ships every one it points at', () => {
    // An agent told to open a file that is not in the folder will write the
    // OAuth flow from memory instead, which is what the skill is there to stop.
    for (const name of SKILL_REFERENCES) expect(skill, name).toContain(`\`${name}\``);
    // Bare file names in backticks are references, except where they say
    // which file in the student's project the code goes into.
    const destinations = ['server.mjs', 'index.php', 'app.py', 'vite.config.js', 'gorka-popup.js'];
    const named = [...skill.matchAll(/`([\w.-]+\.(?:mjs|jsx|js|ts|tsx|php|py|sql))`/g)].map((m) => m[1] ?? '');
    expect(named.length).toBeGreaterThan(10);
    for (const name of named) {
      if (!destinations.includes(name)) expect(SKILL_REFERENCES as readonly string[], name).toContain(name);
    }
  });

  it('serves the reference code straight from the docs samples', () => {
    expect(skillReference('express.mjs', 'https://gorkaapi.pl')?.toString('utf8')).toContain(
      "const ISSUER = 'https://gorkaapi.pl';",
    );
    // The button rules ride along without a second front matter block.
    const button = skillReference('button.md', 'https://gorkaapi.pl')?.toString('utf8') ?? '';
    expect(button.startsWith('# GorkaAPI sign-in button')).toBe(true);
    expect(skillReference('../../config.ts', 'x')).toBeNull();
    expect(skillReference('env', 'x')).toBeNull();
  });

  it('never tells the agent to take the secret anywhere near the browser', () => {
    expect(skill).toMatch(/Never ask for the secret in the chat/);
    expect(skill).toContain('NEXT_PUBLIC_');
    expect(skill).toContain('S256');
  });

  it('packs the skill folder with its references and assets', () => {
    const archive = skillZip('gorkaapi', 'https://gorkaapi.pl').toString('latin1');
    for (const name of [
      'gorkaapi/SKILL.md',
      'gorkaapi/reference/button.md',
      ...SKILL_REFERENCES.map((ref) => `gorkaapi/reference/${ref}`),
      'gorkaapi/assets/gorka-button.css',
      'gorkaapi/assets/gorka-mark.png',
      'gorkaapi/assets/gorka-logo.png',
    ]) {
      expect(archive).toContain(name);
    }
    // Exactly one SKILL.md, or the agent would register two skills.
    expect(archive.match(/SKILL\.md/g)?.length).toBe(2); // local header + central directory
  });

  it.skipIf(!hasUnzip)('unzips into a folder that matches what the docs serve', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gorka-skill-'));
    try {
      const archive = join(dir, 'gorkaapi.zip');
      writeFileSync(archive, skillZip('gorkaapi', 'https://gorkaapi.pl'));
      execFileSync('unzip', ['-q', archive, '-d', join(dir, 'out')]);
      expect(readFileSync(join(dir, 'out/gorkaapi/SKILL.md'), 'utf8')).toBe(skill);
      expect(readFileSync(join(dir, 'out/gorkaapi/reference/python.py'), 'utf8')).toContain('https://gorkaapi.pl');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('GET /brand', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
    await prisma.$disconnect();
  });

  it('serves every kit file so other sites can load it', async () => {
    for (const [name, file] of Object.entries(BRAND_FILES)) {
      const response = await fetch(`${server.url}/brand/${name}`);
      expect(response.status, name).toBe(200);
      expect(response.headers.get('content-type')?.split(';')[0], name).toBe(file.type.split(';')[0]);
      // The point of /brand: a student's app on another origin may show these.
      expect(response.headers.get('cross-origin-resource-policy'), name).toBe('cross-origin');
    }

    const css = await (await fetch(`${server.url}/brand/gorka-button.css`)).text();
    expect(css).toContain(`${server.url}/brand/gorka-button.css`);
  });

  it('hands out both skills as zip downloads', async () => {
    for (const skill of ['gorkaapi-button', 'gorkaapi']) {
      const response = await fetch(`${server.url}/brand/${skill}.zip`);
      expect(response.status, skill).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/zip');
      expect(response.headers.get('content-disposition')).toContain(`${skill}.zip`);
      const body = Buffer.from(await response.arrayBuffer());
      expect(body.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
    }
  });

  it('serves every reference file the skill names, as text', async () => {
    for (const name of [...SKILL_REFERENCES, 'button.md']) {
      const response = await fetch(`${server.url}/brand/gorkaapi/reference/${name}`);
      expect(response.status, name).toBe(200);
      expect(response.headers.get('content-type'), name).toMatch(/^text\/(plain|markdown); charset=utf-8/);
      expect(response.headers.get('cross-origin-resource-policy'), name).toBe('cross-origin');
      expect(await response.text(), name).not.toContain('{{ISSUER}}');
    }
    const missing = await fetch(`${server.url}/brand/gorkaapi/reference/env`);
    expect(missing.status).toBe(404);
  });
});
