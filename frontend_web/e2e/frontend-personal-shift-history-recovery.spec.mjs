import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi, pharmacyRecord } from './support/reviewFixture.mjs';

const routePath = '/dashboard/pharmacist/shifts/history';
const appPath = routePath + '?workspace=platform';
const caseId = '5b79f010-963d-4baa-a56c-af1470622e8c';
const shift = {
  id: 1611, pharmacy_detail: { ...pharmacyRecord, name: 'Harbour Crest Community Pharmacy', timezone: 'Australia/Brisbane' },
  role_needed: 'PHARMACIST', rate_type: 'FIXED', fixed_rate: '84.00', owner_adjusted_rate: '84.00',
  workload_tags: [], support_on_shift: [], published_rates_visible: true,
  slots: [{ id: 6621, date: '2026-11-18', start_time: '09:00:00', end_time: '17:00:00' }],
  assigned_occurrences: [], booking_changes: [], line_items: [],
};
const outcomes = [
  { key: 'offer:1', outcome: 'offer_expired', state: null, work_dates: ['2026-11-21'], pharmacy_name: null, worker_name: null, case_id: null },
  { key: 'case:1', outcome: 'no_show_reviewed', state: 'resolved', work_dates: ['2026-11-23'], pharmacy_name: 'Smoke Pharmacy', worker_name: null, case_id: caseId },
];
const collection = results => ({ count: results.length, next: null, previous: null, results });

async function mount(page, baseURL, theme, handleHistory) {
  const reads = [], writes = [], external = [], pageErrors = [];
  const app = new URL(baseURL).origin;
  const read = reviewApi();
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers.pharmacist, (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      writes.push({ method, path });
      return json(route, { detail: 'Fixture permits only reads.' }, 405);
    }
    if (path === '/api/v1/my-history-shifts/' || path === '/api/v1/booking-history-outcomes/') {
      reads.push({ method, path, query: Object.fromEntries(url.searchParams) });
      return path.endsWith('/my-history-shifts/')
        ? handleHistory(route, reads.filter(read => read.path === path).length)
        : json(route, { next: null, results: outcomes });
    }
    if (path.endsWith('/ratings/summary/')) return json(route, { target_type: 'pharmacy', target_id: 101, count: 0, average: 0 });
    return read(route, request);
  });
  return { reads, writes, external, pageErrors };
}

const readPast = { method: 'GET', path: '/api/v1/my-history-shifts/', query: { page: '1' } };
const readOutcomes = { method: 'GET', path: '/api/v1/booking-history-outcomes/', query: { side: 'worker' } };
const onlyPast = ({ reads }) => reads.filter(read => read.path === readPast.path);
const onlyOutcomes = ({ reads }) => reads.filter(read => read.path === readOutcomes.path);
const assertNoSideEffects = ({ writes, external, pageErrors }) => {
  expect(writes).toEqual([]);
  expect(external).toEqual([]);
  expect(pageErrors).toEqual([]);
};
async function assertOutcomes(page) {
  const panel = page.getByRole('region', { name: 'Booking outcomes' });
  await expect(panel.getByRole('heading', { name: 'Offer expired · No booking confirmed' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'No-show report reviewed' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'View case details' })).toHaveAttribute('href', '/dashboard/booking-cancellations/' + caseId);
}
const scope = page => page.getByRole('region', { name: 'Past shifts' });
const empty = page => page.getByText('No past shifts yet', { exact: true });
const error = page => page.getByRole('heading', { name: 'Couldn’t load your past shifts' });
const retry = page => page.getByRole('button', { name: 'Retry past shifts' });

