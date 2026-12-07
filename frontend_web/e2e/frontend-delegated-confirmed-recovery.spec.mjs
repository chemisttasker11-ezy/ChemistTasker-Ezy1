import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const listPath = '/api/v1/shifts/confirmed/';
const offerPath = '/api/v1/shift-offers/';
const siteA = 101, siteB = 144;
const beta = 'Bayside Community Pharmacy and Family Health Centre';
const admin = roleUsers.admin.admin_assignments[0];
const actor = { ...roleUsers.admin, admin_assignments: [admin, { ...admin, id: 244, pharmacy_id: siteB, pharmacy_name: beta }] };
const route = (site, view = 'shift-center/confirmed') => `/dashboard/admin/${site}/${view}`;
const entry = site => route(site) + `?workspace=internal&pharmacy_id=${site}`;
const row = (id, name, shift) => ({ id: shift, pharmacy_detail: { ...pharmacyRecord, id, name, timezone: 'Australia/Brisbane' },
  role_needed: 'PHARMACIST', rate_type: 'FIXED', fixed_rate: '84.00', owner_adjusted_rate: '84.00',
  slots: [{ id: 6621, date: '2026-12-11', start_time: '09:00:00', end_time: '17:00:00' }],
  workload_tags: [], support_on_shift: [], published_rates_visible: true, line_items: [],
  slot_assignments: [{ slot_id: 6621, user_id: 25, user: { first_name: 'Sam', last_name: 'Fixture', role: 'PHARMACIST' } }],
});
const alphaRow = row(siteA, 'Alpha Booking Site', 1601);
const betaRow = row(siteB, 'Beta Booking Site', 1611);
const earlierBeta = row(siteB, 'Previous Beta Booking', 1612);
const collection = results => ({ count: results.length, next: null, previous: null, results });
const read = site => ({ method: 'GET', path: listPath, context: route(site), pharmacy: String(site), query: '' });
const region = page => page.getByRole('region', { name: 'Pharmacy confirmed shifts' });
const retry = page => region(page).getByRole('button', { name: 'Retry confirmed shifts' });
const empty = page => region(page).getByRole('heading', { name: 'No confirmed shifts yet' });
const alphaHeading = page => page.getByRole('heading', { name: 'Alpha Booking Site', exact: true });
const betaHeading = page => page.getByRole('heading', { name: 'Beta Booking Site', exact: true });
const loading = page => region(page).getByRole('status', { name: 'Loading confirmed shifts' });
const withheld = async page => {
  await expect(region(page).getByRole('article')).toHaveCount(0);
  await expect(empty(page)).toHaveCount(0);
  await expect(alphaHeading(page)).toHaveCount(0);
  await expect(region(page)).not.toContainText(admin.pharmacy_name);
};

function hold() {
  let release;
  const until = new Promise(resolve => { release = resolve; });
  return { release, until };
}

async function mount(page, baseURL, { width, theme }, handler) {
  const facts = { reads: [], offers: [], writes: [], external: [], errors: [] };
  const app = new URL(baseURL).origin;
  const review = reviewApi();
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    facts.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, actor, (route, req) => {
    if (req.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(req.path)) {
      facts.writes.push(req.path);
      return json(route, {}, 405);
    }
    const current = new URL(page.url());
    if (req.path === offerPath) {
      facts.offers.push({ scope: current.pathname, status: req.url.searchParams.get('status') });
      return json(route, collection([]));
    }
    if (req.path === listPath) {
      const row = { method: req.method, path: req.path, context: current.pathname,
        pharmacy: current.searchParams.get('pharmacy_id'), query: req.url.search };
      facts.reads.push(row);
      return handler(route, row, facts.reads.length);
    }
    return review(route, req);
  });
  return facts;
}

async function navigateMenu(page, name) {
  await page.getByRole('button', { name: 'Open dashboard navigation', exact: true }).click();
  await page.getByRole('menu').getByRole('button', { name, exact: true }).click();
}

