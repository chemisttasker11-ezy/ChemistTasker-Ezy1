import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('owner can return directly to the missing date without losing the shift draft', async ({ page }) => {
  const writes = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
  await installApiFixture(page, roleUsers.owner, (route, { path, method }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) {
      return json(route, [{ id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane', software: [] }]);
    }
    if (method !== 'GET' && /\/(shifts|shift-posting-drafts|billing)\//.test(path)) {
      writes.push(path);
      return json(route, { detail: 'Writing is not part of this fixture' }, 405);
    }
  });

  await page.goto('/dashboard/owner/post-shift?pharmacy_id=101&employment_type=LOCUM&workspace=internal');
  await expect(page.getByRole('group', { name: 'Draft and shift pattern tools' })
    .getByRole('button', { name: 'My saved drafts' })).toBeVisible();
  await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Synthetic shift draft stays in this form');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  for (const region of ['Skills step', 'Who sees it step', 'Dates step']) {
    await next.press('Enter');
    await expect(page.getByRole('region', { name: region, exact: true })).toBeFocused();
  }
  await next.press('Enter');
  await expect(page.getByText('Add at least one date before you continue.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dates step', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go to date fields' }).press('Enter');
  const heading = page.getByRole('heading', { name: 'Add a date', exact: true });
  await expect(heading).toBeFocused();
  const header = await page.getByRole('banner').first().boundingBox();
  expect((await heading.boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  for (const region of ['Who sees it step', 'Skills step', 'Details step']) {
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter');
    await expect(page.getByRole('region', { name: region, exact: true })).toBeFocused();
  }
  await expect(page.getByRole('radio', { name: 'Pharmacist', exact: true })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Synthetic shift draft stays in this form');
  expect(writes).toEqual([]);
});
