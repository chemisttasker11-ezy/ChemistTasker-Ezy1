import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const origin = process.env.CT_GOODS_WORKSPACE_ORIGIN;
test.skip(!origin, 'Requires an isolated Next production build.');

const route = '/marketplace/exchanges';
const collection = '/api/platform/marketplace/me/exchanges/';
const accessEndpoint = '/api/platform/marketplace/me/access/';
const fixtureDiagnostic = 'Synthetic internal workspace diagnostic';
const access = { role_code: 'PHARMACIST', role_label: 'Pharmacist', can_trade_personally: true, can_trade_for_pharmacy: false, blockers: [], eligible_pharmacies: [] };
const title = 'Riverside display shelves';
const row = { id: 'c32502b1-b269-494c-8e3a-dbc86db68608', listing: '6b3df3c0-5155-4acb-9735-506cc6c73c05',
  listing_title: title, listing_mode: 'SWAP', buying_pharmacy: null, proposed_terms: null, agreed_terms: null, quantity: 1,
  state: 'COMPLETED', version: 24, seller_confirmed: true, buyer_confirmed: true, created_at: '2026-12-02T00:00:00Z',
  updated_at: '2026-12-04T00:00:00Z', messages: [], allowed_actions: [], terms_defaults: null, acceptance_blocker: null };
const empty = page => page.getByRole('heading', { name: 'No exchanges yet.' });
const recovered = page => page.getByRole('heading', { name: title });
const retry = page => page.getByRole('button', {name: 'Try again', exact: true});
const unavailable = page => page.getByRole('heading', {name: 'Couldn’t load your exchanges'});
const waiting = page => page.getByRole('status').filter({hasText: 'Loading your exchanges…'});

function deferred() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

async function setup(page, {width = 390, height = 960, accessRead, listRead} = {}) {
  expect(new URL(origin).origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  await page.setViewportSize({width, height});
  await page.clock.setFixedTime('2026-12-04T06:00:00Z');
  const reads = [], writes = [], errors = [], outside = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', req => {
    const url = new URL(req.request().url());
    if (url.origin === origin) return req.fallback();
    outside.push(url.origin);
    return req.abort();
  });
  let account = roleUsers.pharmacist;
  await installApiFixture(page, account, async (req, {path, method}) => {
    if (method !== 'GET') {
      writes.push([method, path]);
      return json(req, {}, 405);
    }
    if (path.endsWith('/users/me/')) return json(req, account);
    if (path === accessEndpoint || path === collection) {
      reads.push([path, new URL(req.request().url()).search, account.id]);
      if (path === collection) return listRead?.(req, path, account) ?? json(req, [row]);
      return accessRead?.(req, account) ?? json(req, access);
    }
  });
  return {reads, writes, errors, outside, setAccount: value => { account = value; }};
}

const assertSafe = a => {
  expect(a.writes).toEqual([]);
  expect(a.errors).toEqual([]);
  expect(a.outside).toEqual([]);
  expect(a.reads.every(([,params]) => params === '')).toBe(true);
};
const capture = async (page, name) => {
  const path = process.env.CT_GOODS_WORKSPACE_VISUAL;
  if (!path) return;
  await mkdir(path, {recursive: true});
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path: join(path, name + '.png'), animations: 'disabled'});
};

