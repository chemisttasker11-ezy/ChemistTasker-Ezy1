import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const ownerPath = '/dashboard/owner/manage-pharmacies';
const organizationPath = '/dashboard/organization/manage-pharmacies';
const pharmacy = { id: 101, name: 'Northbank Pharmacy', organization: 301,
  street_address: '20 Test Road', suburb: 'Brisbane', state: 'QLD', postcode: '4000',
  can_edit: false, can_manage_staff: false, timezone: 'Australia/Brisbane' };
const account = { ...roleUsers.organization, role: 'REGION_ADMIN',
  memberships: roleUsers.organization.memberships.map(row => ({ ...row, role: 'REGION_ADMIN', capabilities: ['manage_staff', 'manage_roster'] })) };

async function setup(page, user, { ownerStatus = () => 200, listStatus = () => 200, rows = [pharmacy] } = {}) {
  await page.routeWebSocket('**/*', ws => ws.close());
  const trace = { onboarding: [], list: [], members: [], writes: [] };
  await installApiFixture(page, user, (route, { method, path, url }) => {
    if (path === '/api/v1/users/ws-ticket/') return json(route, { detail: 'No socket in this fixture' }, 403);
    if (!['OPTIONS', 'GET'].includes(method) && !path.endsWith('/users/token/refresh/')) {
      trace.writes.push(path);
      return json(route, { detail: 'Synthetic read-only fixture' }, 405);
    }
    if (path === '/api/v1/owner/onboarding/me/' && method === 'GET') {
      const status = ownerStatus();
      trace.onboarding.push(status);
      return json(route, status === 200 ? { id: 44, completed: true } : { detail: 'Synthetic setup read' }, status);
    }
    if (path === '/api/v1/pharmacies/' && method === 'GET' && url.searchParams.has('page')) {
      const status = listStatus();
      trace.list.push([status, url.searchParams.get('page')]);
      return json(route, status === 200 ? rows : { detail: 'Synthetic pharmacy read' }, status);
    }
    if (method === 'GET' && /\/(?:memberships|pharmacy-admins)\/$/.test(path)) {
      trace.members.push([path, url.searchParams.get('pharmacy') ?? url.searchParams.get('pharmacy_id')]);
    }
  });
  await page.route(url => url.hostname !== '127.0.0.1', route => route.abort());
  return trace;
}

async function openMyPharmacies(page) {
  const navigation = page.getByRole('navigation', { name: 'Dashboard pages' });
  const expand = navigation.getByRole('button', { name: 'Expand Manage Pharmacies subpages' });
  if (await expand.isVisible()) await expand.click();
  await navigation.getByRole('button', { name: 'My Pharmacies', exact: true }).click();
}

test('owner retry must recheck the failed setup read before opening the scoped pharmacy list', async ({ page }) => {
  let setupStatus = 503;
  const trace = await setup(page, roleUsers.owner, { ownerStatus: () => setupStatus });
  await page.goto(ownerPath);
  const retry = page.getByRole('button', { name: /retry/i });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My Pharmacies' })).toHaveCount(0);
  const start = trace.onboarding.length;
  expect(start).toBeGreaterThan(0);
  const listsBeforeRetry = trace.list.length; // The dashboard shell can independently load its workspace picker.
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => trace.onboarding.slice(start)).toEqual([503]);
  await expect(retry).toBeVisible();
  expect(trace.list).toHaveLength(listsBeforeRetry);
  setupStatus = 200;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'My Pharmacies' })).toBeVisible();
  expect(trace.onboarding.slice(start)).toEqual([503, 200]);
  expect(trace.list.slice(listsBeforeRetry)).toEqual([[200, '1']]);
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toHaveCount(1);
  await openMyPharmacies(page);
  await expect(page).toHaveURL(new RegExp(ownerPath + '/my-pharmacies\\?.*view=detail.*pharmacyId=101'));
  await expect(page.getByRole('main').getByText('Northbank Pharmacy', { exact: true }).first()).toBeVisible();
  expect(trace.writes).toHaveLength(0);
});

test('organisation retries the same scoped list and can open only its assigned pharmacy', async ({ page }) => {
  let listStatus = 503;
  const trace = await setup(page, account, { listStatus: () => listStatus, rows: [
    pharmacy, { ...pharmacy, id: 202, name: 'Outside Scope Pharmacy', organization: 302 },
  ] });
  await page.goto(organizationPath);
  const retry = page.getByRole('button', { name: /retry/i });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('main').getByText('Northbank Pharmacy', { exact: true })).toHaveCount(0);
  const before = trace.list.length;
  listStatus = 200;
  await retry.focus();
  await page.keyboard.press('Enter');
  await openMyPharmacies(page);
  await expect(page).toHaveURL(new RegExp(organizationPath + '/my-pharmacies$'));
  await expect(page.getByRole('heading', { name: 'My Pharmacies' })).toBeVisible();
  await expect(page.getByText('Outside Scope Pharmacy', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page).toHaveURL(/view=detail.*pharmacyId=101/);
  expect(trace.list.slice(before).every(([status, page]) => status === 200 && page === '1')).toBe(true);
  expect(trace.list.length).toBeGreaterThan(before);
  expect(trace.onboarding).toHaveLength(0);
  expect(trace.members.some(([, pharmacyId]) => pharmacyId === '101')).toBe(true);
  expect(trace.members.some(([, pharmacyId]) => pharmacyId === '202')).toBe(false);
  expect(trace.writes).toHaveLength(0);
});

test('organisation permission refusal has a direct scoped workspace exit, not endless retry or owner setup', async ({ page }) => {
  const trace = await setup(page, account, { listStatus: () => 403 });
  await page.goto(organizationPath + '/my-pharmacies');
  const exit = page.getByRole('link', { name: 'Back to overview' });
  await expect(exit).toBeVisible();
  await expect(page.getByRole('button', { name: /retry|go to onboarding/i })).toHaveCount(0);
  await exit.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/organization\/overview$/);
  expect(trace.onboarding).toHaveLength(0);
  expect(trace.writes).toHaveLength(0);
});

test('a confirmed empty owner list leaves a direct create path without saving', async ({ page }) => {
  const trace = await setup(page, roleUsers.owner, { rows: [] });
  await page.goto(ownerPath + '/my-pharmacies');
  await expect(page.getByRole('heading', { name: 'My Pharmacies' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Open', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
  const add = page.getByRole('button', { name: 'Add Pharmacy', exact: true });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Add Pharmacy', exact: true })).toBeVisible();
  expect(trace.writes).toHaveLength(0);
});
