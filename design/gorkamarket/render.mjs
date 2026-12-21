/* global document */
// Renders proposal 005 (GórkaMarket) from propozycja005.html.
//
//   node design/gorkamarket/render.mjs
//
// Needs Playwright with Chromium (not a project dependency). A tiny static
// server maps / to src/public, so DM Mono and the Archivo font load from the
// same paths as on the site, /brand/ to src/brand, for the mark on the
// "Zaloguj przez GorkaAPI" button, and /design/ to the design folder.
//
// Blurred shadows are baked into pictures first (see ../shadows.mjs): drawn
// live, the PDF viewer on iPhone, iPad and Mac shows them as grey boxes.
//
// Writes src/public/propozycje/propozycja005.pdf.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeShadows } from '../shadows.mjs';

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
  '.webp': 'image/webp',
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
  await page.goto(`${base}/design/gorkamarket/propozycja005.html`);
  await page.evaluate(() => document.fonts.ready);
  const baked = await bakeShadows(browser, page);
  console.log(`baked ${baked} blurred shadows`);
  await page.pdf({ path: join(out, 'propozycja005.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('rendered propozycja005.pdf');
