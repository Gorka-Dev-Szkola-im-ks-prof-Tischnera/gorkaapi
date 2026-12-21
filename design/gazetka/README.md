# Gazetka Górka (propozycja 002)

Source files for the proposal sent to teachers and the school management about
the corridor screen ([GorkaGazetkaElektroniczna](https://github.com/Gorka-Dev-Szkola-im-ks-prof-Tischnera/GorkaGazetkaElektroniczna)).
Nothing here is served; `render.mjs` writes the outputs into `src/public/propozycje`.

| File | What it is |
| --- | --- |
| `propozycja002.html` | The proposal, A4, 4 pages |
| `img/*.jpg` | Screenshots of the Gazetka Górka 2.0 screen (1280 x 720) and of its admin panel, desktop and phone. Demo data only, no students |
| `img/cover.jpg` | Cover photo, the same one as propozycja001 |
| `img/rozeta.svg` | The rosette pattern from the screen |
| `fonts/` | Schibsted Grotesk (SIL Open Font License, see `fonts/OFL.txt`) |
| `qr.svg` | QR code to `https://gorka-dev-szkola-im-ks-prof-tischnera.github.io/GorkaGazetkaElektroniczna/` |
| `render.mjs` | Renders the PDF and its cover thumbnail with Playwright Chromium |

## Outputs

| Path on the site | File |
| --- | --- |
| `/propozycja002` | `src/public/propozycje/propozycja002.pdf` |
| `/propozycje` list | `src/public/propozycje/okladki/propozycja002.jpg` (page one, 640 px wide) |

## Rebuild

```bash
node design/gazetka/render.mjs
```

To refresh the screenshots, open the gazetka web preview with `?panel=<id>`
(for example `kiosk.html?panel=instagram`) at 1920 x 1080 and save it as a
1280 x 720 JPEG into `img/`.
