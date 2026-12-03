// Generuje propozycja001.pdf z index.html: node docs/propozycja001/build-pdf.cjs
const { chromium } = require('playwright');
const path = require('node:path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('file://' + path.join(__dirname, 'index.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: path.join(__dirname, 'propozycja001.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
})();
