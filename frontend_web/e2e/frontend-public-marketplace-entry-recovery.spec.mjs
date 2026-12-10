import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const origin = process.env.CT_PUBLIC_MARKETPLACE_ENTRY_ORIGIN;
test.skip(!origin, 'Run against an isolated local Next build.');

const paths = {
  options: '/marketplace/me/listing-options/',
  catalogue: '/marketplace/catalogue/proposals/',
  transfers: '/marketplace/me/internal-transfers/',
};
const noRecords = { results: [], count: 0, next: null, previous: null };
const listingOptions = {
  can_trade_personally: true, can_trade_for_pharmacy: false,
  role_code: 'OWNER', role_label: 'Owner', blockers: [], eligible_pharmacies: [],
  personal_categories: [], pharmacy_categories: [], role_guidance: [],
};
const privateDetail = 'Synthetic private diagnostic: do not display';

async function fixture(page, { anonymous = false, replies = {} } = {}) {
  const reads = [], writes = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, roleUsers.owner, (route, { path, method }) => {
    if (anonymous && path.endsWith('/users/me/')) return json(route, { detail: 'Signed out' }, 401);
    if (anonymous && path.endsWith('/users/token/refresh/')) return json(route, { detail: 'Signed out' }, 401);
    if (!path.includes('/marketplace/')) return undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      writes.push({ path, method });
      return json(route, { detail: 'Read-only test' }, 405);
    }
    const endpoint = Object.keys(paths).find(key => path.endsWith(paths[key]));
    if (!endpoint) return json(route, noRecords);
    reads.push(endpoint);
    const stack = replies[endpoint];
    if (stack?.length) {
      const [status, data] = stack.shift();
      return json(route, data, status);
    }
    return json(route, endpoint === 'options' ? listingOptions : noRecords);
  });
  return { reads, writes };
}

for (const [pathname, heading, linkName] of [
  ['/marketplace/catalogue', 'Catalogue suggestions', 'Sign in to suggest a product'],
  ['/marketplace/new', 'Sign in to add an item', 'Sign in to list'],
  ['/marketplace/transfers', 'Internal transfers', 'Sign in to view transfers'],
]) {
  test(`signed-out ${pathname} preserves the exact return without a private read or write`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const audit = await fixture(page, { anonymous: true });
    const response = await page.goto(pathname);
    expect(response.status()).toBe(200);
    const body = page.getByRole('main');
    await expect(body.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    const link = body.getByRole('link', { name: linkName, exact: true });
    const target = new URL(await link.getAttribute('href'), origin);
    expect(target.pathname).toBe('/login');
    expect(target.searchParams.get('next')).toBe(pathname);
    await link.focus();
    await link.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === pathname);
    expect(audit.reads).toEqual([]);
    expect(audit.writes).toEqual([]);
  });
}

for (const [pathname, endpoint, button, empty] of [
  ['/marketplace/catalogue', 'catalogue', 'Refresh suggestions', 'You have not submitted any suggestions.'],
  ['/marketplace/transfers', 'transfers', 'Refresh', 'No transfers are available in your current pharmacy scope.'],
]) {
  test(`signed-in ${pathname} distinguishes a failed read from verified empty and recovers without writes`, async ({ page }) => {
    const audit = await fixture(page, { replies: { [endpoint]: [[503, { detail: privateDetail }]] } });
    await page.goto(pathname);
    const body = page.getByRole('main');
    await expect(body.getByRole('alert')).toBeVisible();
    await expect(body.getByText(empty, { exact: true })).toHaveCount(0);
    await expect(body.getByText(privateDetail)).toHaveCount(0);
    const retry = body.getByRole('button', { name: button, exact: true });
    await retry.focus();
    await retry.press('Enter');
    await expect(body.getByText(empty, { exact: true })).toBeVisible();
    await expect(body.getByRole('alert')).toHaveCount(0);
    await expect(body.getByRole('link', { name: 'Back to marketplace' })).toHaveAttribute('href', '/marketplace');
    expect(audit.reads.filter(value => value === endpoint)).toHaveLength(2);
    expect(audit.writes).toEqual([]);
  });
}

test('listing options outage has a branded retry before the wizard is allowed to open', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const audit = await fixture(page, { replies: { options: [[503, { detail: privateDetail }]] } });
  await page.goto('/marketplace/new');
  const body = page.getByRole('main');
  await expect(body.getByRole('heading', { name: 'Marketplace unavailable' })).toBeVisible();
  await expect(body.getByText(privateDetail)).toHaveCount(0);
  await expect(body.getByRole('button', { name: 'Personal item' })).toHaveCount(0);
  await expect(body.getByRole('link', { name: 'Back to marketplace' })).toHaveAttribute('href', '/marketplace');
  const retry = body.getByRole('button', { name: 'Try again' });
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const axeScript = process.env.CT_PUBLIC_MARKETPLACE_ENTRY_AXE;
  if (axeScript) {
    await page.addScriptTag({ path: axeScript });
    const violations = await page.evaluate(async () => (await window.axe.run('main', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations);
    expect(violations.map(({id}) => id)).toEqual([]);
  }
  if (process.env.CT_PUBLIC_MARKETPLACE_ENTRY_EVIDENCE) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(process.env.CT_PUBLIC_MARKETPLACE_ENTRY_EVIDENCE, 'marketplace-new-recovery-320.png'), animations: 'disabled' });
  }
  await retry.focus();
  await retry.press('Enter');
  await expect(body.getByRole('heading', { name: 'What are you listing?' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(audit.reads).toEqual(['options', 'options']);
  expect(audit.writes).toEqual([]);
});

test('denied listing options have no retry or listing action and link back', async ({ page }) => {
  const audit = await fixture(page, { replies: { options: [[403, { detail: privateDetail }]] } });
  await page.goto('/marketplace/new');
  const body = page.getByRole('main');
  await expect(body.getByRole('heading', { name: 'Listing isn’t available for this account' })).toBeVisible();
  await expect(body.getByRole('button')).toHaveCount(0);
  await expect(body.getByText(privateDetail)).toHaveCount(0);
  await expect(body.getByRole('link', { name: 'Back to marketplace' })).toHaveAttribute('href', '/marketplace');
  expect(audit.reads).toEqual(['options']);
  expect(audit.writes).toEqual([]);
});
