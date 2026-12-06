import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers, baseCapabilities } from './support/apiFixture.mjs';

const alpha = { id: 101, name: 'Synthetic Orchard Pharmacy', street_address: '99 Fictional Test Road', suburb: 'Brisbane',
  state: 'QLD', postcode: '4000', timezone: 'Australia/Brisbane', can_edit: true };
const beta = { ...alpha, id: 102, name: 'Synthetic Riverside Pharmacy' };
const assignment = site => ({ id: 100 + site.id, pharmacy_id: site.id, pharmacy_name: site.name, is_active: true,
  admin_level: 'FULL_ADMIN', capabilities: baseCapabilities });
const actor = sites => ({ ...roleUsers.admin, memberships: [], admin_assignments: sites.map(assignment) });
const route = id => '/dashboard/admin/' + id + '/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=' + id;
const path = id => '/api/v1/pharmacies/' + id + '/';
const members = '/api/v1/memberships/';
const admins = '/api/v1/pharmacy-admins/';
const profile = (page, site = alpha) => page.getByRole('heading', { name: site.name, exact: true });
const tabs = page => page.getByRole('tablist', { name: 'Pharmacy sections' });
const trouble = page => page.getByRole('alert').filter({ hasText: 'Couldn’t load this pharmacy’s details.' });
const unavailable = page => page.getByRole('alert').filter({ hasText: 'This pharmacy is unavailable.' });
const retry = page => page.getByRole('button', { name: 'Retry pharmacy details' });
const loading = page => page.getByRole('region', { name: 'Pharmacy details' });
const deferred = () => { let release; const until = new Promise(resolve => { release = resolve; }); return { release, until }; };

async function mount(page, baseURL, theme, {
  width = 390, sites = [alpha], result = () => alpha, activeAccount,
} = {}) {
  const primary = actor(sites);
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], failures: [], external: [], errors: [] };
  page.on('pageerror', error => facts.errors.push(error.message));
  page.on('requestfailed', req => {
    if (/\/api\/v1\/pharmacies\/\d+\/$/.test(new URL(req.url()).pathname)) {
      facts.failures.push({ path: new URL(req.url()).pathname, error: req.failure()?.errorText });
    }
  });
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    facts.external.push(url.origin);
    return request.abort('blockedbyclient');
  });
  const tries = {};
  await installApiFixture(page, primary, async (request, { path: endpoint, method, url }) => {
    const q = Object.fromEntries(url.searchParams);
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(endpoint)) {
      facts.writes.push({ method, endpoint });
      return json(request, { detail: 'Synthetic fixture permits no domain writes.' }, 405);
    }
    if (endpoint.endsWith('/users/me/') && activeAccount) return json(request, activeAccount(primary));
    if (endpoint === '/api/v1/pharmacies/') return json(request, sites);
    if (/^\/api\/v1\/pharmacies\/\d+\/$/.test(endpoint)) {
      const id = Number(endpoint.split('/').at(-2));
      expect(sites.map(s => s.id)).toContain(id);
      tries[id] = (tries[id] ?? 0) + 1;
      const read = { path: endpoint, method, q, attempt: tries[id] };
      facts.reads.push(read);
      const response = await result(id, tries[id]);
      read.status = typeof response === 'number' ? response : 200;
      return json(request, typeof response === 'number' ? { detail: 'Synthetic upstream status' } : response, read.status);
    }
    if (endpoint === members || endpoint === admins) {
      facts.reads.push({ path: endpoint, method, q, status: 200 });
      return json(request, { count: 0, results: [], next: null, previous: null });
    }
  });
  await page.goto(route(101));
  return facts;
}

