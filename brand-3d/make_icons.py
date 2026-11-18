"""Turn the 3D render of the mark into the site's official G files.

    pip install pillow
    python brand-3d/make_icons.py

Reads brand-3d/gorka-mark-3d.png (rendered by build_g_logo.py at 4x the size
of the flat mark) and writes:

    src/brand/gorka-mark.png         220 x 245, the G in the sign-in button
                                     and the /brand kit
    src/public/img/favicon-180.png   180 x 180, apple touch icon
    src/public/img/favicon-32.png    32 x 32, browser tab icon

Each icon is the whole mark scaled to the icon's height and centred, the same
layout the flat favicons had.
"""

import json
import pathlib

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
RENDER = HERE / "gorka-mark-3d.png"


def scaled(image, size):
    return image.resize(size, Image.LANCZOS)


def icon(mark, side):
    width = round(mark.width * side / mark.height)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.alpha_composite(scaled(mark, (width, side)), ((side - width) // 2, 0))
    return canvas


def save(image, path):
    image.save(path, optimize=True)
    print(f"wrote {path.relative_to(ROOT)} ({image.width} x {image.height}, "
          f"{path.stat().st_size // 1024} KB)")


def main():
    outline = json.loads((HERE / "g_outline.json").read_text())
    mark = Image.open(RENDER).convert("RGBA")
    save(scaled(mark, tuple(outline["pixel_size"])), ROOT / "src" / "brand" / "gorka-mark.png")
    save(icon(mark, 180), ROOT / "src" / "public" / "img" / "favicon-180.png")
    save(icon(mark, 32), ROOT / "src" / "public" / "img" / "favicon-32.png")


if __name__ == "__main__":
    main()
