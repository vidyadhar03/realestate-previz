"""
Read-only hotspot projection (stage 1 of 2). Runs inside Blender, headless:

  Blender -b <file.blend> --factory-startup -P tools/project_hotspots_blender.py -- \
      --camera cam_master --frame 1 --classify floors --out <dir>/floors_idmap.npz

It casts one ray per pixel from the named camera through a BVH of the visible scene
geometry and records which *hotspot class* each pixel hits (floor 1..14, door slot A..D,
or 0 for everything else). Nothing is rendered and the .blend file is never saved.
Stage 2 (tools/build_hotspots.py, system Python + OpenCV) turns the id-maps into polygons.
"""
import sys, re, argparse, numpy as np
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--camera", required=True)
ap.add_argument("--frame", type=int, default=1)
ap.add_argument("--classify", choices=["floors", "doors"], required=True)
ap.add_argument("--width", type=int, default=540)
ap.add_argument("--out", required=True)
ap.add_argument("--zmin", type=float, default=None, help="only include geometry whose bbox reaches above this z")
ap.add_argument("--zmax", type=float, default=None)
ap.add_argument("--only-classified", action="store_true",
                help="ignore occluders: id-map of the hotspot geometry alone (clean outlines)")
a = ap.parse_args(argv)

scene = bpy.context.scene
scene.frame_set(a.frame)
cam = bpy.data.objects[a.camera]
W = a.width; H = W * 16 // 9
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1080, 1920, 100
depsgraph = bpy.context.evaluated_depsgraph_get()

SLOTS = {"501": 1, "502": 2, "503": 3, "504": 4}   # door slot A..D -> 1..4
def classify(name):
    if a.classify == "floors":
        m = re.match(r"floor_(\d\d)_(slab|facade|railing|balcony_lighting)$", name)
        return int(m.group(1)) if m else 0
    m = re.match(r"r(50[1-4])_(entrance_door|entrance_door_leaf|entrance_frame|entrance_portal|number_digits|number_label)$", name)
    return SLOTS[m.group(1)] if m else 0

verts, polys, poly_cls = [], [], []
for ob in scene.objects:
    if ob.type != "MESH" or ob.hide_render or not ob.visible_get():
        continue
    ev = ob.evaluated_get(depsgraph)
    if a.zmin is not None or a.zmax is not None:
        zs = [(ev.matrix_world @ Vector(c)).z for c in ev.bound_box]
        if (a.zmin is not None and max(zs) < a.zmin) or (a.zmax is not None and min(zs) > a.zmax):
            continue
    if a.only_classified and classify(ob.name) == 0:
        continue
    me = ev.to_mesh()
    mw = ev.matrix_world
    base = len(verts)
    verts.extend([mw @ v.co for v in me.vertices])
    c = classify(ob.name)
    for p in me.polygons:
        polys.append([base + i for i in p.vertices]); poly_cls.append(c)
    ev.to_mesh_clear()
print(f"[hotspots] {len(polys)} polygons, {len(verts)} vertices")
bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False, epsilon=0.0)
poly_cls = np.array(poly_cls, dtype=np.uint8)

# Camera frustum corners (camera space, includes lens shift), z = -1 plane
cd = cam.data
frame = [v / -v.z for v in cd.view_frame(scene=scene)]   # tr, br, bl, tl
tr, br, bl, tl = frame
mw = cam.matrix_world; origin = mw.translation; rot = mw.to_3x3()
ids = np.zeros((H, W), dtype=np.uint8)
depth = np.zeros((H, W), dtype=np.float32)
for y in range(H):
    v = (y + 0.5) / H
    left = tl.lerp(bl, v); right = tr.lerp(br, v)
    for x in range(W):
        d = rot @ left.lerp(right, (x + 0.5) / W)
        loc, nor, idx, dist = bvh.ray_cast(origin, d.normalized())
        if idx is not None:
            ids[y, x] = poly_cls[idx]; depth[y, x] = dist

# Projected anchor points (normalised 0..1, y down) for door plaques / centres
anchors = {}
from bpy_extras.object_utils import world_to_camera_view
if a.classify == "doors":
    for num, s in SLOTS.items():
        for suffix in ("number_digits", "entrance_portal"):
            ob = bpy.data.objects.get(f"r{num}_{suffix}")
            if not ob: continue
            ev = ob.evaluated_get(depsgraph)
            c = sum((ev.matrix_world @ Vector(b) for b in ev.bound_box), Vector()) / 8
            p = world_to_camera_view(scene, cam, c)
            anchors[f"{s}_{suffix}"] = [p.x, 1 - p.y, p.z]
np.savez_compressed(a.out, ids=ids, depth=depth, anchors=np.array(repr(anchors)),
                    meta=np.array(repr(dict(camera=a.camera, frame=a.frame, width=W, height=H,
                                            matrix=[list(r) for r in mw], lens=cd.lens,
                                            shift_x=cd.shift_x, shift_y=cd.shift_y,
                                            blend=bpy.data.filepath))))
print("[hotspots] wrote", a.out, "classes:", sorted(set(np.unique(ids).tolist())))
