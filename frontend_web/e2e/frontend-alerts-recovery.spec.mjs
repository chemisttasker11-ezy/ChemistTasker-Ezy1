import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

test('alert settings recover from an incomplete read or save without a second write', async ({ page }) => {
  const fallback = reviewApi();
  const valid = { categories: { offers: { app_enabled: true, email_enabled: false } }, mandatory: ['money'] };
  let reads = 0;
  const writes = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, ctx) => {
    if (!ctx.path.endsWith('/alert-preferences/')) return fallback(route, ctx);
    if (ctx.method === 'PATCH') {
      writes.push(route.request().postDataJSON());
      return json(route, {});
    }
    return json(route, ++reads === 1 ? {} : valid);
  });
  await page.goto('/dashboard/alerts/settings');
  await expect(page.getByRole('heading', { name: 'Alert settings', exact: true })).toBeVisible();
  await expect(page.getByText('Couldn’t load your alert settings. Try again.')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const email = page.getByRole('checkbox', { name: 'Email', exact: true });
  await expect(email).toBeEnabled();
  await expect(email).not.toBeChecked();
  await email.click();
  await expect(page.getByText('Couldn’t confirm your change. Reload your settings before trying again.')).toBeVisible();
  await expect(email).toBeDisabled();
  await expect(email).not.toBeChecked();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(email).toBeEnabled();
  await expect(email).not.toBeChecked();
  expect(writes).toEqual([{ category: 'offers', email_enabled: true }]);
});
