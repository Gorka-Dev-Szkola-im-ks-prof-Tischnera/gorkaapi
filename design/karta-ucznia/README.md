# Karta ucznia Górka API (propozycja 003)

Source files for the student NFC card and the proposal sent to the school
management. Nothing here is served; `render.mjs` writes the outputs into
`src/public/propozycje`.

| File | What it is |
| --- | --- |
| `karta.html`, `karta.css` | The card, front and back. 1em = 1 mm, real size: ISO ID-1 (CR80), 85.6 x 54 mm, corner radius 3.18 mm, 2 mm bleed |
| `propozycja003.html` | The proposal, A4, 4 pages |
| `cover.jpg` | Cover photo, also used by propozycja001 and propozycja004 |
| `qr.svg` | QR code to `https://gorkaapi.pl/propozycja003/karta` |
| `render.mjs` | Renders everything below with Playwright Chromium |

## Outputs

| Path on the site | File |
| --- | --- |
| `/propozycja003` | `src/public/propozycje/propozycja003.pdf` |
| `/propozycja003/karta` | `src/public/propozycje/karta/karta.html` (3D preview, uses `karta3d.css`, `karta3d.js`) |
| `/propozycje/karta-ucznia-druk.pdf` | Print file: page 1 front, page 2 back, 89.6 x 58 mm with bleed, square corners |
| `/propozycje/karta/przod.png`, `tyl.png` | Trimmed card faces, about 384 dpi, used by the proposal and the 3D preview |

## Rebuild

```bash
node design/karta-ucznia/render.mjs
```

Change the card in `karta.html` / `karta.css`, run the script, and the print
file, the PNGs, the proposal and the 3D preview all update together.

## Notes for the printer

- Keep text and logos 3 mm inside the cut line. The stripes and the grid on the
  back run into the bleed on purpose.
- The logo is a 340 px raster (about 290 dpi at its printed size). The key, the
  stripes, the NFC icon and all text are vector.
- Every card is the same design; only the serial number changes (standard
  sequential numbering at the printer). No names or photos, so cards are
  reused year after year.
- The print is independent of the chip: MIFARE DESFire EV2 or EV3 (AES) is
  recommended over MIFARE Classic and 125 kHz cards (Unique, EM), which can be
  cloned.

## The /propozycje list

The list page reads `PROPOSALS` in `src/routes/proposals.ts`. Its cover
thumbnails are page one of each PDF; after changing a proposal, rebuild its
cover with:

```bash
pdftoppm -jpeg -jpegopt quality=85 -scale-to-x 640 -scale-to-y -1 -f 1 -l 1 -singlefile \
  src/public/propozycje/propozycja003.pdf src/public/propozycje/okladki/propozycja003
```
