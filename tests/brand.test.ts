import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { zip } from '../src/lib/zip.js';
import { BRAND_FILES, brandFile, skillZip } from '../src/routes/brand.js';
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
    const archive = skillZip('https://gorkaapi.pl').toString('latin1');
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

  it('hands out the skill as a zip download', async () => {
    const response = await fetch(`${server.url}/brand/gorkaapi-button.zip`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-disposition')).toContain('gorkaapi-button.zip');
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
  });
});
