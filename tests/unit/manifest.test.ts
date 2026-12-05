import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareTopology, resolvePaths, validateManifest } from '../../src/media/manifest';
import type { Manifest } from '../../src/media/types';
import { findAction, missingRequirement, preloadList, routeTarget, fillTemplate } from '../../src/nav/routes';
import { floorAt, pointInPolygon } from '../../src/util/geom';

const load = (p: string): Manifest => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const m = load('public/media/blender/manifest.json');

describe('blender manifest', () => {
  it('is structurally valid (routes connect, media is 9:16)', () => {
    expect(validateManifest(m)).toEqual([]);
  });
  it('has 14 floor hotspots and 4 door slots, two of them visible', () => {
    const f = m.nodes['ext.floors'].hotspots!;
    const d = m.nodes['floor.corridor'].hotspots!;
    expect(f.kind).toBe('floors');
    expect(f.items).toHaveLength(14);
    expect((d.items as { slot: string; visible: boolean }[]).map((i) => `${i.slot}:${i.visible}`)).toEqual(['A:true', 'B:true', 'C:false', 'D:false']);
  });
  it('video edges start and end on their node stills (continuity)', () => {
    for (const [id, e] of Object.entries(m.edges)) {
      if (e.kind !== 'video') continue;
      const c = e.continuity!;
      expect(c.endSsim, id).toBeGreaterThanOrEqual(0.97);
      if (!e.startBlendMs) expect(c.startSsim, id).toBeGreaterThanOrEqual(0.97);
    }
  });
  it('resolves every media path against the set base', () => {
    const r = resolvePaths(m, './');
    expect(r.nodes['ext.master'].still.src).toBe('./media/blender/stills/ext_master.webp');
  });
  it('photoreal template (when present) has the same topology', () => {
    const p = 'media-src/photoreal/manifest.template.json';
    if (!existsSync(new URL(`../../${p}`, import.meta.url))) return;
    expect(compareTopology(m, load(p))).toEqual([]);
  });
});

describe('graph helpers', () => {
  it('routes from side via master into floor selection', () => {
    const a = findAction(m, 'ext.side', 'explore')!;
    expect(a.route.map((s) => s.edge)).toEqual(['side_to_master', 'master_to_floors']);
    expect(routeTarget(m, 'ext.side', a.route)).toBe('ext.floors');
  });
  it('requires a floor and a room before the right actions', () => {
    const tour = findAction(m, 'floor.corridor', 'tourSuite')!;
    expect(missingRequirement(tour, { floor: 5, roomSlot: null, roomAvailable: false })).toBe('room');
    expect(missingRequirement(tour, { floor: 5, roomSlot: 'B', roomAvailable: true })).toBeNull();
  });
  it('preloads the most likely next transition first', () => {
    expect(preloadList(m, 'ext.master')[0]).toMatch(/floors_to_corridor\.mp4$/);
  });
  it('fills caption templates from booking state', () => {
    expect(fillTemplate('Suite {room}', { room: '902' })).toBe('Suite 902');
  });
});

describe('floor hit-testing', () => {
  const items = (m.nodes['ext.floors'].hotspots as { items: Parameters<typeof floorAt>[0] }).items;
  it('every floor centroid hits its own floor', () => {
    for (const it of items) expect(floorAt(items, it.centroid[0], it.centroid[1])).toBe(it.floor);
  });
  it('floors are stacked bottom (1) to top (14)', () => {
    const ys = items.map((i) => i.centroid[1]);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeLessThan(ys[i - 1]);
  });
  it('point-in-polygon basics', () => {
    expect(pointInPolygon(0.5, 0.5, [[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(true);
    expect(pointInPolygon(1.5, 0.5, [[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(false);
  });
});
