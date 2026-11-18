"""Build the GorkaAPI "G" mark as a 3D model in Blender.

Run it headless from the repository root:

    blender --background --python brand-3d/build_g_logo.py

or with Blender as a Python module (pip install bpy):

    python brand-3d/build_g_logo.py

Options go after a "--" when Blender runs it:

    --samples N     Cycles samples for the renders (default 128)
    --no-render     skip the renders
    --out DIR       where to write the files (default: brand-3d/)

It writes gorka-g.blend, gorka-g.glb, two preview renders, and
gorka-mark-3d.png: the official mark, framed pixel for pixel like the flat
original, that make_icons.py turns into src/brand/gorka-mark.png and the
favicons. The shape comes from g_outline.json (traced from
source/gorka-mark-2d.png by trace_outline.py), so the 3D letter has exactly the
outline of the flat mark.

How the letter is inflated: the flat outline is filled with a triangle mesh
and the Poisson equation (laplacian u = -1, u = 0 on the outline) is solved on
it. That is the shape of a membrane under pressure, so the letter puffs up
like a balloon with no creases where the strokes meet. The height is
sqrt(2u), which turns a straight stroke of half width w into a tube with an
exactly round cross section of radius w.
"""

import argparse
import json
import math
import pathlib
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt


# --------------------------------------------------------------------------
# Settings
# --------------------------------------------------------------------------

EDGE = 0.012          # vertex spacing along the outline (letter is 2.0 tall)
GRID = 0.02           # vertex spacing inside the letter
RING_RADIUS = 0.25    # typical stroke half width, sets where the edge rings go
FRONT_PUFF = 0.85     # 1.0 = round tubes, lower = flatter
BACK_PUFF = 0.30      # the back stays shallow so it hides inside the sticker
STICKER_DEPTH = 0.12  # thickness of the white sticker slab
BLACK_INSET = 0.004   # the black rim sits this far behind the white face
SINK = 0.002          # push the letter into the sticker so no seam shows


def parse_args():
    if "--" in sys.argv:                        # blender ... --python build_g_logo.py -- ...
        argv = sys.argv[sys.argv.index("--") + 1:]
    elif sys.argv and sys.argv[0].endswith(".py"):  # python build_g_logo.py ...
        argv = sys.argv[1:]
    else:                                       # run from Blender's text editor
        argv = []
    parser = argparse.ArgumentParser(prog="build_g_logo.py")
    parser.add_argument("--samples", type=int, default=128)
    parser.add_argument("--no-render", action="store_true")
    parser.add_argument("--out", type=pathlib.Path, default=None)
    return parser.parse_args(argv)


def find_outline():
    candidates = []
    if "__file__" in globals():
        candidates.append(pathlib.Path(__file__).resolve().parent)
    candidates += [pathlib.Path.cwd() / "brand-3d", pathlib.Path.cwd()]
    if bpy.data.filepath:
        candidates.append(pathlib.Path(bpy.data.filepath).parent)
    for folder in candidates:
        if (folder / "g_outline.json").exists():
            return folder
    raise SystemExit("g_outline.json not found; run from the repository root")


# --------------------------------------------------------------------------
# 2D helpers (numpy, logo units)
# --------------------------------------------------------------------------

