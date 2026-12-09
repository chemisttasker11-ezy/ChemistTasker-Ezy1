import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi, reviewInvoice } from './support/reviewFixture.mjs';

const list = '/dashboard/admin/101/invoice';
const scope = 'workspace=internal&pharmacy_id=101';
const suite = '/api/v1/finance/received-invoices/';
const raw = 'Synthetic private diagnostics must not appear';
const legacyPaid = {
  id: 41, external: true, status: 'paid', issuer_first_name: 'Avery', issuer_last_name: 'Fixture',
  invoice_date: '2026-12-01', due_date: '2026-12-15', custom_bill_to_name: 'Fixture pharmacy',
  line_items: [{ id: 1, description: 'Recorded locum shift', quantity: '1.00', unit_price: '100.00', total: '100.00' }],
};
const knownIssuer = { ...reviewInvoice, payload: { ...reviewInvoice.payload, issuer_name: 'Avery Fixture' } };
const scopedList = () => list + '?' + scope;
const detail = () => list + '/41?' + scope + '&invoice=90&from=discard';
const terminal = page => page.locator('[data-ct-state="error"]');
const drawer = page => page.getByRole('dialog', { name: 'INV-0041', exact: true });
const axeFile = process.env.CT_AXE_PATH;

async function wire(page, baseURL, { detailReplies = [200], legacy = [200], lists = [200], width = 390, dark = false } = {}) {
  const fallback = reviewApi();
  const calls = { detail: [], legacy: [], lists: [], business: [] };
  await page.setViewportSize({ width, height: 940 });
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
  await page.addInitScript(({ dark, list }) => {
    localStorage.setItem('ct-theme-mode', dark ? 'dark' : 'light');
    window.invoiceListNavigations = [];
    for (const method of ['pushState', 'replaceState']) {
      const delegate = history[method].bind(history);
      history[method] = (state, title, url) => {
        const target = url == null ? null : new URL(url, location.origin);
        if (target?.pathname === list) window.invoiceListNavigations.push(target.search);
        return delegate(state, title, url);
      };
    }
  }, { dark, list });
  await installApiFixture(page, roleUsers.admin, async (route, { path, method, url }) => {
    if (method === 'POST' && path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (method === 'POST' && path.endsWith('/users/token/refresh/')) return undefined;
    if (method !== 'GET') {
      calls.business.push([method, path]);
      return json(route, { detail: 'Unexpected write in a read-only test' }, 400);
    }
    if (path === '/api/v1/pharmacies/') return json(route, [pharmacyRecord]);
    if (path === suite) {
      const status = lists[Math.min(calls.lists.length, lists.length - 1)];
      calls.lists.push([path, url.search]);
      return json(route, status === 200 ? { results: [knownIssuer], count: 1, next: null, previous: null } : { detail: raw }, status);
    }
    if (path.startsWith(suite)) {
      const status = detailReplies[Math.min(calls.detail.length, detailReplies.length - 1)];
      calls.detail.push(path);
      expect(path).toBe(suite + '41/');
      return json(route, status === 200 ? knownIssuer : { detail: raw }, status);
    }
    if (/^\/api\/v1\/invoices\/\d+\/$/.test(path)) {
      const status = legacy[Math.min(calls.legacy.length, legacy.length - 1)];
      calls.legacy.push(path);
      expect(path).toBe('/api/v1/invoices/41/');
      return json(route, status === 200 ? legacyPaid : { detail: raw }, status);
    }
    return fallback(route, { path, method, url });
  });
  await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
  return calls;
}

async function assertActualList(page, invoice = false) {
  await expect(page).toHaveURL(url => {
    const expected = new URLSearchParams(scope);
    if (invoice) expected.set('invoice', '41');
    return url.pathname === list && url.searchParams.toString() === expected.toString();
  });
  if (!invoice) await expect(page.getByRole('heading', { name: 'Received invoices', exact: true })).toBeVisible();
  const navigations = await page.evaluate(() => window.invoiceListNavigations);
  for (const query of navigations) {
    const params = new URLSearchParams(query);
    expect(params.get('workspace')).toBe('internal');
    expect(params.get('pharmacy_id')).toBe('101');
    expect(params.has('from')).toBe(false);
    expect([null, '41']).toContain(params.get('invoice'));
  }
}

async function assertLocalAccessibility(page, element, width, label, info) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (axeFile) {
    if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: axeFile });
    const violations = await element.evaluate(node => window.axe.run(node)
      .then(result => result.violations.map(issue => issue.id)));
    expect(violations).toEqual([]);
  }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(label + '.png'), animations: 'disabled' });
}

