import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const site = { ...pharmacyRecord, id: 202, name: 'Fixture Bayside pharmacy', organization: 301, timezone: 'Australia/Brisbane' };
const collection = results => ({ count: results.length, next: null, previous: null, results });
const past = '/api/v1/shifts/history/';
const confirmed = '/api/v1/shifts/confirmed/';
const jobBoard = '/api/v1/public-job-board/';
const org = { ...roleUsers.organization, memberships: roleUsers.organization.memberships.map(membership => ({
  ...membership, pharmacies: [...membership.pharmacies, { id: site.id, name: site.name }],
})) };

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('J04 direct entry fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

test('organisation Shift Centre opens a cold History section and continues in the selected pharmacy', async ({ page }) => {
  const base = '/dashboard/organization/shift-center';
  const scope = '?workspace=internal&pharmacy_id=202';
  const facts = { sections: [], writes: [] };
  const fallback = reviewApi();
  let releaseHistory;
  const historyPending = new Promise(resolve => { releaseHistory = resolve; });
  await installApiFixture(page, org, async (route, request) => {
    const { method, url, path } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/pharmacies/') return json(route, collection([{ ...pharmacyRecord, organization: 301 }, site]));
    if (path === '/api/v1/booking-history-outcomes/') return json(route, collection([]));
    if (path === past || path === confirmed || path === '/api/v1/shifts/active/') {
      facts.sections.push([path, Object.fromEntries(url.searchParams)]);
      if (path === past) await historyPending;
      return json(route, collection([]));
    }
    return fallback(route, request);
  });

  try {
    await page.goto(base + '/history' + scope);
    await expect(page.getByRole('heading', { name: 'Shift Centre', exact: true })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Shift Centre sections' });
    const history = tabs.getByRole('tab', { name: 'History', exact: true });
    const next = tabs.getByRole('tab', { name: 'Confirmed', exact: true });
    const selectedSite = page.getByRole('button', { name: /^Select pharmacy workspace\. Fixture Bayside pharmacy\./i });
    await expect(history).toHaveAttribute('aria-selected', 'true');
    await expect(selectedSite).toBeVisible();
    const panel = page.getByRole('tabpanel', { name: 'History', exact: true });
    await expect(panel.getByRole('status', { name: 'Loading shift history' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'No past shifts yet' })).toHaveCount(0);
    expect(facts.sections).toEqual([[past, { page: '1' }]]);
    releaseHistory();
    await expect(panel.getByRole('heading', { name: 'No past shifts yet' })).toBeVisible();
    await next.focus();
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname + url.search === base + '/confirmed' + scope);
    await expect(next).toHaveAttribute('aria-selected', 'true');
    await expect(selectedSite).toBeVisible();
    await expect(page.getByRole('tabpanel', { name: 'Confirmed', exact: true })
      .getByRole('heading', { name: 'No confirmed shifts yet' })).toBeVisible();
    expect(facts.sections).toEqual([[past, { page: '1' }], [confirmed, {}]]);
    expect(facts.writes).toEqual([]);
  } finally {
    releaseHistory();
  }
});

test('standalone Vite Public Job Board renders anonymously and preserves the organisation filter during search', async ({ page }, testInfo) => {
  const entry = '/shifts/public-board?organization=301';
  const filterTerm = 'weekend';
  const publicName = 'Fixture first public opening';
  const filteredName = 'Fixture weekend opening';
  const row = (id, name) => ({
    id, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM', can_apply: true,
    pharmacy_detail: { id: site.id, name, suburb: 'Brisbane', state: 'QLD', timezone: 'Australia/Brisbane' },
    slots: [{ id: id + 1, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '70.00' }],
  });
  const searchReads = [], otherBoardReads = [], writes = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(url.pathname)) {
      writes.push([method, url.pathname]);
      return json(route, {}, 405);
    }
    if (url.pathname === jobBoard) {
      const query = Object.fromEntries(url.searchParams);
      searchReads.push(query);
      return json(route, collection([query.search ? row(920, filteredName) : row(910, publicName)]));
    }
    if (url.pathname === '/api/v1/public-shifts/' || url.pathname === '/api/v1/community-shifts/'
        || url.pathname === '/api/v1/shift-interests/') otherBoardReads.push(url.pathname);
    return json(route, {}, 401);
  });
  await page.goto(entry);
  const boardTitle = page.getByRole('heading', { name: 'Public Job Board', exact: true });
  await expect(boardTitle).toBeVisible();
  await expect(page.getByText(publicName, { exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Shift Centre sections' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open shift filters' }).click();
  const drawer = page.getByRole('dialog', { name: 'Shift filters' });
  await drawer.getByRole('textbox', { name: 'Search shifts' }).fill(filterTerm);
  await drawer.getByRole('button', { name: 'Close shift filters' }).click();
  await expect(page.getByText(filteredName, { exact: true })).toBeVisible();
  await expect(page.getByText(publicName, { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname + url.search === entry);
  expect(searchReads).toHaveLength(2);
  expect(searchReads[0]).toMatchObject({ organization: '301', page: '1', page_size: '10' });
  expect(searchReads[1]).toEqual({ ...searchReads[0], search: filterTerm });
  expect(otherBoardReads).toEqual([]);
  expect(writes).toEqual([]);
  await boardTitle.screenshot({ path: testInfo.outputPath('vite-public-job-board-heading.png'), animations: 'disabled' });
});
