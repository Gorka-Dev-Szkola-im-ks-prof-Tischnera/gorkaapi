# The G mark in 3D

The GorkaAPI "G" (`src/brand/gorka-mark.png`) as a 3D model: a glossy,
inflated letter with the logo's violet to pink gradient, standing on a white
sticker border with a thin black rim, just like the flat mark.

| Front | Angled |
| --- | --- |
| ![Front render](gorka-g-front.png) | ![Angled render](gorka-g-angle.png) |

## Files

| File | What it is |
| --- | --- |
| `gorka-g.blend` | The Blender scene: the logo, studio lights, two cameras and a backdrop. Saved with Blender 5.3. In an older Blender, import the .glb or run the build script instead. |
| `gorka-g.glb` | The logo alone as glTF 2.0, for the web (three.js, `<model-viewer>`), Unity, Godot, PowerPoint and so on. The gradient travels as vertex colours. |
| `gorka-g-front.png` | Front render, transparent background, 1100 x 1200. |
| `gorka-g-angle.png` | Angled render on a lilac backdrop, 1100 x 1200. |
| `build_g_logo.py` | Builds all of the above in Blender. |
| `trace_outline.py` | Traces the PNG into `g_outline.json`, the outline the build script uses. |
| `g_outline.json` | The traced outlines (letter, white border, black rim) and the gradient colours. |

## Inside the .blend

- Collection **Gorka G**: `G_Letter` (the inflated letter), `Sticker_White`,
  `Sticker_Black`, all parented to the empty `Gorka_G`. The logo stands on the
  floor (z = 0), faces -Y, and is about 2.15 units tall.
- Collection **Studio**: area lights, `Camera_Front`, `Camera_Angle` and the
  `Backdrop`. Delete it if you only want the logo.
- Render engine is Cycles. Press F12 for the front view; switch the active
  camera to `Camera_Angle` for the angled one.
- The gradient lives in the `G_Candy` material as a Color Ramp driven by
  height, so you can change the colours there. The same colours are also
  stored on the mesh as the `Gradient` colour attribute, which is what the
  glTF export uses.

## Building it again

Only needed if you change the PNG or the settings at the top of
`build_g_logo.py` (puffiness, sticker thickness, mesh density).

```bash
# 1. Trace the PNG (only when the PNG changed)
pip install numpy scipy scikit-image pillow
python brand-3d/trace_outline.py

# 2. Build the .blend, the .glb and the renders
blender --background --python brand-3d/build_g_logo.py
#   options after "--":  --samples 64   --no-render   --out some/folder

# or with Blender as a Python module instead of the app
pip install bpy
python brand-3d/build_g_logo.py --samples 64
```

You can also open `build_g_logo.py` in Blender's Text Editor and press Run
Script. That builds the logo into a new scene called "Gorka G" and leaves the
file you have open alone. The script needs Blender 4.1 or newer.

## How the letter is inflated

The traced outline is filled with a triangle mesh, and on it the script solves
the Poisson equation (laplacian u = -1, with u = 0 on the outline). That is the
shape a membrane takes under pressure, so the letter puffs up like a balloon,
with smooth joins where the strokes meet. The height is `sqrt(2u)`, which turns
a straight stroke into a tube with an exactly round cross section. The edge
of the mesh gets extra rings of vertices so the steep sides stay smooth.
