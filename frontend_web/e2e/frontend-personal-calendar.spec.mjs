import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

for (const width of [1440, 390]) test(`own imported busy times and confirmed-work warning remain readable at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 960 });
  const requests = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, url, method }) => {
    if (!path.includes('/personal-calendar/')) return;
    requests.push({ path, accountId: url.searchParams.get('account_id'), method });
    if (path.endsWith('/busy/')) return json(route, { account_id: 4, busy: [{ start_at: '2026-12-04T00:00:00Z', end_at: '2026-12-04T01:00:00Z' }] });
    if (path.endsWith('/work/')) return json(route, { account_id: 4, work: [{ busy_conflict: true }] });
  });
  await page.goto('/dashboard/pharmacist/availability');
  const panel = page.getByLabel('Personal calendar busy times', { exact: true });
  await expect(panel.getByRole('heading', { name: 'Personal calendar busy times' })).toBeVisible();
  await expect(panel.getByText(/Unavailable ·/)).toBeVisible();
  await expect(panel.getByText(/confirmed work occurrence/)).toBeVisible();
  await expect(panel.getByText(/Only busy start and end times are saved/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Refresh private busy times' })).toBeEnabled();
  expect(requests.every(row => row.accountId === '4' && row.method === 'GET')).toBe(true);
  await panel.getByRole('button', { name: 'Refresh private busy times' }).click();
  await expect(panel.getByText('Private busy times refreshed.')).toBeVisible();
  // Capture the real built dashboard for human review; do not update any golden.
  await panel.screenshot({ path: testInfo.outputPath(`personal-calendar-${width}.png`) });
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
});

test('private busy times recover from failure without rendering another account response', async ({ page }) => {
  let mode = 'failure';
  await installApiFixture(page, roleUsers.pharmacist, (route, { path }) => {
    if (path.endsWith('/personal-calendar/busy/')) {
      if (mode === 'failure') return json(route, { detail: 'Unavailable' }, 503);
      if (mode === 'wrong-account') return json(route, { account_id: 99, busy: [{ start_at: '1999-12-04T00:00:00Z', end_at: '1999-12-04T01:00:00Z' }] });
      return json(route, { account_id: 4, busy: [] });
    }
    if (path.endsWith('/personal-calendar/work/')) return json(route, { account_id: 4, work: [] });
  });
  await page.goto('/dashboard/pharmacist/availability');
  const panel = page.getByLabel('Personal calendar busy times', { exact: true });
  await expect(panel.getByText(/could not be loaded/)).toBeVisible();
  mode = 'wrong-account'; await panel.getByRole('button', { name: 'Refresh private busy times' }).click();
  await expect(panel.getByText(/could not be loaded/)).toBeVisible();
  await expect(panel.getByText(/1999/)).toHaveCount(0);
  mode = 'empty'; await panel.getByRole('button', { name: 'Refresh private busy times' }).click();
  await expect(panel.getByText(/No personal busy times are imported/)).toBeVisible();
  await expect(panel.getByText('Private busy times refreshed.')).toBeVisible();
});
