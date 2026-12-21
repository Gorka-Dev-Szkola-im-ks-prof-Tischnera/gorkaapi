// Minimal QR encoder: byte mode, versions 1 to 4, error correction L/M/Q/H.
// Checked against design/karta-ucznia/qr.svg (identical modules at level M, mask 5).
const ECC = { L: [-1, 7, 10, 15, 20], M: [-1, 10, 16, 26, 18], Q: [-1, 13, 22, 18, 26], H: [-1, 17, 28, 22, 16] };
const BLK = { L: [-1, 1, 1, 1, 1], M: [-1, 1, 1, 1, 2], Q: [-1, 1, 1, 2, 2], H: [-1, 1, 1, 2, 4] };
const FMT = { L: 1, M: 0, Q: 3, H: 2 };
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26]];
const rawCodewords = (v) => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; } return Math.floor(r / 8); };
const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 0xff; };
const divisor = (d) => { const r = Array(d).fill(0); r[d - 1] = 1; let root = 1; for (let i = 0; i < d; i++) { for (let j = 0; j < d; j++) { r[j] = mul(r[j], root); if (j + 1 < d) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; };
const remainder = (data, div) => { const r = div.map(() => 0); for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => (r[i] ^= mul(c, f))); } return r; };
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

export function encode(text, ecl = 'M', forceMask = -1, minVersion = 1) {
  const bytes = [...Buffer.from(text, 'utf8')];
  let v = minVersion, dataCap;
  for (; v <= 4; v++) { dataCap = rawCodewords(v) - ECC[ecl][v] * BLK[ecl][v]; if (4 + 8 + bytes.length * 8 <= dataCap * 8) break; }
  if (v > 4) throw new Error('too long');
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, dataCap * 8 - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < dataCap * 8; p ^= 0xec ^ 0x11) put(p, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // blocks + interleave
  const nb = BLK[ecl][v], el = ECC[ecl][v], raw = rawCodewords(v), nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
  const div = divisor(el), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) { const dat = data.slice(k, k + shortLen - el + (i < nShort ? 0 : 1)); k += dat.length; const ecc = remainder(dat, div); if (i < nShort) dat.push(0); blocks.push(dat.concat(ecc)); }
  const cw = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - el || j >= nShort) cw.push(b[i]); });
  // matrix
  const size = v * 4 + 17, M = [...Array(size)].map(() => Array(size).fill(false)), F = [...Array(size)].map(() => Array(size).fill(false));
  const set = (x, y, d) => { M[y][x] = d; F[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && x < size && y >= 0 && y < size) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, d !== 2 && d !== 4); } }
  const al = ALIGN[v];
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) { if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
  const drawFormat = (mask) => {
    const d = (FMT[ecl] << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, g = (i) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, g(i));
    set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, g(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, g(i));
    set(8, size - 8, true);
  };
  drawFormat(0);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) { const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert; if (!F[y][x] && i < cw.length * 8) { M[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; } } }
  const applyMask = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!F[y][x] && MASKS[m](x, y)) M[y][x] = !M[y][x]; };
  const penalty = () => {
    let p = 0; const lines = [];
    for (let y = 0; y < size; y++) lines.push(M[y]);
    for (let x = 0; x < size; x++) lines.push(M.map((row) => row[x]));
    for (const L of lines) {
      let run = 1; for (let k = 1; k <= size; k++) { if (k < size && L[k] === L[k - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } }
      const s = L.map((b) => (b ? 1 : 0)).join('');
      for (const pat of ['10111010000', '00001011101']) { let idx = s.indexOf(pat); while (idx !== -1) { p += 40; idx = s.indexOf(pat, idx + 1); } }
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = M[y][x]; if (c === M[y][x + 1] && c === M[y + 1][x] && c === M[y + 1][x + 1]) p += 3; }
    const dark = M.flat().filter(Boolean).length, total = size * size;
    p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  };
  let mask = forceMask;
  if (mask < 0) { let best = Infinity; for (let m = 0; m < 8; m++) { applyMask(m); drawFormat(m); const s = penalty(); if (s < best) { best = s; mask = m; } applyMask(m); } }
  applyMask(mask); drawFormat(mask);
  return { size, M, version: v, mask };
}

export const toSvg = ({ size, M }) => {
  let d = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (M[y][x]) d += `M${x},${y}h1v1h-1z`;
  return `<?xml version='1.0' encoding='UTF-8'?>\n<svg width="${size}mm" height="${size}mm" version="1.1" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>\n`;
};

// CLI: node design/trailer-szkoly/qr.mjs <url> [out.svg]
// Writes the QR code (byte mode, error correction M) as an SVG with 1 mm modules.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [url, outFile = fileURLToPath(new URL('qr.svg', import.meta.url))] = process.argv.slice(2);
  if (!url) {
    console.error('usage: node qr.mjs <url> [out.svg]');
    process.exit(1);
  }
  const qr = encode(url, 'M');
  writeFileSync(outFile, toSvg(qr));
  console.log(`wrote ${outFile}: version ${qr.version}, mask ${qr.mask}`);
}
