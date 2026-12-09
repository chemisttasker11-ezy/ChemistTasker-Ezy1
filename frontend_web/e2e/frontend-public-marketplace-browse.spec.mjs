import { test, expect } from '@playwright/test';
import { json } from './support/apiFixture.mjs';

const origin = process.env.CT_MARKETPLACE_BROWSE_ORIGIN;
const screenshots = process.env.CT_MARKETPLACE_BROWSE_EVIDENCE;
const axeScript = process.env.CT_MARKETPLACE_BROWSE_AXE;
const pagePath = '/marketplace';
const id = 'aa8b8439-58d0-4a4f-8aed-76f041b8ea5e';
const photo = '/api/marketplace/images/298/';
const listingsPath = '/api/platform/marketplace/listings/';
const listing = {
  id, slug: 'riverside-display-cabinet', title: 'Riverside display cabinet',
  summary: 'A timber cabinet used to display books and stationery.',
  mode: 'FREE', item_amount: '0.00', category: { name: 'Pharmacy fixtures', slug: 'pharmacy-fixtures' },
  seller_role_label: 'Verified member', coarse_location: 'Northern NSW',
  images: [{ url: photo, alt: 'Synthetic timber cabinet' }],
};
const pagination = rows => ({ results: rows, count: rows.length, next: null });
const detail = pagePath + '/items/' + id + '/' + listing.slug;

test.skip(!origin, 'Run against an isolated local production Next build.');

async function fixture(page, profile, width) {
  await page.setViewportSize({ width, height: 900 });
  if (width === 320) await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '125%'; }, { once: true });
  });
  const reads = [], unexpected = [], itemReads = [];
  let attempt = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), method = route.request().method(), path = url.pathname;
    if (url.origin !== origin) {
      unexpected.push({ path, method, external: true });
      await route.abort();
      return;
    }
    if (path.endsWith('/users/csrf/') && method === 'GET') return json(route, { csrfToken: 'local-fixture' });
    if (['/api/auth/session', '/api/auth/session/'].includes(path) && method === 'GET' ||
        path.endsWith('/users/token/refresh/') && method === 'POST' ||
        path.endsWith('/users/me/') && method === 'GET') {
      return json(route, { detail: 'No active account' }, 401);
    }
    if (path === photo && method === 'GET') {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#eaf0f6"/><rect x="120" y="55" width="160" height="200" rx="8" fill="#855d4a"/><path stroke="#fabd84" stroke-width="5" d="M128 120h144m-144 65h144"/></svg>' });
    }
    if (path === listingsPath && method === 'GET') {
      reads.push(Object.fromEntries(url.searchParams));
      attempt++;
      if (profile === 'denied') return json(route, { detail: 'Synthetic private HTTP refusal detail' }, 403);
      if (profile === 'retry' && attempt === 1) return json(route, { detail: 'Synthetic private HTTP timeout detail' }, 503);
      if (profile === 'empty' || url.searchParams.get('search') === 'unlikely fixture') return json(route, pagination([]));
      return json(route, pagination([listing]));
    }
    if (path === listingsPath + id + '/' && method === 'GET') {
      itemReads.push(path);
      return json(route, listing);
    }
    if (path.startsWith('/api/') || !['GET', 'HEAD'].includes(method)) {
      unexpected.push({ path, method });
      await route.abort();
      return;
    }
    return route.continue();
  });
  return { reads, unexpected, itemReads };
}

async function capture(page, label) {
  if (!screenshots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: screenshots + '/' + label + '-' + page.viewportSize().width + '.png', animations: 'disabled' });
}

async function assertVisibleAction(action) {
  const box = await action.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeGreaterThan(40);
}

