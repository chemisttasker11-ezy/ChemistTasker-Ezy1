import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const route = '/dashboard/ratings';
const endpoint = '/api/v1/ratings/received/';
const current = 'Current fictional pharmacy feedback';
const previous = 'Older fictional pharmacy feedback';
const scoped = 'A different authorized pharmacy inbox';
const rated = (id, comment, targetId = 4) => ({ id, direction: 'OWNER_TO_WORKER', stars: 4, comment,
  rater_user_id: 200 + id, ratee_user_id: targetId, created_at: '2026-11-25T02:00:00Z', updated_at: '2026-11-30T02:00:00Z' });
const rows = Array.from({ length: 50 }, (_, i) => rated(81 - i, i === 0 ? current : 'Fictional review ' + (i + 1)));
const receipt = (page, total = 51) => ({ target_type: 'worker', target_id: 4, count: total,
  next: page === 1 && total > 50 ? endpoint + '?page=2' : null, previous: page === 2 ? endpoint : null,
  summary: { average: 4, count: total, would_work_again_yes: 18, would_work_again_no: 1,
    reliability: { completed_bookings: 120, qualifying_incidents: 0, warning_active: false } },
  results: page === 1 ? rows : [rated(31, previous)] });
const missing = { status: 404, body: { detail: 'Invalid page.' } };
const notFound = { status: 404, body: { detail: 'Other resource not found.' } };
const transient = { status: 503, body: { detail: 'Internal diagnostic must stay hidden' } };
const denied = { status: 403, body: { detail: 'Not authorized' } };
const ok = body => ({ status: 200, body });
const next = page => page.getByRole('button', { name: 'Next', exact: true });
const prior = page => page.getByRole('button', { name: 'Previous', exact: true });
const retry = page => page.getByRole('button', { name: 'Retry', exact: true });
const back = page => page.getByRole('button', { name: 'Back to first page', exact: true });
const refresh = page => page.getByRole('button', { name: 'Refresh', exact: true });
const heading = page => page.getByRole('heading', { name: 'My ratings received', exact: true });
const generic = page => page.getByText('Ratings could not be loaded. Please try again.');
const unavailable = page => page.getByText('That ratings page is no longer available.');
const hold = () => { let release; const until = new Promise(resolve => { release = resolve; }); return { release, until }; };

