import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_MARKETPLACE_RECOVERY !== '1', 'Run against an isolated local Next production build.');

const path = '/marketplace/mine';
const accessPath = '/marketplace/me/access/';
const listingsPath = '/marketplace/me/listings/dashboard/';
const verified = {
  role_code: 'OWNER',
  role_label: 'Pharmacy owner',
  can_trade_personally: true,
  can_trade_for_pharmacy: false,
  blockers: [],
  eligible_pharmacies: [],
};
const unauthorizedDetails = 'Internal recovery detail must not be shown.';

async function installMarketplace(page, testInfo, responses) {
  const origin = new URL(testInfo.project.use.baseURL).origin;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  const calls = [];
  let listingReads = 0;
  await installApiFixture(page, roleUsers.owner, (route, { path: endpoint, method }) => {
    if (!endpoint.includes('/marketplace/')) return undefined;
    calls.push({ endpoint, method });
    if (endpoint.endsWith(accessPath)) return json(route, responses.access ?? verified);
    if (endpoint.endsWith(listingsPath)) {
      const [body, status] = responses.listings[Math.min(listingReads++, responses.listings.length - 1)] ?? [[], 200];
      return json(route, body, status);
    }
    return json(route, { detail: 'Unexpected marketplace request' }, 500);
  });
  return calls;
}

for (const [width, height] of [[390, 844], [1440, 960]]) {
  test(`a failed listing read offers only recovery before confirmed empty at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const calls = await installMarketplace(page, testInfo, { listings: [[{detail: unauthorizedDetails}, 503], [[], 200]] });
    await page.goto(path);
    const main = page.getByRole('main');
    if (process.env.CT_MARKETPLACE_CAPTURE_SIDE === 'before') {
      // This pair captures the old contradiction before checking the intended restorable state below.
      await expect(main.getByText('Request failed with status 503')).toBeVisible();
    } else {
      await expect(main.getByRole('heading', { name: 'Couldn’t load your listings', exact: true })).toBeVisible();
      await expect(main.getByRole('alert')).toHaveText('Try again to check your listings and marketplace access.');
    }
    const captureSide = process.env.CT_MARKETPLACE_CAPTURE_SIDE;
    if (captureSide) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(process.env.CT_MARKETPLACE_CAPTURE_DIR, `${captureSide}-${width}.png`), animations: 'disabled' });
    }
    await expect(main.getByRole('heading', { name: 'No listings yet', exact: true })).toHaveCount(0);
    await expect(main.getByRole('link', { name: /^Add/ })).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('link', { name: '+ Add item', exact: true })).toHaveCount(0);
    await expect(main.getByText(unauthorizedDetails)).toHaveCount(0);
    const retry = main.getByRole('button', { name: 'Retry loading listings' });
    await expect(retry).toBeVisible();
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (process.env.CT_MARKETPLACE_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_MARKETPLACE_AXE_JS });
      const violations = await page.evaluate(async () => (await window.axe.run('main', {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa']}})).violations);
      expect(violations.map(({ id, nodes }) => ({ id, elements: nodes.map(x => x.target) }))).toEqual([]);
    }
    await retry.focus();
    await retry.press('Enter');
    const emptyHeading = main.getByRole('heading', { name: 'No listings yet', exact: true });
    await expect(emptyHeading).toBeFocused();
    await expect(main.getByRole('link', { name: /^Add/ })).toHaveCount(1);
    await expect(main.getByRole('link', { name: 'Add your first item' })).toHaveAttribute('href', '/marketplace/new');
    if (captureSide === 'after') {
      await page.screenshot({ path: resolve(process.env.CT_MARKETPLACE_CAPTURE_DIR, `ready-empty-${width}.png`), animations: 'disabled' });
    }
    expect(new URL(page.url()).pathname).toBe(path);
    expect(calls.filter(call => call.endpoint.endsWith(listingsPath))).toHaveLength(2);
    expect(calls.filter(call => call.endpoint.endsWith(accessPath))).toHaveLength(2);
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  });
}

test('permission denial opens no listing action or repeat read', async ({ page }, testInfo) => {
  const calls = await installMarketplace(page, testInfo, { listings: [[{detail: unauthorizedDetails}, 403]] });
  await page.goto(path);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Listings aren’t available for this account' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Back to marketplace' })).toHaveAttribute('href', '/marketplace');
  await expect(main.getByText(unauthorizedDetails)).toHaveCount(0);
  await expect(main.getByRole('button', { name: /retry/i })).toHaveCount(0);
  await expect(main.getByRole('link', { name: /^Add/ })).toHaveCount(0);
  expect(calls.filter(call => call.endpoint.endsWith(listingsPath))).toHaveLength(1);
  expect(calls.every(({ method }) => method === 'GET')).toBe(true);
});

test('verified blocker keeps its authorized next step without looking like empty listings', async ({ page }, testInfo) => {
  const calls = await installMarketplace(page, testInfo, { access: {...verified, can_trade_personally: false, blockers: [{code:'MOBILE_UNVERIFIED', message:'Verify your mobile number.'}]}, listings: [] });
  await page.goto(path);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Trading is currently blocked' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Verify your mobile number' })).toHaveAttribute('href', '/mobile-verify');
  await expect(main.getByRole('heading', { name: 'No listings yet' })).toHaveCount(0);
  expect(calls.filter(call => call.endpoint.endsWith(listingsPath))).toHaveLength(0);
  expect(calls.every(({ method }) => method === 'GET')).toBe(true);
});

test('verified listings preserve server-provided actions and the shared shortcut remains on other pages', async ({ page }, testInfo) => {
  const title = 'Riverside display cabinet';
  const listing = {
    id: 'd7ebb2b2-08f6-493c-82cf-28d5582024be', slug: 'riverside-display-cabinet', title,
    mode: 'FREE', amount: '0.00', seller_context: 'PERSONAL', category: {slug: 'equipment', name: 'Equipment'},
    publication_status: 'PUBLISHED', availability_status: 'AVAILABLE', version: 13, allowed_actions: ['withdraw'],
    allowed_buyer_roles: [], images: [], escalation_steps: [],
  };
  const calls = await installMarketplace(page, testInfo, { listings: [[[listing], 200]] });
  await page.goto(path);
  const main = page.getByRole('main');
  const card = main.getByRole('article').filter({has: page.getByRole('heading', {name: title})});
  await expect(card.getByRole('heading', {name: title})).toBeVisible();
  await expect(card.getByRole('button', {name: 'Withdraw', exact: true})).toBeVisible();
  await expect(card.getByRole('button', {name: 'Publish listing', exact: true})).toHaveCount(0);
  await expect(card.getByRole('link', {name: 'Public view'})).toHaveAttribute('href', `/marketplace/items/${listing.id}/${listing.slug}`);
  await expect(card.getByText(/version 13/i)).toHaveCount(0);
  await expect(main.getByRole('link', {name: 'Add item', exact: true})).toHaveCount(1);
  await expect(page.getByRole('banner').getByRole('link', {name: '+ Add item', exact: true})).toHaveCount(0);
  expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  await page.goto('/pricing');
  await expect(page.getByRole('banner').getByRole('link', {name: '+ Add item', exact: true})).toHaveAttribute('href', '/marketplace/new');
});
