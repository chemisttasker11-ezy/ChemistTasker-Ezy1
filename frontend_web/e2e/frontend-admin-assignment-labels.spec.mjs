import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const first = { id: 155, name: 'Harbourview Community Pharmacy and Wellness Centre' };
const second = { id: 166, name: 'Rivergum Pharmacy' };
const ownerOnly = { id: 188, name: 'Owner-only Pharmacy' };
const assignments = [
  { id: 911, pharmacy_id: first.id, pharmacy_name: first.name, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'], is_active: true },
  { id: 912, pharmacy_id: second.id, pharmacy_name: second.name, admin_level: 'COMMUNICATION_MANAGER', capabilities: ['MANAGE_COMMUNICATIONS'], is_active: true },
  { id: 913, pharmacy_id: ownerOnly.id, pharmacy_name: ownerOnly.name, admin_level: 'OWNER', capabilities: [], is_active: true },
];
const rawLabels = /ROSTER_MANAGER|COMMUNICATION_MANAGER/;

async function setup(page, baseURL, width, withAssignments = assignments) {
  const site = [first, second, ownerOnly];
  const user = {
    ...roleUsers.pharmacist, first_name: 'Morgan',
    memberships: [{ pharmacy_id: first.id, pharmacy_name: first.name, role: 'CONTACT', status: 'ACCEPTED', is_active: true }],
    pharmacies: site,
    admin_assignments: withAssignments,
  };
  const origin = new URL(baseURL).origin;
  const apiOrigin = 'http://127.0.0.1:8000';
  await page.setViewportSize({ width, height: 960 });
  await page.routeWebSocket('**/*', ws => ws.close());
  const reads = [], writes = [];
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; }
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push([method, path]); await route.abort(); return true;
    }
    if (path.endsWith('/dashboard/owner/')) {
      const pharmacy = url.searchParams.get('pharmacy_id');
      reads.push({ method, workspace: url.searchParams.get('workspace'), pharmacy });
      return json(route, {
        selected_pharmacy: site.find(value => value.id === Number(pharmacy)),
        shift_summary: { open_count: 0, confirmed_count: 0, all_count: 0, upcoming_confirmed_count: 0 },
        workspace_upcoming_stats: { today: 0, week: 0, month: 0 }, activity: [], shifts: [],
      });
    }
    if (path.endsWith('/pharmacies/')) return json(route, site);
    if (path.endsWith('/pill-rewards/balance/')) return json(route, { balance: 0, shift_post_cost: 5 });
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin || (url.origin === apiOrigin && url.pathname.startsWith('/api/')) ? route.fallback() : route.abort();
  });
  return { reads, writes };
}

async function expectFullText(target, value) {
  await expect(target.getByText(value, { exact: false })).toBeVisible();
  await expect.poll(() => target.evaluate((item, value) => {
    const menu = item.closest('[role=menu]');
    const text = [...item.querySelectorAll('p, span')].find(element =>
      element.textContent.includes(value) && ![...element.children].some(child => child.textContent.includes(value)));
    if (!text || !menu) return false;
    const range = document.createRange();
    range.selectNodeContents(text);
    const bounds = menu.getBoundingClientRect();
    return [...range.getClientRects()].every(rect =>
      rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1);
  }, value)).toBe(true);
}

