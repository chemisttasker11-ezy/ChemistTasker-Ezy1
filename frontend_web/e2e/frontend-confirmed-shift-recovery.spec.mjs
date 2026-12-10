import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const pharmacy = 'Banksia Harbour Community Pharmacy';
const booking = {
  id: 1611, pharmacy_detail: { ...pharmacyRecord, name: pharmacy, timezone: 'Australia/Brisbane' },
  role_needed: 'PHARMACIST', rate_type: 'FIXED', fixed_rate: '84.00', owner_adjusted_rate: '84.00',
  workload_tags: [], support_on_shift: [], published_rates_visible: true,
  slots: [{ id: 6621, date: '2026-12-11', start_time: '09:00:00', end_time: '17:00:00' }],
  booking_changes: [], line_items: [],
};
const expectedRead = { method: 'GET', path: '/api/v1/my-confirmed-shifts/', query: { page: '1' } };
const collection = results => ({ count: results.length, next: null, previous: null, results });
const links = {
  pharmacist: '/dashboard/pharmacist/shifts/confirmed',
  otherstaff: '/dashboard/otherstaff/shifts/confirmed',
};
const entry = (role, documents) => links[role] + '?workspace=platform' + (documents ? '&documents=1611' : '');
const scope = page => page.getByRole('region', { name: 'Confirmed shifts' });
const retry = page => scope(page).getByRole('button', { name: 'Retry confirmed shifts' });
const realEmpty = page => page.getByText('No confirmed shifts yet', { exact: true });

async function mount(page, baseURL, role, handler, theme = 'light') {
  const facts = { reads: [], writes: [], external: [], pageErrors: [] };
  const app = new URL(baseURL).origin;
  const review = reviewApi();
  page.on('pageerror', error => facts.pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    facts.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers[role], async (route, req) => {
    if (req.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(req.path)) {
      facts.writes.push(req.path);
      return json(route, { detail: 'Fixture permits only reads.' }, 405);
    }
    if (req.path === expectedRead.path) {
      facts.reads.push({ method: req.method, path: req.path, query: Object.fromEntries(req.url.searchParams) });
      return handler(route, facts.reads.length);
    }
    return review(route, req);
  });
  return facts;
}

