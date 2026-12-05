"""
Build a web asset set from a manifest template.

  python3 tools/sync_media.py blender            # -> public/media/blender/ + manifest.json
  python3 tools/sync_media.py blender --check     # verify only (no writes)

The template (media-src/<set>/manifest.template.json) names *source* files. Paths that start
with "media-src/" are relative to this site (so the photoreal set builds from a plain clone of
the repository); any other path is relative to the original project root, which is the site's
parent folder by default or $TGH_SOURCE_ROOT (the Blender set's originals live there). This tool only READS those sources. It writes:
  - stills as WebP (+ JPEG fallback) at native resolution,
  - videos copied, faststart re-muxed (lossless) or reversed (H.264 CRF 18),
  - media facts (size, fps, frames, duration, bytes, sha256),
  - continuity scores (SSIM of each video's first/last frame vs. its node stills),
  - hotspot geometry merged from media-src/<set>/hotspots/hotspots.json,
into public/media/<set>/manifest.json, and refreshes public/media/sets.json.
Source files are hashed before and after; the run fails if any source changed.
"""
import argparse, copy, hashlib, json, os, pathlib, shutil, subprocess, sys, tempfile
import numpy as np
from PIL import Image

SITE = pathlib.Path(__file__).resolve().parent.parent
ROOT = pathlib.Path(os.environ.get("TGH_SOURCE_ROOT", SITE.parent)).resolve()


def src_path(rel):
    return (SITE if rel.startswith("media-src/") else ROOT) / rel
FFMPEG, FFPROBE = shutil.which("ffmpeg"), shutil.which("ffprobe")


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"command failed: {' '.join(map(str, cmd))}\n{r.stderr[-2000:]}")
    return r.stdout


def probe(p):
    j = json.loads(run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                        "stream=width,height,r_frame_rate,nb_read_frames,codec_name,pix_fmt:format=duration,size",
                        "-of", "json", str(p)]))
    s, f = j["streams"][0], j["format"]
    num, den = map(int, s["r_frame_rate"].split("/"))
    return dict(width=s["width"], height=s["height"], fps=round(num / den, 3), frames=int(s["nb_read_frames"]),
                duration=round(float(f["duration"]), 4), codec=s["codec_name"], pixFmt=s["pix_fmt"])


