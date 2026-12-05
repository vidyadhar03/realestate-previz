import type { ActionDef, Manifest, NodeId, Requirement, RouteStep } from '../media/types';

/** Pure graph helpers (unit-tested). */

export function findAction(m: Manifest, node: NodeId, actionId: string): ActionDef | null {
  return m.nodes[node]?.actions.find((a) => a.id === actionId) ?? null;
}

export function routeTarget(m: Manifest, from: NodeId, route: RouteStep[]): NodeId {
  let at = from;
  for (const s of route) at = m.edges[s.edge].to;
  return at;
}

export interface BookingFacts {
  floor: number | null;
  roomSlot: string | null;
  roomAvailable: boolean;
}

export function missingRequirement(action: ActionDef, b: BookingFacts): Requirement | null {
  for (const r of action.requires ?? []) {
    if (r === 'floor' && b.floor == null) return 'floor';
    if (r === 'room' && (!b.roomSlot || !b.roomAvailable)) return 'room';
  }
  return null;
}

/** Video sources worth downloading while the user is on `node`, most likely first. */
export function preloadList(m: Manifest, node: NodeId): string[] {
  const out: string[] = [];
  for (const id of m.preload?.[node] ?? []) {
    const e = m.edges[id];
    if (e?.kind === 'video' && !out.includes(e.video.src)) out.push(e.video.src);
  }
  return out;
}

export function fillTemplate(t: string, vars: Record<string, string | number | null | undefined>): string {
  return t.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
