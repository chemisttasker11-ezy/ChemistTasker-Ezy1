import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const today = '2026-12-04';
const marker = id => `Synthetic calendar handover ${id}`;
const site = id => ({
  id, pharmacy_id: id, name: `Synthetic Pharmacy ${id}`, timezone: 'Australia/Brisbane',
  can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: [today],
});
const assign = (id, overrides = {}) => ({
  id, title: marker(id), date: today, start_time: '00:15:00', end_time: '01:15:00',
  all_day: false, source: 'manual', ...overrides,
});
const privateBirthday = 'Synthetic private staff birthday';
const outOfScope = 'Synthetic event on another day';
const empty = page => page.getByText('No items scheduled for this day', { exact: true });
const picker = page => page.getByRole('combobox', { name: 'Pharmacy', exact: true });
const item = (page, id) => page.getByText(marker(id), { exact: true }).first();

test.use({ viewport: { width: 390, height: 960 }, timezoneId: 'Australia/Sydney', reducedMotion: 'reduce' });

async function setup(page, baseURL, user, { scopes, respond }) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Calendar fixture needs loopback.');
  const calls = [], privateRequests = [], writes = [];
  await page.clock.setFixedTime(new Date('2026-12-03T14:15:00Z'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.fallback() : route.abort('blockedbyclient'));
  await installApiFixture(page, user, async (route, { url, path, method }) => {
    if (url.origin !== origin) { await route.abort(); return true; }
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (method !== 'GET' && !path.endsWith('/users/token/refresh/')) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path.endsWith('/calendar-scope/')) return json(route, scopes);
    if (path.endsWith('/calendar-feed/')) {
      const id = Number(url.searchParams.get('pharmacy_id'));
      calls.push({ id, from: url.searchParams.get('date_from'), to: url.searchParams.get('date_to') });
      return respond(route, id);
    }
    if (/\/(calendar-daily|calendar-history|memberships|personal-calendar\/[^/]+)\/$/.test(path)) {
      privateRequests.push(path);
    }
  });
  return { calls, privateRequests, writes };
}

const eventDetails = page => page.getByText(/00:15\s*-\s*01:15/).first();
const assertNoExtraReads = ({ calls, privateRequests, writes }, allowed) => {
  expect(calls.map(row => row.id)).toEqual(allowed);
  expect(calls.every(row => row.from === '2026-12-01' && row.to === '2026-12-31')).toBe(true);
  expect(privateRequests).toEqual([]);
  expect(writes).toEqual([]);
};

for (const [segment, actor, id] of [
  ['pharmacist', roleUsers.pharmacist, 701],
  ['otherstaff', roleUsers.otherstaff, 702],
]) {
  test(`${segment} Calendar retries true failures without inventing an empty or changing scope`, async ({ page, baseURL }) => {
    let fail = true;
    const facts = await setup(page, baseURL, actor, {
      scopes: [site(id)],
      respond: (route, target) => fail
        ? json(route, { detail: 'Synthetic upstream calendar failure' }, 503)
        : json(route, {
          events: [assign(target), assign(88, { title: privateBirthday, source: 'birthday' }),
            assign(89, { title: outOfScope, date: '2026-12-05' })],
          work_notes: [],
        }),
    });
    await page.goto(`/dashboard/${segment}/calendar?pharmacy_id=999&date=${today}`);
    await expect(page.getByRole('heading', { name: 'Pharmacy Calendar' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Unable to load calendar data.' })).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(page.getByText('Synthetic upstream calendar failure')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add Event', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add Work Note', exact: true })).toBeDisabled();
    await expect(page.getByText(/Read-only calendar for your confirmed working days/)).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Retry calendar', exact: true }).press('Enter');
    await expect(item(page, id)).toBeVisible();
    await expect(eventDetails(page)).toBeVisible();
    await expect(page.getByText(privateBirthday, { exact: true })).toHaveCount(0);
    await expect(page.getByText(outOfScope, { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(url => url.pathname === `/dashboard/${segment}/calendar`
      && url.searchParams.get('pharmacy_id') === String(id) && url.searchParams.get('date') === today);
    assertNoExtraReads(facts, [id, id]);
  });
}

test('organisation Calendar never shows the former pharmacy or false empty while a new read is pending or failed', async ({ page, baseURL }) => {
  const alpha = { ...site(101), working_dates: null };
  const beta = { ...site(102), working_dates: null };
  let pending = true, fail = true, release;
  const held = new Promise(resolve => { release = resolve; });
  const facts = await setup(page, baseURL, roleUsers.organization, {
    scopes: [alpha, beta],
    respond: async (route, id) => {
      if (id === beta.id) {
        if (pending) await held;
        if (fail) return json(route, {}, 503);
        return json(route, { events: [], work_notes: [] });
      }
      return json(route, { events: [assign(id)], work_notes: [] });
    },
  });
  await page.goto(`/dashboard/organization/calendar?pharmacy_id=101&date=${today}`);
  await expect(item(page, 101)).toBeVisible();
  await picker(page).press('Enter');
  await page.getByRole('option', { name: beta.name, exact: true }).click();
  try {
    await expect(picker(page)).toHaveText(beta.name);
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(item(page, 101)).toHaveCount(0);
    await expect(empty(page)).toHaveCount(0);
  } finally {
    pending = false;
    release();
  }
  await expect(page.getByRole('button', { name: 'Retry calendar', exact: true })).toBeVisible();
  await expect(item(page, 101)).toHaveCount(0);
  await expect(empty(page)).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Retry calendar', exact: true }).press('Enter');
  await expect(empty(page)).toBeVisible();
  await expect(item(page, 101)).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/calendar'
    && url.searchParams.get('pharmacy_id') === '102');
  assertNoExtraReads(facts, [101, 102, 102]);
});
