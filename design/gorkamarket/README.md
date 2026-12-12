# GórkaMarket (propozycja 005)

Source files for the GórkaMarket proposal for the whole school (pani Dyrektor,
the student council and students): a market of listings only for students of
the school: textbooks, electronics, 3D prints, graphics, merch, services and
things given away, picked up in person at school. Accounts come from GorkaAPI,
every listing is checked by AI and, when the model is unsure, by a moderator
from the student council, and the school takes no part in payments. Nothing
here is served; `render.mjs` writes the PDF into `src/public/propozycje`.

The look is the GórkaSklep UI design (its colours, Plus Jakarta Sans, the
glossy renders on tint tiles, the grainy bloom on backgrounds only) with the
ReimDev "Kleks" touches on top: big rounded panels with a joined tab, `(01)`
section tags, one heading word underlined with a squiggle, a word in a tilted
pill, mono eyebrows and stat cells. Cards are flat with a hairline, as in
Kleks; only things that float (the listing cards, stickers, the phone) cast a
shadow.

| Page | What is on it |
| --- | --- |
| 1 | Cover: the hero with two listing cards, the stats tab, facts |
| 2 | Kto i dlaczego: who proposes, moderates, looks after and confirms it, why, what it gives the school |
| 3 | Jak to działa: the seven categories and "Szukam", the path of a listing, pickup, notifications, the daily limit |
| 4 | Bezpieczeństwo: the moderator queue, the rules, what may not be listed, the teacher panel, no payments through the school |
| 5 | Projekt: telefon. Three phone screens (Start, Dodaj ogłoszenie with the AI check, Czat i odbiór) and the statuses a student sees |
| 6 | Projekt: strona. The website in a browser window, and the look: colours, type, icons and buttons |
| 7 | The phone app with the "Zaloguj przez GorkaAPI" button, what is needed from the school, contact |

| File | What it is |
| --- | --- |
| `propozycja005.html` | The proposal, A4, 7 pages |
| `img/t-*.jpg` | Renders from the GórkaSklep design, baked with their tint tile and shadow |
| `img/s-*.webp`, `img/*.webp` | Status icons, the G logo, the GorkaAPI icon and decorations from the same design |
| `img/bloom-*.jpg`, `img/dark-*.jpg` | The grainy backgrounds, baked by `bloom.mjs` |
| `fonts/` | Plus Jakarta Sans, variable (wght 400 to 800), latin and latin-ext (SIL Open Font License, see `fonts/OFL.txt`) |
| `bloom.mjs` | Bakes the grainy backgrounds into `img/` |
| `render.mjs` | Renders the PDF with Playwright Chromium |

Why the baked images: Chromium stores a live grainy gradient, a CSS
`drop-shadow` and every picture with transparency as a lossless bitmap. Drawn
live, the PDF was 15 MB; with the backgrounds and the render tiles baked as
JPEG files it is about 3 MB.

The screens on pages 5 and 6 are drawn at the size of the big phone on
page 7 and shrunk with CSS `zoom`, so they share its classes. The address in
the browser window, `market.gorkaapi.pl`, is a placeholder.

Why no blurred shadow reaches the PDF: Chromium writes a blurred
`box-shadow` as a fill under a luminosity soft mask, and the PDF viewer on
iPhone, iPad and Mac draws that fill as a grey box around every card.
`render.mjs` calls `../shadows.mjs`, which bakes each blurred shadow into a
transparent PNG placed under its element, so the HTML keeps plain CSS
shadows. Keep blurred shadows off `::before` and `::after` and out of the
zoomed screens: the script refuses the first and cannot measure the second.

DM Mono and the Archivo font come from `src/public/fonts`. The sign-in button
on page 5 is drawn as `src/brand/gorka-button.css` draws it, with
`src/brand/gorka-mark.png`.

## Outputs

| Path on the site | File |
| --- | --- |
| `/propozycja005` | `src/public/propozycje/propozycja005.pdf` |
| `/propozycje` (list cover) | `src/public/propozycje/okladki/propozycja005.jpg` |

## Rebuild

```bash
node design/gorkamarket/bloom.mjs   # only after changing a background or a panel size
node design/gorkamarket/render.mjs
pdftoppm -jpeg -jpegopt quality=85 -scale-to-x 640 -scale-to-y -1 -f 1 -l 1 -singlefile \
  src/public/propozycje/propozycja005.pdf src/public/propozycje/okladki/propozycja005
```
