import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const publicBoard = '/dashboard/explorer/shifts/public';
const confirmedBookmark = '/dashboard/explorer/shifts/confirmed';
const publicShifts = '/api/v1/public-shifts/';
const tabs = page => page.getByRole('tablist', { name: 'Shift Centre sections' });
const shift = (id, name) => ({
  id, role_needed: 'NEW_TO_PHARMACY', visibility: 'PLATFORM', employment_type: 'LOCUM',
  eligibility: { eligible: true },
  pharmacy_detail: { id: id + 100, name, timezone: 'Australia/Brisbane' },
  slots: [{ id: id + 1, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '70.00' }],
});
const results = row => ({ count: 1, next: null, previous: null, results: [row] });

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Explorer Public fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function fixture(page, respond) {
  const reads = [], otherBoardReads = [], writes = [];
  await installApiFixture(page, roleUsers.explorer, (route, { method, url, path }) => {
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === publicShifts) {
      const query = Object.fromEntries(url.searchParams);
      reads.push(query);
      return respond(route, query, reads.length);
    }
    if (path === '/api/v1/community-shifts/' || path === '/api/v1/shift-offers/') {
      otherBoardReads.push(path);
      return json(route, [], 403);
    }
    return undefined;
  });
  return { reads, otherBoardReads, writes };
}

test('signed-in Explorer without a Confirmed tab lands on the normal Public board from an old bookmark', async ({ page }, testInfo) => {
  const trace = await fixture(page, (route, query) => {
    expect(query.pharmacy).toBeUndefined();
    return json(route, results(shift(920, 'Fixture original opening')));
  });
  await page.goto(`${confirmedBookmark}?workspace=internal&presentation=old`);
  await expect(page).toHaveURL(url => url.pathname === publicBoard && !url.searchParams.has('presentation'));
  await expect(tabs(page).getByRole('tab')).toHaveCount(1);
  await expect(tabs(page).getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Fixture original opening', { exact: true })).toBeVisible();
  expect(trace.reads).toHaveLength(1);
  expect(trace.otherBoardReads).toEqual([]);
  expect(trace.writes).toEqual([]);
  await tabs(page).screenshot({ path: testInfo.outputPath('forwarded-public-tabs.png'), animations: 'disabled' });
});

for (const [name, path] of [
  ['Public', publicBoard],
  ['Confirmed bookmark', `${confirmedBookmark}?workspace=internal&presentation=old`],
]) {
  test(`signed-out Explorer ${name} uses normal sign-in before any board read`, async ({ page }) => {
    const privateReads = [];
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/api/**', route => {
      const { pathname } = new URL(route.request().url());
      if (!/\/users\/(?:me|csrf|token\/refresh)\/$/.test(pathname)) privateReads.push(pathname);
      return json(route, {}, 401);
    });
    await page.goto(path);
    await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === publicBoard);
    await expect(tabs(page)).toHaveCount(0);
    expect(privateReads).toEqual([]);
  });
}
