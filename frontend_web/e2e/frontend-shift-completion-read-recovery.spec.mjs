import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'America/Los_Angeles' });

const routePath = '/dashboard/shift-reviews';
const apiPath = '/api/v1/ratings/completed-shifts/';
const siteName = 'Harbourview Pharmacy';
const heading = page => page.getByRole('heading', { name: 'Completed shift reviews', exact: true });
const read = (pharmacyId, number = 1) => [apiPath, String(pharmacyId), String(number)];
const blank = (role, pharmacyId) => ({
  account_id: roleUsers[role].id, pharmacy_id: pharmacyId, pharmacy_name: siteName,
  count: 0, next: null, previous: null, results: [],
});

async function mount(page, { role, reply, width = 390 }) {
  const reads = [], writes = [];
  await page.setViewportSize({ width, height: 960 });
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, roleUsers[role], async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; }
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push([path, method]); await route.abort(); return true;
    }
    if (path !== apiPath) return;
    if (method !== 'GET') { await route.abort(); return true; }
    reads.push([path, url.searchParams.get('pharmacy_id'), url.searchParams.get('page')]);
    const [value, status] = reply(reads);
    return json(route, value, status);
  });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.fallback() : route.abort());
  return { reads, writes };
}

test('owner follows the exact pharmacy link and reads a recorded shift review without editing', async ({ page }) => {
  const pharmacyId = 127;
  const recorded = {
    assignment_id: 41, worker_id: 901, version: 'b'.repeat(64), worker_name: 'Cameron Lee',
    date: '2026-12-02', ended_at: '2026-12-02T17:30:00+11:00', timezone: 'Australia/Sydney',
    expect_invoice: false,
    review: { confirmed_worked: true, note: 'Handover confirmed.', recorded_at: '2026-12-03T00:00:00Z' },
  };
  const { reads, writes } = await mount(page, {
    role: 'owner',
    reply: () => [{ ...blank('owner', pharmacyId), count: 1, results: [recorded] }, 200],
  });
  await page.goto(routePath + '?pharmacy_id=' + pharmacyId);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(siteName, { exact: true })).toBeVisible();
  const row = page.getByText('Cameron Lee · 2026-12-02', { exact: true }).locator('xpath=ancestor::div[contains(@class,"MuiPaper-root")][1]');
  await expect(row).toContainText(/5:30:00\s*pm.*Australia\/Sydney/i);
  await expect(row).toContainText('Manager confirmed the shift was worked.');
  await expect(row).toContainText('Handover confirmed.');
  await expect(row.getByRole('button', { name: 'Save shift review' })).toHaveCount(0);
  await expect(row).not.toContainText('expect the contractor’s invoice');
  if (process.env.CT_COMPLETION_HEALTHY_IMAGE) {
    await page.evaluate(() => document.fonts.ready);
    await row.screenshot({ path: process.env.CT_COMPLETION_HEALTHY_IMAGE, animations: 'disabled' });
  }
  expect(reads).toEqual([read(pharmacyId)]);
  expect(writes).toEqual([]);
});

test('organisation reviewer sees a genuine empty pharmacy without an outage or fabricated action', async ({ page }) => {
  const pharmacyId = 101;
  const { reads, writes } = await mount(page, { role: 'organization', reply: () => [blank('organization', pharmacyId), 200] });
  await page.goto(routePath + '?pharmacy_id=' + pharmacyId);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(siteName, { exact: true })).toBeVisible();
  await expect(page.getByText('No completed confirmed posted shifts are available.', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save shift review' })).toHaveCount(0);
  expect(reads).toEqual([read(pharmacyId)]);
  expect(writes).toEqual([]);
});

test('temporary outage retries the same pharmacy and never presents false empty', async ({ page }) => {
  const pharmacyId = 101;
  const { reads, writes } = await mount(page, {
    role: 'owner', width: 320,
    reply: reads => reads.length === 1 ? [{ detail: 'Fixture unavailable' }, 503] : [blank('owner', pharmacyId), 200],
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(routePath + '?pharmacy_id=' + pharmacyId);
  await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
  await expect(heading(page)).toBeVisible();
  const alert = page.getByRole('alert').filter({ hasText: 'We couldn’t load shift reviews. Try refreshing this pharmacy’s reviews.' });
  await expect(alert).toBeVisible();
  await expect(page.getByText('No completed confirmed posted shifts are available.')).toHaveCount(0);
  const refresh = page.getByRole('button', { name: 'Refresh reviews', exact: true });
  expect((await refresh.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  if (process.env.CT_COMPLETION_AXE) {
    await page.addScriptTag({ path: process.env.CT_COMPLETION_AXE });
    expect(await alert.evaluate(async node => {
      const { violations } = await window.axe.run(node, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id }) => id);
    })).toEqual([]);
  }
  await refresh.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No completed confirmed posted shifts are available.')).toBeVisible();
  expect(reads).toEqual([read(pharmacyId), read(pharmacyId)]);
  expect(writes).toEqual([]);
});

test('a worker without review access gets a real dashboard exit rather than a futile refresh', async ({ page }) => {
  const pharmacyId = 101;
  const { reads, writes } = await mount(page, { role: 'pharmacist', reply: () => [{ detail: 'No management access' }, 403] });
  await page.goto(routePath + '?pharmacy_id=' + pharmacyId);
  await expect(page.getByRole('alert').filter({ hasText: 'You don’t have access to these shift reviews. If you think this is a mistake, contact the pharmacy’s owner or admin.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh reviews', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save shift review' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Return to my dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/overview(?:[?#]|$)/);
  await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  expect(reads).toEqual([read(pharmacyId)]);
  expect(writes).toEqual([]);
});

test('a link missing pharmacy context leads safely back without requesting reviews', async ({ page }) => {
  const { reads, writes } = await mount(page, { role: 'owner', reply: () => [blank('owner', 101), 200] });
  await page.goto(routePath);
  await expect(page.getByRole('alert').filter({ hasText: 'Open shift reviews from a pharmacy notification.' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to my dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard\/owner\/overview(?:[?#]|$)/);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});
