"""
Verify a built site (default: dist/) or an asset set before deployment.

  python3 tools/verify_media.py            # checks dist/ (run after npm run build)
  python3 tools/verify_media.py public     # checks every set in public/media/

For every asset set found it checks:
  - every still, fallback, hotspot matte and video named by the manifest exists;
  - every MP4 is H.264 (avc1) and fast-start (moov atom before mdat), with no audio track;
  - every file is under Cloudflare Pages' 25 MiB per-file limit, and the total file count is < 20,000.
Pure Python (no ffmpeg needed). Exits non-zero on any failure.
"""
import json, pathlib, struct, sys

LIMIT = 25 * 1024 * 1024
SITE = pathlib.Path(__file__).resolve().parent.parent


def atoms(buf, start=0, end=None):
    end = len(buf) if end is None else end
    i = start
    while i + 8 <= end:
        size, kind = struct.unpack(">I4s", buf[i:i + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack(">Q", buf[i + 8:i + 16])[0]
            hdr = 16
        elif size == 0:
            size = end - i
        if size < hdr:
            break
        yield kind.decode("latin-1"), i, i + hdr, i + size
        i += size


def mp4_facts(path):
    buf = path.read_bytes()
    top = [(k, s) for k, s, _, _ in atoms(buf)]
    order = [k for k, _ in top]
    faststart = "moov" in order and "mdat" in order and order.index("moov") < order.index("mdat")
    codecs, handlers = [], []

    def walk(s, e):
        for k, a, b, z in atoms(buf, s, e):
            if k in ("moov", "trak", "mdia", "minf", "stbl"):
                walk(b, z)
            elif k == "hdlr":
                handlers.append(buf[b + 8:b + 12].decode("latin-1"))
            elif k == "stsd":
                for k2, *_ in atoms(buf, b + 8, z):
                    codecs.append(k2)

    for k, a, b, z in atoms(buf):
        if k == "moov":
            walk(b, z)
    return dict(faststart=faststart, codecs=codecs, audio="soun" in handlers)


def main():
    root = SITE / (sys.argv[1] if len(sys.argv) > 1 else "dist")
    media = root / "media"
    if not media.is_dir():
        sys.exit(f"{media} not found — run npm run build first")
    errors, rows = [], []
    all_files = [p for p in root.rglob("*") if p.is_file()]
    if len(all_files) >= 20000:
        errors.append(f"{len(all_files)} files (Cloudflare Pages limit is 20,000)")
    for p in all_files:
        if p.stat().st_size > LIMIT:
            errors.append(f"{p.relative_to(root)} is {p.stat().st_size / 2**20:.1f} MiB (> 25 MiB)")
    sets = [d for d in sorted(media.iterdir()) if (d / "manifest.json").exists()]
    if not sets:
        errors.append("no asset set with a manifest.json under media/")
    for d in sets:
        m = json.loads((d / "manifest.json").read_text())
        refs = set()
        for n in m["nodes"].values():
            refs.update(x for x in (n["still"].get("src"), n["still"].get("fallback")) if x)
            if n.get("hotspots") and n["hotspots"].get("matte"):
                refs.add(n["hotspots"]["matte"])
        vids = {e["video"]["src"] for e in m["edges"].values() if e["kind"] == "video"}
        for r in sorted(refs | vids):
            if not (d / r).exists():
                errors.append(f"{d.name}: missing {r}")
        for v in sorted(vids):
            p = d / v
            if not p.exists():
                continue
            f = mp4_facts(p)
            ok = f["faststart"] and f["codecs"] and all(c == "avc1" for c in f["codecs"]) and not f["audio"]
            rows.append(f"  {d.name}/{v:34s} {p.stat().st_size / 2**20:6.2f} MiB  codec={','.join(f['codecs']) or '?':5s} "
                        f"faststart={'yes' if f['faststart'] else 'NO'}  audio={'yes' if f['audio'] else 'no'}  {'ok' if ok else 'FAIL'}")
            if not ok:
                errors.append(f"{d.name}/{v}: needs H.264 (avc1), fast-start and no audio — got {f}")
        print(f"[{d.name}] {len(refs)} stills/mattes, {len(vids)} videos")
    print("\n".join(rows))
    total = sum(p.stat().st_size for p in all_files)
    biggest = max(all_files, key=lambda p: p.stat().st_size)
    print(f"{root.name}/: {len(all_files)} files, {total / 2**20:.1f} MiB total, largest {biggest.relative_to(root)} "
          f"{biggest.stat().st_size / 2**20:.2f} MiB (limit 25 MiB)")
    if errors:
        print("FAILED:\n  " + "\n  ".join(errors))
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main()
