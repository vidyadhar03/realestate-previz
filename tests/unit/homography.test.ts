import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/media/types';
import { applyH, IDENTITY, solveHomography } from '../../src/util/homography';

const sq: Pt[] = [
  [0.2, 0.1],
  [0.8, 0.1],
  [0.8, 0.9],
  [0.2, 0.9],
];

describe('homography', () => {
  it('is the identity when handles have not moved', () => {
    const h = solveHomography(sq, sq)!;
    h.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i], 9));
  });

  it('maps the four handles exactly and keeps interior points inside', () => {
    const dst: Pt[] = [
      [0.25, 0.15],
      [0.7, 0.12],
      [0.78, 0.88],
      [0.18, 0.93],
    ];
    const h = solveHomography(sq, dst)!;
    sq.forEach((p, i) => {
      const q = applyH(h, p);
      expect(q[0]).toBeCloseTo(dst[i][0], 9);
      expect(q[1]).toBeCloseTo(dst[i][1], 9);
    });
    const c = applyH(h, [0.5, 0.5]);
    expect(c[0]).toBeGreaterThan(0.18);
    expect(c[0]).toBeLessThan(0.78);
  });

  it('handles pure translation and scale', () => {
    const dst = sq.map(([x, y]) => [x * 0.5 + 0.1, y * 0.5 + 0.2] as Pt);
    const h = solveHomography(sq, dst)!;
    const q = applyH(h, [0.4, 0.6]);
    expect(q[0]).toBeCloseTo(0.3, 9);
    expect(q[1]).toBeCloseTo(0.5, 9);
  });

  it('rejects degenerate handle layouts', () => {
    const line: Pt[] = [
      [0.1, 0.1],
      [0.2, 0.2],
      [0.3, 0.3],
      [0.4, 0.4],
    ];
    expect(solveHomography(sq, line) ?? solveHomography(line, sq)).toBeNull();
  });
});
