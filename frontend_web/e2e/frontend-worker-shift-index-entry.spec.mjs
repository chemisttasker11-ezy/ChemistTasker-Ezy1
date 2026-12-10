import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const publicList = '/api/v1/public-shifts/';
const communityList = '/api/v1/community-shifts/';
const centreTabs = page => page.getByRole('tablist', { name: 'Shift Centre sections' });
const shift = (id, roleNeeded, visibility, pharmacy = id + 100) => ({
  id, role_needed: roleNeeded, visibility, employment_type: 'LOCUM', eligibility: { eligible: true },
  pharmacy_detail: { id: pharmacy, name: 'Fixture relief pharmacy', timezone: 'Australia/Brisbane' },
  slots: [{ id: id + 1, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '70.00' }],
});
const collection = results => ({ count: results.length, next: null, previous: null, results });

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Worker Shift Centre fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function fixture(page, actor, respond) {
  const reads = [], writes = [];
  await installApiFixture(page, actor, (route, context) => {
    const { path, method, url } = context;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if ([publicList, communityList].includes(path)) {
      const read = { path, query: Object.fromEntries(url.searchParams) };
      reads.push(read);
      return respond(route, read, reads.length);
    }
    return undefined;
  });
  return { reads, writes };
}

test('pharmacist index opens the specified eligible Community site and retries the exact board read', async ({ page }, testInfo) => {
  const trace = await fixture(page, roleUsers.pharmacist, (route, read, number) => {
    expect(read.path).toBe(communityList);
    expect(read.query.pharmacy).toBe('101');
    return number === 1 ? json(route, {}, 503) : json(route, collection([shift(810, 'PHARMACIST', 'LOCUM_CASUAL', 101)]));
  });
  await page.goto('/dashboard/pharmacist/shifts?workspace=internal&pharmacy=101');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/pharmacist/shifts/community'
    && url.searchParams.get('workspace') === 'internal' && url.searchParams.get('pharmacy_id') === '101'
    && !url.searchParams.has('pharmacy'));
  await expect(centreTabs(page).getByRole('tab', { name: 'Community', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Shifts did not load', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No open shifts right now', exact: true })).toHaveCount(0);
  expect(trace.reads).toHaveLength(1);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Fixture relief pharmacy', { exact: true })).toBeVisible();
  expect(trace.reads).toEqual([trace.reads[0], trace.reads[0]]);
  expect(trace.writes).toEqual([]);
  await centreTabs(page).screenshot({ path: testInfo.outputPath('confirmed-community-tabs.png'), animations: 'disabled' });
});

test('Other Staff index defaults to the verified Public board with no pharmacy filter', async ({ page }, testInfo) => {
  const trace = await fixture(page, { ...roleUsers.otherstaff, memberships: [] }, (route, read) => {
    expect(read.path).toBe(publicList);
    expect(read.query.pharmacy).toBeUndefined();
    return json(route, collection([shift(880, 'TECHNICIAN', 'PLATFORM')]));
  });
  await page.goto('/dashboard/otherstaff/shifts');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/otherstaff/shifts/public'
    && url.searchParams.get('workspace') === 'platform' && !url.searchParams.has('pharmacy_id'));
  await expect(centreTabs(page).getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Fixture relief pharmacy', { exact: true })).toBeVisible();
  expect(trace.reads).toHaveLength(1);
  expect(trace.writes).toEqual([]);
  await centreTabs(page).screenshot({ path: testInfo.outputPath('otherstaff-public-tabs.png'), animations: 'disabled' });
});

for (const [name, path, destination] of [
  ['index', '/dashboard/explorer/shifts', '/dashboard/explorer/shifts'],
  ['Community bookmark', '/dashboard/explorer/shifts/community?workspace=internal&presentation=old', '/dashboard/explorer/shifts/public'],
]) {
  test(`Explorer ${name} opens only the real Public board`, async ({ page }, testInfo) => {
    const trace = await fixture(page, roleUsers.explorer, (route, read) => {
      expect(read.path).toBe(publicList);
      expect(read.query.pharmacy).toBeUndefined();
      return json(route, collection([shift(920, 'NEW_TO_PHARMACY', 'PLATFORM')]));
    });
    await page.goto(path);
    await expect(page).toHaveURL(url => url.pathname === destination && !url.searchParams.has('presentation'));
    await expect(centreTabs(page).getByRole('tab')).toHaveCount(1);
    await expect(centreTabs(page).getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Fixture relief pharmacy', { exact: true })).toBeVisible();
    expect(trace.reads).toHaveLength(1);
    expect(trace.writes).toEqual([]);
    await centreTabs(page).screenshot({ path: testInfo.outputPath('explorer-public-tabs.png'), animations: 'disabled' });
  });
}


test('signed-out legacy Explorer Community entry uses normal login before any board read', async ({ page }) => {
  const privateReads = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/api/**', route => {
    const { pathname } = new URL(route.request().url());
    if (!/\/users\/(?:me|csrf|token\/refresh)\/$/.test(pathname)) privateReads.push(pathname);
    return json(route, {}, 401);
  });
  await page.goto('/dashboard/explorer/shifts/community?workspace=internal&presentation=old');
  await expect(page).toHaveURL(url => url.pathname === '/login'
    && url.searchParams.get('next') === '/dashboard/explorer/shifts/public');
  await expect(centreTabs(page)).toHaveCount(0);
  expect(privateReads).toEqual([]);
});
