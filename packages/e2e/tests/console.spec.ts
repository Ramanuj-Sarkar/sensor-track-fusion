import { expect, test, type Page } from '@playwright/test';

const clock = (page: Page) => page.locator('.timeline .clock');
const metric = (page: Page, label: string) =>
  page.locator('.metrics > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');

/** Clock text such as "01:23" -> seconds. */
const clockSeconds = async (page: Page) => {
  const [m, s] = (await clock(page).innerText()).split(':').map(Number);
  return (m ?? 0) * 60 + (s ?? 0);
};

/**
 * The server holds one shared simulation, so every test starts by putting it in a known state:
 * running, 4x speed, all sensors online, restarted from t=0 with the fixed seed.
 */
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.conn')).toHaveText('open');

  for (const restore of await page.getByRole('button', { name: /^Restore / }).all()) await restore.click();
  if (await page.getByRole('button', { name: 'Resume' }).isVisible()) await page.getByRole('button', { name: 'Resume' }).click();
  await page.getByLabel('Rate').selectOption('4');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  // Wait for the restarted run to reach the browser so no test asserts on the previous test's leftovers.
  await expect.poll(() => clockSeconds(page)).toBeLessThan(3);
  await expect(metric(page, 'Matched')).toHaveText('0');
});

test('connects and renders the console', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Track Fusion Console' })).toBeVisible();
  await expect(page.getByLabel('Tactical map')).toBeVisible();
  await expect(page.getByLabel('Sensors').locator('li')).toHaveCount(4);
  await expect(page.getByLabel('Sensors')).toContainText('RADAR-W');
  await expect(page.getByLabel('Sensors')).toContainText('AIS-1');
  await expect(page.locator('.error')).toHaveCount(0);
});

test('fuses sensor reports into confirmed tracks that match ground truth', async ({ page }) => {
  // Seed 42 simulates 12 targets; at 4x they should all be tracked within ~30 s of wall time.
  await expect(metric(page, 'Matched')).toHaveText('12', { timeout: 45_000 });

  const rmse = Number.parseFloat(await metric(page, 'RMSE').innerText());
  expect(rmse).toBeLessThan(60);
  expect(Number(await metric(page, 'Missed').innerText())).toBe(0);
  expect(Number(await metric(page, 'False tracks').innerText())).toBeLessThanOrEqual(2);

  const confirmed = page.locator('table.tracks tbody tr.confirmed');
  expect(await confirmed.count()).toBeGreaterThanOrEqual(12);
});

test('draws tracks onto the map canvas', async ({ page }) => {
  await expect(metric(page, 'Matched')).not.toHaveText('0', { timeout: 45_000 });
  const painted = await page.getByLabel('Tactical map').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) opaque++;
    return opaque;
  });
  expect(painted).toBeGreaterThan(1000);
});

test('pause freezes simulated time and resume continues it', async ({ page }) => {
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();

  const frozen = await clockSeconds(page);
  await page.waitForTimeout(1500);
  expect(await clockSeconds(page)).toBe(frozen);

  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(() => clockSeconds(page)).toBeGreaterThan(frozen);
});

test('failing both radars degrades tracking, and restoring them recovers it', async ({ page }) => {
  await expect(metric(page, 'Matched')).toHaveText('12', { timeout: 45_000 });

  await page.getByRole('button', { name: 'Fail RADAR-W' }).click();
  await page.getByRole('button', { name: 'Fail RADAR-E' }).click();
  await expect(page.getByLabel('Sensors').locator('li.offline')).toHaveCount(2);
  // Without radar, aircraft stop being updated and coast/drop, so matches fall.
  await expect.poll(async () => Number(await metric(page, 'Matched').innerText()), { timeout: 45_000 }).toBeLessThan(12);

  await page.getByRole('button', { name: 'Restore RADAR-W' }).click();
  await page.getByRole('button', { name: 'Restore RADAR-E' }).click();
  await expect(page.getByLabel('Sensors').locator('li.offline')).toHaveCount(0);
  await expect.poll(async () => Number(await metric(page, 'Matched').innerText()), { timeout: 45_000 }).toBeGreaterThanOrEqual(11);
});

test('selecting a track highlights its row, and selecting again clears it', async ({ page }) => {
  const row = page.locator('table.tracks tbody tr.confirmed').first();
  await expect(row).toBeVisible({ timeout: 45_000 });
  await row.click();
  await expect(page.locator('table.tracks tbody tr[aria-selected="true"]')).toHaveCount(1);
  await page.locator('table.tracks tbody tr[aria-selected="true"]').click();
  await expect(page.locator('table.tracks tbody tr[aria-selected="true"]')).toHaveCount(0);
});

test('timeline replay pins the view to the past and Go live returns to the present', async ({ page }) => {
  await expect(page.getByLabel('Replay position')).toBeEnabled({ timeout: 15_000 });
  await expect.poll(() => clockSeconds(page)).toBeGreaterThan(3);

  const live = await clockSeconds(page);
  await page.getByLabel('Replay position').fill('0');
  await expect(page.getByRole('button', { name: 'Go live' })).toBeEnabled();
  // Playback controls are disabled while replaying, and the displayed clock is in the past.
  await expect(page.getByRole('button', { name: 'Pause' })).toBeDisabled();
  expect(await clockSeconds(page)).toBeLessThan(live);

  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('button', { name: '● LIVE' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeEnabled();
});

test('reset restarts the simulation from zero', async ({ page }) => {
  await expect.poll(() => clockSeconds(page), { timeout: 20_000 }).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(() => clockSeconds(page)).toBeLessThan(5);
  await expect(metric(page, 'Matched')).toHaveText('0');
});
