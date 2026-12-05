import { expect, type Page } from '@playwright/test';

/**
 * Per-frame media probe, injected before the app loads. On every animation frame it records:
 *  - gaps:  frames where nothing is painted (no opaque still, no visible video, no dip layer)
 *  - black: frames where a visible transition video shows an (almost) black or undecoded picture
 */
export const probeScript = () => {
  const w = window as unknown as Record<string, unknown>;
  const probe = { frames: 0, gaps: [] as unknown[], black: [] as unknown[], videoFrames: 0 };
  w.__probe = probe;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 8;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const t0 = performance.now();
  const loop = () => {
    const st = document.querySelector('[data-testid=stage]');
    const node = document.querySelector('[data-testid=app]')?.getAttribute('data-node');
    if (st && node) {
      const op = (e: Element) => parseFloat(getComputedStyle(e).opacity);
      const imgs = [...st.querySelectorAll('img')];
      const vids = [...st.querySelectorAll('video')];
      const dip = op(st.querySelector('[class*=dip]')!);
      const stillOk = imgs.some((i) => op(i) > 0.99 && i.complete && i.naturalWidth > 0);
      const vis = vids.filter((v) => op(v) > 0.02);
      if (!stillOk && !vis.length && dip < 0.99) probe.gaps.push({ t: Math.round(performance.now() - t0), node });
      for (const v of vis) {
        probe.videoFrames++;
        if (v.readyState < 2) {
          probe.black.push({ t: Math.round(performance.now() - t0), why: 'readyState', rs: v.readyState });
          continue;
        }
        try {
          ctx.drawImage(v, 0, 0, 8, 8);
          const d = ctx.getImageData(0, 0, 8, 8).data;
          let sum = 0;
          for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
          const mean = sum / (d.length / 4) / 3;
          if (mean < 4 && op(v) > 0.5) probe.black.push({ t: Math.round(performance.now() - t0), why: 'black', mean, ct: v.currentTime });
        } catch {
          /* tainted or not ready */
        }
      }
      probe.frames++;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

export async function waitNode(page: Page, node: string, timeout = 15_000) {
  await page.waitForSelector(`[data-testid=app][data-node="${node}"][data-status="idle"]`, { timeout });
}

export async function engineLog(page: Page) {
  return page.evaluate(() => {
    const t = (window as unknown as { __tgh?: { engine: { log: { edge: string; result: string; ms: number; detail?: string }[] } } }).__tgh;
    return t ? [...t.engine.log].reverse() : [];
  });
}

export async function probe(page: Page) {
  return page.evaluate(() => (window as unknown as { __probe: { frames: number; gaps: unknown[]; black: unknown[]; videoFrames: number } }).__probe);
}

type Pt = [number, number];
async function manifest(page: Page) {
  return page.evaluate(async () => (await fetch('media/blender/manifest.json')).json());
}

/** Screen point of a normalised frame coordinate, using the live stage box. */
export async function framePoint(page: Page, p: Pt) {
  const box = (await page.getByTestId('stage').boundingBox())!;
  return { x: box.x + p[0] * box.width, y: box.y + p[1] * box.height };
}

export async function tap(page: Page, x: number, y: number) {
  const touch = await page.evaluate(() => 'ontouchstart' in window);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

export async function tapFloor(page: Page, floor: number) {
  const m = await manifest(page);
  const it = m.nodes['ext.floors'].hotspots.items.find((i: { floor: number }) => i.floor === floor);
  const pt = await framePoint(page, it.centroid);
  const vw = page.viewportSize()!.width;
  expect(pt.x).toBeGreaterThan(0);
  expect(pt.x).toBeLessThan(vw);
  await tap(page, pt.x, pt.y);
  await expect(page.getByRole('slider', { name: 'Floor' })).toHaveAttribute('aria-valuenow', String(floor));
}

export async function skipWhenOffered(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip transition' });
  await expect(skip).toHaveAttribute('data-on', 'true', { timeout: 10_000 });
  await skip.click();
}
