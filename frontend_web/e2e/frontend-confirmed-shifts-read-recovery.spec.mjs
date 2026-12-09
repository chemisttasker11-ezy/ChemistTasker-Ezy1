import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const endpoint = '/api/v1/shifts/confirmed/';
const ownerPath = '/dashboard/owner/shifts/confirmed';
const orgPath = '/dashboard/organization/shifts/confirmed';
const adminPath = '/dashboard/admin/101/shifts/confirmed';
const local = 'Fixture Harbour Pharmacy';
const other = 'Fixture Different Pharmacy';
const region = page => page.getByRole('region', { name: /^(Pharmacy )?confirmed shifts$/i });
const empty = page => page.getByRole('heading', { name: 'No confirmed shifts yet' });
const retry = page => page.getByRole('button', { name: 'Retry confirmed shifts' });
const coll = results => ({ count: results.length, next: null, previous: null, results });
const shift = (id, pharmacyId, name) => ({
  id, pharmacy: pharmacyId, pharmacy_detail: { ...pharmacyRecord, id: pharmacyId, name, timezone: 'Australia/Sydney' },
  role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  slots: [{ id: id + 1, date: '2026-12-07', start_time: '23:30:00', end_time: '06:30:00' }],
  slot_assignments: [{ slot_id: id + 1, user_id: 777, user: { first_name: 'Synthetic', last_name: 'Worker', role: 'PHARMACIST' } }],
});

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Confirmed shifts fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, actor, respond) {
  const trace = { reads: [], writes: [] };
  const review = reviewApi();
  await installApiFixture(page, actor, (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === endpoint) {
      trace.reads.push([method, url.search]);
      return respond(route, trace.reads.length);
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    return review(route, request);
  });
  return trace;
}

test('owner outage keeps its scope and only shows verified bookings after retry', async ({ page }, testInfo) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.owner, async (route, count) => {
    if (count === 1) return json(route, {}, 503);
    await gate;
    return json(route, coll([shift(801, 101, local)]));
  });
  try {
    await page.goto(ownerPath);
    await expect(retry(page)).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 820 });
    await page.evaluate(async () => { document.documentElement.style.zoom = '1.3'; await document.fonts.ready; });
    expect(await retry(page).evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth + 1;
    })).toBe(true);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await region(page).evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      })).violations.map(row => row.id));
      await testInfo.attach('confirmed-shifts-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    await retry(page).focus();
    await expect(retry(page)).toBeFocused();
    if (process.env.CT_CONFIRMED_ERROR_IMAGE) {
      await region(page).screenshot({ path: process.env.CT_CONFIRMED_ERROR_IMAGE, animations: 'disabled' });
    }
    await retry(page).press('Enter');
    await expect(region(page)).toBeFocused();
    await expect(region(page).getByRole('status', { name: 'Loading confirmed shifts' })).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect.poll(() => trace.reads.length).toBe(2);
    release();
    await expect(region(page).getByRole('heading', { name: local })).toBeVisible();
    await region(page).getByRole('button', { name: 'View booked dates' }).press('Enter');
    await expect(region(page).getByText('23:30 – 06:30', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === ownerPath);
    expect(trace.reads).toEqual([['GET', ''], ['GET', '']]);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('organisation sees the normal empty state only after a successful retry', async ({ page }) => {
  const trace = await fixture(page, roleUsers.organization, (route, count) =>
    count === 1 ? json(route, {}, 503) : json(route, coll([])));
  await page.goto(orgPath);
  await expect(retry(page)).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  await retry(page).press('Enter');
  await expect(empty(page)).toBeVisible();
  await page.getByRole('button', { name: 'See active shifts' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/shifts/active');
  expect(trace.reads).toEqual([['GET', ''], ['GET', '']]);
  expect(trace.writes).toEqual([]);
});

test('owner denied read offers a working overview instead of an empty board or blind retry', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, route => json(route, {}, 403));
  await page.goto(ownerPath);
  await expect(page.getByText('Confirmed shifts aren’t available to you.')).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to dashboard overview' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/overview');
  await expect(page.getByRole('heading', { name: /^(Pharmacy|Public shift) operations$/ })).toBeVisible();
  expect(trace.reads[0]).toEqual(['GET', '']);
  expect(trace.writes).toEqual([]);
});

test('delegated retry remains in its authorised pharmacy and filters another returned row', async ({ page }) => {
  const trace = await fixture(page, roleUsers.admin, (route, count) => count === 1
    ? json(route, {}, 503)
    : json(route, coll([shift(801, 101, local), shift(901, 202, other)])));
  await page.goto(adminPath);
  await expect(retry(page)).toBeVisible();
  await retry(page).press('Enter');
  await expect(region(page).getByRole('heading', { name: local })).toBeVisible();
  await expect(region(page).getByRole('heading', { name: other })).toHaveCount(0);
  await expect(region(page).getByRole('article')).toHaveCount(1);
  await expect(page).toHaveURL(url => url.pathname === adminPath);
  expect(trace.reads).toEqual([['GET', ''], ['GET', '']]);
  expect(trace.writes).toEqual([]);
});

test('delegated denied read keeps its exact pharmacy overview action', async ({ page }) => {
  const trace = await fixture(page, roleUsers.admin, route => json(route, {}, 403));
  await page.goto(adminPath);
  await expect(region(page).getByText('Confirmed shifts aren’t available to you at Smoke Pharmacy.')).toBeVisible();
  await expect(empty(page)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await region(page).getByRole('link', { name: 'Go to pharmacy overview' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/admin/101/overview');
  await expect(page.getByRole('heading', { name: 'Pharmacy operations', exact: true })).toBeVisible();
  expect(trace.reads[0]).toEqual(['GET', '']);
  expect(trace.writes).toEqual([]);
});

test('healthy confirmed shift keeps its card and existing booked details', async ({ page }) => {
  const trace = await fixture(page, roleUsers.owner, route => json(route, coll([shift(801, 101, local)])));
  await page.goto(ownerPath);
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: local }) });
  await expect(card).toBeVisible();
  if (process.env.CT_CONFIRMED_HEALTHY_IMAGE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await card.screenshot({ path: process.env.CT_CONFIRMED_HEALTHY_IMAGE, animations: 'disabled' });
  }
  await card.getByRole('button', { name: 'View booked dates' }).press('Enter');
  await expect(card.getByText('Synthetic Worker', { exact: true })).toBeVisible();
  expect(trace.reads).toEqual([['GET', '']]);
  expect(trace.writes).toEqual([]);
});