for (const width of [320, 1440]) {
  test(`healthy ordinary goods and working signed-out item view at ${width}`, async ({ page }) => {
    const audit = await fixture(page, 'healthy', width);
    await page.goto(origin + pagePath);
    const headline = page.getByRole('heading', { name: 'Useful gear. Passed on.' });
    await expect(headline).toBeVisible();
    const hero = page.locator('.marketplace-hero-media img');
    await expect.poll(() => hero.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    const row = page.getByRole('article').filter({ has: page.getByRole('heading', { name: listing.title, exact: true }) });
    await expect(row).toBeVisible();
    await expect.poll(() => row.getByRole('img', { name: 'Synthetic timber cabinet' })
      .evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await capture(page, 'healthy-hero');
    const link = row.getByRole('link', { name: 'View listing' });
    await link.focus();
    await capture(page, 'healthy-item');
    await link.press('Enter');
    await expect(page).toHaveURL(origin + detail);
    await expect(page.getByRole('heading', { name: listing.title, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in to contact seller' })).toBeVisible();
    expect(audit.reads).toEqual([{}]);
    expect(audit.itemReads).toEqual([listingsPath + id + '/']);
    expect(audit.unexpected).toEqual([]);
  });

  test(`503 preserves category through keyboard retry; filtered empty clears at ${width}`, async ({ page }) => {
    const audit = await fixture(page, 'retry', width);
    await page.goto(origin + pagePath + '?category=pharmacy-fixtures#browse');
    const browse = page.getByRole('region', { name: 'Browse approved listings.' });
    const retry = browse.getByRole('button', { name: 'Try again' });
    await expect(browse.getByRole('alert')).toContainText("We couldn't load listings.");
    await expect(browse.getByText(/No listings|0 approved listings|Synthetic private/)).toHaveCount(0);
    await assertVisibleAction(retry);
    await retry.focus();
    await capture(page, 'retry');
    await retry.press('Enter');
    await expect(browse.getByRole('heading', { name: listing.title })).toBeVisible();
    expect(audit.reads).toEqual([{ category:'pharmacy-fixtures' }, { category:'pharmacy-fixtures' }]);
    await browse.getByRole('textbox', { name: 'Search listings' }).fill('unlikely fixture');
    await expect(browse.getByRole('heading', { name: 'No listings match your filters.' })).toBeVisible();
    await expect(browse.getByRole('alert')).toHaveCount(0);
    const clear = browse.locator('.marketplace-state').getByRole('button', { name: 'Clear filters' });
    await clear.press('Enter');
    await expect(browse.getByRole('heading', { name: listing.title })).toBeVisible();
    await expect(page).toHaveURL(origin + pagePath + '#browse');
    expect(audit.reads.slice(2)).toEqual([{ search:'unlikely fixture', category:'pharmacy-fixtures' }, {}]);
    expect(audit.unexpected).toEqual([]);
  });

  test(`confirmed empty is different from failed or denied at ${width}`, async ({ page }) => {
    const audit = await fixture(page, 'empty', width);
    await page.goto(origin + pagePath);
    const browse = page.getByRole('region', { name: 'Browse approved listings.' });
    await expect(browse.getByRole('heading', { name: 'No listings yet.' })).toBeVisible();
    await expect(browse.getByRole('status')).toHaveText('0 approved listings');
    await expect(browse.getByRole('alert')).toHaveCount(0);
    await browse.locator('.marketplace-state').scrollIntoViewIfNeeded();
    await capture(page, 'verified-empty');
    expect(audit.reads).toEqual([{}]);
    expect(audit.unexpected).toEqual([]);
  });

  test(`403 offers support without repeating the refused catalogue read at ${width}`, async ({ page }) => {
    const audit = await fixture(page, 'denied', width);
    await page.goto(origin + pagePath + '?category=pharmacy-fixtures#browse');
    const browse = page.getByRole('region', { name: 'Browse approved listings.' });
    const notice = browse.getByRole('alert');
    await expect(notice).toBeVisible();
    if (process.env.CT_MARKETPLACE_BROWSE_BASELINE === '1') {
      await expect(notice.getByRole('button', { name: 'Try again' })).toBeVisible();
      expect(audit.reads).toEqual([{ category:'pharmacy-fixtures' }]);
      expect(audit.unexpected).toEqual([]);
      await notice.scrollIntoViewIfNeeded();
      await capture(page, 'denied');
      return;
    }
    await expect(notice.getByRole('heading', { name: 'Marketplace listings are unavailable.' })).toBeVisible();
    await expect(browse.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(browse.getByText(/No listings|0 approved listings|Synthetic private/)).toHaveCount(0);
    const support = notice.getByRole('link', { name: 'Contact support' });
    await assertVisibleAction(support);
    await support.focus();
    await capture(page, 'denied');
    if (axeScript) {
      await page.addScriptTag({ path: axeScript });
      const violations = await page.evaluate(async () => (await axe.run('#browse .marketplace-state', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })).violations.map(row => row.id));
      expect(violations).toEqual([]);
    }
    await support.press('Enter');
    await expect(page).toHaveURL(origin + '/contact');
    await expect(page.getByRole('main').getByRole('textbox', { name: /email/i })).toBeVisible();
    expect(audit.reads).toEqual([{ category:'pharmacy-fixtures' }]);
    expect(audit.unexpected).toEqual([]);
  });
}