for (const width of [320, 1440]) {
  test(`ordinary exchanges distinguish held, interrupted and recovered reads at ${width}px`, async ({page}) => {
    const first = deferred(), second = deferred();
    let attempt = 0;
    const audit = await setup(page, {width, listRead: async req => {
      if (++attempt === 1) {
        await first.promise;
        return json(req, {detail: fixtureDiagnostic}, 503);
      }
      await second.promise;
      return json(req, [row]);
    }});
    await page.goto(origin + route);
    await expect.poll(() => attempt).toBe(1);
    if (process.env.CT_GOODS_CHARACTERIZE_BASELINE === '1') {
      await expect(empty(page)).toBeVisible();
      first.release();
      await expect(page.locator('main').getByRole('alert')).toContainText(/Request failed with status 503|Synthetic internal workspace diagnostic/);
      await expect(empty(page)).toBeVisible();
      return;
    }
    await expect(waiting(page)).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    first.release();
    await expect(unavailable(page)).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(page.getByText(fixtureDiagnostic)).toHaveCount(0);
    await expect(page.getByText(/Request failed with status/)).toHaveCount(0);
    const box = await retry(page).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(retry(page)).toBeInViewport({ratio: 1});
    if (process.env.CT_GOODS_WORKSPACE_AXE) {
      await page.addScriptTag({path: process.env.CT_GOODS_WORKSPACE_AXE});
      const region = page.locator('.workspace-panel').filter({has: unavailable(page)});
      const failures = await region.evaluate(async node => (await window.axe.run(node, {
        runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']},
      })).violations.map(({id}) => id));
      expect(failures).toEqual([]);
    }
    await retry(page).focus();
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '3px');
    await expect(retry(page)).toHaveCSS('outline-color', 'rgb(82, 34, 184)');
    await capture(page, `retry-${width}`);
    await page.keyboard.press('Enter');
    await expect(waiting(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect.poll(() => attempt).toBe(2);
    await expect(empty(page)).toHaveCount(0);
    second.release();
    await expect(recovered(page)).toBeVisible();
    await expect(page).toHaveURL(origin + route);
    expect(audit.reads.map(([path]) => path)).toEqual([accessEndpoint, collection, accessEndpoint, collection]);
    expect(await page.locator('main.market-workspace').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
    assertSafe(audit);
  });

  test(`ordinary exchange populated and known-empty controls at ${width}px`, async ({page}) => {
    let records = [row];
    const audit = await setup(page, {width, listRead: req => json(req, records)});
    await page.goto(origin + route);
    await expect(recovered(page)).toBeVisible();
    await capture(page, `populated-${width}`);
    records = [];
    const knownEmptyRead = page.waitForResponse(response => response.url() === origin + collection && response.status() === 200);
    await page.reload();
    await knownEmptyRead;
    await expect(empty(page)).toBeVisible();
    await expect(page.getByRole('link', {name: 'Browse marketplace', exact: true})).toHaveAttribute('href', '/marketplace');
    await capture(page, `empty-${width}`);
    assertSafe(audit);
  });
}

test('confirmed refusal retires the exchange collection and points to the live ordinary marketplace', async ({page}) => {
  const audit = await setup(page, {listRead: req => json(req, {detail: fixtureDiagnostic}, 403)});
  await page.goto(origin + route);
  await expect(page.getByRole('heading', {name: 'Your exchanges are unavailable'})).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await expect(page.getByText(fixtureDiagnostic)).toHaveCount(0);
  await expect(page.getByText(/Request failed with status/)).toHaveCount(0);
  const back = page.getByRole('link', {name: 'Browse marketplace', exact: true});
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(origin + '/marketplace');
  await expect(page.locator('main').getByRole('heading', {level: 1, name: 'Useful gear. Passed on.'})).toBeVisible();
  expect(audit.reads.map(([endpoint]) => endpoint)).toEqual([accessEndpoint, collection]);
  assertSafe(audit);
});

test('verified access steps do not open the private collection', async ({page}) => {
  const audit = await setup(page, {accessRead: req => json(req, {...access, blockers: [{code: 'PROFILE_REQUIRED', message: 'Complete your profile first.'}]})});
  await page.goto(origin + route);
  await expect(page.getByRole('heading', {name: 'Complete these access steps'})).toBeVisible();
  await expect(page.getByText('Complete your profile first.')).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  expect(audit.reads.map(([endpoint]) => endpoint)).toEqual([accessEndpoint]);
  assertSafe(audit);
});

test('a held old-account collection cannot fill the new signed-in workspace', async ({page}) => {
  const old = deferred();
  const audit = await setup(page, {listRead: async (req, _, account) => {
    if (account.id === roleUsers.pharmacist.id) {await old.promise;return json(req, [row]);}
    return json(req, []);
  }});
  await page.goto(origin + route);
  await expect.poll(() => audit.reads.filter(([path]) => path === collection)).toHaveLength(1);
  audit.setAccount(roleUsers.owner);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(empty(page)).toBeVisible();
  const oldResponse = page.waitForResponse(response => response.url() === origin + collection && response.status() === 200);
  old.release();
  await oldResponse;
  await expect(recovered(page)).toHaveCount(0);
  await expect(empty(page)).toBeVisible();
  expect(audit.reads.map(([, ,account]) => account)).toEqual([roleUsers.pharmacist.id, roleUsers.pharmacist.id, roleUsers.owner.id, roleUsers.owner.id]);
  assertSafe(audit);
});

test('the ordinary marketplace opens the authorized exchange workspace by keyboard', async ({page}) => {
  const audit = await setup(page);
  await page.goto(origin + '/marketplace');
  const link = page.locator('main').getByRole('link', {name: 'My exchanges', exact: true});
  await expect(link).toHaveAttribute('href', route);
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(origin + route);
  await expect(recovered(page)).toBeVisible();
  expect(audit.reads.map(([endpoint]) => endpoint)).toEqual([accessEndpoint, collection]);
  assertSafe(audit);
});
