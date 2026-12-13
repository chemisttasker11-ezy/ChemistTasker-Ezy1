import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const PHARMACIES = '/api/v1/roster-worker/pharmacies/';
const ASSIGNMENTS = '/api/v1/roster-worker/';
const WEEK = '2026-12-07';
const BETA = { id: 102, name: 'Fixture Beta Pharmacy' };
const ALPHA = { id: 101, name: 'Fixture Alpha Pharmacy' };
const roleUrl = role => `/dashboard/${role}/shifts/roster`;
const pending = page => page.getByRole('status', { name: 'Loading your roster' });
const rosterEmpty = page => page.getByRole('heading', { name: 'No pharmacy roster yet' });

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Worker roster fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date(`${WEEK}T03:00:00Z`));
});

async function fixture(page, actor, readLocations) {
  const trace = { locations: [], assignments: [], memberships: [], writes: [] };
  await installApiFixture(page, actor, (route, { path, method, url }) => {
    if (method !== 'GET' && /\/(?:roster(?:-worker|-shifts)?|worker-shift-requests|leave-requests|team-cover|attendance)\//.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (method !== 'GET') return;
    if (path === PHARMACIES) {
      trace.locations.push(url.search);
      return readLocations(route, trace.locations.length);
    }
    if (path === ASSIGNMENTS) {
      const pharmacy = url.searchParams.get('pharmacy');
      trace.assignments.push([pharmacy, url.searchParams.get('start_date'), url.searchParams.get('end_date')]);
      if (pharmacy !== String(BETA.id)) return json(route, []);
      return json(route, [{
        id: 301, slot_date: WEEK, user: actor.id, slot: 302, shift: 303,
        user_detail: { id: actor.id, first_name: 'Fixture', last_name: 'Worker', email: actor.email },
        slot_detail: { id: 302, date: WEEK, start_time: '09:15:00', end_time: '10:45:00' },
        shift_detail: { id: 303, pharmacy_name: BETA.name, role_needed: actor.role, visibility: 'PRIVATE' },
        leave_request: null,
      }]);
    }
    if (path.endsWith('/my-memberships/')) trace.memberships.push(path);
  });
  return trace;
}

test('pharmacist location outage does not look empty and retries into the requested pharmacy and original week', async ({ page }, testInfo) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.pharmacist, async (route, count) => {
    if (count === 1) return json(route, {}, 503);
    await gate;
    return json(route, [ALPHA, BETA]);
  });
  const path = roleUrl('pharmacist') + '?pharmacy=102';
  try {
    await page.goto(path);
    const error = page.getByRole('alert').filter({ hasText: "Couldn't load your pharmacy roster" });
    await expect(error).toBeVisible();
    await expect(rosterEmpty(page)).toHaveCount(0);
    expect(trace.assignments).toEqual([]);
    await page.setViewportSize({ width: 320, height: 820 });
    await page.evaluate(async () => { document.documentElement.style.zoom = '1.3'; await document.fonts.ready; });
    const action = error.getByRole('button', { name: 'Try again' });
    expect(await action.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= window.innerWidth + 1;
    })).toBe(true);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await error.evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      })).violations.map(row => row.id));
      await testInfo.attach('worker-roster-recovery-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    if (process.env.CT_WAVE126_ROSTER_ERROR_CAPTURE) {
      await error.screenshot({ path: process.env.CT_WAVE126_ROSTER_ERROR_CAPTURE, animations: 'disabled' });
    }
    await action.focus();
    await expect(action).toBeFocused();
    await action.press('Enter');
    await expect(pending(page)).toBeVisible();
    await expect(error).toHaveCount(0);
    await expect.poll(() => trace.locations.length).toBe(2);
    expect(trace.assignments).toEqual([]);
    release();
    await expect(page.getByRole('tab', { name: BETA.name, selected: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'My weekly roster agenda' }).getByText(/9:15 AM – 10:45 AM/)).toBeVisible();
    expect(trace.locations).toEqual(['', '']);
    expect(trace.assignments).toEqual([['102', WEEK, '2026-12-13']]);
    await expect(page).toHaveURL(url => url.pathname + url.search === path);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('other staff only show an empty roster after a successful empty response and can open Memberships', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const trace = await fixture(page, roleUsers.otherstaff, async route => {
    await gate;
    return json(route, []);
  });
  try {
    await page.goto(roleUrl('otherstaff'));
    await expect(pending(page)).toBeVisible();
    await expect(rosterEmpty(page)).toHaveCount(0);
    release();
    await expect(rosterEmpty(page)).toBeVisible();
    await page.getByRole('button', { name: 'Open Memberships' }).press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/otherstaff/memberships');
    await expect(page.getByRole('heading', { name: 'Memberships', exact: true })).toBeVisible();
    expect(trace.locations).toEqual(['']);
    expect(trace.assignments).toEqual([]);
    expect(trace.writes).toEqual([]);
  } finally {
    release();
  }
});