async function capture(page, info, name, facts, scan = false) {
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
  if (!process.env.CT_DELEGATED_CONFIRMED_CAPTURE) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (scan && process.env.CT_DELEGATED_CONFIRMED_AXE) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_DELEGATED_CONFIRMED_AXE });
    const violations = await page.evaluate(async () => (await window.axe.run('[aria-label="Pharmacy confirmed shifts"]', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    expect(violations).toEqual([]);
    await info.attach(name + '-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
  }
  await info.attach(name + '-receipt', { body: JSON.stringify({ ...facts, pathname: new URL(page.url()).pathname, overflow }, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

test('actual assignment switch leaves the late A list behind; keyboard retries only B at 390 dark', async ({ page, baseURL }, info) => {
  const a = hold(), b = hold(), retriedB = hold();
  const facts = await mount(page, baseURL, { width: 390, theme: 'dark' }, async (request, observed, count) => {
    if (observed.context === route(siteA)) { await a.until; return json(request, collection([alphaRow])); }
    if (count === 2) { await b.until; return json(request, { detail: 'Synthetic private list failure.' }, 503); }
    await retriedB.until;
    return json(request, collection([alphaRow, betaRow]));
  });
  try {
    await page.goto(entry(siteA));
    await expect(loading(page)).toBeVisible();
    await expect.poll(() => facts.reads).toEqual([read(siteA)]);
    await page.getByRole('button', { name: 'profile menu', exact: true }).click();
    await page.getByRole('menuitem', { name: new RegExp(beta) }).click();
    await expect(page).toHaveURL(url => url.pathname === route(siteB, 'overview') && url.searchParams.get('pharmacy_id') === '144');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ct-active-persona:2'))).toBe('ADMIN:244');

    await navigateMenu(page, 'Confirmed Shifts');
    await expect(page).toHaveURL(url => url.pathname === route(siteB) && url.searchParams.get('pharmacy_id') === '144');
    await expect(page.getByRole('tab', { name: 'Confirmed', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(loading(page)).toBeVisible();
    await expect.poll(() => facts.reads).toEqual([read(siteA), read(siteB)]);
    await withheld(page);
    const lateA = page.waitForResponse(r => new URL(r.url()).pathname === listPath);
    a.release();
    await (await lateA).finished();
    await withheld(page);
    await expect(loading(page)).toBeVisible();

    b.release();
    await expect(region(page).getByRole('heading', { name: 'Couldn’t load confirmed shifts' })).toBeVisible();
    await expect(region(page).getByText(`Try again to check bookings at ${beta}.`)).toBeVisible();
    await withheld(page);
    await expect(region(page).getByText('Synthetic private list failure.')).toHaveCount(0);
    await capture(page, info, 'outage', facts, true);
    await retry(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await capture(page, info, 'keyboard', facts, true);
    const beforeOffers = [...facts.offers];
    expect(beforeOffers.filter(item => item.scope === route(siteB)).map(item => item.status).sort())
      .toEqual(['ACCEPTED', 'ACCEPTED_AWAITING_PAYMENT']);
    await page.keyboard.press('Enter');
    await expect(region(page)).toBeFocused();
    await expect(loading(page)).toBeVisible();
    await withheld(page);
    await expect.poll(() => facts.reads).toEqual([read(siteA), read(siteB), read(siteB)]);
    await capture(page, info, 'retry-pending', facts);
    retriedB.release();
    await expect(betaHeading(page)).toBeVisible();
    await expect(alphaHeading(page)).toHaveCount(0);
    expect(facts.offers).toEqual(beforeOffers);
    expect(facts.reads).toEqual([read(siteA), read(siteB), read(siteB)]);
    await capture(page, info, 'recovered', facts);
  } finally { a.release(); b.release(); retriedB.release(); }
});

test('late B response never replaces a new B view after leaving the same assignment’s Confirmed section', async ({ page, baseURL }, info) => {
  const previous = hold(), current = hold();
  const facts = await mount(page, baseURL, { width: 390, theme: 'dark' }, async (request, observed, count) => {
    await (count === 1 ? previous : current).until;
    return json(request, collection(count === 1 ? [earlierBeta] : [alphaRow, betaRow]));
  });
  try {
    await page.goto(entry(siteB));
    await expect(loading(page)).toBeVisible();
    await withheld(page);
    await navigateMenu(page, 'Overview');
    await expect(page).toHaveURL(url => url.pathname === route(siteB, 'overview'));
    await navigateMenu(page, 'Confirmed Shifts');
    await expect(loading(page)).toBeVisible();
    await expect.poll(() => facts.reads).toEqual([read(siteB), read(siteB)]);
    const late = page.waitForResponse(r => new URL(r.url()).pathname === listPath);
    previous.release();
    await (await late).finished();
    await expect(page.getByRole('heading', { name: 'Previous Beta Booking' })).toHaveCount(0);
    await expect(loading(page)).toBeVisible();
    await withheld(page);
    current.release();
    await expect(betaHeading(page)).toBeVisible();
    await expect(alphaHeading(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Previous Beta Booking' })).toHaveCount(0);
    await capture(page, info, 'current-b', facts);
  } finally { previous.release(); current.release(); }
});

for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`denied delegated read offers only its same-site Overview recovery at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { width, theme }, request => json(request, { detail: 'Synthetic private refusal.' }, 403));
    await page.goto(entry(siteB));
    await expect(region(page).getByText(`Confirmed shifts aren’t available to you at ${beta}.`)).toBeVisible();
    await withheld(page);
    await expect(retry(page)).toHaveCount(0);
    await expect(region(page).getByText('Synthetic private refusal.')).toHaveCount(0);
    expect(facts.reads).toEqual([read(siteB)]);
    const exit = region(page).getByRole('link', { name: 'Go to pharmacy overview' });
    await expect(exit).toHaveAttribute('href', route(siteB, 'overview'));
    await capture(page, info, 'denied', facts, true);
    await exit.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === route(siteB, 'overview') && url.searchParams.get('pharmacy_id') === '144');
    expect(facts.reads).toEqual([read(siteB)]);
    expect(facts.writes).toEqual([]);
  });
  test(`known delegated bookings retain their cards at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { width, theme }, request => json(request, collection([alphaRow, betaRow])));
    await page.goto(entry(siteB));
    await expect(betaHeading(page)).toBeVisible();
    await expect(alphaHeading(page)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
    expect(facts.reads).toEqual([read(siteB)]);
    await capture(page, info, 'healthy', facts);
  });
}

test('a successful authoritative list with no jobs at B is not presented as an error', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, { width: 390, theme: 'dark' }, request => json(request, collection([alphaRow])));
  await page.goto(entry(siteB));
  await expect(empty(page)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
  await expect(alphaHeading(page)).toHaveCount(0);
  expect(facts.reads).toEqual([read(siteB)]);
  await capture(page, info, 'empty', facts);
});
