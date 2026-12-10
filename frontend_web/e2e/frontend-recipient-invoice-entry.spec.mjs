import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi, reviewInvoice } from './support/reviewFixture.mjs';

const site = { ...pharmacyRecord, id: 202, name: 'Fixture Lakeside pharmacy', organization: 301 };
const scope = '?workspace=internal&pharmacy_id=202';
const endpoint = '/api/v1/finance/received-invoices/';
const detail = endpoint + '41/';
const invoice = { ...reviewInvoice, payload: { ...reviewInvoice.payload, issuer_name: 'Riley Fixture' } };
const result = rows => ({ results: rows, count: rows.length, next: null, previous: null });
const listTitle = page => page.getByRole('heading', { name: 'Received invoices', exact: true });
const drawer = page => page.getByRole('dialog', { name: 'INV-0041', exact: true });

test.use({ viewport: { width: 390, height: 940 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Invoice fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, role, { failList = false, failDetail = false } = {}) {
  const facts = { lists: [], details: [], otherFinance: [], writes: [] };
  const source = roleUsers[role];
  const actor = role === 'owner' ? {
    ...source,
    memberships: [...source.memberships, { ...source.memberships[0], id: 2021, pharmacy_id: site.id, pharmacy_name: site.name }],
    pharmacies: [...source.pharmacies, { id: site.id, name: site.name }],
  } : {
    ...source,
    memberships: source.memberships.map(row => ({ ...row, pharmacies: [...row.pharmacies, { id: site.id, name: site.name }] })),
  };
  const fallback = reviewApi();
  const unavailable = 'Fixture transport diagnostic';
  await installApiFixture(page, actor, (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/pharmacies/') return json(route, result([{ ...pharmacyRecord, organization: 301 }, site]));
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === endpoint) {
      facts.lists.push([method, url.search]);
      return failList && facts.lists.length === 1 ? json(route, { detail: unavailable }, 503) : json(route, result([invoice]));
    }
    if (path === detail) {
      facts.details.push([method, path, url.search]);
      return failDetail && facts.details.length === 1 ? json(route, { detail: unavailable }, 503) : json(route, invoice);
    }
    if (/^\/api\/v1\/(?:finance|invoices)\//.test(path)) {
      facts.otherFinance.push([method, path]);
      return json(route, {}, 400);
    }
    return fallback(route, request);
  });
  return facts;
}

async function assertListScope(page, entry, open) {
  await expect(page).toHaveURL(url => url.pathname === entry && url.searchParams.get('workspace') === 'internal'
    && url.searchParams.get('pharmacy_id') === String(site.id) && url.searchParams.get('invoice') === (open ? '41' : null));
  if (!open) {
    await expect(listTitle(page)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Select pharmacy workspace\. Fixture Lakeside pharmacy\./i })).toBeVisible();
  }
}

test('organisation receives and reviews invoices without losing its selected pharmacy', async ({ page }) => {
  const entry = '/dashboard/organization/invoice';
  const facts = await fixture(page, 'organization', { failList: true });
  await page.goto(entry + scope);
  const failure = page.getByRole('region', { name: 'Received invoice update' });
  await expect(failure.getByRole('heading')).toHaveText("Received invoices didn't load");
  await expect(page.getByText('No invoices yet', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Fixture transport diagnostic', { exact: true })).toHaveCount(0);
  const retry = failure.getByRole('button', { name: 'Reload received invoices', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await assertListScope(page, entry, false);
  await expect(page.getByRole('button', { name: 'New invoice', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review INV-0041 from Riley Fixture', exact: true }).press('Enter');
  await expect(drawer(page)).toBeVisible();
  await assertListScope(page, entry, true);
  await drawer(page).getByRole('button', { name: 'Close', exact: true }).first().press('Enter');
  await assertListScope(page, entry, false);
  await expect(drawer(page)).toHaveCount(0);
  expect(facts).toEqual({ lists: [['GET', ''], ['GET', '']], details: [], otherFinance: [], writes: [] });
});

test('owner retries only the managed invoice in the cold detail link and returns to the same pharmacy', async ({ page }) => {
  const entry = '/dashboard/owner/invoice';
  const facts = await fixture(page, 'owner', { failDetail: true });
  await page.goto(entry + '/41' + scope);
  const failure = page.locator('[data-ct-state="error"]');
  await expect(failure.getByRole('heading')).toHaveText('This invoice didn’t load');
  await expect(page.getByText('Fixture transport diagnostic', { exact: true })).toHaveCount(0);
  await expect(drawer(page)).toHaveCount(0);
  expect(facts.details).toEqual([['GET', detail, '']]);
  const retry = failure.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(drawer(page)).toBeVisible();
  await assertListScope(page, entry, true);
  await drawer(page).getByRole('button', { name: 'Close', exact: true }).first().press('Enter');
  await assertListScope(page, entry, false);
  expect(facts).toEqual({ lists: [['GET', '']], details: [['GET', detail, ''], ['GET', detail, '']], otherFinance: [], writes: [] });
});