for (const width of [390, 1440]) {
  test(`delegated labels and selection preserve the exact pharmacy at ${width}`, async ({ page, baseURL }) => {
    const { reads, writes } = await setup(page, baseURL, width);
    await page.goto('/dashboard/admin/155/overview');
    await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
    const profile = page.getByRole('button', { name: 'profile menu', exact: true }).filter({ visible: true });
    if (width === 1440) {
      await expect(profile).toContainText('Roster Manager');
      await expect(profile).not.toContainText(rawLabels);
    }
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    const liveMenu = page.getByRole('menu').filter({ visible: true });
    const roster = liveMenu.getByRole('menuitem', { name: /Harbourview.*Roster Manager/ });
    await expectFullText(roster, first.name);
    await expect(liveMenu.getByRole('menuitem', { name: /Rivergum Pharmacy.*Communication Manager/ })).toBeVisible();
    await expect(liveMenu).not.toContainText(rawLabels);
    await expect(liveMenu.getByText(ownerOnly.name)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(liveMenu).not.toBeVisible();

    await profile.click();
    const rosterProfile = liveMenu.getByRole('menuitem', { name: /Roster Manager.*Harbourview/ });
    await expectFullText(rosterProfile, first.name);
    await expect(rosterProfile).toHaveClass(/Mui-selected/);
    const communicationProfile = liveMenu.getByRole('menuitem', { name: /Communication Manager.*Rivergum/ });
    await communicationProfile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/admin\/166\/overview/);
    await expect.poll(() => reads.findLast(read => read.pharmacy === '166')).toEqual({
      method: 'GET', workspace: 'internal', pharmacy: '166',
    });
    await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Pharmacist', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/pharmacist\/overview/);
    await page.getByRole('button', { name: /Select pharmacy workspace/ }).click();
    const pharmacies = page.getByRole('menu', { name: 'Available pharmacy workspaces', exact: true });
    await expect(pharmacies.getByRole('menuitem', { name: /Rivergum Pharmacy.*Communication Manager/ })).toBeVisible();
    await expect(pharmacies).not.toContainText(rawLabels);
    expect(writes).toEqual([]);
  });
}

