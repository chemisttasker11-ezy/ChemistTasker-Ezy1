import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const availabilityPath = '/dashboard/otherstaff/availability';
const interestsPath = '/dashboard/otherstaff/interests';
const overview = '/dashboard/otherstaff/overview';
const availabilityApi = '/api/v1/user-availability/';
const feedApi = '/api/v1/explorer-posts/feed/';
const publicFeedApi = '/api/v1/explorer-posts/public-feed/';
const role = roleUsers.otherstaff;
const savedSlot = {
  id: 421, date: '2026-12-21', start_time: '09:00:00', end_time: '15:00:00',
  is_all_day: false, is_recurring: false, is_unavailable: false,
  notify_new_shifts: true, recurring_days: [], recurring_end_date: null,
  notes: 'Synthetic Other Staff availability', updated_at: '2026-12-04T06:30:00Z',
};
const entry = {
  id: 310, headline: 'Synthetic community pharmacy candidate', reference_code: 'SYN-STAFF-310',
  role_title: 'Pharmacist', role_category: 'PHARMACIST', body: 'Synthetic profile for browser proof.',
  full_name: 'Never show the synthetic private name', first_name: 'Never show the synthetic private name',
  post_kind: 'FULL_TIME_APPLICATION', work_types: ['FULL_TIME'], location_state: 'QLD', location_suburb: 'Gold Coast',
  skills: [], is_liked_by_me: true,
};
const availabilityRegion = page => page.getByRole('region', { name: 'Saved availability' });
const timeSlot = page => page.getByRole('button', { name: 'Add Time Slot', exact: true });
const card = page => page.getByRole('article', { name: 'Pharmacist talent profile' });

async function install(page, baseURL, user, handle) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Other Staff proof requires a loopback preview.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-07T02:00:00Z'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort());
  const events = { auth: [], availability: [], feed: [], public: [], writes: [] };
  await installApiFixture(page, user, (route, { method, path, url }) => {
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (path.endsWith('/users/token/refresh/')) return json(route, { access: 'ct-otherstaff-proof-' + user.id });
    if (path.endsWith('/users/me/')) { events.auth.push(user.id); return json(route, user); }
    if (method !== 'GET' && method !== 'HEAD') {
      events.writes.push([method, path]);
      return json(route, { detail: 'Synthetic read-only fixture' }, 405);
    }
    if (path === publicFeedApi) {
      events.public.push(path);
      return json(route, { detail: 'Authenticated dashboard route expected' }, 403);
    }
    if (path.endsWith('/personal-calendar/busy/')) return json(route, { account_id: user.id, busy: [] });
    if (path.endsWith('/personal-calendar/work/')) return json(route, { account_id: user.id, work: [] });
    if (path === availabilityApi || path === feedApi) {
      const bucket = path === availabilityApi ? events.availability : events.feed;
      bucket.push({ query: Object.fromEntries(url.searchParams), auth: route.request().headers().authorization });
      return handle(route, path, bucket);
    }
  });
  return events;
}

function assertReadOnly(events, user = role) {
  expect(events.auth).toContain(user.id);
  expect(events.public).toEqual([]);
  expect(events.writes).toEqual([]);
  expect([...events.availability, ...events.feed].every(read => read.auth === `Bearer ct-otherstaff-proof-${user.id}`)).toBe(true);
}

async function narrow(page) {
  await page.setViewportSize({ width: 320, height: 770 });
  await page.addInitScript(() => {
    const enlarge = () => { document.documentElement.style.fontSize = '130%'; };
    if (document.documentElement) enlarge();
    else document.addEventListener('DOMContentLoaded', enlarge, { once: true });
  });
}

async function usableKeyboardExit(page, panel) {
  const exit = panel.getByRole('link', { name: 'Open overview', exact: true })
    .or(panel.getByRole('button', { name: 'Open overview', exact: true }));
  await expect(exit).toBeVisible();
  const bounds = await exit.boundingBox();
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  if (process.env.CT_OTHERSTAFF_AXE) {
    await page.addScriptTag({ path: process.env.CT_OTHERSTAFF_AXE });
    const id = await panel.evaluate(node => { node.id = 'ct-otherstaff-recovery'; return node.id; });
    expect(await page.evaluate(async (targetId) => {
      const { violations } = await window.axe.run(`#${targetId}`, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id }) => id);
    }, id)).toEqual([]);
  }
  await exit.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === overview);
  await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
}

test('Other Staff denied saved availability gives a safe Overview exit rather than a dead end', async ({ page, baseURL }) => {
  await narrow(page);
  const events = await install(page, baseURL, role, (route, path) => {
    expect(path).toBe(availabilityApi);
    return json(route, { detail: 'Synthetic denied availability read' }, 403);
  });
  await page.goto(availabilityPath);
  await expect(page).toHaveURL(url => url.pathname === availabilityPath);
  const region = availabilityRegion(page);
  const state = region.getByRole('alert').filter({ hasText: 'Saved availability isn’t accessible for this sign-in.' });
  await expect(state).toBeVisible();
  await expect(region.getByText('No dates off saved.')).toHaveCount(0);
  await expect(timeSlot(page)).toBeDisabled();
  await expect(region.getByRole('button', { name: 'Refresh saved availability' })).toHaveCount(0);
  expect(events.availability.map(read => read.query)).toEqual([{ page: '1' }]);
  await usableKeyboardExit(page, state);
  assertReadOnly(events);
});

