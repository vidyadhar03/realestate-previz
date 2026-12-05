"""
Stage 2 of the hotspot pipeline (system Python: numpy, OpenCV, Pillow).
Turns the Blender id-maps into manifest-ready hotspot geometry, normalised to the
media frame (0..1, origin top-left), plus occlusion mattes and sign-off overlays.

Output: media-src/blender/hotspots/hotspots.json, *_matte.png, overlay_*.png
"""
import json, ast, pathlib
import numpy as np, cv2
from PIL import Image, ImageDraw

HERE = pathlib.Path(__file__).resolve().parent.parent
HS = HERE / "media-src/blender/hotspots"
ROOT = HERE.parent
SLOT = {1: "A", 2: "B", 3: "C", 4: "D"}

def load(name):
    d = np.load(HS / f"{name}.npz")
    return d["ids"], ast.literal_eval(str(d["meta"])), ast.literal_eval(str(d["anchors"]))

def outline(mask, eps_px):
    m = cv2.morphologyEx(mask.astype(np.uint8) * 255, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs:
        return None
    c = max(cs, key=cv2.contourArea)[:, 0, :].astype(np.float32)
    # smooth the pixel staircase along the contour (circular moving average), then simplify
    k = 7
    pad = np.concatenate([c[-k:], c, c[:k]])
    ker = np.ones(2 * k + 1, np.float32) / (2 * k + 1)
    sm = np.stack([np.convolve(pad[:, i], ker, mode="same")[k:-k] for i in (0, 1)], 1)
    c = cv2.approxPolyDP(sm.reshape(-1, 1, 2), eps_px, True)[:, 0, :].astype(float)
    return c

def norm(pts, W, H):
    return [[round(x / W, 4), round(y / H, 4)] for x, y in pts]

def matte(clean, scene, classes, out):
    """White where the hotspot geometry is visible, black where something stands in front of it."""
    occluded = np.isin(clean, classes) & (scene != clean)
    m = np.where(occluded, 0, 255).astype(np.uint8)
    m = cv2.GaussianBlur(cv2.erode(m, np.ones((3, 3), np.uint8)), (5, 5), 0)
    Image.fromarray(m).resize((m.shape[1] // 2, m.shape[0] // 2), Image.LANCZOS).save(out)
    return float(occluded.sum() / max(1, np.isin(clean, classes).sum()))

def floors():
    clean, meta, _ = load("floors_clean"); scene, _, _ = load("floors_scene")
    H, W = clean.shape
    items = []
    for f in range(1, 15):
        mask = clean == f
        poly = outline(mask, 1.2)
        ys, xs = np.nonzero(mask)
        cy = float(np.median(ys))
        band = mask[int(cy) - 2:int(cy) + 3]
        bx = np.nonzero(band.any(0))[0]
        vis = scene == f
        items.append(dict(
            floor=f,
            polygon=norm(poly, W, H),
            centroid=[round(float(xs.mean()) / W, 4), round(cy / H, 4)],
            anchorRight=[round(float(bx.max()) / W, 4), round(cy / H, 4)],
            anchorLeft=[round(float(bx.min()) / W, 4), round(cy / H, 4)],
            yRange=[round(float(ys.min()) / H, 4), round(float(ys.max()) / H, 4)],
            visibleFraction=round(float(vis.sum()) / mask.sum(), 3),
        ))
    occ = matte(clean, scene, list(range(1, 15)), HS / "floors_matte.png")
    return dict(kind="floors", camera=meta["camera"], source=pathlib.Path(meta["blend"]).name,
                matte="floors_matte.png", occludedFraction=round(occ, 3), items=items)

def doors():
    clean, meta, anchors = load("doors_clean"); scene, _, _ = load("doors_scene")
    H, W = clean.shape
    items = []
    for k, s in SLOT.items():
        mask = scene == k          # doors: walls matter, so use the occluded (scene) id-map
        px = int(mask.sum())
        plaque = anchors.get(f"{k}_number_digits"); centre = anchors.get(f"{k}_entrance_portal")
        on_screen = px > 50 and plaque and plaque[2] > 0
        it = dict(slot=s, visible=bool(on_screen), pixelArea=round(px / (W * H), 5))
        if on_screen:
            hull = cv2.convexHull(np.argwhere(mask)[:, ::-1].astype(np.int32))
            poly = cv2.approxPolyDP(hull, 1.5, True)[:, 0, :].astype(float)
            ys, xs = np.nonzero(mask)
            it.update(polygon=norm(poly, W, H),
                      centroid=[round(float(xs.mean()) / W, 4), round(float(ys.mean()) / H, 4)],
                      plaque=[round(plaque[0], 4), round(plaque[1], 4)],
                      bbox=[round(xs.min() / W, 4), round(ys.min() / H, 4), round(xs.max() / W, 4), round(ys.max() / H, 4)],
                      distance_m=round(centre[2], 2))
        else:
            it.update(direction="behind" if (plaque and plaque[2] < 0) else "offscreen",
                      distance_m=round(abs(centre[2]), 2) if centre else None)
        items.append(it)
    return dict(kind="doors", camera=meta["camera"], frame=meta["frame"],
                source=pathlib.Path(meta["blend"]).name, items=items)

def overlay(still, hs, out, w=540):
    im = Image.open(still).convert("RGB").resize((w, w * 16 // 9), Image.LANCZOS)
    d = ImageDraw.Draw(im, "RGBA"); H = im.height
    for it in hs["items"]:
        if not it.get("polygon"):
            continue
        pts = [(x * w, y * H) for x, y in it["polygon"]]
        d.polygon(pts, fill=(212, 175, 103, 40), outline=(212, 175, 103, 255))
        cx, cy = it["centroid"]; d.text((cx * w - 6, cy * H - 6), str(it.get("floor", it.get("slot"))), fill=(255, 255, 255))
    im.save(out)

if __name__ == "__main__":
    data = dict(generatedBy="tools/project_hotspots.sh + tools/build_hotspots.py", frame=[1080, 1920],
                floors=floors(), doors=doors())
    (HS / "hotspots.json").write_text(json.dumps(data, indent=1))
    overlay(ROOT / "renders/master_view.png", data["floors"], HS / "overlay_floors_master_view.png")
    overlay(ROOT / "renders/room_tour_refs/previews/stills/corridor_start.png", data["doors"], HS / "overlay_doors_corridor.png")
    print("[hotspots] floors:", len(data["floors"]["items"]), "occluded", data["floors"]["occludedFraction"],
          "| doors:", [(i["slot"], i["visible"]) for i in data["doors"]["items"]])
