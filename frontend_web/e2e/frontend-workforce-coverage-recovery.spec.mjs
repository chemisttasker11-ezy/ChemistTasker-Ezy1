import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const secondPharmacy = { id: 102, name: 'Second Branch Community Pharmacy' };
const owner = {
  ...roleUsers.owner,
  pharmacies: [...roleUsers.owner.pharmacies, secondPharmacy],
  memberships: [...roleUsers.owner.memberships, { ...roleUsers.owner.memberships[0], id: 1021, pharmacy_id: 102, pharmacy_name: secondPharmacy.name }],
};
const routePath = '/dashboard/workforce/settings?pharmacy_id=101';
const firstRule = { id: 20, weekday: 0, start_time: '09:00', end_time: '17:00', role: 'PHARMACIST', minimum_staff: 2, active: true };

async function fixture(page, user, respond) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/)|localhost(?::|\/))/, route => route.abort());
  await installApiFixture(page, user, (route, request) => {
    if (request.method === 'GET' && request.path.endsWith('/pharmacies/')) return json(route, owner.pharmacies);
    if (request.method === 'GET' && request.path.endsWith('/workforce/work-settings/')) return json(route, []);
    if (request.method === 'GET' && request.path.endsWith('/workforce/payroll-configuration/')) {
      return json(route, { use_chemisttasker_payroll: false });
    }
    if (request.path.includes('/workforce/coverage-requirements/')) return respond(route, request);
  });
}

test('coverage retrieval failure is recoverable without changing rules, and a pharmacy switch shows no stale rules', async ({ page }, testInfo) => {
  const reads = [];
  const writes = [];
  let resolveSecond;
  const second = new Promise(resolve => { resolveSecond = resolve; });
  await fixture(page, owner, async (route, { method, url }) => {
    if (method !== 'GET') {
      writes.push(method);
      return json(route, {}, 500);
    }
    const pharmacy = url.searchParams.get('pharmacy_id');
    reads.push(pharmacy);
    if (pharmacy === '102') {
      await second;
      return json(route, []);
    }
    return reads.filter(id => id === '101').length === 1
      ? json(route, { detail: 'Synthetic coverage unavailable' }, 503)
      : json(route, [firstRule]);
  });
  await page.setViewportSize({ width: 390, height: 960 });
  await page.goto(routePath);
  const baseline = process.env.CT_COVERAGE_BEFORE === '1';
  if (baseline) {
    await expect(page.getByText('Request failed with status 503')).toBeVisible();
    await expect(page.getByText(/No coverage rules are configured/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add rule' })).toBeEnabled();
  } else {
    await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t load coverage rules' })).toBeVisible();
    await expect(page.getByText(/No coverage rules/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add rule' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reload coverage rules' })).toBeInViewport({ ratio: 1 });
  }
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: testInfo.outputPath(`${baseline ? 'before' : 'after'}-coverage-error-${width}.png`), animations: 'disabled' });
  }
  if (baseline) return;
  await page.setViewportSize({ width: 320, height: 960 });
  const reload = page.getByRole('button', { name: 'Reload coverage rules' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect((await reload.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await reload.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Coverage rules' })).toBeFocused();
  await expect(page.getByText('Monday · 09:00–17:00')).toBeVisible();
  const select = page.getByRole('combobox', { name: 'Pharmacy' });
  await select.click();
  await page.getByRole('option', { name: secondPharmacy.name }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading coverage rules' })).toBeVisible();
  await expect(page.getByText('Monday · 09:00–17:00')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add rule' })).toHaveCount(0);
  resolveSecond();
  await expect(page.getByText(/No coverage rules yet/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add rule' })).toBeEnabled();
  expect(reads).toEqual(['101', '101', '102']);
  expect(writes).toEqual([]);
});

test('server-denied roster coverage is distinct from failure or empty and offers no mutation', async ({ page }) => {
  await fixture(page, owner, (route) => json(route, { detail: 'Not authorised for this pharmacy' }, 403));
  await page.goto(routePath);
  await expect(page.getByText('You don’t have permission to manage coverage rules for this pharmacy.')).toBeVisible();
  await expect(page.getByText(/No coverage rules/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reload coverage rules' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add rule' })).toHaveCount(0);
});