test('delegated admin retries the same received list and returns from review without losing the pharmacy', async ({ page, baseURL }, info) => {
  const audit = await wire(page, baseURL, { lists: [503, 200] });
  await page.goto(scopedList());
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
  const failed = page.getByRole('region', { name: 'Received invoice update' });
  await expect(failed.getByRole('heading')).toHaveText("Received invoices didn't load");
  await expect(page.getByText('No invoices yet', { exact: true })).toHaveCount(0);
  await expect(page.getByText(raw)).toHaveCount(0);
  const retry = failed.getByRole('button', { name: 'Reload received invoices', exact: true });
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await assertLocalAccessibility(page, failed, 390, 'transient-list', info);
  await retry.press('Enter');
  await assertActualList(page);
  await expect(page.getByRole('button', { name: 'New invoice', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review INV-0041 from Avery Fixture', exact: true }).press('Enter');
  await expect(drawer(page)).toBeVisible();
  await assertActualList(page, true);
  await drawer(page).getByRole('button', { name: 'Close', exact: true }).first().press('Enter');
  await expect(drawer(page)).toHaveCount(0);
  await assertActualList(page);
  expect(audit).toEqual({ detail: [], legacy: [], lists: [[suite, ''], [suite, '']], business: [] });
});

test('delegated managed detail carries the exact invoice and current site into the review drawer', async ({ page, baseURL }) => {
  const audit = await wire(page, baseURL, { width: 1440, dark: true });
  await page.goto(detail());
  await expect(drawer(page)).toBeVisible();
  await assertActualList(page, true);
  await drawer(page).getByRole('button', { name: 'Close', exact: true }).first().press('Enter');
  await assertActualList(page);
  expect(audit).toEqual({ detail: [suite + '41/'], legacy: [], lists: [[suite, '']], business: [] });
});

for (const status of [403, 404]) {
  test(`delegated invoice ${status === 403 ? 'access denial' : 'withdrawn legacy record'} terminates with a same-site exit`, async ({ page, baseURL }, info) => {
    const audit = await wire(page, baseURL, { detailReplies: [status], legacy: [410], width: 1440, dark: true });
    await page.goto(detail());
    const state = terminal(page);
    await expect(state.getByRole('heading')).toHaveText('Invoice unavailable');
    await expect(state.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
    await expect(page.getByText(raw)).toHaveCount(0);
    const back = state.getByRole('button', { name: 'Back to invoices', exact: true });
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
    if (status === 403) await assertLocalAccessibility(page, state, 1440, 'denied-detail', info);
    await back.press('Enter');
    await assertActualList(page);
    expect(audit).toEqual({ detail: [suite + '41/'], legacy: status === 404 ? ['/api/v1/invoices/41/'] : [], lists: [[suite, '']], business: [] });
  });
}

test('delegated temporary detail error retries only that invoice and its legacy header returns scoped', async ({ page, baseURL }) => {
  const audit = await wire(page, baseURL, { detailReplies: [503, 404] });
  await page.goto(detail());
  await expect(terminal(page).getByRole('heading')).toHaveText('This invoice didn’t load');
  await expect(page.getByText(raw)).toHaveCount(0);
  await terminal(page).getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: /Invoice #41/ })).toBeVisible();
  await expect(page.getByText('Recorded locum shift', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Save changes/i })).toHaveCount(0);
  await page.getByRole('main').getByRole('button', { name: 'Invoices', exact: true }).press('Enter');
  await assertActualList(page);
  expect(audit).toEqual({ detail: [suite + '41/', suite + '41/'], legacy: ['/api/v1/invoices/41/'], lists: [[suite, '']], business: [] });
});
