import { expect, test } from '@playwright/test';
import { framePoint, probeScript, skipWhenOffered, tap, tapFloor, waitNode } from './helpers';

const SIZES = [
  { name: 'iphone-se', width: 375, height: 667 },
  { name: 'iphone-15', width: 390, height: 844 },
  { name: 'iphone-pro-max', width: 430, height: 932 },
  { name: 'android-small', width: 360, height: 800 },
  { name: 'pixel', width: 412, height: 915 },
];

for (const s of SIZES) {
  test(`hotspots stay aligned and UI fits at ${s.name} ${s.width}x${s.height}`, async ({ page }, info) => {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.goto('/?test=1&demo=1');
    await waitNode(page, 'ext.master');
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-1-exterior.png` });
    await page.getByRole('button', { name: 'Explore your stay' }).click();
    await waitNode(page, 'ext.floors');
    for (const f of [1, 5, 9, 14]) await tapFloor(page, f);
    await tapFloor(page, 9);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-2-floors.png` });

    // UI must not overlap: the info card sits below the lowest floor's band
    const m = await page.evaluate(async () => (await fetch('media/blender/manifest.json')).json());
    const floor1 = m.nodes['ext.floors'].hotspots.items[0];
    const card = (await page.getByTestId('confirm-floor').boundingBox())!;
    const f1 = await framePoint(page, floor1.centroid);
    expect(card.y).toBeGreaterThan(f1.y);

    await page.getByTestId('confirm-floor').click();
    await skipWhenOffered(page);
    await waitNode(page, 'floor.corridor', 10_000);
    await page.waitForTimeout(900);
    // tap the centre of each visible door polygon -> that suite is selected
    const doors = m.nodes['floor.corridor'].hotspots.items.filter((d: { visible: boolean }) => d.visible);
    for (const d of doors) {
      const p = await framePoint(page, d.centroid);
      await tap(page, p.x, p.y);
      await expect(page.getByTestId(`suite-card-${d.slot}`)).toHaveAttribute('aria-selected', 'true');
    }
    await page.waitForTimeout(600);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-3-corridor.png` });
    await page.getByTestId('tour-suite').click();
    await skipWhenOffered(page);
    await waitNode(page, 'suite.window', 10_000);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-4-suite.png` });
    // the booking panel must stay inside the viewport
    const reserve = (await page.getByTestId('reserve').boundingBox())!;
    expect(reserve.y + reserve.height).toBeLessThanOrEqual(s.height);
    await page.getByTestId('reserve').click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-5-summary.png` });
    const book = (await page.getByTestId('book').boundingBox())!;
    expect(book.y + book.height).toBeLessThanOrEqual(s.height);
    await page.getByTestId('book').click();
    await expect(page.getByText('Your suite is reserved')).toBeVisible({ timeout: 6000 });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `test-results/screens/${info.project.name}/${s.name}-6-confirmed.png` });
  });
}

test('slow network: the still holds with a loading hairline, then the video plays', async ({ page }) => {
  await page.addInitScript(probeScript);
  await page.route('**/floors_to_corridor.mp4', async (r) => {
    await new Promise((res) => setTimeout(res, 3500));
    await r.continue();
  });
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors');
  await tapFloor(page, 4);
  await page.getByTestId('confirm-floor').click();
  await expect(page.locator('[class*=loading][data-on=true]')).toHaveCount(1, { timeout: 3000 });
  await waitNode(page, 'floor.corridor', 40_000);
  const log = await page.evaluate(() => (window as unknown as { __tgh: { engine: { log: { edge: string; result: string }[] } } }).__tgh.engine.log[0]);
  expect(log).toMatchObject({ edge: 'floors_to_corridor', result: 'played' });
  const p = await page.evaluate(() => (window as unknown as { __probe: { gaps: unknown[]; black: unknown[] } }).__probe);
  expect(p.gaps).toEqual([]);
  expect(p.black).toEqual([]);
});

test('desktop: contained phone-width column with blurred backdrop', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await expect(page.getByTestId('app')).toHaveAttribute('data-mode', 'contain');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  expect(Math.round(stage.height)).toBe(900);
  expect(Math.round(stage.width)).toBe(506);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `test-results/screens/${info.project.name}/desktop-1440.png` });
  await ctx.close();
});
