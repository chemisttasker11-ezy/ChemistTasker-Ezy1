import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('owner shortcuts, desktop sidebar, phone menu and search keep the same pharmacy symbol', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await installApiFixture(page, roleUsers.owner, (route, { path }) => {
    if (path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/dashboard/owner/')) return json(route, { shifts: [], upcoming_stats: {} });
  });
  const url = '/dashboard/owner/overview?workspace=internal&pharmacy_id=101';
  await page.goto(url);
  const icon = 'svg[data-destination-spot="pharmacy"]';
  const navigate = page.locator('nav').locator(icon).first();
  const shortcut = page.locator('main').getByRole('button', { name: 'Manage pharmacies', exact: true });
  await expect(navigate).toBeVisible();
  await expect(shortcut.locator(icon)).toBeVisible();
  const shapes = (loc) => loc.evaluate(svg => [...svg.children].map(node => node.outerHTML.replace(/fill="[^"]*"/g, '')));
  const original = await shapes(navigate);
  expect(await shapes(shortcut.locator(icon))).toEqual(original);

  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole('button', { name: 'Open dashboard navigation' }).click();
  const mobileIcon = page.getByRole('menu').locator(icon).first();
  await expect(mobileIcon).toBeVisible();
  expect(await shapes(mobileIcon)).toEqual(original);
  await page.getByRole('button', { name: 'Collapse menu' }).click();
  await page.getByRole('button', { name: 'open search' }).click();
  const search = page.getByRole('dialog').getByRole('combobox');
  await search.fill('Manage pharmacies');
  const result = page.getByRole('option', { name: /Manage pharmacies/i }).first();
  await expect(result.locator(icon)).toBeVisible();
  expect(await shapes(result.locator(icon))).toEqual(original);
  await result.click();
  await expect(page).toHaveURL(/\/dashboard\/owner\/manage-pharmacies/);
});
