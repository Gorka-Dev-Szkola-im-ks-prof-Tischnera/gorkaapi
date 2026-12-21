/* global document, getComputedStyle */
// Bakes every blurred box-shadow on a page into a transparent PNG before
// page.pdf(), for the proposal render scripts:
//
//   import { bakeShadows } from '../shadows.mjs';
//   await bakeShadows(browser, page);
//   await page.pdf(...);
//
// Why: Chromium writes a blurred CSS shadow into the PDF as a fill of the
// shadow colour under a luminosity soft mask. The PDF viewer on iPhone, iPad
// and Mac (Safari, Files, Preview) skips that mask and draws the fill as a
// plain grey box around every card. A picture with transparency is written
// as an image with its own alpha channel, which every viewer draws right.
//
// How: for each element with an outer blurred shadow, the shadow alone is
// drawn on a transparent page, from a box moved far off screen so that
// nothing is cut out under it, and saved as a PNG. The PNG goes into the
// page as an <x-shadow> right before the element, with the element's
// position, size and rotation, and the blurred shadow is taken off the
// element. Hard shadows (no blur) and inset ones stay as they are: Chromium
// draws those as plain vector shapes.
//
// Limits: the element and its offset parent must not sit inside a rotated
// or zoomed box, and a blurred shadow on ::before or ::after is refused.

const SCALE = 2; // device pixels per CSS pixel, about 190 dpi: plenty for a blur
const FAR = 4000; // how far off screen the source box goes, in CSS pixels

export async function bakeShadows(browser, page) {
  await page.emulateMedia({ media: 'print' });

  const found = await page.evaluate(() => {
    const parse = (value) =>
      value === 'none'
        ? []
        : value.split(/,(?![^(]*\))/).map((raw) => {
            const text = raw.trim();
            const color = text.match(/rgba?\([^)]*\)/)?.[0] ?? 'rgba(0, 0, 0, 0)';
            const [x = 0, y = 0, blur = 0, spread = 0] = text
              .replace(color, '')
              .replace('inset', '')
              .trim()
              .split(/\s+/)
              .map(parseFloat);
            return { text, color, x, y, blur, spread, inset: /\binset\b/.test(text) };
          });

    const pseudo = [];
    const list = [];
    for (const el of document.querySelectorAll('body *')) {
      for (const which of ['::before', '::after']) {
        if (parse(getComputedStyle(el, which).boxShadow).some((s) => !s.inset && s.blur > 0)) {
          pseudo.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')}${which}`);
        }
      }
      const cs = getComputedStyle(el);
      const shadows = parse(cs.boxShadow);
      const soft = shadows.filter((s) => !s.inset && s.blur > 0);
      if (!soft.length || !el.offsetParent) continue;

      // untransformed box, measured with the element's own transforms off
      const saved = ['rotate', 'translate', 'scale', 'transform'].map((p) => [p, el.style[p]]);
      for (const [p] of saved) el.style[p] = 'none';
      const box = el.getBoundingClientRect();
      for (const [p, v] of saved) el.style[p] = v;
      const parent = el.offsetParent;
      const pbox = parent.getBoundingClientRect();

      const margin = Math.ceil(Math.max(...soft.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + Math.max(s.spread, 0)))) + 4;
      const id = String(list.length);
      el.dataset.bakedShadow = id;
      list.push({
        id,
        left: box.left - pbox.left - parent.clientLeft,
        top: box.top - pbox.top - parent.clientTop,
        width: box.width,
        height: box.height,
        margin,
        radius: cs.borderRadius,
        soft,
        keep: shadows.filter((s) => !soft.includes(s)).map((s) => s.text).join(', ') || 'none',
      });
    }
    return { list, pseudo };
  });

  if (found.pseudo.length) {
    throw new Error(`blurred shadow on a pseudo-element, give it to a real element: ${found.pseudo.join(', ')}`);
  }

  const canvas = await browser.newPage({ deviceScaleFactor: SCALE });
  const shots = [];
  try {
    for (const s of found.list) {
      const w = s.width + 2 * s.margin;
      const h = s.height + 2 * s.margin;
      // the box sits FAR to the left; each shadow is pushed back by the same
      // amount, so only the shadow lands on the canvas, whole, with no hole
      const shift = FAR + s.width + s.margin;
      const shadow = s.soft.map((x) => `${x.color} ${x.x + shift}px ${x.y}px ${x.blur}px ${x.spread}px`).join(', ');
      await canvas.setViewportSize({ width: Math.ceil(w), height: Math.ceil(h) });
      await canvas.setContent(
        `<style>html, body { margin: 0; background: transparent; }
          div { position: absolute; left: ${-(FAR + s.width)}px; top: ${s.margin}px; width: ${s.width}px; height: ${s.height}px; border-radius: ${s.radius}; box-shadow: ${shadow}; }</style><div></div>`,
      );
      const png = await canvas.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
      shots.push({ ...s, url: `data:image/png;base64,${png.toString('base64')}` });
    }
  } finally {
    await canvas.close();
  }

  await page.evaluate((shots) => {
    for (const s of shots) {
      const el = document.querySelector(`[data-baked-shadow="${s.id}"]`);
      const cs = getComputedStyle(el);
      if (cs.position === 'static') el.style.position = 'relative';
      const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
      const sh = document.createElement('x-shadow');
      Object.assign(sh.style, {
        position: 'absolute',
        display: 'block',
        left: `${s.left - s.margin}px`,
        top: `${s.top - s.margin}px`,
        width: `${s.width + 2 * s.margin}px`,
        height: `${s.height + 2 * s.margin}px`,
        zIndex: cs.zIndex,
        rotate: cs.rotate,
        translate: cs.translate,
        scale: cs.scale,
        transform: cs.transform,
        transformOrigin: `${ox + s.margin}px ${oy + s.margin}px`,
        background: `url(${s.url}) 0 0 / 100% 100% no-repeat`,
        pointerEvents: 'none',
      });
      el.before(sh);
      el.style.boxShadow = s.keep;
    }
  }, shots);

  return found.list.length;
}
