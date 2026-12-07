# Trailer szkoły (propozycja 004)

Source files for the proposal of a new school trailer: student and teacher
interviews, lessons and everyday atmosphere instead of drone shots only.
Nothing here is served; `render.mjs` writes the PDF into `src/public/propozycje`.

| File | What it is |
| --- | --- |
| `propozycja004.html` | The proposal, A4, 4 pages |
| `qr.svg` | QR code to `https://gorkaapi.pl/propozycja004` |
| `qr.mjs` | Small QR encoder that made `qr.svg` (no dependencies) |
| `render.mjs` | Renders the PDF with Playwright Chromium |

The cover photo is `design/karta-ucznia/cover.jpg`, shared with proposals 001
and 003.

## Outputs

| Path on the site | File |
| --- | --- |
| `/propozycja004` | `src/public/propozycje/propozycja004.pdf` |
| `/propozycje` (list cover) | `src/public/propozycje/okladki/propozycja004.jpg` |

## Rebuild

```bash
node design/trailer-szkoly/render.mjs
pdftoppm -jpeg -jpegopt quality=85 -scale-to-x 640 -scale-to-y -1 -f 1 -l 1 -singlefile \
  src/public/propozycje/propozycja004.pdf src/public/propozycje/okladki/propozycja004
```

To point the QR code somewhere else:

```bash
node design/trailer-szkoly/qr.mjs https://gorkaapi.pl/propozycja004
```
