import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const entry = '/dashboard/admin/202/shifts';
const active = '/api/v1/shifts/active/';
const site = { ...pharmacyRecord, id: 202, name: 'Fixture delegated Bayside pharmacy', timezone: 'Australia/Brisbane' };
const actor = {
  ...roleUsers.admin,
  admin_assignments: [
    ...roleUsers.admin.admin_assignments,
    { ...roleUsers.admin.admin_assignments[0], id: 2021, pharmacy_id: site.id, pharmacy_name: site.name },
  ],
};
const posting = {
  id: 259, pharmacy: site.id, pharmacy_detail: site, visibility: 'PLATFORM',
  allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  slots: [{ id: 269, date: '2027-01-15', start_time: '09:00:00', end_time: '17:00:00', rate: '65.00' }],
};
const collection = results => ({ results, count: results.length, next: null, previous: null });

test.use({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });

test('delegated bare Shifts stays in the assigned location while retrying the real Active collection', async ({ page, baseURL }, testInfo) => {
  const local = new URL(baseURL);
  if (local.hostname !== '127.0.0.1' || local.protocol !== 'http:') throw Error('Delegated Shifts fixture requires loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === local.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
  const trace = { reads: [], unexpectedBoards: [], writes: [] };
  const fallback = reviewApi();
  let releaseRetry;
  const ready = new Promise(resolve => { releaseRetry = resolve; });
  await installApiFixture(page, actor, async (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === active) {
      trace.reads.push([method, url.search]);
      if (trace.reads.length === 1) return json(route, {}, 503);
      await ready;
      return json(route, collection([posting]));
    }
    if (path === '/api/v1/community-shifts/' || path === '/api/v1/public-shifts/') {
      trace.unexpectedBoards.push(path);
      return json(route, collection([]));
    }
    if (path === '/api/v1/pharmacies/') return json(route, collection([pharmacyRecord, site]));
    if (path === '/api/v1/shifts/counter-offers-batch/') return json(route, {});
    return fallback(route, request);
  });

  try {
    await page.goto(entry);
    const title = page.getByRole('banner').getByText(site.name, { exact: true });
    await expect(title).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Active shifts did not load', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No active shifts', exact: true })).toHaveCount(0);
    expect(trace.reads).toEqual([['GET', '']]);
    const retry = page.getByRole('button', { name: 'Try again', exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status', { name: 'Loading active shifts' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No active shifts', exact: true })).toHaveCount(0);
    await expect.poll(() => trace.reads.length).toBe(2);
    releaseRetry();
    const postingCard = page.locator('#active-shift-card-259');
    await expect(postingCard.getByText(site.name, { exact: true })).toBeVisible();
    await expect(title).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === entry);
    await title.screenshot({ path: testInfo.outputPath('delegated-site-title.png'), animations: 'disabled' });
    // This records the existing list request and visible route context, not a new server-side filter.
    expect(trace.reads).toEqual([['GET', ''], ['GET', '']]);
    expect(trace.unexpectedBoards).toEqual([]);
    expect(trace.writes).toEqual([]);
  } finally {
    releaseRetry();
  }
});
