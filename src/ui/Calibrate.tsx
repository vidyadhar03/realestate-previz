import { useEffect, useMemo, useRef, useState } from 'react';
import { useFit } from '../media/frameFit';
import type { DoorHotspot, DoorHotspots, FloorHotspot, FloorHotspots, Manifest, Pt } from '../media/types';
import { useNav } from '../nav/navStore';
import { applyH, round4, solveHomography } from '../util/homography';
import css from './calibrate.module.css';

/**
 * Dev-only hotspot calibration (`npm run dev`, then `?calibrate=1`).
 *
 * The Blender hotspot geometry is reused for a new asset set (e.g. photoreal) by fitting it to that
 * set's still with a homography: drag the four handles onto the matching building / corridor corners,
 * check every outline, then export hotspots.json for media-src/<set>/hotspots/.
 *
 * Floors: handles start on the tower's outer corners at floor 14 (top) and floor 1 (bottom).
 * Doors:  handles start on the corners of the visible door outlines.
 */

type Kind = 'floors' | 'doors';
const STORE = 'tgh.calibrate.v1';

function findHotspots<K extends Kind>(m: Manifest, kind: K) {
  for (const n of Object.values(m.nodes)) if (n.hotspots?.kind === kind) return { node: n, hs: n.hotspots };
  return null;
}

function bbox(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

function sourceHandles(kind: Kind, hs: FloorHotspots | DoorHotspots): Pt[] {
  if (kind === 'floors') {
    const items = (hs as FloorHotspots).items;
    const top = items.reduce((a, b) => (b.floor > a.floor ? b : a));
    const bot = items.reduce((a, b) => (b.floor < a.floor ? b : a));
    const t = bbox(top.polygon);
    const b = bbox(bot.polygon);
    return [
      [t.x0, t.y0],
      [t.x1, t.y0],
      [b.x1, b.y1],
      [b.x0, b.y1],
    ];
  }
  const pts = (hs as DoorHotspots).items.flatMap((d) => (d.visible && d.polygon ? d.polygon : []));
  const b = bbox(pts);
  return [
    [b.x0, b.y0],
    [b.x1, b.y0],
    [b.x1, b.y1],
    [b.x0, b.y1],
  ];
}

function transformFloors(hs: FloorHotspots, h: number[]): FloorHotspots {
  const T = (p: Pt) => round4(applyH(h, p));
  return {
    kind: 'floors',
    // the Blender occlusion matte does not apply to another set's imagery
    items: hs.items.map((f): FloorHotspot => {
      const polygon = f.polygon.map(T);
      const b = bbox(polygon);
      return { ...f, polygon, centroid: T(f.centroid), anchorRight: T(f.anchorRight), anchorLeft: T(f.anchorLeft), yRange: [b.y0, b.y1] };
    }),
  };
}

function transformDoors(hs: DoorHotspots, h: number[]): DoorHotspots {
  const T = (p: Pt) => round4(applyH(h, p));
  return {
    kind: 'doors',
    items: hs.items.map((d): DoorHotspot => {
      if (!d.visible || !d.polygon) return { ...d };
      const polygon = d.polygon.map(T);
      const b = bbox(polygon);
      return {
        ...d,
        polygon,
        centroid: d.centroid && T(d.centroid),
        plaque: d.plaque && T(d.plaque),
        bbox: [b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 1e4) / 1e4) as [number, number, number, number],
      };
    }),
  };
}

type Saved = Partial<Record<Kind, { handles: Pt[]; still?: string }>>;
const load = (): Saved => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Saved;
  } catch {
    return {};
  }
};