async function capture(page, testInfo, name, facts, axeSelector) {
  await page.evaluate(() => document.fonts.ready);
  const viewportOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(viewportOverflow).toBeLessThanOrEqual(0);
  if (process.env.CT_HISTORY_SCREENSHOTS !== '1') return;
  const axeFile = process.env.CT_HISTORY_AXE_FILE;
  let axe;
  if (axeFile && axeSelector) {
    await page.addScriptTag({ path: axeFile });
    axe = await page.evaluate(async selector => {
      const scan = await globalThis.axe.run(selector, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
      return { violations: scan.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })),
        incomplete: scan.incomplete.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })) };
    }, axeSelector);
  }
  await testInfo.attach(name + '-metrics', { body: JSON.stringify({ ...facts, viewportOverflow, axe }, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
  if (axe) expect(axe.violations).toEqual([]);
}

const baseline = process.env.CT_HISTORY_BEFORE === '1';
for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`past shifts fail independently and recover using keyboard at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    let completeRetry;
    const retryGate = new Promise(resolve => { completeRetry = resolve; });
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, theme, async (route, n) => {
      if (n === 1 || baseline) return json(route, { detail: 'Temporarily unavailable.' }, 503);
      await retryGate;
      return json(route, collection([shift]));
    });
    await page.goto(appPath);
    const snackbar = page.getByText('We could not load your past shifts. Try again in a moment.', { exact: true });
    await assertOutcomes(page);
    if (baseline) {
      await expect(snackbar).toBeVisible();
      await expect(empty(page)).toBeVisible();
      await capture(page, testInfo, 'outage-transient', facts);
      await expect(snackbar).toBeHidden({ timeout: 7000 });
      await expect(empty(page)).toBeVisible();
      await expect(retry(page)).toHaveCount(0);
      await capture(page, testInfo, 'outage', facts);
      expect(onlyPast(facts)).toEqual([readPast]);
      expect(onlyOutcomes(facts)).toEqual([readOutcomes]);
      return assertNoSideEffects(facts);
    }
    await expect(scope(page).getByRole('alert')).toContainText('Couldn’t load your past shifts');
    await expect(error(page)).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(snackbar).toHaveCount(0);
    await expect(retry(page)).toBeInViewport({ ratio: 1 });
    expect((await retry(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await capture(page, testInfo, 'outage', facts, 'section[aria-label="Past shifts"]');
    // The action remains discoverable by real keyboard navigation through its tab position.
    await retry(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-style', 'solid');
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await expect(retry(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    if (process.env.CT_HISTORY_SCREENSHOTS === '1') {
      const focus = await retry(page).evaluate(button => {
        const style = getComputedStyle(button);
        return { bounds: button.getBoundingClientRect().toJSON(), foreground: style.color,
          outlineColor: style.outlineColor, outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset };
      });
      await writeFile(testInfo.outputPath('focus-observation.json'), JSON.stringify({ width, theme, ...focus }, null, 2));
    }
    await capture(page, testInfo, 'outage-keyboard', facts, 'section[aria-label="Past shifts"]');
    await page.keyboard.press('Enter');
    await expect(scope(page)).toBeFocused();
    await expect(scope(page).getByRole('status', { name: 'Loading shifts' })).toBeVisible();
    await expect(error(page)).toHaveCount(0);
    await expect(empty(page)).toHaveCount(0);
    await assertOutcomes(page);
    await capture(page, testInfo, 'retry-loading', facts);
    completeRetry();
    const card = scope(page).getByRole('article', { name: 'Harbour Crest Community Pharmacy' });
    await expect(card.getByText('18 Nov 2026', { exact: true })).toBeVisible();
    await expect(card.getByText('9:00 AM – 5:00 PM', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Create invoice' })).toBeVisible();
    await expect(scope(page)).toBeFocused();
    await expect(page).toHaveURL(appPath);
    await assertOutcomes(page);
    expect(onlyPast(facts)).toEqual([readPast, readPast]);
    expect(onlyOutcomes(facts)).toEqual([readOutcomes]);
    assertNoSideEffects(facts);
    await capture(page, testInfo, 'recovered', facts);
  });
  for (const populated of [false, true]) test(`verified ${populated ? 'populated' : 'empty'} past shifts stay unchanged at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, theme, route => json(route, collection(populated ? [shift] : [])));
    await page.goto(appPath);
    await assertOutcomes(page);
    if (populated) {
      const card = page.getByRole('article', { name: 'Harbour Crest Community Pharmacy' });
      await expect(card.getByText('18 Nov 2026', { exact: true })).toBeVisible();
      await expect(card.getByText('9:00 AM – 5:00 PM', { exact: true })).toBeVisible();
      await expect(card.getByRole('button', { name: 'Create invoice' })).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
    } else {
      await expect(empty(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Create invoice' })).toHaveCount(0);
    }
    await expect(retry(page)).toHaveCount(0);
    expect(onlyPast(facts)).toEqual([readPast]);
    expect(onlyOutcomes(facts)).toEqual([readOutcomes]);
    assertNoSideEffects(facts);
    await capture(page, testInfo, populated ? 'loaded' : 'empty', facts,
      baseline ? undefined : 'section[aria-label="Past shifts"]');
  });
}

test('ordinary pharmacist History keeps outcomes opt-in', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, 'light', route => json(route, collection([])));
  await page.goto(routePath);
  const panel = page.getByRole('region', { name: 'Booking outcomes' });
  const open = panel.getByRole('button', { name: 'Show my booking outcomes' });
  await expect(open).toBeVisible();
  await expect(empty(page)).toBeVisible();
  expect(onlyOutcomes(facts)).toEqual([]);
  await open.click();
  await expect(page).toHaveURL(appPath);
  await assertOutcomes(page);
  expect(onlyOutcomes(facts)).toEqual([readOutcomes]);
  assertNoSideEffects(facts);
});
