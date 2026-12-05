import type { AssetSetIndex, EdgeDef, Manifest, NodeDef, RouteStep } from './types';

/** Structural validation. Returns a list of problems (empty = valid). Pure, so it is unit-tested. */
export function validateManifest(m: Manifest): string[] {
  const errs: string[] = [];
  if (m.schemaVersion !== 1) errs.push(`unsupported schemaVersion ${m.schemaVersion}`);
  if (!m.nodes[m.initialNode]) errs.push(`initialNode ${m.initialNode} missing`);
  const checkRoute = (where: string, route: RouteStep[], from: string) => {
    let at = from;
    for (const step of route) {
      const e = m.edges[step.edge];
      if (!e) {
        errs.push(`${where}: unknown edge ${step.edge}`);
        return;
      }
      if (e.from !== at) errs.push(`${where}: edge ${step.edge} starts at ${e.from}, expected ${at}`);
      at = e.to;
    }
  };
  for (const [id, n] of Object.entries(m.nodes)) {
    if (!n.still?.src) errs.push(`node ${id}: no still`);
    else if (Math.abs(n.still.width / n.still.height - 9 / 16) > 0.002) errs.push(`node ${id}: still is not 9:16`);
    for (const a of n.actions) checkRoute(`node ${id} action ${a.id}`, a.route, id);
    if (n.back) checkRoute(`node ${id} back`, n.back.route, id);
  }
  for (const [id, e] of Object.entries(m.edges)) {
    if (!m.nodes[e.from]) errs.push(`edge ${id}: from ${e.from} missing`);
    if (!m.nodes[e.to]) errs.push(`edge ${id}: to ${e.to} missing`);
    if (e.kind === 'video') {
      const v = e.video;
      if (!v?.src) errs.push(`edge ${id}: no video src`);
      else if (Math.abs(v.width / v.height - 9 / 16) > 0.002) errs.push(`edge ${id}: video is not 9:16`);
    }
  }
  for (const [nid, list] of Object.entries(m.preload ?? {})) {
    if (!m.nodes[nid]) errs.push(`preload: node ${nid} missing`);
    for (const e of list) if (!m.edges[e]) errs.push(`preload ${nid}: edge ${e} missing`);
  }
  return errs;
}

/** Topology must match between asset sets so the app never needs to know which set is loaded. */
export function compareTopology(a: Manifest, b: Manifest): string[] {
  const errs: string[] = [];
  const keys = (o: object) => Object.keys(o).sort().join(',');
  if (keys(a.nodes) !== keys(b.nodes)) errs.push('node ids differ');
  if (keys(a.edges) !== keys(b.edges)) errs.push('edge ids differ');
  for (const id of Object.keys(a.nodes)) {
    const x = a.nodes[id], y = b.nodes[id];
    if (!y) continue;
    if (x.actions.map((q) => q.id).join() !== y.actions.map((q) => q.id).join()) errs.push(`node ${id}: action ids differ`);
    if (x.screen !== y.screen) errs.push(`node ${id}: screen differs`);
  }
  return errs;
}

function resolveUrl(base: string, rel: string): string {
  if (/^(https?:|blob:|data:|\/)/.test(rel)) return rel;
  return base + rel;
}

/** Prefix every media path with the set's base URL so the rest of the app only sees ready URLs. */
export function resolvePaths(m: Manifest, root: string): Manifest {
  const base = root + m.basePath;
  const nodes: Record<string, NodeDef> = {};
  for (const [id, n] of Object.entries(m.nodes)) {
    let hotspots = n.hotspots;
    if (hotspots && hotspots.kind === 'floors' && hotspots.matte) hotspots = { ...hotspots, matte: resolveUrl(base, hotspots.matte) };
    nodes[id] = {
      ...n,
      hotspots,
      still: { ...n.still, src: resolveUrl(base, n.still.src), fallback: n.still.fallback && resolveUrl(base, n.still.fallback) },
    };
  }
  const edges: Record<string, EdgeDef> = {};
  for (const [id, e] of Object.entries(m.edges)) {
    edges[id] = e.kind === 'video' ? { ...e, video: { ...e.video, src: resolveUrl(base, e.video.src) } } : e;
  }
  return { ...m, nodes, edges };
}

export async function loadManifest(requested?: string | null): Promise<Manifest> {
  const root = import.meta.env.BASE_URL ?? './';
  const idx: AssetSetIndex = await (await fetch(root + 'media/sets.json', { cache: 'no-cache' })).json();
  const want = requested ?? (import.meta.env.VITE_ASSET_SET as string | undefined);
  const entry = idx.sets.find((s) => s.id === want) ?? idx.sets.find((s) => s.id === idx.default) ?? idx.sets[0];
  if (!entry) throw new Error('No asset sets are available (public/media/sets.json is empty).');
  const res = await fetch(root + entry.manifest, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Manifest ${entry.manifest}: HTTP ${res.status}`);
  const m: Manifest = await res.json();
  const errs = validateManifest(m);
  if (errs.length) throw new Error(`Manifest ${entry.id} is invalid:\n` + errs.join('\n'));
  return resolvePaths(m, root);
}
