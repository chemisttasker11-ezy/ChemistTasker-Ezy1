import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const ROOT = '/dashboard/booking-reminder';
const ALERTS = '/dashboard/alerts';
const OCCURRENCE = '/api/v1/booking-reminders/51/';
const FEED = '/api/v1/alerts/';
const BOOKED_SITE = 'Fixture Sydney pharmacy';
const currentAlert = {
  id: 7001, title: 'Fixture shift reminder', body: 'A shift you booked is coming up.',
  read_at: null, created_at: '2026-10-03T02:00:00Z', action_url: null, payload: {},
};
const olderAlert = {
  id: 7002, title: 'Fixture older update', body: 'An earlier update about your account.',
  read_at: '2026-10-02T02:00:00Z', created_at: '2026-10-02T01:00:00Z', action_url: null, payload: {},
};

test.use({ viewport: { width: 390, height: 920 }, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Reminder and Alerts fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-10-03T21:00:00Z'));
});

async function fixture(page, { readOccurrence, readAlerts }) {
  const facts = { occurrence: [], alerts: [], writes: [], unexpected: [] };
  await installApiFixture(page, roleUsers.pharmacist, (route, { method, url, path }) => {
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === OCCURRENCE) {
      facts.occurrence.push([method, url.search, route.request().postData()]);
      return readOccurrence(route);
    }
    if (path === FEED) {
      const pageNumber = Number(url.searchParams.get('page') ?? '1');
      facts.alerts.push([method, pageNumber]);
      return readAlerts(route, pageNumber, facts.alerts.length);
    }
    if (path.startsWith('/api/v1/booking-reminders/') || /^\/api\/v1\/(?:calendar|notifications)\//.test(path)) {
      facts.unexpected.push([method, path]);
      return json(route, {}, 400);
    }
    return undefined;
  });
  return facts;
}

test('a direct booking reminder stays pharmacy-local and returns to the inbound alert list without changing read status', async ({ page }, testInfo) => {
  let finishOccurrence;
  const heldOccurrence = new Promise(resolve => { finishOccurrence = resolve; });
  let feedHealthy = false;
  const facts = await fixture(page, {
    readOccurrence: async route => {
      await heldOccurrence;
      return json(route, { assignment_id: 51, pharmacy_name: BOOKED_SITE,
        start_at: '2026-10-03T22:00:00Z', timezone: 'Australia/Sydney' });
    },
    readAlerts: (route, pageNumber) => {
      if (!feedHealthy) return json(route, { detail: 'Synthetic transport diagnostic' }, 503);
      if (pageNumber === 1) return json(route, { count: 2, next: '?page=2', results: [currentAlert] });
      return json(route, { count: 2, next: null, results: [currentAlert, olderAlert] });
    },
  });
  try {
    await page.goto(ROOT + '?reminder_assignment_id=51&reminder_version=initial');
    await expect(page.getByText('Loading your booked shift…', { exact: true })).toBeVisible();
    await expect(page.getByText('This booking reminder is no longer available.', { exact: true })).toHaveCount(0);
    finishOccurrence();
    await expect(page.getByRole('heading', { name: BOOKED_SITE, exact: true })).toBeVisible();
    await expect(page.getByText(/Starts Sun,? 4 Oct 2026.*9:00\s*am/i)).toBeVisible();
    const back = page.getByRole('link', { name: 'Back to alerts', exact: true });
    await expect(back).toHaveAttribute('href', ALERTS);
    await back.focus();
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === ALERTS && url.search === '');
    await expect(page.getByRole('heading', { name: 'Alerts', exact: true })).toBeVisible();
    const recovery = page.getByRole('alert');
    await expect(recovery).toContainText('Alerts could not be loaded. Try again.');
    await expect(page.getByRole('heading', { name: 'No alerts yet.' })).toHaveCount(0);
    await expect(page.getByText('Synthetic transport diagnostic')).toHaveCount(0);
    const retry = recovery.getByRole('button', { name: 'Retry', exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    const failedReads = facts.alerts.length;
    expect(failedReads).toBeGreaterThan(0);
    feedHealthy = true;
    await page.keyboard.press('Enter');
    const feed = page.getByRole('region', { name: 'Recent alerts', exact: true });
    const current = feed.getByRole('listitem').filter({ hasText: currentAlert.title });
    await expect(current.getByText('Unread', { exact: true })).toBeVisible();
    expect(facts.alerts.slice(failedReads)).toEqual([['GET', 1]]);
    await page.getByRole('button', { name: 'Load older alerts', exact: true }).press('Enter');
    await expect(feed.getByRole('heading', { name: olderAlert.title, exact: true })).toBeVisible();
    await expect(feed.getByRole('heading', { name: currentAlert.title, exact: true })).toHaveCount(1);
    await expect(current.getByText('Unread', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Load older alerts', exact: true })).toHaveCount(0);
    await feed.screenshot({ path: testInfo.outputPath('hydrated-alert-list.png'), animations: 'disabled' });
    expect(facts.occurrence).toEqual([['GET', '?version=initial', null]]);
    expect(facts.alerts.slice(0, failedReads)).toEqual(Array.from({ length: failedReads }, () => ['GET', 1]));
    expect(facts.alerts.slice(failedReads)).toEqual([['GET', 1], ['GET', 2]]);
    expect(facts.writes).toEqual([]);
    expect(facts.unexpected).toEqual([]);
  } finally {
    finishOccurrence();
  }
});

test('a booking occurrence that is no longer current offers the same working read-only Alerts exit', async ({ page }) => {
  const facts = await fixture(page, {
    readOccurrence: route => json(route, {}, 404),
    readAlerts: route => json(route, { count: 0, next: null, results: [] }),
  });
  await page.goto(ROOT + '?reminder_assignment_id=51&reminder_version=initial');
  await expect(page.getByRole('heading', { name: 'Booking reminder', exact: true })).toBeVisible();
  await expect(page.getByText('This booking reminder is no longer available.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: BOOKED_SITE, exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to alerts', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === ALERTS && url.search === '');
  await expect(page.getByRole('heading', { name: 'No alerts yet.', exact: true })).toBeVisible();
  expect(facts.occurrence).toEqual([['GET', '?version=initial', null]]);
  expect(facts.alerts.length).toBeGreaterThan(0);
  expect(facts.alerts).toEqual(Array.from({ length: facts.alerts.length }, () => ['GET', 1]));
  expect(facts.writes).toEqual([]);
  expect(facts.unexpected).toEqual([]);
});
