import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

test('worker can name and use the Browse sort and save controls by keyboard', async ({ page }) => {
  const writes = [];
  const shift = {
    id: 901, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM',
    published_rates_visible: false,
    pharmacy_detail: { id: 900, name: 'Synthetic Calendar Pharmacy' },
    slots: [{ id: 902, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', is_recurring: true }],
  };
  const fallback = reviewApi();
  await page.setViewportSize({ width: 390, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
  await installApiFixture(page, { ...roleUsers.pharmacist, memberships: [], verified: true }, (route, ctx) => {
    if (ctx.path.endsWith('/public-shifts/')) return json(route, { results: [shift], count: 1, next: null, previous: null });
    if (ctx.path.endsWith('/shift-saved/')) {
      if (ctx.method === 'GET') return json(route, []);
      if (ctx.method === 'POST') {
        writes.push([ctx.method, route.request().postDataJSON()]);
        return json(route, { id: 908, shift: 901 }, 201);
      }
    }
    if (ctx.path.endsWith('/shift-saved/908/') && ctx.method === 'DELETE') {
      writes.push([ctx.method, 908]);
      return json(route, {});
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/pharmacist/shifts/public?workspace=platform');
  const sort = page.getByRole('combobox', { name: /Sort shifts/ });
  await expect(sort).toBeVisible();
  await expect(page.getByText('Showing 1 opportunity', { exact: true })).toBeVisible();
  await expect(page.getByText('()', { exact: true })).toHaveCount(0);
  await sort.press('Enter');
  await page.getByRole('option', { name: 'Date posted', exact: true }).press('Enter');
  await expect(sort).toContainText('Date posted');
  const direction = page.getByRole('button', { name: 'Switch to ascending order', exact: true })
    .or(page.getByRole('button', { name: 'Switch to descending order', exact: true }));
  await expect(direction).toHaveCount(1);
  await direction.press('Enter');
  expect(writes).toEqual([]);

  const save = page.getByRole('button', { name: 'Save shift at Synthetic Calendar Pharmacy', exact: true });
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  await save.press('Enter');
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await save.press('Enter');
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  expect(writes).toEqual([['POST', { shift: 901 }], ['DELETE', 908]]);
});
