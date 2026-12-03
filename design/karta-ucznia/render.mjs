/* global document */
// Renders the student card and proposal 003 from the HTML sources here.
//
//   node design/karta-ucznia/render.mjs
//
// Needs Playwright with Chromium (not a project dependency). A tiny static
// server maps / to src/public, so fonts and images load from the same paths
// as on the site, and /design/ to this folder.
//
// Writes:
//   src/public/propozycje/propozycja003.pdf       the proposal, A4
//   src/public/propozycje/karta-ucznia-druk.pdf   print file, 2 pages, 2 mm bleed
//   src/public/propozycje/karta/przod.png         card front for the 3D preview
//   src/public/propozycje/karta/tyl.png           card back for the 3D preview

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '../..');
const pub = join(root, 'src/public');
const out = join(pub, 'propozycje');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.startsWith('/design/')
    ? join(here, normalize(path.slice('/design/'.length)))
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
  // Card PNGs: the trimmed card with transparent rounded corners, ~384 dpi.
  {
    const page = await browser.newPage({ deviceScaleFactor: 4 });
    await page.goto(`${base}/design/karta.html`);
    await page.evaluate(() => (document.documentElement.classList.add('shot'), document.body.classList.add('shot')));
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#front .trim').screenshot({ path: join(out, 'karta/przod.png'), omitBackground: true });
    await page.locator('#back .trim').screenshot({ path: join(out, 'karta/tyl.png'), omitBackground: true });
    await page.close();
  }

  // Print file: one face per page, full bleed, square corners (the die cuts them).
  {
    const page = await browser.newPage();
    await page.goto(`${base}/design/karta.html`);
    await page.evaluate(() => document.body.classList.add('print'));
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({
      path: join(out, 'karta-ucznia-druk.pdf'),
      width: '89.6mm',
      height: '58mm',
      printBackground: true,
      preferCSSPageSize: true,
    });
    await page.close();
  }

  // The proposal itself.
  {
    const page = await browser.newPage();
    await page.goto(`${base}/design/propozycja003.html`);
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: join(out, 'propozycja003.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log('rendered propozycja003.pdf, karta-ucznia-druk.pdf, karta/przod.png, karta/tyl.png');