def resample(ring, step):
    """Evenly spaced points along a closed polyline."""
    closed = np.vstack([ring, ring[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    n = max(8, int(round(s[-1] / step)))
    t = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(t, s, closed[:, k]) for k in range(2)], axis=1)


def distance_to_ring(points, ring):
    """Shortest distance from each point to a closed polyline."""
    a = ring
    ab = np.roll(ring, -1, axis=0) - a
    ab_len2 = np.maximum((ab * ab).sum(1), 1e-12)
    out = np.empty(len(points))
    for i in range(0, len(points), 1024):
        p = points[i:i + 1024, None, :]
        t = np.clip(((p - a) * ab).sum(-1) / ab_len2, 0.0, 1.0)
        nearest = a + t[..., None] * ab
        out[i:i + 1024] = np.sqrt(((p - nearest) ** 2).sum(-1)).min(1)
    return out


def inside_ring(points, ring):
    """Even odd point in polygon test."""
    x, y = points[:, 0:1], points[:, 1:2]
    x1, y1 = ring[:, 0], ring[:, 1]
    x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    crosses = (y1 > y) != (y2 > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        x_at = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
    return ((crosses & (x < x_at)).sum(1) % 2) == 1


def thin_out(points, min_gap):
    """Drop points closer than min_gap to an earlier kept point."""
    cell = min_gap / math.sqrt(2)
    grid = {}
    keep = []
    for i, (x, y) in enumerate(points):
        cx, cy = int(math.floor(x / cell)), int(math.floor(y / cell))
        ok = True
        for dx in (-2, -1, 0, 1, 2):
            for dy in (-2, -1, 0, 1, 2):
                j = grid.get((cx + dx, cy + dy))
                if j is not None and (points[j, 0] - x) ** 2 + (points[j, 1] - y) ** 2 < min_gap ** 2:
                    ok = False
                    break
            if not ok:
                break
        if ok:
            grid[(cx, cy)] = i
            keep.append(i)
    return points[keep]


# --------------------------------------------------------------------------
# The inflated letter
# --------------------------------------------------------------------------

def letter_points(outline):
    """Outline, rings that hug it (dense where the surface turns steep), and a fill grid."""
    boundary = resample(outline, EDGE)
    tangent = np.roll(boundary, -1, axis=0) - np.roll(boundary, 1, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    inward = np.stack([-tangent[:, 1], tangent[:, 0]], axis=1)   # left of a CCW ring

    # Equal steps of angle around a round cross section of RING_RADIUS, so the
    # 3D edge loops come out evenly spaced over the steep sides.
    step = EDGE / RING_RADIUS
    depths = []
    j = 1
    while True:
        d = RING_RADIUS * (1 - math.cos(j * step))
        if d > 3 * GRID:
            break
        depths.append(d)
        j += 1

    rings = []
    for d in depths:
        ring = boundary + inward * d
        ring = ring[distance_to_ring(ring, boundary) > 0.9 * d]   # crossed at a tight bend
        ring = ring[inside_ring(ring, boundary)]
        rings.append(thin_out(ring, 0.6 * EDGE))
    ring_pts = np.vstack(rings)

    lo, hi = boundary.min(0), boundary.max(0)
    ys = np.arange(lo[1], hi[1], GRID * math.sqrt(3) / 2)
    grid = np.array([(x + (i % 2) * GRID / 2, y)
                     for i, y in enumerate(ys)
                     for x in np.arange(lo[0], hi[0], GRID)])
    grid = grid[inside_ring(grid, boundary)]
    grid = grid[distance_to_ring(grid, boundary) > depths[-1] + 0.6 * GRID]
    return boundary, ring_pts, grid


def triangulate(boundary, interior):
    n_b = len(boundary)
    coords = [Vector(p) for p in boundary] + [Vector(p) for p in interior]
    face = list(range(n_b))
    verts, _edges, faces, orig, _oe, _of = delaunay_2d_cdt(coords, [], [face], 1, 1e-7)
    xy = np.array([(v.x, v.y) for v in verts])
    on_edge = np.array([any(i < n_b for i in o) for o in orig])
    tris = np.array([f for f in faces if len(f) == 3])
    return xy, on_edge, tris


def solve_pressure(xy, tris, fixed):
    """Solve laplacian u = -1 with u = 0 on the outline (linear FEM, conjugate gradient)."""
    p0, p1, p2 = xy[tris[:, 0]], xy[tris[:, 1]], xy[tris[:, 2]]

    def cot(a, b, c):  # cotangent of the angle at a
        u, v = b - a, c - a
        cross = np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0])
        return (u * v).sum(1) / np.maximum(cross, 1e-14)

    c0, c1, c2 = cot(p0, p1, p2), cot(p1, p2, p0), cot(p2, p0, p1)
    i, j, k = tris[:, 0], tris[:, 1], tris[:, 2]
    # Edge (j,k) faces vertex i, and so on.
    rows = np.concatenate([j, k, k, i, i, j])
    cols = np.concatenate([k, j, i, k, j, i])
    w = 0.5 * np.concatenate([c0, c0, c1, c1, c2, c2])
    n = len(xy)
    diag = np.bincount(rows, weights=w, minlength=n)

    e1, e2 = p1 - p0, p2 - p0
    area = 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0])
    load = np.bincount(tris.ravel(), weights=np.repeat(area / 3, 3), minlength=n)

    free = ~fixed
    keep = free[rows] & free[cols]
    rows, cols, w = rows[keep], cols[keep], w[keep]

    def apply(x):
        y = diag * x - np.bincount(rows, weights=w * x[cols], minlength=n)
        y[fixed] = 0.0
        return y

    b = np.where(free, load, 0.0)
    precond = np.where(free, 1.0 / np.maximum(diag, 1e-14), 0.0)
    u = np.zeros(n)
    r = b - apply(u)
    z = precond * r
    p = z.copy()
    rz = r @ z
    for _ in range(5000):
        ap = apply(p)
        alpha = rz / (p @ ap)
        u += alpha * p
        r -= alpha * ap
        if np.linalg.norm(r) < 1e-10 * np.linalg.norm(b):
            break
        z = precond * r
        rz_new = r @ z
        p = z + (rz_new / rz) * p
        rz = rz_new
    u[fixed] = 0.0
    return np.maximum(u, 0.0)