async function mount(page, baseURL, theme, {
  width = 390, actor = roleUsers.pharmacist, resolve = ({ page: number }) => ok(receipt(number)),
} = {}) {
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], external: [], errors: [] };
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => {
    const u = new URL(request.request().url());
    if (u.origin === origin || (u.origin === 'http://127.0.0.1:8000' && u.pathname.startsWith('/api/'))) return request.fallback();
    facts.external.push(u.origin);
    return request.abort('blockedbyclient');
  });
  await installApiFixture(page, actor, async (request, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      facts.writes.push({ path, method });
      return json(request, { detail: 'Synthetic ratings fixture blocks domain writes' }, 405);
    }
    if (path !== endpoint) return;
    const query = Object.fromEntries(url.searchParams);
    expect(Object.keys(query).every(key => key === 'page' || key === 'pharmacy_id')).toBe(true);
    const entry = { path, method, query, page: Number(query.page) };
    facts.reads.push(entry);
    const { status, body } = await resolve(entry);
    entry.status = status;
    return json(request, body, status);
  });
  await page.goto(route);
  return facts;
}
function assertLocal(facts) {
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
}
function auditReads(facts, expected) {
  expect(facts.reads.map(item => [item.page, item.status])).toEqual(expected);
  expect(facts.reads.every(item => item.method === 'GET' && JSON.stringify(item.query) === JSON.stringify({ page: String(item.page) }))).toBe(true);
}
async function evidence(page, info, key, facts, extras = {}) {
  if (process.env.CT_RATINGS_PAGINATION_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
  await writeFile(info.outputPath(key + '.json'), JSON.stringify({
    source: process.env.CT_RATINGS_PAGINATION_SOURCE, route: new URL(page.url()).pathname + new URL(page.url()).search,
    overflow: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ...facts, ...extras,
  }, null, 2));
}
async function inspectFocus(page, element, rules) {
  const focus = await element.evaluate(el => {
    const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
    return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      foreground: css.color, outlineColor: css.outlineColor, outlineWidth: css.outlineWidth };
  });
  const axeFile = process.env.CT_RATINGS_PAGINATION_AXE_FILE;
  if (axeFile && !await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: axeFile });
  const axe = axeFile ? await element.evaluate(async (el, values) => {
    const result = await window.axe.run(el, { runOnly: { type: 'rule', values } });
    const issue = ({ id, nodes }) => ({ id, targets: nodes.map(n => n.target) });
    return { violations: result.violations.map(issue), incomplete: result.incomplete.map(issue) };
  }, rules) : undefined;
  if (axe) expect(axe.violations).toEqual([]);
  return { axe, focus };
}
for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`missing ratings page recovers without stale retries at ${width}px ${theme} preference`, async ({ page, baseURL }, info) => {
    const delayedFirst = hold();
    let shrunk = false;
    const facts = await mount(page, baseURL, theme, { width, resolve: async item => {
      if (item.page === 2) return shrunk ? missing : ok(receipt(2));
      if (shrunk) await delayedFirst.until;
      return ok(receipt(1, shrunk ? 50 : 51));
    } });
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await expect(next(page)).toBeEnabled();
    await next(page).scrollIntoViewIfNeeded();
    await evidence(page, info, `${theme}-${width}-removed-page-before-next`, facts);
    shrunk = true;
    await next(page).press('Enter');
    await expect(unavailable(page)).toBeVisible();
    await expect(back(page)).toBeFocused();
    await expect(back(page)).toHaveCSS('outline-width', '2px');
    await expect(back(page)).toHaveCSS('min-height', '44px');
    await expect(page.getByText(current, { exact: true })).toHaveCount(0);
    await expect(refresh(page)).toBeDisabled();
    await expect(retry(page)).toHaveCount(0);
    await expect(prior(page)).toHaveCount(0);
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); });
    auditReads(facts, [[1, 200], [2, 404]]);
    await evidence(page, info, `${theme}-${width}-focused`, facts, await inspectFocus(page, back(page), ['button-name', 'color-contrast']));
    await page.keyboard.press('Enter');
    await expect(heading(page)).toBeFocused();
    await expect(page.getByRole('status')).toHaveText('Loading ratings…');
    await expect.poll(() => facts.reads.length).toBe(3);
    expect(facts.reads[2].query).toEqual({ page: '1' });
    await evidence(page, info, `${theme}-${width}-pending`, facts, await inspectFocus(page, heading(page), ['aria-valid-attr']));
    delayedFirst.release();
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await expect(next(page)).toBeDisabled();
    await expect(back(page)).toHaveCount(0);
    await expect(page).toHaveURL(route);
    auditReads(facts, [[1, 200], [2, 404], [1, 200]]);
    await evidence(page, info, `${theme}-${width}-removed-page-settled`, facts);
    assertLocal(facts);
  });

  test(`ratings Next and Previous keep their confirmed navigation at ${width}px ${theme} preference`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width });
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await next(page).press('Enter');
    await expect(page.getByText(previous, { exact: true })).toBeVisible();
    await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
    await prior(page).press('Enter');
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await expect(prior(page)).toBeDisabled();
    await page.evaluate(() => document.activeElement?.blur());
    await evidence(page, info, `${theme}-${width}-healthy-settled`, facts);
    auditReads(facts, [[1, 200], [2, 200], [1, 200]]);
    assertLocal(facts);
  });

  test(`transient ratings retry remains on requested page at ${width}px ${theme} preference`, async ({ page, baseURL }, info) => {
    let recovered = false;
    const facts = await mount(page, baseURL, theme, { width, resolve: item =>
      item.page === 2 && !recovered ? transient : ok(receipt(item.page)),
    });
    await expect(page.getByText(current, { exact: true })).toBeVisible();
    await next(page).press('Enter');
    await expect(generic(page)).toBeVisible();
    await expect(back(page)).toHaveCount(0);
    await expect(unavailable(page)).toHaveCount(0);
    await expect(page.getByText(transient.body.detail, { exact: true })).toHaveCount(0);
    await evidence(page, info, `${theme}-${width}-transient-failure`, facts);
    recovered = true;
    await retry(page).press('Enter');
    await expect(page.getByText(previous, { exact: true })).toBeVisible();
    await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
    auditReads(facts, [[1, 200], [2, 503], [2, 200]]);
    await evidence(page, info, `${theme}-${width}-transient-settled`, facts);
    assertLocal(facts);
  });
}

