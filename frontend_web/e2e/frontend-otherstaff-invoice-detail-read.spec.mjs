import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi } from './support/financeFixture.mjs';

const entry = '/dashboard/otherstaff/invoice';
const scope = '?workspace=internal&pharmacy_id=101';
const managed = '/api/v1/finance/invoices/48/';
const legacy = '/api/v1/invoices/48/';
const issued = {
  id: 48, external: true, status: 'paid',
  issuer_first_name: 'Riley', issuer_last_name: 'Fixture',
  invoice_date: '2026-12-01', due_date: '2026-12-15', custom_bill_to_name: 'Fixture clinic',
  line_items: [{ id: 1, description: 'Fixture technician shift', quantity: '1.00', unit_price: '65.00', total: '65.00' }],
};
const feedback = page => page.locator('[data-ct-state="error"]');

test.use({ viewport: { width: 390, height: 930 }, timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Invoice detail fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, baseURL, { temporary = false, withdrawn = false }) {
  const facts = { details: [], list: [], unexpected: [], writes: [] };
  const fallback = financeApi();
  await installApiFixture(page, roleUsers.otherstaff, (route, request) => {
    const { path, method, url } = request;
    if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
    if (method !== 'GET') {
      if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
    if (path === managed) {
      facts.details.push([method, path, url.search]);
      return json(route, { detail: 'Synthetic invoice diagnostic' }, temporary && facts.details.length === 1 ? 503 : 404);
    }
    if (path === legacy) {
      facts.details.push([method, path, url.search]);
      return withdrawn ? json(route, { detail: 'Synthetic invoice diagnostic' }, 410) : json(route, issued);
    }
    if (/^\/api\/v1\/finance\/(?:customers|items|invoices|expenses)\/$/.test(path)) {
      facts.list.push([method, path, url.search]);
      return fallback(route, request);
    }
    if (/^\/api\/v1\/(?:finance|invoices)\//.test(path)
        || /\/(?:pdf|exports?|payments?|checkout|share|invoice-status)\//.test(path)) {
      facts.unexpected.push([method, path]);
      return json(route, {}, 400);
    }
    return undefined;
  });
  await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort('blockedbyclient'));
  return facts;
}

async function assertSameList(page) {
  await expect(page).toHaveURL(url => url.pathname === entry && url.searchParams.get('workspace') === 'internal'
    && url.searchParams.get('pharmacy_id') === '101' && !url.searchParams.has('invoice'));
  await expect(page.getByRole('heading', { name: 'Your invoices', exact: true })).toBeVisible();
}
function assertOnlyListReads(facts) {
  expect(facts.list.map(([, path]) => path).sort()).toEqual(
    ['customers', 'expenses', 'invoices', 'items'].map(resource => `/api/v1/finance/${resource}/`),
  );
  expect(facts.unexpected).toEqual([]);
  expect(facts.writes).toEqual([]);
}

test('Other Staff direct invoice retries only the same issued record and has a same-workspace return', async ({ page, baseURL }) => {
  const facts = await fixture(page, baseURL, { temporary: true });
  await page.goto(entry + '/48' + scope);
  const error = feedback(page);
  await expect(error.getByRole('heading')).toHaveText('This invoice didn’t load');
  await expect(page.getByText('Synthetic invoice diagnostic')).toHaveCount(0);
  expect(facts.details).toEqual([['GET', managed, '']]);
  expect(facts.list).toEqual([]);
  const retry = error.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Invoice #48/ })).toBeVisible();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Fixture technician shift');
  await expect(page).toHaveURL(url => url.pathname === entry + '/48' && url.searchParams.get('pharmacy_id') === '101');
  await page.getByRole('main').getByRole('button', { name: 'Invoices', exact: true }).press('Enter');
  await assertSameList(page);
  expect(facts.details).toEqual([['GET', managed, ''], ['GET', managed, ''], ['GET', legacy, '']]);
  assertOnlyListReads(facts);
});

test('Other Staff withdrawn invoice has an existing same-workspace exit without a retry loop', async ({ page, baseURL }) => {
  const facts = await fixture(page, baseURL, { withdrawn: true });
  await page.goto(entry + '/48' + scope);
  const error = feedback(page);
  await expect(error.getByRole('heading')).toHaveText('Invoice unavailable');
  await expect(error.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await expect(page.getByText('Synthetic invoice diagnostic')).toHaveCount(0);
  await error.getByRole('button', { name: 'Back to invoices', exact: true }).press('Enter');
  await assertSameList(page);
  expect(facts.details).toEqual([['GET', managed, ''], ['GET', legacy, '']]);
  assertOnlyListReads(facts);
});