export default function Calibrate() {
  const manifest = useNav((s) => s.manifest);
  const fit = useFit();
  const [kind, setKind] = useState<Kind>('floors');
  const [saved, setSaved] = useState<Saved>(load);
  const [still, setStill] = useState<Record<Kind, string | null>>({ floors: null, doors: null });
  const [sel, setSel] = useState(0);
  const [note, setNote] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);

  const found = manifest ? findHotspots(manifest, kind) : null;
  const src = useMemo(() => (found ? sourceHandles(kind, found.hs as FloorHotspots | DoorHotspots) : []), [found, kind]);
  const handles = saved[kind]?.handles ?? src;
  const h = useMemo(() => (src.length === 4 ? solveHomography(src, handles) : null), [src, handles]);

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(saved)), [saved]);

  const out = useMemo(() => {
    if (!found || !h) return null;
    return kind === 'floors' ? transformFloors(found.hs as FloorHotspots, h) : transformDoors(found.hs as DoorHotspots, h);
  }, [found, h, kind]);

  if (!manifest) return null;
  if (!found) return <div className={css.root}>No {kind} hotspots in this manifest.</div>;

  const setHandles = (next: Pt[]) => setSaved((s) => ({ ...s, [kind]: { ...s[kind], handles: next } }));
  const toFrame = (e: React.PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const onMove = (e: React.PointerEvent) => {
    if (drag.current === null) return;
    const next = handles.slice();
    next[drag.current] = toFrame(e);
    setHandles(next);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? 10 : 1) / 1080;
    const d: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!d[e.key]) return;
    e.preventDefault();
    const next = handles.slice();
    next[sel] = [next[sel][0] + d[e.key][0], next[sel][1] + d[e.key][1]];
    setHandles(next);
  };

  const both = () => {
    const other: Kind = kind === 'floors' ? 'doors' : 'floors';
    const o = findHotspots(manifest, other);
    const oh = o && saved[other]?.handles ? solveHomography(sourceHandles(other, o.hs as never), saved[other]!.handles) : null;
    const otherOut = o && (oh ? (other === 'floors' ? transformFloors(o.hs as FloorHotspots, oh) : transformDoors(o.hs as DoorHotspots, oh)) : o.hs);
    return {
      generatedBy: `booking-site ?calibrate=1 (homography from the ${manifest.assetSet.id} set's hotspots)`,
      frame: [manifest.assetSet.frame.width, manifest.assetSet.frame.height],
      [kind]: out,
      ...(otherOut ? { [other]: otherOut } : {}),
      calibration: { floors: saved.floors?.handles ?? null, doors: saved.doors?.handles ?? null },
    };
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(both(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'hotspots.json';
    a.click();
    setNote('Saved hotspots.json — place it in media-src/<set>/hotspots/ and run npm run media <set>');
  };
  const copy = async () => {
    await navigator.clipboard.writeText(JSON.stringify(both(), null, 1));
    setNote('Copied to clipboard');
  };
  const pickStill = (f: File | undefined) => f && setStill((s) => ({ ...s, [kind]: URL.createObjectURL(f) }));

  const W = 1000;
  const H = (W * 16) / 9;
  const P = (p: Pt) => `${(p[0] * W).toFixed(1)},${(p[1] * H).toFixed(1)}`;
  const polys =
    out?.kind === 'floors'
      ? out.items.map((f) => ({ id: `F${f.floor}`, poly: f.polygon, label: f.anchorRight, text: String(f.floor) }))
      : (out?.items ?? []).filter((d) => d.visible && d.polygon).map((d) => ({ id: d.slot, poly: d.polygon!, label: d.centroid!, text: d.slot }));

  return (
    <div className={css.root} data-testid="calibrate">
      <div className={css.frame} style={{ left: fit.left, top: fit.top, width: fit.width, height: fit.height }}>
        <img className={css.still} src={still[kind] ?? found.node.still.src} alt="" />
        <svg
          ref={svgRef}
          className={css.svg}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          tabIndex={0}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onKeyDown={onKey}
        >
          {polys.map((p) => (
            <g key={p.id}>
              <polygon points={p.poly.map(P).join(' ')} className={css.poly} />
              <text x={p.label[0] * W + 6} y={p.label[1] * H + 5} className={css.label}>
                {p.text}
              </text>
            </g>
          ))}
          <polygon points={handles.map(P).join(' ')} className={css.quad} />
          {handles.map((p, i) => (
            <g key={i}>
              <circle
                cx={p[0] * W}
                cy={p[1] * H}
                r={22}
                className={css.handle}
                data-sel={i === sel}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture(e.pointerId);
                  drag.current = i;
                  setSel(i);
                  svgRef.current?.focus();
                }}
              />
              <circle cx={p[0] * W} cy={p[1] * H} r={2.5} className={css.dot} />
            </g>
          ))}
        </svg>
      </div>

      <div className={css.bar}>
        <strong>Calibrate</strong>
        <div className={css.seg}>
          {(['floors', 'doors'] as Kind[]).map((k) => (
            <button key={k} data-on={k === kind} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
        </div>
        <label className={css.btn}>
          Load still…
          <input type="file" accept="image/*" hidden onChange={(e) => pickStill(e.target.files?.[0])} />
        </label>
        <button className={css.btn} onClick={() => setHandles(src)}>
          Reset
        </button>
        <button className={css.btn} onClick={() => void copy()}>
          Copy JSON
        </button>
        <button className={`${css.btn} ${css.primary}`} onClick={download}>
          Export
        </button>
        <span className={css.hint}>
          {note ||
            (kind === 'floors'
              ? 'Drag the handles onto the tower corners: floor 14 top, floor 1 bottom. Arrow keys nudge (Shift ×10).'
              : 'Drag the handles onto the corners of the visible door frames. Arrow keys nudge (Shift ×10).')}
          {!h && ' — handles are degenerate'}
        </span>
      </div>
    </div>
  );
}
