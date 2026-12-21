/* global document */
// Renders proposal 002 (Gazetka Górka) from propozycja002.html in this folder.
//
//   node design/gazetka/render.mjs
//
// Needs Playwright with Chromium (not a project dependency). A tiny static
// server serves this folder, so fonts, screenshots and the QR load locally.
//
// Writes:
//   src/public/propozycje/propozycja002.pdf          the proposal, A4, 4 pages
//   src/public/propozycje/okladki/propozycja002.jpg  cover thumbnail, 640 px wide

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '../..');
const out = join(root, 'src/public/propozycje');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(here, normalize(path));
  if (!file.startsWith(here) || !existsSync(file) || !statSync(file).isFile()) {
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
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 640 / 794 });
  await page.goto(`${base}/propozycja002.html`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: join(out, 'propozycja002.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await page.locator('.page').first().screenshot({ path: join(out, 'okladki/propozycja002.jpg'), type: 'jpeg', quality: 82 });
  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('rendered propozycja002.pdf, okladki/propozycja002.jpg');
