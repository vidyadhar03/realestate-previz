import type { FloorHotspot, Pt } from '../media/types';

export function pointInPolygon(x: number, y: number, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Touch region for scrubbing: the tower's extent plus a comfortable margin. */
export function floorBounds(items: FloorHotspot[], mx = 0.05, my = 0.012): Bounds {
  return {
    x0: Math.min(...items.map((i) => i.anchorLeft[0])) - mx,
    x1: Math.max(...items.map((i) => i.anchorRight[0])) + mx,
    y0: Math.min(...items.map((i) => i.yRange[0])) - my,
    y1: Math.max(...items.map((i) => i.yRange[1])) + my,
  };
}

/** Floor under a normalised point: exact polygon first, otherwise the nearest floor by height. */
export function floorAt(items: FloorHotspot[], x: number, y: number): number | null {
  if (!items.length) return null;
  for (const it of items) if (pointInPolygon(x, y, it.polygon)) return it.floor;
  let best = items[0];
  for (const it of items) if (Math.abs(it.centroid[1] - y) < Math.abs(best.centroid[1] - y)) best = it;
  return best.floor;
}

export function pathD(poly: Pt[], w: number, h: number): string {
  return poly.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`).join('') + 'Z';
}