def upright(x, y, depth, lift):
    """Logo plane to Blender: x stays, logo y goes up (+Z), the front faces -Y."""
    return np.stack([x, -depth, y + lift], axis=1)


def build_letter(outline, lift):
    boundary, ring_pts, grid = letter_points(outline)
    xy, on_edge, tris = triangulate(boundary, np.vstack([ring_pts, grid]))
    e1, e2 = xy[tris[:, 1]] - xy[tris[:, 0]], xy[tris[:, 2]] - xy[tris[:, 0]]
    flipped = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0] < 0
    tris[flipped] = tris[flipped][:, ::-1]               # all counter clockwise
    u = solve_pressure(xy, tris, on_edge)
    height = np.sqrt(2.0 * u)

    n = len(xy)
    back_index = np.full(n, -1)
    inner = np.flatnonzero(~on_edge)
    back_index[inner] = n + np.arange(len(inner))
    back_index[on_edge] = np.flatnonzero(on_edge)       # the seam is shared

    front = upright(xy[:, 0], xy[:, 1], FRONT_PUFF * height - SINK, lift)
    back = upright(xy[inner, 0], xy[inner, 1], -BACK_PUFF * height[inner] - SINK, lift)
    verts = np.vstack([front, back])
    faces = np.vstack([tris, back_index[tris][:, ::-1]])

    mesh = bpy.data.meshes.new("G_Letter")
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    mesh.validate()
    mesh.update()
    mesh.shade_smooth()
    print(f"letter: {len(mesh.vertices)} vertices, {len(mesh.polygons)} triangles, "
          f"max puff {FRONT_PUFF * height.max():.3f}")
    return mesh


# --------------------------------------------------------------------------
# The sticker border (flat slabs with rounded edges)
# --------------------------------------------------------------------------