test('a denied pharmacy-location read has a contextual exit without offering a futile retry', async ({ page }) => {
  const trace = await fixture(page, roleUsers.otherstaff, route => json(route, {}, 403));
  await page.goto(roleUrl('otherstaff'));
  await expect(page.getByRole('heading', { name: 'Your pharmacy roster is unavailable' })).toBeVisible();
  await expect(rosterEmpty(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open Memberships' })).toBeVisible();
  expect(trace.locations).toEqual(['']);
  expect(trace.assignments).toEqual([]);
  expect(trace.writes).toEqual([]);
});

test('healthy roster retains its selected pharmacy and live calendar content', async ({ page }) => {
  const trace = await fixture(page, roleUsers.pharmacist, route => json(route, [ALPHA, BETA]));
  await page.goto(roleUrl('pharmacist') + '?pharmacy=102');
  await expect(page.getByRole('tab', { name: BETA.name, selected: true })).toBeVisible();
  await expect(page.locator('.rbc-event').getByText('Fixture Worker', { exact: true })).toBeVisible();
  if (process.env.CT_WAVE126_ROSTER_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: process.env.CT_WAVE126_ROSTER_CAPTURE, animations: 'disabled' });
  }
  expect(trace.locations).toEqual(['']);
  expect(trace.assignments).toEqual([['102', WEEK, '2026-12-13']]);
  expect(trace.writes).toEqual([]);
});

test('an empty week shows one message and keeps optional team cover separate', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 850});
  const trace = await fixture(page, roleUsers.otherstaff, route => json(route, [ALPHA, BETA]));
  await page.route('**/attendance/roster/team-cover/**', route => json(route, {}, 403));
  await page.route('**/pharmacy-unavailability/teams/', route => json(route, [{ ...ALPHA, timezone: 'Australia/Brisbane' }]));
  await page.route('**/pharmacy-unavailability/?**', route => json(route, []));
  await page.goto(roleUrl('otherstaff') + '?pharmacy=101');
  const agenda = page.getByRole('region', { name: 'My weekly roster agenda' });
  await expect(agenda.getByText('No shifts assigned this week')).toBeVisible();
  await expect(agenda.getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'My unavailable times' })).toBeVisible();
  await expect(page.getByText('Unavailable date')).toHaveCount(0);
  await expect(agenda.getByText(/0 assigned|0 available/)).toHaveCount(0);
  await expect(page.getByText(/Team cover isn’t available/)).toHaveCount(0);
  await expect(agenda.getByRole('group', { name: 'Weekly roster summary' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show team cover', exact: true }).click();
  await expect(page.getByText(/Team cover isn’t available/)).toBeVisible();
  expect(trace.writes).toEqual([]);
});

test('weekly counts and actionable team cover stay separate when collapsed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const trace = await fixture(page, roleUsers.pharmacist, route => json(route, [BETA]));
  await page.route('**/attendance/roster/team-cover/**', route => json(route, {
    pharmacy_id: BETA.id, pharmacy_name: BETA.name, can_manage: false, worker_publication_enabled: false,
    requests: [{ id: 72, assignment_id: 28, requester_name: 'Sofia', own: false, kind: 'COVER',
      date: WEEK, start_time: '09:00:00', end_time: '17:00:00', role: 'PHARMACIST', timezone: 'Australia/Sydney',
      status: 'PENDING', team_visible: false, can_invite: false, can_respond: true, candidates: [], invitations: [] }],
  }));
  await page.goto(roleUrl('pharmacist') + '?pharmacy=102');
  const summary = page.getByRole('group', { name: 'Weekly roster summary' });
  await expect(summary).toHaveText('Assigned · 1');
  const cover = page.getByRole('region', { name: 'Team cover requests' });
  await expect(cover).toContainText('Team cover · 1');
  await expect(cover).toContainText('explicitly releases them');
  await expect(cover).toContainText('Mon, 7 Dec 2026 · 9:00 AM – 5:00 PM · Sydney time');
  await expect(cover).toContainText('invited colleagues');
  await cover.getByRole('button', { name: 'Hide team cover' }).click();
  await expect(cover.getByText(/Sofia/)).toHaveCount(0);
  await expect(summary).toHaveText('Assigned · 1');
  await cover.getByRole('button', { name: 'Show team cover' }).click();
  await expect(cover.getByText(/Sofia/)).toBeVisible();
  expect(trace.writes).toEqual([]);
});

