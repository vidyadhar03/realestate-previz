import { expect, test } from '@playwright/test';
import { engineLog, probe, probeScript, skipWhenOffered, tapFloor, waitNode } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(probeScript);
});

test('complete journey: floor 9, suite 902, booked — no gaps, no black frames, no fallbacks', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors');

  await tapFloor(page, 9);
  await expect(page.getByTestId('confirm-floor')).toContainText('Explore floor 9');
  await page.getByTestId('confirm-floor').click();
  await waitNode(page, 'floor.corridor', 40_000);

  await page.getByTestId('door-B').click();
  await expect(page.getByTestId('tour-suite')).toContainText('Tour suite 902');
  await expect(page.getByTestId('suite-card-B')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('tour-suite').click();
  await waitNode(page, 'suite.window', 45_000);

  // Floor 9 Deluxe: 320 × 1.08 = $346 / night; 12–15 Jan 2027 = 3 weekday nights
  await expect(page.getByTestId('nightly')).toContainText('$346');
  await expect(page.getByTestId('total')).toHaveText('$1,038');
  await page.getByTestId('reserve').click();
  await expect(page.getByTestId('summary-total')).toHaveText('$1,038');
  await page.getByTestId('book').click();
  await expect(page.getByText('Your suite is reserved')).toBeVisible({ timeout: 6_000 });
  await expect(page.getByText('Suite 902 · Floor 9')).toBeVisible();

  const log = await engineLog(page);
  expect(log.map((l) => `${l.edge}:${l.result}`)).toEqual([
    'master_to_floors:played',
    'floors_to_corridor:played',
    'corridor_to_suite:played',
  ]);
  const p = await probe(page);
  expect(p.videoFrames).toBeGreaterThan(300);
  expect(p.gaps).toEqual([]);
  expect(p.black).toEqual([]);

  await page.getByTestId('start-over').click();
  await waitNode(page, 'ext.master', 10_000);
  await expect(page.getByRole('button', { name: 'Explore your stay' })).toBeVisible();
});

test('side view → Explore routes back through master (reversed video) into floor selection', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Side' }).click();
  await waitNode(page, 'ext.side', 15_000);
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors', 15_000);
  const log = await engineLog(page);
  expect(log.map((l) => `${l.edge}:${l.result}`)).toEqual(['master_to_side:played', 'side_to_master:played', 'master_to_floors:played']);
  const p = await probe(page);
  expect(p.gaps).toEqual([]);
  expect(p.black).toEqual([]);
});

test('aerial ↔ side chains through master; back returns', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Aerial' }).click();
  await waitNode(page, 'ext.aerial', 15_000);
  await page.getByRole('button', { name: 'Side' }).click();
  await waitNode(page, 'ext.side', 20_000);
  await page.goBack();
  await waitNode(page, 'ext.master', 15_000);
  const log = await engineLog(page);
  expect(log.map((l) => `${l.edge}:${l.result}`)).toEqual([
    'master_to_aerial:played',
    'aerial_to_master:played',
    'master_to_side:played',
    'side_to_master:played',
  ]);
  expect((await probe(page)).gaps).toEqual([]);
});

test('back navigation keeps floor and suite; skip works', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors');
  await tapFloor(page, 7);
  await page.getByTestId('confirm-floor').click();
  await skipWhenOffered(page);
  await waitNode(page, 'floor.corridor', 10_000);
  await page.getByTestId('suite-card-B').click();
  await expect(page.getByTestId('tour-suite')).toContainText('Tour suite 702');

  await page.goBack(); // browser / Android back
  await waitNode(page, 'ext.floors', 10_000);
  await expect(page.getByRole('slider', { name: 'Floor' })).toHaveAttribute('aria-valuenow', '7');

  await page.getByTestId('confirm-floor').click();
  await skipWhenOffered(page);
  await waitNode(page, 'floor.corridor', 10_000);
  await expect(page.getByTestId('suite-card-B')).toHaveAttribute('aria-selected', 'true');
  const log = await engineLog(page);
  expect(log.map((l) => `${l.edge}:${l.result}`)).toEqual([
    'master_to_floors:played',
    'floors_to_corridor:skipped',
    'corridor_to_floors:played',
    'floors_to_corridor:skipped',
  ]);
});

test('rapid repeated taps start only one transition', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  const side = page.getByRole('button', { name: 'Side' });
  await side.click();
  await side.click({ force: true }).catch(() => undefined);
  await page.getByRole('button', { name: 'Aerial' }).click({ force: true, timeout: 1000 }).catch(() => undefined);
  await waitNode(page, 'ext.side', 15_000);
  const log = await engineLog(page);
  expect(log.map((l) => l.edge)).toEqual(['master_to_side']);
});

test('a failed transition video falls back to a soft dip and the journey continues', async ({ page }) => {
  await page.route('**/floors_to_corridor.mp4', (r) => r.abort('failed'));
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors');
  await tapFloor(page, 3);
  await page.getByTestId('confirm-floor').click();
  await waitNode(page, 'floor.corridor', 20_000);
  const log = await engineLog(page);
  expect(log.at(-1)!.result).toBe('fallback');
  await expect(page.getByTestId('suite-card-A')).toBeVisible();
  expect((await probe(page)).gaps).toEqual([]);
});

test('date range, weekend pricing and guest count update the total', async ({ page }) => {
  await page.goto('/?test=1&demo=1');
  await waitNode(page, 'ext.master');
  await page.getByRole('button', { name: 'Explore your stay' }).click();
  await waitNode(page, 'ext.floors');
  await tapFloor(page, 5);
  await page.getByTestId('confirm-floor').click();
  await skipWhenOffered(page);
  await waitNode(page, 'floor.corridor', 10_000);
  await page.getByTestId('suite-card-B').click();
  await page.getByTestId('tour-suite').click();
  await skipWhenOffered(page);
  await waitNode(page, 'suite.window', 10_000);
  // the brief's example: Deluxe Suite 502, 12–15 Jan, 3 nights, $960
  await expect(page.getByTestId('nightly')).toContainText('$320');
  await expect(page.getByTestId('total')).toHaveText('$960');

  await page.getByTestId('open-dates').click();
  await page.getByTestId('day-2027-01-15').click();
  await page.getByTestId('day-2027-01-18').click();
  await page.getByTestId('apply-dates').click();
  // Fri + Sat at 368, Sun at 320
  await expect(page.getByTestId('total')).toHaveText('$1,056');
  await page.getByRole('button', { name: 'More guests' }).click();
  await expect(page.getByTestId('total')).toHaveText('$1,176');
  await expect(page.getByRole('button', { name: 'More guests' })).toBeDisabled();
});
