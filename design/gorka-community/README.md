# Górka Community (propozycja 001)

Source files for the Górka Community app proposal for the whole school (pani
Dyrektor, the student council and students): the school's own social media
(posts with @mentions, proposals people sign, polls, posts the council pins,
tabs, moderated anonymous opinions), a free place online for student
projects, an iOS and Android app with Górka API sign-in, and the council's
idea box moved to `samorzad.gorkacommunity.pl`. Nothing here is served;
`render.mjs` writes the PDF into `src/public/propozycje`.

The first version of this PDF had no source in the repository. This HTML
rebuilt its two pages (same fonts, sizes and positions) and added page 2,
"Kto i dlaczego". Version 2 (December 2026) adds the social part:

| Page | What is on it |
| --- | --- |
| 1 | Cover |
| 2 | Kto i dlaczego: who proposes and confirms it, why, what it gives the school |
| 3 | O co chodzi: the three parts, projects that already work, what students, the council and the school each get, what is needed |
| 4 | Szkolne social media: the feed on a phone, what each part does, from idea to change |
| 5 | Zakładki (with GórkaLab: asking a teacher for a 3D print, more later), and how anonymous opinions stay free of hate (rules, examples, the path of a post) |
| 6 | The phone app with the "Zaloguj przez GorkaAPI" button, contact |

| File | What it is |
| --- | --- |
| `propozycja001.html` | The proposal, A4, 6 pages |
| `gorkaguesser.png` | GórkaGuesser logo, taken from the first version of the PDF |
| `fonts/` | Inter, variable (wght + opsz), latin and latin-ext (SIL Open Font License, see `fonts/OFL.txt`) |
| `render.mjs` | Renders the PDF with Playwright Chromium |

The cover photo is `design/karta-ucznia/cover.jpg`, shared with proposals 003
and 004; the login screen on page 6 uses it too. The Górka API logo is
`src/public/img/gorka_logo_01.png`. The sign-in button on page 6 is drawn as
`src/brand/gorka-button.css` draws it, with `src/brand/gorka-mark.png` and the
Archivo font from `src/public/fonts`.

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
