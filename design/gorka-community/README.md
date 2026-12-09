# Górka Community (propozycja 001)

Source files for the proposal to the student council: a free place online for
student projects, with the council's idea box moved to
`samorzad.gorkacommunity.pl`. Nothing here is served; `render.mjs` writes the
PDF into `src/public/propozycje`.

The first version of this PDF had no source in the repository. This HTML
rebuilds its two pages (same fonts, sizes and positions) and adds page 2,
"Kto i dlaczego": who proposes it, who confirms it, why it was made and what
it gives the school.

| File | What it is |
| --- | --- |
| `propozycja001.html` | The proposal, A4, 3 pages |
| `gorkaguesser.png` | GórkaGuesser logo, taken from the first version of the PDF |
| `fonts/` | Inter, variable (wght + opsz), latin and latin-ext (SIL Open Font License, see `fonts/OFL.txt`) |
| `render.mjs` | Renders the PDF with Playwright Chromium |

The cover photo is `design/karta-ucznia/cover.jpg`, shared with proposals 003
and 004. The Górka API logo is `src/public/img/gorka_logo_01.png`.

## Outputs

| Path on the site | File |
| --- | --- |
| `/propozycja001` | `src/public/propozycje/propozycja001.pdf` |
| `/propozycje` (list cover) | `src/public/propozycje/okladki/propozycja001.jpg` |

## Rebuild

```bash
node design/gorka-community/render.mjs
pdftoppm -jpeg -jpegopt quality=85 -scale-to-x 640 -scale-to-y -1 -f 1 -l 1 -singlefile \
  src/public/propozycje/propozycja001.pdf src/public/propozycje/okladki/propozycja001
```