def build_slab(scene, name, rings, front, depth, bevel, lift):
    """A flat slab with this outline, its front face at `front` (logo depth)."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.bevel_depth = bevel
    curve.bevel_resolution = 4
    curve.offset = -bevel
    curve.extrude = max(depth / 2 - bevel, 0.0)
    for ring in rings:
        ring = resample(np.array(ring), EDGE * 0.6)
        spline = curve.splines.new("POLY")
        spline.points.add(len(ring) - 1)
        spline.points.foreach_set("co", np.column_stack(
            [ring, np.zeros(len(ring)), np.ones(len(ring))]).ravel().tolist())
        spline.use_cyclic_u = True
    temp = bpy.data.objects.new(name + "_curve", curve)
    scene.collection.objects.link(temp)
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(deps))
    bpy.data.objects.remove(temp)
    bpy.data.curves.remove(curve)
    mesh.name = name
    # Curve space: outline in XY, thickness along Z centred on 0. Turn it upright
    # and move its front face to `front`.
    mesh.transform(Matrix.Translation((0, 0, front - depth / 2)))
    mesh.transform(Matrix.Translation((0, 0, lift)) @ Matrix.Rotation(math.radians(90), 4, "X"))
    mesh.shade_smooth()
    if hasattr(mesh, "set_sharp_from_angle"):
        mesh.set_sharp_from_angle(angle=math.radians(40))
    return mesh


# --------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------

def srgb_to_linear(c):
    c = np.asarray(c, dtype=float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def gradient_stops(data, lift):
    """(height above the floor, linear RGB) pairs, bottom first."""
    stops = [(g["y"] + lift, srgb_to_linear(g["srgb"])) for g in data["gradient"]]
    return sorted(stops, key=lambda s: s[0])


def principled(name):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:          # Blender 4.x; 5.x always has nodes
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    return mat, bsdf


def letter_material(stops):
    """Glossy candy plastic with the logo's violet to pink gradient, top to bottom."""
    mat, bsdf = principled("G_Candy")
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf.inputs["Roughness"].default_value = 0.2
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.03
    bsdf.inputs["Specular IOR Level"].default_value = 0.5

    coords = nodes.new("ShaderNodeTexCoord")
    split = nodes.new("ShaderNodeSeparateXYZ")
    remap = nodes.new("ShaderNodeMapRange")
    ramp = nodes.new("ShaderNodeValToRGB")
    coords.location, split.location = (-1100, 200), (-900, 200)
    remap.location, ramp.location = (-700, 200), (-450, 200)
    lo, hi = stops[0][0], stops[-1][0]
    remap.inputs["From Min"].default_value = lo
    remap.inputs["From Max"].default_value = hi
    links.new(coords.outputs["Object"], split.inputs["Vector"])
    links.new(split.outputs["Z"], remap.inputs["Value"])
    links.new(remap.outputs["Result"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    elements = ramp.color_ramp.elements
    while len(elements) > 1:
        elements.remove(elements[-1])
    for i, (z, rgb) in enumerate(stops):
        el = elements[0] if i == 0 else elements.new((z - lo) / (hi - lo))
        el.position = (z - lo) / (hi - lo)
        el.color = (*rgb, 1.0)
    ramp.label = "Logo gradient (bottom to top)"

    # The same gradient as a colour attribute, for the glTF export.
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Gradient"
    attr.location = (-450, -150)
    attr.label = "Gradient attribute (used for glTF)"
    return mat


def bake_gradient(mesh, stops):
    zs = np.array([s[0] for s in stops])
    rgbs = np.array([s[1] for s in stops])
    co = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", co)
    z = co.reshape(-1, 3)[:, 2]
    rgb = np.stack([np.interp(z, zs, rgbs[:, k]) for k in range(3)], axis=1)
    attr = mesh.color_attributes.new("Gradient", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.column_stack([rgb, np.ones(len(z))]).ravel())


def plain_material(name, rgb, roughness, coat=0.0, specular=0.5, glow=0.0):
    """`glow` adds a little self lit white so the sticker stays paper white in shade."""
    mat, bsdf = principled(name)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = 0.08
    bsdf.inputs["Specular IOR Level"].default_value = specular
    if glow:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = glow
    mat.diffuse_color = (*rgb, 1.0)
    return mat


# --------------------------------------------------------------------------
# Scene
# --------------------------------------------------------------------------

def link(obj, collection):
    collection.objects.link(obj)
    return obj


def area_light(name, location, target, size, power, collection, size_y=None):
    light = bpy.data.lights.new(name, "AREA")
    light.energy = power
    if size_y is None:
        light.shape = "SQUARE"
        light.size = size
    else:
        light.shape = "RECTANGLE"
        light.size, light.size_y = size, size_y
    obj = link(bpy.data.objects.new(name, light), collection)
    obj.location = location
    aim(obj, target)
    return obj


def aim(obj, target):
    direction = Vector(target) - Vector(obj.location)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def studio_world():
    world = bpy.data.worlds.new("Studio")
    if world.node_tree is None:
        world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    bg = nodes.get("Background")
    coords = nodes.new("ShaderNodeTexCoord")
    split = nodes.new("ShaderNodeSeparateXYZ")
    ramp = nodes.new("ShaderNodeValToRGB")
    links.new(coords.outputs["Generated"], split.inputs["Vector"])
    links.new(split.outputs["Z"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bg.inputs["Color"])
    # Dark floor, bright sky: gives the gloss a horizon line to reflect.
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (0.02, 0.02, 0.025, 1)
    ramp.color_ramp.elements[1].position = 0.62
    ramp.color_ramp.elements[1].color = (0.75, 0.75, 0.8, 1)
    bg.inputs["Strength"].default_value = 0.3
    return world


def backdrop(collection):
    """A curved floor to wall sweep in a pale lilac, for the angled render."""
    mesh = bpy.data.meshes.new("Backdrop")
    radius, width, depth_n, wall = 3.0, 30.0, 48, 14.0
    profile = [(y, 0.0) for y in np.linspace(-14.0, 4.0, 10)[:-1]]
    for t in np.linspace(0, math.pi / 2, depth_n):
        profile.append((4.0 + radius * math.sin(t), radius * (1 - math.cos(t))))
    profile += [(4.0 + radius, z) for z in np.linspace(radius, wall, 8)[1:]]
    verts, faces = [], []
    for i, (y, z) in enumerate(profile):
        verts += [(-width / 2, y, z), (width / 2, y, z)]
        if i:
            a = 2 * (i - 1)
            faces.append((a, a + 1, a + 3, a + 2))
    mesh.from_pydata(verts, [], faces)
    mesh.shade_smooth()
    obj = link(bpy.data.objects.new("Backdrop", mesh), collection)
    mat, bsdf = principled("Backdrop")
    bsdf.inputs["Base Color"].default_value = (0.42, 0.33, 0.58, 1)
    bsdf.inputs["Roughness"].default_value = 0.7
    mesh.materials.append(mat)
    return obj


def camera(name, location, target, lens, collection):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    obj = link(bpy.data.objects.new(name, cam), collection)
    obj.location = location
    aim(obj, target)
    return obj


def logo_camera(data, lift, collection):
    """Straight on and orthographic, framing exactly what the flat PNG framed.

    The traced outline remembers where the flat mark's pixels were (its
    centre and scale), so a render from here at any multiple of the flat
    PNG's size lines up with it pixel for pixel.
    """
    width_px, height_px = data["pixel_size"]
    cx, cy = data["pixel_centre"]
    scale = data["pixel_scale"]
    # Centre of the image in logo units (pixel centres sit on whole numbers).
    x = ((width_px - 1) / 2 - cx) * scale
    y = -((height_px - 1) / 2 - cy) * scale
    cam = bpy.data.cameras.new("Camera_Logo")
    cam.type = "ORTHO"
    cam.ortho_scale = max(width_px, height_px) * scale
    obj = link(bpy.data.objects.new("Camera_Logo", cam), collection)
    obj.location = (x, -10.0, y + lift)
    obj.rotation_euler = (math.radians(90), 0.0, 0.0)
    return obj


def render(scene, cam, path, transparent, samples, size=(1100, 1200)):
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.film_transparent = transparent
    scene.cycles.samples = samples
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    print("rendered", path.name)


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def build_scene(scene, data):
    """Everything: the logo (letter and sticker), lights, world, cameras, backdrop."""
    black_rings = [np.array(r) for r in data["black"]]
    lift = -min(r[:, 1].min() for r in black_rings)     # stand on the floor (z = 0)

    logo = bpy.data.collections.new("Gorka G")
    studio = bpy.data.collections.new("Studio")
    scene.collection.children.link(logo)
    scene.collection.children.link(studio)

    # Letter
    stops = gradient_stops(data, lift)
    letter_mesh = build_letter(np.array(data["letter"][0]), lift)
    bake_gradient(letter_mesh, stops)
    letter_mesh.materials.append(letter_material(stops))
    letter = link(bpy.data.objects.new("G_Letter", letter_mesh), logo)

    # Sticker: white face flush with the letter's seam, black rim just behind it.
    white_mesh = build_slab(scene, "Sticker_White", data["white"], 0.0, STICKER_DEPTH, 0.012, lift)
    white_mesh.materials.append(
        plain_material("Sticker_White", (0.95, 0.95, 0.95), 0.3, coat=0.5, glow=0.25))
    white = link(bpy.data.objects.new("Sticker_White", white_mesh), logo)

    black_mesh = build_slab(scene, "Sticker_Black", data["black"], -BLACK_INSET,
                            STICKER_DEPTH + 0.002, 0.006, lift)
    # Hardly any shine, or the rim reflects the front light and turns grey.
    black_mesh.materials.append(
        plain_material("Sticker_Black", (0.006, 0.005, 0.008), 0.6, specular=0.05))
    black = link(bpy.data.objects.new("Sticker_Black", black_mesh), logo)

    root = link(bpy.data.objects.new("Gorka_G", None), logo)
    root.empty_display_type = "PLAIN_AXES"
    for child in (letter, white, black):
        child.parent = root

    # Studio: lights, world, cameras, backdrop.
    centre = (0.0, 0.0, lift)
    scene.world = studio_world()
    area_light("Softbox_Top", (0.0, -2.2, lift + 4.2), centre, 5.0, 380, studio, size_y=1.2)
    area_light("Key", (-3.8, -4.0, lift + 2.0), centre, 2.0, 220, studio)
    area_light("Front_Fill", (0.0, -7.0, lift - 0.3), centre, 5.0, 170, studio)
    area_light("Side_Fill", (4.2, -3.5, lift + 0.4), centre, 3.0, 80, studio)
    area_light("Rim", (3.0, 3.5, lift + 3.0), centre, 1.5, 450, studio)
    area_light("Strip_Left", (-4.5, -1.0, lift + 0.6), centre, 0.35, 120, studio, size_y=4.0)
    front_cam = camera("Camera_Front", (0.0, -12.0, lift + 0.1), (0.0, 0.0, lift), 155, studio)
    angle_cam = camera("Camera_Angle", (-5.6, -9.6, lift + 3.2), (0.05, 0.0, lift - 0.12), 95, studio)
    logo_cam = logo_camera(data, lift, studio)
    floor = backdrop(studio)

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1100
    scene.render.resolution_y = 1200
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    # Standard keeps the logo's violet and pink as they are in the PNG; AgX
    # would wash them out towards pastel.
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = -0.2
    scene.camera = front_cam
    return logo, front_cam, angle_cam, logo_cam, floor


def main():
    args = parse_args()
    here = find_outline()
    data = json.loads((here / "g_outline.json").read_text())

    if not bpy.app.background:
        # Run from Blender's text editor: build into a new scene and leave the
        # open file, its other scenes and its save path alone.
        scene = bpy.data.scenes.new("Gorka G")
        bpy.context.window.scene = scene
        build_scene(scene, data)
        print("Built the 'Gorka G' scene. Render with F12, export from File > Export.")
        return

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    logo, front_cam, angle_cam, logo_cam, floor = build_scene(scene, data)
    scene.view_layers[0].update()

    out = (args.out or here).resolve()
    out.mkdir(parents=True, exist_ok=True)
    blend = out / "gorka-g.blend"
    bpy.context.preferences.filepaths.save_version = 0     # no gorka-g.blend1 backup
    bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
    print("saved", blend.name)

    export_glb(out / "gorka-g.glb", logo)

    if not args.no_render:
        floor.hide_render = True
        render(scene, front_cam, out / "gorka-g-front.png", True, args.samples)
        # The official mark: 4x the flat PNG, for make_icons.py to scale down.
        width_px, height_px = data["pixel_size"]
        render(scene, logo_cam, out / "gorka-mark-3d.png", True, args.samples,
               (4 * width_px, 4 * height_px))
        floor.hide_render = False
        render(scene, angle_cam, out / "gorka-g-angle.png", False, args.samples)


def export_glb(path, collection):
    """Export the logo only, with the gradient carried as vertex colours."""
    letter = collection.objects["G_Letter"]
    mat = letter.data.materials[0]
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    attr = next(n for n in nodes if n.bl_idname == "ShaderNodeVertexColor")
    ramp_link = bsdf.inputs["Base Color"].links[0]
    ramp_out = ramp_link.from_socket
    links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])

    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj.name in collection.objects)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_vertex_color="MATERIAL",
    )
    links.new(ramp_out, bsdf.inputs["Base Color"])
    print("exported", path.name)


if __name__ == "__main__":
    main()