async function capture(page, info, name, facts, axeScope = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.pageErrors).toEqual([]);
  if (!process.env.CT_CONFIRMED_CAPTURE) return;
  await page.evaluate(() => document.fonts.ready);
  if (axeScope && process.env.CT_CONFIRMED_AXE) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_CONFIRMED_AXE });
    const result = await page.evaluate(async () =>
      (await window.axe.run('[aria-label="Confirmed shifts"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id, nodes }) => ({ id, elements: nodes.map(node => node.target) })));
    await info.attach(name + '-axe', { body: JSON.stringify(result), contentType: 'application/json' });
    expect(result).toEqual([]);
  }
  await info.attach(name + '-receipt', { body: JSON.stringify({
    ...facts, path: new URL(page.url()).pathname + new URL(page.url()).search,
  }, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

for (const { role, width, linked, theme = 'light', direct = false } of [
  { role: 'pharmacist', width: 390, linked: false },
  { role: 'pharmacist', width: 390, linked: true },
  { role: 'pharmacist', width: 1440, linked: false },
  { role: 'pharmacist', width: 1440, linked: true },
  { role: 'otherstaff', width: 390, linked: true, direct: true },
  { role: 'pharmacist', width: 390, linked: true, theme: 'dark' },
  { role: 'pharmacist', width: 1440, linked: false, theme: 'dark' },
]) {
  test(`${role} ${linked ? 'document link' : 'bookings'} recover at ${width}px ${theme} with the same worker GET`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 960 });
    let complete;
    const gate = new Promise(resolve => { complete = resolve; });
    const facts = await mount(page, baseURL, role, async (route, attempt) => {
      if (attempt === 1) return json(route, { detail: 'Fixture internal outage detail.' }, 503);
      await gate;
      return json(route, collection([booking]));
    }, theme);
    try {
      // The server-issued other-staff deep link has no workspace query parameter.
      await page.goto(direct ? links[role] + '?documents=1611' : entry(role, linked));
      const outage = scope(page).getByRole('heading', { name: 'Couldn’t load your confirmed shifts' });
      await expect(outage).toBeVisible();
      await expect(realEmpty(page)).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page).toHaveURL(url => url.searchParams.get('documents') === (linked ? '1611' : null));
      expect(facts.reads).toEqual([expectedRead]);
      await capture(page, info, linked ? 'linked-outage' : 'outage', facts, true);

      await retry(page).focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(retry(page)).toBeFocused();
      await expect(retry(page)).toHaveCSS('outline-width', '2px');
      await capture(page, info, 'keyboard', facts, true);
      await page.keyboard.press('Enter');
      await expect(scope(page)).toBeFocused();
      await expect(scope(page).getByRole('status', { name: 'Loading shifts' })).toBeVisible();
      await expect(page).toHaveURL(url => url.searchParams.get('documents') === (linked ? '1611' : null));
      await expect(realEmpty(page)).toHaveCount(0);
      complete();

      if (linked) {
        await expect(page.getByRole('dialog', { name: pharmacy })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Documents for your shift' })).toBeVisible();
        await expect(page).toHaveURL(url => !url.searchParams.has('documents') && url.searchParams.get('workspace') === (direct ? null : 'platform'));
        await capture(page, info, 'documents-recovered', facts);
        await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
      } else await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(scope(page).getByRole('heading', { name: pharmacy })).toBeVisible();
      await expect(outage).toHaveCount(0);
      expect(facts.reads).toEqual([expectedRead, expectedRead]);
      await capture(page, info, 'recovered', facts, true);
    } finally { complete(); }
  });
}

for (const width of [390, 1440]) for (const mode of ['healthy', 'empty']) {
  test(`confirmed ${mode} browser comparator at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, 'pharmacist', route => json(route, collection(mode === 'healthy' ? [booking] : [])));
    await page.goto(entry('pharmacist', false));
    if (mode === 'healthy') await expect(scope(page).getByRole('heading', { name: pharmacy })).toBeVisible();
    else await expect(realEmpty(page)).toBeVisible();
    expect(facts.reads).toEqual([expectedRead]);
    await capture(page, info, mode, facts);
  });
}

test('confirmed terminal denial exits to the existing dashboard without retry or retained document intent', async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 960 });
  const facts = await mount(page, baseURL, 'pharmacist', route => json(route, { detail: 'Fixture private deny.' }, 403));
  await page.goto(entry('pharmacist', true));
  await expect(scope(page).getByText('Confirmed shifts aren’t available to this account right now.')).toBeVisible();
  await expect(scope(page).getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute('href', '/dashboard/pharmacist');
  await expect(page).toHaveURL(url => !url.searchParams.has('documents') && url.searchParams.get('workspace') === 'platform');
  await expect(retry(page)).toHaveCount(0);
  await expect(realEmpty(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(facts.reads).toEqual([expectedRead]);
  await capture(page, info, 'denied', facts, true);
});

test('late previous-scope response cannot open old document intent when scoped query changes', async ({ page, baseURL }, info) => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const current = { ...booking, id: 923, pharmacy_detail: { ...booking.pharmacy_detail, name: 'Current scope pharmacy' } };
  const facts = await mount(page, baseURL, 'pharmacist', async (route, attempt) => {
    if (attempt === 1) { await first; return json(route, collection([booking])); }
    return json(route, collection([current]));
  });
  try {
    await page.goto(entry('pharmacist', true));
    await expect(scope(page).getByRole('status', { name: 'Loading shifts' })).toBeVisible();
    await expect.poll(() => facts.reads.length).toBe(1);
    // Exercise router scope with a location change on the same mounted page.
    await page.evaluate(() => {
      const url = new URL(location.href);
      url.searchParams.set('pharmacy_id', '201');
      history.pushState(history.state, '', url);
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    });
    await expect(scope(page).getByRole('heading', { name: 'Current scope pharmacy' })).toBeVisible();
    await expect(page).toHaveURL(url => !url.searchParams.has('documents') && url.searchParams.get('pharmacy_id') === '201');
    const oldRead = page.waitForResponse(response => response.url().includes(expectedRead.path));
    release();
    await oldRead;
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(scope(page).getByRole('heading', { name: pharmacy })).toHaveCount(0);
    await expect(scope(page).getByRole('heading', { name: 'Current scope pharmacy' })).toBeVisible();
    expect(facts.reads).toEqual([expectedRead, expectedRead]);
    await capture(page, info, 'scope-current', facts);
  } finally { release(); }
});

test('an authoritative empty response resolves a missing document link without opening a dialog', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'pharmacist', route => json(route, collection([])));
  await page.goto(entry('pharmacist', true));
  await expect(scope(page).getByText(/This link doesn’t match pharmacy details/)).toBeVisible();
  await expect(realEmpty(page)).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has('documents') && url.searchParams.get('workspace') === 'platform');
  await expect(retry(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(facts.reads).toEqual([expectedRead]);
  await capture(page, info, 'missing-link', facts);
});