test('released assignments stay in history with no active count or manage action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const trace = await fixture(page, roleUsers.pharmacist, route => json(route, [BETA]));
  await page.route('**/roster-worker/?**', route => json(route, [{
    id: 301, slot_date: WEEK, user: roleUsers.pharmacist.id, slot: 302, shift: 303,
    cover_released_at: '2026-12-06T12:00:00Z',
    user_detail: { id: roleUsers.pharmacist.id, first_name: 'Fixture', last_name: 'Worker' },
    slot_detail: { id: 302, date: WEEK, start_time: '09:15:00', end_time: '10:45:00' },
    shift_detail: { id: 303, pharmacy_name: BETA.name, role_needed: 'PHARMACIST', visibility: 'PRIVATE' },
  }]));
  await page.goto(roleUrl('pharmacist') + '?pharmacy=102');
  const agenda = page.getByRole('region', { name: 'My weekly roster agenda' });
  await expect(agenda.getByText('Released for cover')).toBeVisible();
  await expect(agenda.getByRole('group', { name: 'Weekly roster summary' })).toHaveCount(0);
  await expect(agenda.getByRole('button', { name: /Manage/ })).toHaveCount(0);
  expect(trace.writes).toEqual([]);
});

test('an overnight roster assignment appears on both calendar days with pharmacy wall time', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 980 });
  await fixture(page, roleUsers.pharmacist, route => json(route, [BETA]));
  await page.route('**/roster-worker/?**', route => json(route, [{
    id: 381, slot_date: WEEK, user: roleUsers.pharmacist.id, slot: 382, shift: 383,
    user_detail: { id: roleUsers.pharmacist.id, first_name: 'Overnight', last_name: 'Fixture' },
    slot_detail: { id: 382, date: WEEK, start_time: '21:00:00', end_time: '06:00:00' },
    shift_detail: { id: 383, pharmacy_name: BETA.name, role_needed: 'PHARMACIST', visibility: 'PRIVATE' },
  }]));
  await page.goto(roleUrl('pharmacist') + '?pharmacy=102');
  await expect(page.locator('.rbc-event').filter({ hasText: 'Overnight Fixture' })).toHaveCount(2);
});

test('failed roster refresh keeps matching rows read-only until the read recovers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const trace = await fixture(page, roleUsers.pharmacist, route => json(route, [BETA]));
  await page.goto(roleUrl('pharmacist') + '?pharmacy=102');
  const agenda = page.getByRole('region', { name: 'My weekly roster agenda' });
  await expect(agenda.getByRole('button', { name: /Manage/ })).toHaveCount(1);
  const fail = route => json(route, { detail: 'Synthetic outage' }, 503);
  await page.route('**/roster-worker/?**', fail);
  await agenda.getByRole('button', { name: 'This week', exact: true }).click();
  const error = page.getByRole('alert').filter({ hasText: 'We couldn’t refresh your roster' });
  await expect(error).toBeVisible();
  await expect(agenda.getByText(/9:15 AM – 10:45 AM/)).toBeVisible();
  await expect(agenda.getByRole('button', { name: /Manage/ })).toHaveCount(0);
  await page.unroute('**/roster-worker/?**', fail);
  await error.getByRole('button', { name: 'Try again' }).click();
  await expect(agenda.getByRole('button', { name: /Manage/ })).toHaveCount(1);
  expect(trace.writes).toEqual([]);
});