# ---------- SSIM (greyscale, 7x7 box window) ----------
def _blur(a, r=3):
    k = 2 * r + 1
    p = np.pad(a, r, mode="edge")
    c = np.pad(p.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def ssim(pa, pb, width):
    size = (width, width * 16 // 9)
    A = np.asarray(Image.open(pa).convert("L").resize(size, Image.LANCZOS), dtype=np.float64)
    B = np.asarray(Image.open(pb).convert("L").resize(size, Image.LANCZOS), dtype=np.float64)
    C1, C2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    ma, mb = _blur(A), _blur(B)
    saa, sbb, sab = _blur(A * A) - ma * ma, _blur(B * B) - mb * mb, _blur(A * B) - ma * mb
    return round(float(np.mean(((2 * ma * mb + C1) * (2 * sab + C2)) / ((ma * ma + mb * mb + C1) * (saa + sbb + C2)))), 4)


def frame_png(video, which, out):
    if which == "first":
        run([FFMPEG, "-v", "error", "-y", "-i", str(video), "-frames:v", "1", str(out)])
    else:
        run([FFMPEG, "-v", "error", "-y", "-sseof", "-0.25", "-i", str(video), "-update", "1", str(out)])
    return out


# ---------- main ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("set")
    ap.add_argument("--check", action="store_true", help="verify sources and print the plan, write nothing")
    a = ap.parse_args()

    src_dir = SITE / "media-src" / a.set
    tpl = json.loads((src_dir / "manifest.template.json").read_text())
    out_dir = SITE / "public" / "media" / a.set
    m = copy.deepcopy(tpl)

    # gather sources
    sources = {}
    for nid, n in tpl["nodes"].items():
        if "source" in n["still"]:
            sources[f"still:{nid}"] = src_path(n["still"]["source"])
    for eid, e in tpl["edges"].items():
        if e["kind"] == "video":
            sources[f"video:{eid}"] = src_path(e["video"]["source"])
    missing = [f"{k} -> {p}" for k, p in sources.items() if not p.exists()]
    if missing:
        print("MISSING SOURCES (set not built):\n  " + "\n  ".join(missing))
        sys.exit(2)
    before = {str(p): sha256(p) for p in set(sources.values())}
    if a.check:
        print(json.dumps({k: str(v) for k, v in sources.items()}, indent=1))
        return

    (out_dir / "stills").mkdir(parents=True, exist_ok=True)
    (out_dir / "video").mkdir(parents=True, exist_ok=True)
    (out_dir / "hotspots").mkdir(parents=True, exist_ok=True)
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="sync_media_"))

    # stills
    for nid, n in m["nodes"].items():
        st = n["still"]
        if "sameAs" in st:
            continue
        srcrel = st.pop("source")
        srcp = src_path(srcrel)
        im = Image.open(srcp).convert("RGB")
        base = nid.replace(".", "_")
        im.save(out_dir / "stills" / f"{base}.webp", "WEBP", quality=90, method=6)
        im.save(out_dir / "stills" / f"{base}.jpg", "JPEG", quality=90, optimize=True, progressive=True)
        st.update(src=f"stills/{base}.webp", fallback=f"stills/{base}.jpg", width=im.width, height=im.height,
                  bytes=(out_dir / "stills" / f"{base}.webp").stat().st_size,
                  sourceFile=srcrel)
        n["_stillPng"] = str(srcp)
    for nid, n in m["nodes"].items():
        if "sameAs" in n["still"]:
            ref = m["nodes"][n["still"]["sameAs"]]
            n["still"] = {k: v for k, v in ref["still"].items()}
            n["_stillPng"] = ref["_stillPng"]

    # videos
    report = {}
    for eid, e in m["edges"].items():
        if e["kind"] != "video":
            continue
        v = e["video"]
        srcrel = v.pop("source")
        srcp = src_path(srcrel)
        op = v.pop("op")
        name = f"{eid}.mp4"
        dst = out_dir / "video" / name
        if op == "copy":
            shutil.copyfile(srcp, dst)
        elif op == "faststart":
            run([FFMPEG, "-v", "error", "-y", "-i", str(srcp), "-c", "copy", "-an", "-movflags", "+faststart", str(dst)])
        elif op == "reverse":
            run([FFMPEG, "-v", "error", "-y", "-i", str(srcp), "-vf", "reverse", "-an", "-c:v", "libx264", "-preset", "slow",
                 "-crf", "18", "-g", "24", "-keyint_min", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst)])
        else:
            sys.exit(f"unknown op {op}")
        facts = probe(dst)
        v.update(src=f"video/{name}", bytes=dst.stat().st_size, sha256=sha256(dst), **facts,
                 derivedFrom=srcrel, op=op)
        # continuity
        first = frame_png(dst, "first", tmp / f"{eid}_first.png")
        last = frame_png(dst, "last", tmp / f"{eid}_last.png")
        w = min(facts["width"], 540)
        s0 = ssim(first, m["nodes"][e["from"]]["_stillPng"], w)
        s1 = ssim(last, m["nodes"][e["to"]]["_stillPng"], w)
        e["continuity"] = dict(startSsim=s0, endSsim=s1)
        report[eid] = dict(startSsim=s0, endSsim=s1, startBlendMs=e.get("startBlendMs", 0))

    # hotspots
    hs_file = src_dir / "hotspots" / "hotspots.json"
    hs = json.loads(hs_file.read_text()) if hs_file.exists() else {}
    for nid, n in m["nodes"].items():
        ref = n.get("hotspots")
        if not ref:
            n["hotspots"] = None
            continue
        if ref["from"] not in hs:
            sys.exit(f"MISSING HOTSPOTS '{ref['from']}' for node {nid}: expected in {hs_file.relative_to(SITE)} "
                     "(blender: npm run hotspots; photoreal: export from ?calibrate=1)")
        data = copy.deepcopy(hs[ref["from"]])
        if data.get("matte"):
            shutil.copyfile(src_dir / "hotspots" / data["matte"], out_dir / "hotspots" / data["matte"])
            data["matte"] = f"hotspots/{data['matte']}"
        n["hotspots"] = data

    for n in m["nodes"].values():
        n.pop("_stillPng", None)
    m["basePath"] = f"media/{a.set}/"
    m["generated"] = dict(by="tools/sync_media.py", template=str((src_dir / "manifest.template.json").relative_to(SITE)))
    (out_dir / "manifest.json").write_text(json.dumps(m, indent=1))
    (src_dir / "continuity_report.json").write_text(json.dumps(report, indent=1))

    # sets index
    sets = []
    for d in sorted((SITE / "public" / "media").iterdir()):
        if (d / "manifest.json").exists():
            mm = json.loads((d / "manifest.json").read_text())
            sets.append(dict(id=mm["assetSet"]["id"], label=mm["assetSet"]["label"], manifest=f"media/{d.name}/manifest.json"))
    (SITE / "public" / "media" / "sets.json").write_text(json.dumps(dict(default="blender", sets=sets), indent=1))

    after = {p: sha256(p) for p in before}
    changed = [p for p in before if before[p] != after[p]]
    if changed:
        sys.exit(f"SOURCE FILES CHANGED: {changed}")
    print(f"[sync] {a.set}: {len(m['nodes'])} nodes, {len(m['edges'])} edges, sources unchanged ({len(before)})")
    for k, r in report.items():
        flag = "" if min(r["startSsim"], r["endSsim"]) >= 0.97 else ("  (start blend)" if r["startBlendMs"] else "  <-- CHECK")
        print(f"   {k:22s} start {r['startSsim']:.3f}  end {r['endSsim']:.3f}{flag}")


if __name__ == "__main__":
    main()
