import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const board = '/dashboard/otherstaff/shifts/community';
const community = '/api/v1/community-shifts/';
const publicShifts = '/api/v1/public-shifts/';
const firstSite = 'Smoke Pharmacy';
const secondSite = 'Fixture Bayside pharmacy';
const firstRole = roleUsers.otherstaff.memberships[0];
const user = { ...roleUsers.otherstaff, memberships: [
  firstRole,
  { ...firstRole, id: 714, pharmacy_id: 144, pharmacy_name: secondSite },
] };
const shift = (id, site, name) => ({
  id, role_needed: 'TECHNICIAN', visibility: 'LOCUM_CASUAL', employment_type: 'LOCUM',
  eligibility: { eligible: true },
  pharmacy_detail: { id: site, name, timezone: 'Australia/Brisbane' },
  slots: [{ id: id + 1, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '70.00' }],
});
const result = row => ({ count: 1, next: null, previous: null, results: [row] });

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });

test('Other Staff resumes one permitted Community pharmacy after an outage and switches to the selected second site', async ({ page, baseURL }, testInfo) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Other Staff Community fixture requires loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
  const reads = [], publicReads = [], writes = [];
  const fallback = reviewApi();
  await installApiFixture(page, user, (route, context) => {
    const { method, url, path } = context;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/otherstaff/onboarding/me/') {
      return json(route, { role: user.role, role_type: 'TECHNICIAN', verified: true });
    }
    if (path === publicShifts) {
      publicReads.push(url.search);
      return json(route, { count: 0, next: null, previous: null, results: [] });
    }
    if (path === community) {
      const query = Object.fromEntries(url.searchParams);
      reads.push(query);
      if (reads.length === 1) return json(route, {}, 503);
      if (query.pharmacy === '101') return json(route, result(shift(950, 101, 'Fixture first site technician opening')));
      if (query.pharmacy === '144') return json(route, result(shift(960, 144, 'Fixture Bayside technician opening')));
      return json(route, {}, 400);
    }
    return fallback(route, context);
  });

  await page.goto(`${board}?workspace=internal&pharmacy_id=101`);
  const tabs = page.getByRole('tablist', { name: 'Shift Centre sections' });
  await expect(tabs.getByRole('tab', { name: 'Community', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Shifts did not load', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No open shifts right now', exact: true })).toHaveCount(0);
  expect(reads.map(item => item.pharmacy)).toEqual(['101']);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Fixture first site technician opening', { exact: true })).toBeVisible();
  expect(reads).toEqual([reads[0], reads[0]]);
  const sitePicker = page.getByRole('button', { name: /Select pharmacy workspace/ });
  await sitePicker.press('Enter');
  await expect(page.getByRole('menuitem', { name: new RegExp(firstSite) })).toBeVisible();
  await page.getByRole('menuitem', { name: new RegExp(secondSite) }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === board && url.searchParams.get('workspace') === 'internal'
    && url.searchParams.get('pharmacy_id') === '144');
  await expect(page.getByText('Fixture Bayside technician opening', { exact: true })).toBeVisible();
  await expect(page.getByText('Fixture first site technician opening', { exact: true })).toHaveCount(0);
  expect(reads.map(item => item.pharmacy)).toEqual(['101', '101', '144']);
  expect(publicReads).toEqual([]);
  expect(writes).toEqual([]);
  await tabs.screenshot({ path: testInfo.outputPath('healthy-community-tabs.png'), animations: 'disabled' });
});