test('an unrelated or near-match 404 does not claim a missing ratings page', async ({ page, baseURL }, info) => {
  let attempt = 0;
  const facts = await mount(page, baseURL, 'light', { resolve: item => {
    if (item.page === 1) return ok(receipt(1));
    return ++attempt === 1 ? notFound : { status: 404, body: { detail: 'Service unavailable: Invalid page.' } };
  } });
  await next(page).press('Enter');
  await expect(generic(page)).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  await retry(page).press('Enter');
  await expect(generic(page)).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  auditReads(facts, [[1, 200], [2, 404], [2, 404]]);
  await evidence(page, info, 'unrelated-and-near-match-404', facts);
  assertLocal(facts);
});

test('a page-one 404 does not offer a first-page loop and 403 remains blocked', async ({ page, baseURL }, info) => {
  let status = missing;
  const facts = await mount(page, baseURL, 'light', { resolve: () => status });
  await expect(generic(page)).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  status = denied;
  await retry(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Access unavailable', exact: true })).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  auditReads(facts, [[1, 404], [1, 403]]);
  await evidence(page, info, 'page-one-404-and-denial', facts);
  assertLocal(facts);
});

test('server may advertise the second page again after first-page verification', async ({ page, baseURL }, info) => {
  let didFail = false;
  const facts = await mount(page, baseURL, 'dark', { resolve: item => {
    if (item.page === 2 && !didFail) { didFail = true; return missing; }
    return ok(receipt(item.page));
  } });
  await next(page).press('Enter');
  await expect(back(page)).toBeVisible();
  await back(page).press('Enter');
  await expect(next(page)).toBeEnabled();
  await next(page).press('Enter');
  await expect(page.getByText(previous, { exact: true })).toBeVisible();
  auditReads(facts, [[1, 200], [2, 404], [1, 200], [2, 200]]);
  await evidence(page, info, 'readvertised-next-after-first-page', facts);
  assertLocal(facts);
});

test('late missing-page response cannot control a newly selected, verified pharmacy inbox', async ({ page, baseURL }, info) => {
  const deferred = hold();
  const ownerId = roleUsers.owner.id;
  const facts = await mount(page, baseURL, 'light', { actor: roleUsers.owner, resolve: async item => {
    if (item.query.pharmacy_id === '101') return ok({ ...receipt(1, 1), target_type: 'pharmacy', target_id: 101,
      results: [rated(95, scoped, 101)] });
    if (item.page === 2) { await deferred.until; return missing; }
    return ok({ ...receipt(1), target_id: ownerId });
  } });
  await expect(next(page)).toBeEnabled();
  await next(page).press('Enter');
  await expect.poll(() => facts.reads.length).toBe(2);
  await page.evaluate(() => { history.pushState({}, '', '/dashboard/ratings?pharmacy_id=101'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByText(scoped, { exact: true })).toBeVisible();
  const response = page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.status() === 404);
  deferred.release();
  await response;
  await expect(page.getByText(scoped, { exact: true })).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  await expect(unavailable(page)).toHaveCount(0);
  expect(facts.reads.map(row => [row.query.pharmacy_id, row.page])).toEqual([[undefined, 1], [undefined, 2], ['101', 1]]);
  await evidence(page, info, 'stale-other-inbox-missing-page', facts);
  assertLocal(facts);
});
