# The G mark in 3D

The official GorkaAPI "G": a glossy, inflated letter with the violet to pink
gradient, standing on a white sticker border with a thin black rim. It
replaces the earlier flat mark in these files:

- `src/brand/gorka-mark.png`: the G in the sign-in button, the `/brand` kit
  and the docs downloads (same 220 x 245 size as before, so no snippet changes)
- `src/public/img/favicon-32.png` and `favicon-180.png`: the browser tab and
  home screen icons

The home page (`src/views/landing.ejs`) still shows the earlier mark, from its
own copy in `src/public/img/gorka_obj_01.png`.

The GòrkaAP! wordmark (`gorka-logo.png`) is a separate logo and is unchanged.

| Front | Angled |
| --- | --- |
| ![Front render](gorka-g-front.png) | ![Angled render](gorka-g-angle.png) |

## Files

| File | What it is |
| --- | --- |
| `gorka-mark-3d.png` | The official mark at 880 x 980, transparent. Framed pixel for pixel like the flat original, at 4x its size. |
| `gorka-g.blend` | The Blender scene: the logo, studio lights, three cameras and a backdrop. Saved with Blender 5.3. In an older Blender, import the .glb or run the build script instead. |
| `gorka-g.glb` | The logo alone as glTF 2.0, for the web (three.js, `<model-viewer>`), Unity, Godot, PowerPoint and so on. The gradient travels as vertex colours. |
| `gorka-g-front.png` | Front render, transparent background, 1100 x 1200. |
| `gorka-g-angle.png` | Angled render on a lilac backdrop, 1100 x 1200. |
| `build_g_logo.py` | Builds the .blend, the .glb and the renders in Blender. |
| `make_icons.py` | Scales `gorka-mark-3d.png` down into the site's mark and favicons. |
| `trace_outline.py` | Traces the flat original into `g_outline.json`, the outline the build script uses. |
| `g_outline.json` | The traced outlines (letter, white border, black rim) and the gradient colours. |
| `source/gorka-mark-2d.png` | The earlier flat mark, kept only as the source of the outline. |

## Inside the .blend

- Collection **Gorka G**: `G_Letter` (the inflated letter), `Sticker_White`,
  `Sticker_Black`, all parented to the empty `Gorka_G`. The logo stands on the
  floor (z = 0), faces -Y, and is about 2.15 units tall.
- Collection **Studio**: area lights, the cameras and the `Backdrop`. Delete
  it if you only want the logo.
  - `Camera_Front`: the front view, slight perspective.
  - `Camera_Angle`: the angled view with the backdrop.
  - `Camera_Logo`: straight on and orthographic, the official mark's framing.
- Render engine is Cycles. Press F12 for the active camera.
- The gradient lives in the `G_Candy` material as a Color Ramp driven by
  height, so you can change the colours there. The same colours are also
  stored on the mesh as the `Gradient` colour attribute, which is what the
  glTF export uses.

## Building it again

Only needed if you change the outline or the settings at the top of
`build_g_logo.py` (puffiness, sticker thickness, mesh density, materials).

```bash
# 1. Trace the flat original (only when source/gorka-mark-2d.png changed)
pip install numpy scipy scikit-image pillow
python brand-3d/trace_outline.py

# 2. Build the .blend, the .glb and the renders
blender --background --python brand-3d/build_g_logo.py
#   options after "--":  --samples 64   --no-render   --out some/folder

# or with Blender as a Python module instead of the app
pip install bpy
python brand-3d/build_g_logo.py --samples 64

# 3. Update the site's mark and favicons from the new render
python brand-3d/make_icons.py
```

You can also open `build_g_logo.py` in Blender's Text Editor and press Run
Script. That builds the logo into a new scene called "Gorka G" and leaves the
file you have open alone. The script needs Blender 4.1 or newer.

The favicon URLs carry a hash of the icon files (`assetVersion` in
`src/app.ts`), so browsers pick up new icons on the next deploy.

## How the letter is inflated

The traced outline is filled with a triangle mesh, and on it the script solves
the Poisson equation (laplacian u = -1, with u = 0 on the outline). That is the
shape a membrane takes under pressure, so the letter puffs up like a balloon,
with smooth joins where the strokes meet. The height is `sqrt(2u)`, which turns
a straight stroke into a tube with an exactly round cross section. The edge
of the mesh gets extra rings of vertices so the steep sides stay smooth.
