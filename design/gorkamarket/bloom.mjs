// Bakes the grainy backgrounds of proposal 005 into JPEG files in img/.
//
//   node design/gorkamarket/bloom.mjs
//
// The recipe is the GórkaSklep one: SVG fractal noise laid over radial
// gradients with an overlay blend. Drawn live in the PDF, Chromium stores
// every grainy panel as a lossless bitmap of about 2.4 MB, so the panels are
// baked here once, at their size in the proposal, and the page uses the
// JPEG files. Run it again after changing a recipe or a panel's size, then
// render.mjs.
//
// Needs Playwright with Chromium (not a project dependency).

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const img = fileURLToPath(new URL('img/', import.meta.url));

const grain = (id) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='${id}'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23${id})' opacity='0.5'/%3E%3C/svg%3E")`;

// light: cyan bottom left, violet top, magenta bottom right, a pale centre
const LIGHT = `
  background-color: #eaf0f8;
  background-image: ${grain('g')},
    radial-gradient(circle at 64% 40%, rgba(234,240,248,1) 0%, rgba(234,240,248,.5) 34%, rgba(234,240,248,0) 70%),
    radial-gradient(circle at 18% 82%, rgba(34,191,227,.85) 0%, rgba(34,191,227,.4) 24%, rgba(34,191,227,0) 52%),
    radial-gradient(circle at 46% 6%, rgba(124,77,238,.55) 0%, rgba(124,77,238,.26) 30%, rgba(124,77,238,0) 60%),
    radial-gradient(circle at 92% 88%, rgba(229,25,155,.8) 0%, rgba(229,25,155,.36) 22%, rgba(229,25,155,0) 46%);
  background-size: 120px 120px, auto, auto, auto, auto;
  background-blend-mode: overlay, normal, normal, normal, normal;`;

// dark: the shop footer, ink with a cyan and a magenta glow
const DARK = `
  background-color: #12141a;
  background-image: ${grain('h')},
    radial-gradient(circle at 12% 18%, rgba(34,191,227,.5) 0%, rgba(34,191,227,0) 46%),
    radial-gradient(circle at 90% 86%, rgba(229,25,155,.48) 0%, rgba(229,25,155,0) 46%);
  background-size: 120px 120px, auto, auto;
  background-blend-mode: overlay, normal, normal;`;

// name, recipe, width and height in mm (as the panel is in the proposal)
const PANELS = [
  ['bloom-hero', LIGHT, 186, 196],
  ['bloom-why', LIGHT, 182, 42],
  ['dark-queue', DARK, 84, 120],
  ['dark-contact', DARK, 182, 32],
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1.6 });
  for (const [name, recipe, w, h] of PANELS) {
    await page.setContent(`<style>body { margin: 0; } div { width: ${w}mm; height: ${h}mm; ${recipe} }</style><div></div>`);
    await page.locator('div').screenshot({ path: join(img, `${name}.jpg`), type: 'jpeg', quality: 80 });
    console.log(`baked ${name}.jpg`);
  }
} finally {
  await browser.close();
}