test('original worker without a delegated assignment keeps their normal profile', async ({ page, baseURL }) => {
  const { writes } = await setup(page, baseURL, 1440, []);
  await page.goto('/dashboard/pharmacist/overview');
  const profile = page.getByRole('button', { name: 'profile menu', exact: true }).filter({ visible: true });
  await expect(profile).toContainText('Pharmacist');
  await expect(page.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
});

function toolbarControls(page) {
  const masthead = page.locator('[data-ct-dashboard-masthead]');
  return {
    masthead,
    nav: masthead.getByRole('button', { name: 'Open dashboard navigation', exact: true }),
    picker: masthead.getByRole('button', { name: /Select pharmacy workspace/ }),
    worker: masthead.getByRole('button', { name: 'Pharmacist', exact: true }),
    admin: masthead.getByRole('button', { name: 'Admin', exact: true }),
  };
}

async function boxOf(target) {
  await expect(target).toBeVisible();
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  return bounds;
}

for (const width of [320, 360, 390, 430]) {
  test(`dual role shell keeps pharmacy and persona controls in full view at ${width}`, async ({ page, baseURL }) => {
    const { writes } = await setup(page, baseURL, width);
    await page.goto('/dashboard/pharmacist/overview');
    const { masthead, nav, picker, worker, admin } = toolbarControls(page);
    const [headBox, navBox, pickerBox, roleBox, adminBox] = await Promise.all(
      [masthead, nav, picker, worker, admin].map(boxOf),
    );
    for (const b of [navBox, pickerBox, roleBox, adminBox]) {
      expect(b.x).toBeGreaterThanOrEqual(headBox.x);
      expect(b.x + b.width).toBeLessThanOrEqual(headBox.x + headBox.width + 1);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    expect(Math.abs(navBox.y + navBox.height / 2 - pickerBox.y - pickerBox.height / 2)).toBeLessThanOrEqual(1);
    expect(roleBox.y).toBeGreaterThan(pickerBox.y + pickerBox.height);
    expect(Math.abs(roleBox.y - adminBox.y)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await nav.focus();
    await page.keyboard.press('Tab');
    await expect(picker).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(worker).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(admin).toBeFocused();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu').filter({ visible: true });
    await expect(menu.getByRole('menuitem', { name: /Rivergum Pharmacy.*Communication Manager/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(admin).toBeFocused();
    expect(writes).toEqual([]);
  });
}

for (const width of [768, 1024]) {
  test(`wide dual role shell keeps the established same-row controls at ${width}`, async ({ page, baseURL }) => {
    const { writes } = await setup(page, baseURL, width);
    await page.goto('/dashboard/pharmacist/overview');
    const { picker, admin } = toolbarControls(page);
    const [pickerBox, adminBox] = await Promise.all([picker, admin].map(boxOf));
    expect(Math.abs(pickerBox.y + pickerBox.height / 2 - adminBox.y - adminBox.height / 2)).toBeLessThanOrEqual(1);
    expect(pickerBox.x + pickerBox.width).toBeLessThan(adminBox.x);
    expect(writes).toEqual([]);
  });
}

test('delegated narrow shell without a picker keeps the existing same-row controls', async ({ page, baseURL }, testInfo) => {
  const { writes } = await setup(page, baseURL, 390);
  await page.goto('/dashboard/admin/155/overview');
  const { nav, picker, admin } = toolbarControls(page);
  await expect(picker).toHaveCount(0);
  const [navBox, adminBox] = await Promise.all([nav, admin].map(boxOf));
  expect(Math.abs(navBox.y + navBox.height / 2 - adminBox.y - adminBox.height / 2)).toBeLessThanOrEqual(1);
  if (process.env.CT_MASTHEAD_SHOTS) {
    await page.evaluate(() => document.fonts.ready);
    await toolbarControls(page).masthead.screenshot({ path: testInfo.outputPath('delegated-masthead-390.png'), animations: 'disabled' });
  }
  expect(writes).toEqual([]);
});

test('personal narrow shell without a delegated assignment keeps only the pharmacy control', async ({ page, baseURL }) => {
  const { writes } = await setup(page, baseURL, 390, []);
  await page.goto('/dashboard/pharmacist/overview');
  const { nav, picker, worker, admin } = toolbarControls(page);
  await expect(worker).toHaveCount(0);
  await expect(admin).toHaveCount(0);
  const [navBox, pickerBox] = await Promise.all([nav, picker].map(boxOf));
  expect(Math.abs(navBox.y + navBox.height / 2 - pickerBox.y - pickerBox.height / 2)).toBeLessThanOrEqual(1);
  expect(writes).toEqual([]);
});

for (const width of [320, 360, 383]) {
  test(`delegated shell without a picker reveals both roles at ${width}`, async ({ page, baseURL }, testInfo) => {
    const { reads, writes } = await setup(page, baseURL, width);
    await page.goto('/dashboard/admin/155/overview');
    await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
    const { masthead, nav, picker, worker, admin } = toolbarControls(page);
    await expect(picker).toHaveCount(0);
    if (process.env.CT_MASTHEAD_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await masthead.screenshot({ path: testInfo.outputPath(`delegated-masthead-${width}.png`), animations: 'disabled' });
    }
    const [header, navBox, workerBox, adminBox] = await Promise.all([masthead, nav, worker, admin].map(boxOf));
    for (const control of [navBox, workerBox, adminBox]) {
      expect(control.x).toBeGreaterThanOrEqual(header.x);
      expect(control.x + control.width).toBeLessThanOrEqual(header.x + header.width + 1);
      expect(control.width).toBeGreaterThanOrEqual(44);
      expect(control.height).toBeGreaterThanOrEqual(44);
    }
    expect(workerBox.y).toBeGreaterThan(navBox.y);
    expect(adminBox.y).toBe(workerBox.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await nav.focus();
    await page.keyboard.press('Tab');
    await expect(worker).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(admin).toBeFocused();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu').filter({ visible: true });
    const assignment = menu.getByRole('menuitem', { name: /Rivergum Pharmacy.*Communication Manager/ });
    await expect(assignment).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(admin).toBeFocused();
    await page.keyboard.press('Enter');
    await assignment.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/admin\/166\/overview/);
    await expect.poll(() => reads.findLast(read => read.pharmacy === '166')).toEqual({
      method: 'GET', workspace: 'internal', pharmacy: '166',
    });
    expect(writes).toEqual([]);
  });
}