test('Other Staff saved availability outage retries the same read and reveals only verified current-account data', async ({ page, baseURL }) => {
  const events = await install(page, baseURL, role, (route, path, reads) => {
    expect(path).toBe(availabilityApi);
    if (reads.length === 1) return json(route, { detail: 'Synthetic transient exception' }, 503);
    return json(route, { count: 1, next: null, previous: null, results: [savedSlot] });
  });
  await page.goto(availabilityPath);
  await expect(page).toHaveURL(url => url.pathname === availabilityPath);
  const region = availabilityRegion(page);
  await expect(region.getByRole('heading', { name: 'Couldn’t load saved availability' })).toBeVisible();
  await expect(page.getByText('No time slots added yet.', { exact: true })).toHaveCount(0);
  await expect(timeSlot(page)).toBeDisabled();
  await region.getByRole('button', { name: 'Refresh saved availability' }).press('Enter');
  await expect(page.getByText(savedSlot.notes, { exact: true })).toBeVisible();
  await expect(timeSlot(page)).toBeEnabled();
  await expect(page.getByRole('checkbox', { name: 'Notify me when new public shifts match my availability' })).toBeChecked();
  expect(events.availability.map(read => read.query)).toEqual([{ page: '1' }, { page: '1' }]);
  expect(events.feed).toEqual([]);
  assertReadOnly(events);
});

test('Other Staff denied private talent read gives a working Overview exit without retry or profile controls', async ({ page, baseURL }) => {
  await narrow(page);
  const events = await install(page, baseURL, role, (route, path) => {
    expect(path).toBe(feedApi);
    return json(route, { detail: 'Synthetic access denial' }, 403);
  });
  await page.goto(interestsPath);
  await expect(page).toHaveURL(url => url.pathname === interestsPath);
  const state = page.locator('[data-ct-state="error"]').filter({ hasText: 'Talent profiles aren’t available for this sign-in' });
  await expect(state).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText('No published talent yet', { exact: true })).toHaveCount(0);
  await expect(state.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  expect(events.feed).toHaveLength(1);
  await usableKeyboardExit(page, state);
  assertReadOnly(events);
});

test('Other Staff talent retry preserves exact filters and existing private card without granting booking access', async ({ page, baseURL }) => {
  const search = 'Synthetic exact filter';
  let errored = false;
  const events = await install(page, baseURL, role, (route, path, reads) => {
    expect(path).toBe(feedApi);
    const filtered = reads.at(-1).query.search === search;
    if (filtered && !errored) {
      errored = true;
      return json(route, { detail: 'Synthetic filtered feed outage' }, 503);
    }
    return json(route, { results: [entry], count: 1, facets: { roles: ['PHARMACIST'], states: ['QLD'], role_skills: [], software: [] } });
  });
  await page.goto(interestsPath);
  await expect(page).toHaveURL(url => url.pathname === interestsPath);
  await expect(card(page).getByText(entry.headline, { exact: true })).toBeVisible();
  if (process.env.CT_OTHERSTAFF_TALENT_CARD) {
    await page.evaluate(() => document.fonts.ready);
    await card(page).screenshot({ path: process.env.CT_OTHERSTAFF_TALENT_CARD, animations: 'disabled' });
  }
  const filter = page.getByRole('textbox', { name: 'Search talent' });
  await filter.fill(search);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText('No candidates match your filters', { exact: true })).toHaveCount(0);
  await retry.press('Enter');
  await expect(filter).toHaveValue(search);
  await expect(card(page).getByText(entry.headline, { exact: true })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Remove saved card' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page).getByRole('button', { name: 'Propose Shift' })).toHaveCount(0);
  await expect(page.getByText(entry.full_name, { exact: true })).toHaveCount(0);
  expect(events.feed.map(read => [read.query.page, read.query.search ?? null]))
    .toEqual([['1', null], ['1', search], ['1', search]]);
  expect(events.availability).toEqual([]);
  assertReadOnly(events);
});

for (const destination of [availabilityPath, interestsPath]) {
  test(`a Pharmacist cannot load Other Staff data via ${destination}`, async ({ page, baseURL }) => {
    const events = await install(page, baseURL, roleUsers.pharmacist, route => json(route, { results: [] }));
    await page.goto(destination);
    await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Return to my dashboard' })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
    expect(events.availability).toEqual([]);
    expect(events.feed).toEqual([]);
    assertReadOnly(events, roleUsers.pharmacist);
  });
}
