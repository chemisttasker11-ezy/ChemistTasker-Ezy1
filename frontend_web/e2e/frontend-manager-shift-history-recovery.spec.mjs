import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const PAST = '/api/v1/shifts/history/';
const OUTCOMES = '/api/v1/booking-history-outcomes/';
const ownerPath = '/dashboard/owner/shifts/history?workspace=internal&pharmacy_id=101';
const orgPath = '/dashboard/organization/shifts/history';
const adminPath = '/dashboard/admin/101/shifts/history';
const local = 'Fixture Harbour Pharmacy';
const other = 'Fixture Different Pharmacy';
const past = page => page.getByRole('region', { name: 'Past shifts' });
const empty = page => page.getByRole('heading', { name: 'No past shifts yet' });
const retry = page => past(page).getByRole('button', { name: 'Retry past shifts' });
const outcomes = page => page.getByRole('region', { name: 'Booking outcomes' });
const coll = results => ({ count: results.length, next: null, previous: null, results });
const shift = (id, pharmacyId, name) => ({
  id, pharmacy: pharmacyId, pharmacy_detail: { ...pharmacyRecord, id: pharmacyId, name, timezone: 'Australia/Sydney' },
  role_needed: 'PHARMACIST', employment_type: 'LOCUM', can_copy_for_new_post: false,
  slots: [{ id: id + 1, date: '2026-12-06', start_time: '23:30:00', end_time: '06:30:00' }], slot_assignments: [],
});

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('History fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, actor, respond) {
  const trace = { past: [], outcomes: [], writes: [] };
  const review = reviewApi();
  await installApiFixture(page, actor, (route, req) => {
    const { path, method, url } = req;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === PAST) {
      trace.past.push([method, Object.fromEntries(url.searchParams)]);
      return respond(route, trace.past.length);
    }
    if (path === OUTCOMES) {
      trace.outcomes.push([method, Object.fromEntries(url.searchParams)]);
      return json(route, { next: null, results: [] });
    }
    if (path === '/api/v1/owner/onboarding/me/' && method === 'GET') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/shifts/confirmed/' && method === 'GET') return json(route, coll([]));
    return review(route, req);
  });
  return trace;
}

test('owner history recovers the same read without misreporting empty or resetting booking outcomes', async ({ page }, testInfo) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.owner, async (route, count) => {
    if (count === 1) return json(route, {}, 503);
    await gate;
    return json(route, coll([shift(801, 101, local)]));
  });
  try {
    await page.goto(ownerPath);
    const error = past(page).getByRole('alert');
    await expect(error.getByRole('heading', { name: 'Couldn’t load your past shifts' })).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(outcomes(page).getByText('No booking outcomes yet')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 820 });
    await page.evaluate(async () => { document.documentElement.style.zoom = '1.3'; await document.fonts.ready; });
    expect(await retry(page).evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= window.innerWidth + 1;
    })).toBe(true);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await error.evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      })).violations.map(row => row.id));
      await testInfo.attach('manager-history-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    if (process.env.CT_WAVE127_HISTORY_ERROR_CAPTURE) {
      await error.screenshot({ path: process.env.CT_WAVE127_HISTORY_ERROR_CAPTURE, animations: 'disabled' });
    }
    await retry(page).focus();
    await expect(retry(page)).toBeFocused();
    await retry(page).press('Enter');
    await expect(past(page)).toBeFocused();
    await expect(past(page).getByRole('status', { name: 'Loading shift history' })).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(retry(page)).toHaveCount(0);
    await expect.poll(() => trace.past.length).toBe(2);
    release();
    await expect(past(page).getByRole('heading', { name: local })).toBeVisible();
    await past(page).getByRole('button', { name: 'View dates' }).press('Enter');
    await expect(past(page).getByText('23:30 – 06:30', { exact: true })).toBeVisible();
    await expect(outcomes(page).getByText('No booking outcomes yet')).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname + url.search === ownerPath);
    expect(trace.past).toEqual([['GET', { page: '1' }], ['GET', { page: '1' }]]);
    expect(trace.outcomes).toEqual([['GET', { side: 'pharmacy', pharmacy_id: '101' }]]);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('organisation only sees the empty history after successful verification and reaches confirmed shifts', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.organization, async route => {
    await gate;
    return json(route, coll([]));
  });
  try {
    await page.goto(orgPath);
    await expect(past(page).getByRole('status', { name: 'Loading shift history' })).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    release();
    await expect(empty(page)).toBeVisible();
    await past(page).getByRole('button', { name: 'See confirmed shifts' }).press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/shifts/confirmed');
    await expect(page.getByRole('heading', { name: 'No confirmed shifts yet' })).toBeVisible();
    expect(trace.past).toEqual([['GET', { page: '1' }]]);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('delegated history recovers its authorised pharmacy and filters an unrelated response row', async ({ page }) => {
  const trace = await fixture(page, roleUsers.admin, (route, count) => count === 1
    ? json(route, {}, 503)
    : json(route, coll([shift(801, 101, local), shift(901, 202, other)])));
  await page.goto(adminPath);
  await expect(retry(page)).toBeVisible();
  await retry(page).press('Enter');
  await expect(past(page).getByRole('heading', { name: local })).toBeVisible();
  await expect(past(page).getByRole('heading', { name: other })).toHaveCount(0);
  await expect(past(page).getByRole('article')).toHaveCount(1);
  await expect(page).toHaveURL(url => url.pathname === adminPath);
  expect(trace.past).toEqual([['GET', { page: '1' }], ['GET', { page: '1' }]]);
  expect(trace.writes).toEqual([]);
});

test('denied delegated history offers an exact workspace overview rather than retrying', async ({ page }) => {
  const trace = await fixture(page, roleUsers.admin, route => json(route, {}, 403));
  await page.goto(adminPath);
  await expect(past(page).getByRole('heading', { name: 'Your past shifts are unavailable' })).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await past(page).getByRole('button', { name: 'Open workspace overview' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/admin/101/overview');
  await expect(page.getByRole('heading', { name: 'Pharmacy operations', exact: true })).toBeVisible();
  expect(trace.past).toEqual([['GET', { page: '1' }]]);
  expect(trace.writes).toEqual([]);
});

test('successful owner history keeps its existing card appearance and display', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, route => json(route, coll([shift(801, 101, local)])));
  await page.goto(ownerPath);
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: local }) });
  await expect(card).toBeVisible();
  await expect(card.getByText('Closed · No dates booked')).toBeVisible();
  if (process.env.CT_WAVE127_HISTORY_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await card.screenshot({ path: process.env.CT_WAVE127_HISTORY_CAPTURE, animations: 'disabled' });
  }
  expect(trace.past).toEqual([['GET', { page: '1' }]]);
  expect(trace.writes).toEqual([]);
});
