import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const worker = { ...roleUsers.pharmacist, memberships: [] };
const token = 'synthetic-invitation';

test('J01: transient invitation failure retries the same link without applying', async ({ page }) => {
  const attempts = [];
  let ready = false;
  await installApiFixture(page, worker, (route, { path, method }) => {
    if (path.endsWith(`/magic/memberships/${token}/`)) {
      attempts.push([path, method]);
      if (!ready) return json(route, { detail: 'Synthetic interruption' }, 503);
      return json(route, { pharmacy: 101, pharmacy_name: 'Synthetic Pharmacy', category: 'LOCUM_CASUAL', payroll_enabled: false });
    }
  });

  const path = `/membership/apply/${token}`;
  await page.goto(path);
  const retry = page.getByRole('button', { name: 'Retry invitation' });
  await expect(page.getByRole('alert').filter({ has: retry })).toContainText("Couldn't load your invitation");
  const previousCount = attempts.length;
  expect(previousCount).toBeGreaterThan(0);
  ready = true;
  await retry.focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: 'Synthetic Pharmacy' })).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(path);
  expect(attempts.length).toBeGreaterThan(previousCount);
  expect(attempts.every(([url, method]) => url.endsWith(`/${token}/`) && method === 'GET')).toBe(true);
});

test('J01: expired invitation explains how to continue without retrying', async ({ page }) => {
  await installApiFixture(page, worker, (route, { path }) => {
    if (path.endsWith(`/magic/memberships/${token}/`)) return json(route, { detail: 'Expired' }, 410);
  });
  await page.goto(`/membership/apply/${token}`);
  await expect(page.getByRole('alert')).toContainText('This invitation has expired. Ask the pharmacy for a new link.');
  await expect(page.getByRole('button', { name: 'Retry invitation' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Login', exact: true })).toHaveAttribute('href', '/login');
});