async function inspectFocus(page, locator, scopedRules = []) {
  const focus = await locator.evaluate(el => {
    const r = el.getBoundingClientRect(), c = getComputedStyle(el);
    return { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, foreground: c.color,
      outlineColor: c.outlineColor, outlineWidth: c.outlineWidth };
  });
  const axeFile = process.env.CT_ADMIN_PHARMACY_AXE_FILE;
  if (axeFile && scopedRules.length && !await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: axeFile });
  const axe = axeFile && scopedRules.length ? await locator.evaluate(async (el, values) => {
    const audit = await window.axe.run(el, { runOnly: { type: 'rule', values } });
    const pick = ({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) });
    return { violations: audit.violations.map(pick), incomplete: audit.incomplete.map(pick) };
  }, scopedRules) : undefined;
  if (axe) expect(axe.violations).toEqual([]);
  return { focus, axe };
}
async function evidence(page, info, key, facts, infoExtra = {}) {
  if (process.env.CT_ADMIN_PHARMACY_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
  await writeFile(info.outputPath(key + '.json'), JSON.stringify({
    source: process.env.CT_ADMIN_PHARMACY_SOURCE, route: new URL(page.url()).pathname + new URL(page.url()).search,
    ...facts, ...infoExtra,
  }, null, 2));
}
function assertLocal(facts) {
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
  expect(facts.writes).toEqual([]);
}
function expectScopedReads(facts, statuses) {
  expect(facts.reads.map(row => [row.path, row.status])).toEqual([
    ...statuses.map(status => [path(101), status]), ...(statuses.at(-1) === 200 ? [[members, 200], [admins, 200]] : []),
  ]);
  expect(facts.reads.every(row => row.method === 'GET')).toBe(true);
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`transient Pharmacy Overview retry stays on the assigned site at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const hold = deferred();
    const facts = await mount(page, baseURL, theme, { width, result: async (_, attempt) => {
      if (attempt <= 2) return 503;
      await hold.until;
      return alpha;
    } });
    await expect(trouble(page)).toBeVisible();
    await expect(tabs(page)).toHaveCount(0);
    await expect(profile(page)).toHaveCount(0);
    expectScopedReads(facts, [503]);
    await evidence(page, info, `${theme}-${width}-transient-blocked`, facts);
    await retry(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await expect(retry(page)).toHaveCSS('min-height', '44px');
    await evidence(page, info, `${theme}-${width}-focused`, facts, await inspectFocus(page, retry(page), ['button-name', 'color-contrast']));
    await page.keyboard.press('Enter');
    await expect(trouble(page)).toBeVisible();
    await expect(retry(page)).toBeFocused();
    expectScopedReads(facts, [503, 503]);
    await page.keyboard.press('Enter');
    await expect(loading(page)).toBeFocused();
    await expect(loading(page).getByRole('status')).toHaveText('Loading pharmacy details…');
    await expect(retry(page)).toHaveCount(0);
    await expect(tabs(page)).toHaveCount(0);
    await expect.poll(() => facts.reads.length).toBe(3);
    expect(facts.reads.at(-1)).toMatchObject({ path: path(101), method: 'GET', attempt: 3, q: {} });
    await evidence(page, info, `${theme}-${width}-pending`, facts, await inspectFocus(page, loading(page), ['aria-valid-attr']));
    hold.release();
    await expect(profile(page)).toBeFocused();
    await expect(tabs(page).getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    await expect(trouble(page)).toHaveCount(0);
    await expect(page).toHaveURL(route(101));
    expectScopedReads(facts, [503, 503, 200]);
    expect(facts.reads.at(-2).q).toEqual({ pharmacy_id: '101', page: '1' });
    expect(facts.reads.at(-1).q).toEqual({ pharmacy: '101' });
    await evidence(page, info, `${theme}-${width}-recovered`, facts);
    assertLocal(facts);
  });

  for (const status of [200, 403, 404]) test(`Pharmacy Overview status ${status} at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width, result: () => status === 200 ? alpha : status });
    if (status === 200) {
      await expect(profile(page)).toBeVisible();
      await expect(tabs(page).getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
      await expect(unavailable(page)).toHaveCount(0);
    } else {
      await expect(unavailable(page)).toBeVisible();
      await expect(tabs(page)).toHaveCount(0);
      await expect(profile(page)).toHaveCount(0);
    }
    await expect(retry(page)).toHaveCount(0);
    expectScopedReads(facts, [status]);
    await evidence(page, info, `${theme}-${width}-${status === 200 ? 'loaded' : 'unavailable-' + status}`, facts);
    assertLocal(facts);
  });
}

test('same request with a wrong pharmacy in a 200 response cannot open the Overview or a team read', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', { sites: [alpha, beta], result: () => beta });
  await expect(unavailable(page)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(0);
  await expect(profile(page, beta)).toHaveCount(0);
  expect(facts.reads.map(row => row.path)).toEqual([path(101)]);
  await evidence(page, info, 'mismatched-profile-identity', facts);
  assertLocal(facts);
});

test('late Orchard retry cannot load Orchard team after switching to the Riverside assignment', async ({ page, baseURL }, info) => {
  const hold = deferred();
  const facts = await mount(page, baseURL, 'light', { width: 1440, sites: [alpha, beta], result: async (id, n) => {
    if (id === beta.id) return beta;
    if (n === 1) return 503;
    await hold.until;
    return alpha;
  } });
  await retry(page).click();
  await expect(loading(page)).toBeVisible();
  await expect.poll(() => facts.reads.filter(row => row.path === path(101)).length).toBe(2);
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('menuitem', { name: /Riverside Pharmacy/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/admin\/102\/overview/);
  await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Manage pharmacy', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/admin\/102\/manage-pharmacies(?:\/my-pharmacies)?\?workspace=internal&pharmacy_id=102/);
  await expect(profile(page, beta)).toBeVisible();
  hold.release();
  await expect.poll(() => facts.reads.find(row => row.path === path(101) && row.attempt === 2)?.status).toBe(200);
  await expect(profile(page)).toHaveCount(0);
  const scopedTeam = facts.reads.filter(item => item.path === members || item.path === admins);
  expect(scopedTeam.map(row => [row.path, row.q.pharmacy_id ?? row.q.pharmacy])).toEqual([[members, '102'], [admins, '102']]);
  await evidence(page, info, 'late-old-assignment', facts);
  assertLocal(facts);
});

test('a retry response held through another tab signing into a different account cannot open the original team', async ({ page, baseURL }) => {
  const hold = deferred();
  let isNewAccount = false;
  const facts = await mount(page, baseURL, 'dark', { activeAccount: original => isNewAccount ? { ...original, id: 45 } : original,
    result: async (_, attempt) => {
      if (attempt === 1) return 503;
      await hold.until;
      return alpha;
    },
  });
  await retry(page).click();
  await expect(loading(page)).toBeVisible();
  await expect.poll(() => facts.reads.length).toBe(2);
  isNewAccount = true;
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', {
    key: 'ct:session-event', newValue: JSON.stringify({ action: 'login', expired: false }),
  })));
  await expect(page).not.toHaveURL(route(101));
  await expect(loading(page)).toHaveCount(0);
  await expect(profile(page)).toHaveCount(0);
  hold.release();
  await expect.poll(() => facts.reads.find(row => row.path === path(101) && row.attempt === 2)?.status).toBe(200);
  expect(facts.reads.filter(item => item.path === members || item.path === admins)).toEqual([]);
  assertLocal(facts);
});

test('incomplete matching profile remains unavailable without loading any team', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'light', { result: () => ({ id: 101, name: '' }) });
  await expect(unavailable(page)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(0);
  expect(facts.reads.map(row => row.path)).toEqual([path(101)]);
  await evidence(page, info, 'incomplete-matching-profile', facts);
  assertLocal(facts);
});
