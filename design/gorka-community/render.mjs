/* global document */
// Renders proposal 001 (Górka Community) from propozycja001.html.
//
//   node design/gorka-community/render.mjs
//
// Needs Playwright with Chromium (not a project dependency). A tiny static
// server maps / to src/public, so the Górka API logo and the Archivo font load
// from the same paths as on the site, /brand/ to src/brand, for the mark on
// the "Zaloguj przez GorkaAPI" button in the phone mock-up, and /design/ to
// the design folder, so the cover photo is shared with design/karta-ucznia
// instead of copied.
//
// Writes src/public/propozycje/propozycja001.pdf.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = fileURLToPath(new URL('.', import.meta.url));
const design = join(here, '..');
const pub = join(here, '../../src/public');
const brand = join(here, '../../src/brand');
const out = join(pub, 'propozycje');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.startsWith('/design/')
    ? join(design, normalize(path.slice('/design/'.length)))
    : path.startsWith('/brand/')
      ? join(brand, normalize(path.slice('/brand/'.length)))
      : join(pub, normalize(path));
  if (!existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`${base}/design/gorka-community/propozycja001.html`);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: join(out, 'propozycja001.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('rendered propozycja001.pdf');
