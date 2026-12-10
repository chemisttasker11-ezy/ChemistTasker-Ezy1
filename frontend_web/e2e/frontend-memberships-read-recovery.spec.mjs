import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const membershipsPath = '/api/v1/my-memberships/';
const adminPath = '/api/v1/pharmacy-admins/my-pending-invitations/';
const adminInvite = {
  id: 32, membership_id: 82, pharmacy_name: 'Synthetic admin invite pharmacy',
  admin_level: 'ROSTER_MANAGER', membership_status: 'PENDING',
};
const acceptedMembership = {
  id: 91, status: 'ACCEPTED', role: 'PHARMACIST', employment_type: 'FULL_TIME',
  created_at: '2026-12-01T00:00:00Z',
  pharmacy_detail: { id: 101, name: 'Synthetic current pharmacy', suburb: 'Southport', state: 'QLD', postcode: '4215' },
};

async function mountMemberships(page, baseURL, role, respond) {
  const reads = [], writes = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
  await installApiFixture(page, roleUsers[role], (route, { path, method }) => {
    if (path !== membershipsPath && path !== adminPath && !path.startsWith(membershipsPath) && !path.startsWith('/api/v1/pharmacy-admins/')) return;
    if (method !== 'GET') {
      writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    reads.push(path);
    return respond(route, path);
  });
  await page.goto(`/dashboard/${role}/memberships`);
  await expect(page).toHaveURL(url => url.pathname === `/dashboard/${role}/memberships`);
  await expect(page.getByRole('heading', { name: 'Memberships', exact: true })).toBeVisible();
  return { reads, writes };
}

const noMemberships = page => page.getByRole('heading', { name: 'No memberships yet' });
const errorTitle = page => page.getByRole('heading', { name: "We couldn't load your memberships" });
const retryButton = page => page.getByRole('button', { name: 'Try again' });
const pairedRead = [membershipsPath, adminPath].sort();

test('Explorer malformed success is neither a verified empty result nor final; keyboard retry checks both lists', async ({ page, baseURL }) => {
  let restored = false;
  await page.setViewportSize({ width: 320, height: 750 });
  await page.addInitScript(() => {
    const apply = () => { document.documentElement.style.fontSize = '130%'; };
    if (document.documentElement) apply();
    else document.addEventListener('DOMContentLoaded', apply, { once: true });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { reads, writes } = await mountMemberships(page, baseURL, 'explorer', (route, path) => json(route,
    path === membershipsPath ? (restored ? { results: [] } : { detail: 'Synthetic malformed response' }) : []));
  await expect(errorTitle(page)).toBeVisible();
  await expect(noMemberships(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
  const error = page.locator('[data-ct-state="error"]');
  expect(await error.evaluate(el => {
    const { left, right } = el.getBoundingClientRect();
    return left >= 0 && right <= window.innerWidth;
  })).toBe(true);
  const button = retryButton(page);
  expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (process.env.CT_MEMBERSHIP_AXE) {
    await page.addScriptTag({ path: process.env.CT_MEMBERSHIP_AXE });
    expect(await page.evaluate(async () => {
      const { violations } = await window.axe.run('[data-ct-state="error"]', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id }) => id);
    })).toEqual([]);
  }
  await button.focus();
  await expect(button).toBeFocused();
  restored = true;
  await page.keyboard.press('Enter');
  await expect(noMemberships(page)).toBeVisible();
  expect(reads.slice(0, 2).sort()).toEqual(pairedRead);
  expect(reads.slice(2).sort()).toEqual(pairedRead);
  expect(writes).toEqual([]);
});

test('Other Staff sees an admin-only invitation without a conflicting verified empty state', async ({ page, baseURL }) => {
  const { reads, writes } = await mountMemberships(page, baseURL, 'otherstaff', (route, path) => json(route,
    path === membershipsPath ? [] : [adminInvite]));
  await expect(page.getByRole('heading', { name: adminInvite.pharmacy_name })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept admin access' })).toBeVisible();
  await expect(noMemberships(page)).toHaveCount(0);
  await expect(page.getByText('1 waiting for your answer', { exact: true })).toBeVisible();
  expect(reads.sort()).toEqual(pairedRead);
  expect(writes).toEqual([]);
});

test('Pharmacist denied paired read leaves working dashboard recovery and no partial cards or retry loop', async ({ page, baseURL }) => {
  const { reads, writes } = await mountMemberships(page, baseURL, 'pharmacist', (route, path) =>
    path === membershipsPath ? json(route, [acceptedMembership]) : json(route, { detail: 'Synthetic denial' }, 403));
  await expect(page.getByRole('heading', { name: "Your memberships aren't available" })).toBeVisible();
  await expect(page.getByRole('heading', { name: acceptedMembership.pharmacy_detail.name })).toHaveCount(0);
  await expect(noMemberships(page)).toHaveCount(0);
  await expect(retryButton(page)).toHaveCount(0);
  expect(reads.sort()).toEqual(pairedRead);
  await page.getByRole('button', { name: 'Back to dashboard' }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/overview$/);
  await expect(page.getByRole('heading', { name: 'Memberships', exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('Pharmacist malformed admin list keeps partial membership actions hidden until both reads succeed', async ({ page, baseURL }) => {
  let ready = false;
  const { reads, writes } = await mountMemberships(page, baseURL, 'pharmacist', (route, path) => json(route,
    path === membershipsPath ? [acceptedMembership] : ready ? [] : { detail: 'Synthetic malformed admin response' }));
  const pharmacy = page.getByRole('heading', { name: acceptedMembership.pharmacy_detail.name });
  await expect(errorTitle(page)).toBeVisible();
  await expect(pharmacy).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Leave pharmacy' })).toHaveCount(0);
  ready = true;
  await retryButton(page).press('Enter');
  await expect(pharmacy).toBeVisible();
  expect(reads.slice(0, 2).sort()).toEqual(pairedRead);
  expect(reads.slice(2).sort()).toEqual(pairedRead);
  expect(writes).toEqual([]);
});

test('Pharmacist healthy membership remains readable with its existing controls', async ({ page, baseURL }) => {
  const { reads, writes } = await mountMemberships(page, baseURL, 'pharmacist', (route, path) => json(route,
    path === membershipsPath ? [acceptedMembership] : []));
  const pharmacy = page.getByRole('heading', { name: acceptedMembership.pharmacy_detail.name });
  await expect(pharmacy).toBeVisible();
  const card = pharmacy.locator('xpath=ancestor::div[contains(@class, "MuiPaper-root")][1]');
  await expect(card.getByText('Active', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Leave pharmacy' })).toBeVisible();
  await expect(noMemberships(page)).toHaveCount(0);
  expect(reads.sort()).toEqual(pairedRead);
  expect(writes).toEqual([]);
  if (process.env.CT_MEMBERSHIP_CARD) {
    await page.evaluate(() => document.fonts.ready);
    await card.screenshot({ path: process.env.CT_MEMBERSHIP_CARD, animations: 'disabled' });
  }
});
