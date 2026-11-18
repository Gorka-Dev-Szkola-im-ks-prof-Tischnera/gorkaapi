"""Trace the flat G mark (source/gorka-mark-2d.png) into smooth 2D outlines.

source/gorka-mark-2d.png is the original flat mark. The official mark in
src/brand/gorka-mark.png is now rendered from the 3D model, so the outline is
always traced from the flat original.

Writes g_outline.json next to this file. The Blender script reads that JSON,
so this step only has to run again if the PNG changes.

    pip install numpy scipy scikit-image pillow
    python brand-3d/trace_outline.py

What comes out, in logo units (the letter is 2.0 tall, origin at its centre,
+y up, outer rings counter clockwise, holes clockwise):

    letter     the coloured G itself
    white      the white sticker border around it
    black      the thin black line around the white border
    gradient   the letter's colour from top to bottom, as sRGB stops

The two border outlines are drawn as an even offset around the letter, with
widths measured from the PNG. Tracing them straight from the PNG would carry
over the faint shadow specks left inside the G's counter.
"""

import json
import pathlib

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure

HERE = pathlib.Path(__file__).resolve().parent
SOURCE = HERE / "source" / "gorka-mark-2d.png"
OUT = HERE / "g_outline.json"

UPSCALE = 8          # trace on an 8x grid so the outline is sub pixel
BLUR_PX = 0.9        # soften the pixel steps before tracing (source pixels)
SMOOTH_PX = 1.4      # smooth the traced polyline along its length (source pixels)
SPACING_PX = 0.55    # point spacing of the written outlines (source pixels)
GRADIENT_STOPS = 9


def load():
    rgba = np.asarray(Image.open(SOURCE).convert("RGBA")).astype(float) / 255.0
    rgb, alpha = rgba[..., :3], rgba[..., 3]
    hi = rgb.max(-1)
    lo = rgb.min(-1)
    sat = np.where(hi > 1e-3, (hi - lo) / np.maximum(hi, 1e-3), 0.0)
    return rgb, alpha, sat, hi


def largest(mask):
    labels, n = ndi.label(mask)
    if n == 0:
        raise SystemExit("nothing to trace")
    sizes = ndi.sum(mask, labels, range(1, n + 1))
    return labels == (1 + int(np.argmax(sizes)))


def letter_mask(alpha, sat):
    # The letter is every saturated pixel. Its gloss highlights are pale, so
    # fill the holes they leave, then keep the one big piece.
    letter = largest(ndi.binary_fill_holes((alpha > 0.5) & (sat > 0.08)))
    letter = ndi.binary_opening(letter, iterations=1)
    return ndi.binary_fill_holes(largest(letter))


def border_widths(letter, alpha, sat, val):
    """How far the white border and the black line reach past the letter, in px."""
    outside = ndi.distance_transform_edt(~letter)
    opaque = alpha > 0.5
    white = opaque & (val > 0.9) & (sat < 0.05) & ~letter
    filled = ndi.binary_fill_holes(opaque)
    rim = filled & ~ndi.binary_erosion(filled)
    return float(np.percentile(outside[white], 97)), float(np.median(outside[rim]))


def rings_at(field, level):
    """Closed outlines of `field` at `level`, in source pixel coordinates (x, y)."""
    field = np.pad(field, 4, mode="edge")
    out = []
    for ring in measure.find_contours(field, level):
        if len(ring) < 20:
            continue
        ring = (ring - 4 + 0.5) / UPSCALE - 0.5
        out.append(ring[:, ::-1])
    return out


def smooth_resample(ring):
    """Gaussian smooth a closed polyline along its length, then resample evenly."""
    if np.allclose(ring[0], ring[-1]):
        ring = ring[:-1]

    def resample(points, step):
        closed = np.vstack([points, points[:1]])
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
        n = max(16, int(round(s[-1] / step)))
        t = np.linspace(0, s[-1], n, endpoint=False)
        return np.stack([np.interp(t, s, closed[:, k]) for k in range(2)], axis=1)

    fine_step = 0.1
    fine = resample(ring, fine_step)
    fine = ndi.gaussian_filter1d(fine, SMOOTH_PX / fine_step, axis=0, mode="wrap")
    return resample(fine, SPACING_PX)


def signed_area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def gradient(rgb, sat, letter):
    """The letter's base colour per row, top to bottom, without the gloss.

    Takes the well saturated pixels of each row, drops the brightest third
    (highlights) and the darkest third (edge shading), and averages the rest.
    """
    rows = np.flatnonzero(letter.any(1))
    colours = []
    for y in rows:
        keep = letter[y] & (sat[y] > 0.6)
        if keep.sum() < 4:
            colours.append(None)
            continue
        px = rgb[y][keep]
        v = px.max(1)
        lo, hi = np.percentile(v, [33, 67])
        mid = px[(v >= lo) & (v <= hi)]
        colours.append(mid.mean(0) if len(mid) else px.mean(0))
    good = np.array([c is not None for c in colours])
    table = np.array([c if c is not None else (0, 0, 0) for c in colours])
    for k in range(3):
        table[:, k] = np.interp(np.arange(len(rows)), np.flatnonzero(good), table[good, k])
    # The top and bottom few rows are mostly rim shading, so hold the colour
    # from just inside them.
    edge = int(len(rows) * 0.07)
    table[:edge] = table[edge]
    table[-edge:] = table[-edge - 1]
    table = ndi.gaussian_filter1d(table, 6, axis=0, mode="nearest")
    picks = np.linspace(0, len(rows) - 1, GRADIENT_STOPS).round().astype(int)
    return rows[picks], table[picks]


def main():
    rgb, alpha, sat, val = load()
    letter = letter_mask(alpha, sat)
    white_px, black_px = border_widths(letter, alpha, sat, val)
    print(f"border: white to {white_px:.2f}px, black to {black_px:.2f}px past the letter")

    # One smooth, sub pixel version of the letter, and the distance from it.
    field = ndi.zoom(ndi.gaussian_filter(letter.astype(float), BLUR_PX), UPSCALE, order=3)
    hi_letter = field > 0.5
    away = ndi.distance_transform_edt(~hi_letter) / UPSCALE      # source pixels
    away = ndi.gaussian_filter(away, UPSCALE * 0.6)               # round the cusps

    found = {
        "letter": rings_at(field, 0.5),
        "white": rings_at(away, white_px),
        "black": rings_at(away, black_px),
    }
    found = {k: [smooth_resample(r) for r in v] for k, v in found.items()}

    # Logo units: centre on the letter's bounding box, letter height 2.0, +y up.
    letter_pts = np.vstack(found["letter"])
    lo, hi = letter_pts.min(0), letter_pts.max(0)
    centre = (lo + hi) / 2
    scale = 2.0 / (hi[1] - lo[1])

    def to_units(p):
        q = (p - centre) * scale
        q[:, 1] *= -1                                   # image y runs down
        return q

    data = {
        "source": "brand-3d/source/gorka-mark-2d.png",
        "units": "letter height = 2.0",
        "pixel_size": [int(alpha.shape[1]), int(alpha.shape[0])],
        "pixel_centre": [round(float(c), 4) for c in centre],
        "pixel_scale": round(float(scale), 6),
    }
    for name, rings in found.items():
        rings = sorted((to_units(r) for r in rings), key=lambda r: -abs(signed_area(r)))
        shaped = []
        for i, r in enumerate(rings):
            if (signed_area(r) > 0) != (i == 0):        # outer CCW, holes CW
                r = r[::-1]
            shaped.append([[round(float(x), 5), round(float(y), 5)] for x, y in r])
        data[name] = shaped
        print(f"{name}: {len(shaped)} ring(s), {[len(r) for r in shaped]} points")

    rows, colours = gradient(rgb, sat, letter)
    data["gradient"] = [
        {"y": round(float(-(y - centre[1]) * scale), 4),
         "srgb": [round(float(c), 4) for c in colour]}
        for y, colour in zip(rows, colours)
    ]
    print("gradient:", " ".join("#%02x%02x%02x" % tuple(int(c * 255) for c in s) for s in colours))

    OUT.write_text(json.dumps(data, separators=(",", ":")))
    print("wrote", OUT.relative_to(HERE.parent))


if __name__ == "__main__":
    main()
