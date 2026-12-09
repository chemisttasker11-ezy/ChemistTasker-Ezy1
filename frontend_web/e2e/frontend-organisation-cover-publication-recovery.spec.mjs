import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const hiddenSite = { id: 102, name: 'River Community Pharmacy', timezone: 'Australia/Sydney', can_edit: true };
const foreignSite = { id: 101, name: 'Coast Community Pharmacy', timezone: 'Australia/Brisbane', can_edit: true };
const sites = [foreignSite, hiddenSite];
const orgManager = { ...roleUsers.organization, memberships: roleUsers.organization.memberships.map(row => ({
  ...row, pharmacies: sites, organization_pharmacies: sites,
})) };
const slotId = 77, assignmentId = 311, shiftId = 926;
const day = '2026-12-04';
const leaveWorker = 'Private Worker';
const leaveAssignment = {
  assignment_id: assignmentId, start_at: day + 'T09:00:00+11:00', end_at: day + 'T13:00:00+11:00',
  timezone: hiddenSite.timezone, can_request_cover: true, role: 'PHARMACIST',
  cover_vacancy: { id: 501, shift_id: shiftId, status: 'OPEN', audience: 'LOCUM_CASUAL' },
};
const leave = {
  id: 31, status: 'APPROVED', leave_type: 'ANNUAL', worker_name: leaveWorker, pharmacy_name: hiddenSite.name,
  start_at: leaveAssignment.start_at, end_at: leaveAssignment.end_at, timezone: hiddenSite.timezone,
  affected_assignments: [leaveAssignment], staffing_decisions: [{ assignment_id: assignmentId, action: 'NEEDS_COVER' }],
};
const booking = unpublished => ({
  id: assignmentId, shift: shiftId, slot: slotId, slot_date: day, user: 61,
  slot_start_time: '09:00:00', slot_end_time: '13:00:00', is_rostered: true,
  is_published_roster: true, is_unpublished: unpublished,
  slot_detail: { id: slotId, date: day, start_time: '09:00:00', end_time: '13:00:00',
    is_published_roster: true, is_unpublished: unpublished },
  shift_detail: { id: shiftId, pharmacy_name: hiddenSite.name, role_needed: 'PHARMACIST', visibility: 'LOCUM_CASUAL' },
  user_detail: { id: 61, first_name: 'Private', last_name: 'Worker' },
  leave_request: { id: 31, status: 'APPROVED', leave_type: 'ANNUAL', requester_name: leaveWorker },
});
const opportunity = {
  id: shiftId, role_needed: 'PHARMACIST', visibility: 'LOCUM_CASUAL',
  eligibility: { eligible: true }, employment_type: 'LOCUM', fixed_rate: '75.00', rate_type: 'FIXED',
  pharmacy_detail: { ...hiddenSite, suburb: 'Fixture suburb', state: 'NSW' },
  slots: [{ id: slotId, date: day, start_time: '09:00:00', end_time: '13:00:00', rate: '75.00' }],
};
const roster = '/dashboard/organization/manage-pharmacies/roster?workspace=internal&pharmacy=102&pharmacy_id=102';
const publicationPath = '/api/v1/attendance/roster/shift/republish/';
const detail = `/dashboard/pharmacist/shifts/${shiftId}?workspace=internal&pharmacy_id=102`;
const collection = results => ({ results, count: results.length, next: null, previous: null });
const baseline = process.env.CT_ORG_COVER_BASELINE === '1';

async function install(page, baseURL, actor, extra) {
  const origin = new URL(baseURL).origin;
  const unexpected = [], offsite = [];
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await installApiFixture(page, actor, async (route, ctx) => {
    const handled = await extra(route, ctx);
    if (handled !== undefined) return handled;
    if (ctx.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(ctx.path)) {
      unexpected.push([ctx.method, ctx.path]);
      return json(route, { detail: 'Fixture permits no mutation here.' }, 405);
    }
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    offsite.push(url.origin); return route.abort();
  });
  return { unexpected, offsite };
}

async function leaveToPreparedSlot(page) {
  await page.goto('/dashboard/workforce/leave?pharmacy_id=102');
  await expect(page.getByRole('heading', { name: 'Leave requests', level: 1 })).toBeVisible();
  await page.getByRole('combobox', { name: 'Status', exact: true }).click();
  await page.getByRole('option', { name: 'Approved', exact: true }).click();
  const reviewLink = page.getByRole('link', { name: 'Review in roster', exact: true });
  await expect(reviewLink).toHaveAttribute('href', roster);
  await reviewLink.press('Enter');
  return openSelectedSlot(page);
}

async function openSelectedSlot(page) {
  await expect(page.getByRole('heading', { name: 'Workforce roster', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: hiddenSite.name })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  const shiftCard = page.getByRole('button', { name: /Private Worker.*Manage shift/i });
  await expect(shiftCard).toBeVisible();
  await shiftCard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('UNPUBLISHED · HIDDEN FROM WORKERS')).toBeVisible();
  return dialog;
}

test('organisation manager verifies an exact lost republish response without replaying it', async ({ page, browser, baseURL }, info) => {
  test.setTimeout(60_000);
  const state = { committed: false, posts: [], rosterReads: [], leaveReads: [], workerReads: [], failRecheck: !baseline, wrongSlot: !baseline };
  const manager = await install(page, baseURL, orgManager, async (route, { path, method, url }) => {
    if (path === '/api/v1/pharmacies/') return json(route, sites);
    if (path === '/api/v1/workforce/leave-balances/') return json(route, []);
    if (path === '/api/v1/workforce/leave/') {
      state.leaveReads.push(url.searchParams.get('pharmacy_id'));
      return json(route, url.searchParams.get('status') === 'APPROVED' ? [leave] : []);
    }
    if (path === '/api/v1/roster-owner/') {
      state.rosterReads.push(Object.fromEntries(url.searchParams));
      if (state.committed && state.failRecheck) {
        state.failRecheck = false;
        return json(route, { detail: 'Fixture temporary verification error' }, 503);
      }
      if (state.committed && state.wrongSlot) {
        state.wrongSlot = false;
        const unrelated = booking(false);
        return json(route, collection([{ ...unrelated, slot: slotId + 1, slot_detail: { ...unrelated.slot_detail, id: slotId + 1 } }]));
      }
      return json(route, collection([booking(!state.committed)]));
    }
    if (path === '/api/v1/attendance/roster/period/') return json(route, { period_id: 501, draft_revision: 2, published_revision: 1, status: 'PUBLISHED', staff_view: [], stacked_view: [], vacant_slots: [] });
    if (method === 'POST' && path === publicationPath) {
      state.posts.push(route.request().postDataJSON());
      if (state.committed) return json(route, { error: 'This shift is not unpublished.' }, 400);
      state.committed = true;
      await route.abort('failed');
      return true;
    }
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  const workerContext = await browser.newContext({ timezoneId: 'Australia/Brisbane', viewport: { width: 390, height: 960 } });
  const allowed = await workerContext.newPage();
  const foreignContext = await browser.newContext({ timezoneId: 'Australia/Brisbane', viewport: { width: 390, height: 960 } });
  const foreign = await foreignContext.newPage();
  async function configureWorker(worker, allowedScope) {
    const me = { ...roleUsers.pharmacist, memberships: roleUsers.pharmacist.memberships.map(row => ({
      ...row, pharmacy_id: allowedScope ? hiddenSite.id : foreignSite.id, pharmacy_name: allowedScope ? hiddenSite.name : foreignSite.name,
    })) };
    return install(worker, baseURL, me, (route, { path }) => {
      if (/\/(pharmacist|otherstaff)\/onboarding\/me\/$/.test(path)) return json(route, { verified: true, ahpra_verified: true });
      if (path === `/api/v1/shifts/${shiftId}/`) {
        const visible = allowedScope && state.committed;
        state.workerReads.push({ allowed: allowedScope, visible });
        return visible ? json(route, opportunity) : json(route, { detail: 'Fixture private posting.' }, 403);
      }
    });
  }
  try {
    const eligibleSession = await configureWorker(allowed, true);
    const foreignSession = await configureWorker(foreign, false);
    const dialog = await leaveToPreparedSlot(page);
    await allowed.goto(new URL(detail, baseURL).href);
    await expect(allowed.getByRole('heading', { name: 'This shift is unavailable' })).toBeVisible();
    await expect(allowed.getByRole('main').getByText(hiddenSite.name, { exact: true })).toHaveCount(0);

    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'No notification' }).click();
    await dialog.getByRole('button', { name: 'Republish shift', exact: true }).press('Enter');
    await expect.poll(() => state.posts).toEqual([{ slot_id: slotId, notify: 'none' }]);
    const beforeReadback = state.rosterReads.length;

    if (baseline) {
      await expect(page.getByText(/Unable to republish shift/)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Republish shift', exact: true })).toBeEnabled();
      expect(state.rosterReads).toHaveLength(beforeReadback);
      if (process.env.CT_ORG_COVER_CAPTURE) await page.screenshot({ path: info.outputPath('unconfirmed-before.png') });
      return; // Do not activate the enabled duplicate submission on the baseline.
    }

    const recovery = dialog.getByRole('alert').filter({ hasText: 'Publication not yet confirmed' });
    await expect(recovery).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Republish shift', exact: true })).toHaveCount(0);
    if (process.env.CT_ORG_COVER_CAPTURE) await page.screenshot({ path: info.outputPath('unconfirmed-after.png') });
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: /Private Worker.*Manage shift/i }).press('Enter');
    await expect(recovery).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Republish shift', exact: true })).toHaveCount(0);
    const recheck = recovery.getByRole('button', { name: 'Check shift status' });
    await recheck.press('Enter');
    await expect(recovery).toContainText('We couldn’t verify this shift');
    expect(state.posts).toHaveLength(1);
    await expect.poll(() => state.rosterReads.length).toBe(beforeReadback + 1);
    await recovery.getByRole('button', { name: 'Check shift status' }).press('Enter');
    await expect(recovery).toContainText('We couldn’t verify this shift');
    expect(state.posts).toHaveLength(1);
    await expect.poll(() => state.rosterReads.length).toBe(beforeReadback + 2);
    await recovery.getByRole('button', { name: 'Check shift status' }).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('The roster confirms this shift is published.')).toBeVisible();
    const exact = state.rosterReads.slice(beforeReadback).filter(query => query.start_date === day && query.end_date === day);
    expect(exact).toHaveLength(3);
    expect(exact.every(query => query.pharmacy === '102')).toBe(true);
    expect(state.leaveReads.every(id => id === '102')).toBe(true);

    await allowed.reload();
    await expect(allowed.getByRole('main').getByText(hiddenSite.name, { exact: true }).first()).toBeVisible();
    await expect(allowed.getByText(leaveWorker, { exact: true })).toHaveCount(0);
    await foreign.goto(new URL(detail, baseURL).href);
    await expect(foreign.getByRole('heading', { name: 'This shift is unavailable' })).toBeVisible();
    await expect(foreign.getByRole('main').getByText(hiddenSite.name, { exact: true })).toHaveCount(0);
    expect(state.workerReads).toEqual([{ allowed: true, visible: false }, { allowed: true, visible: true }, { allowed: false, visible: false }]);
    expect(state.posts).toEqual([{ slot_id: slotId, notify: 'none' }]);
    expect([manager.unexpected, eligibleSession.unexpected, foreignSession.unexpected]).toEqual([[], [], []]);
  } finally { await workerContext.close(); await foreignContext.close(); }
});

test('retained approved leave still asks for a deliberate acknowledgement', async ({ page, baseURL }) => {
  test.skip(baseline, 'The lost-response baseline is captured in the connected case above.');
  const posts = [];
  const warning = 'This shift has approved leave. Review before republishing.';
  const manager = await install(page, baseURL, orgManager, async (route, { path, method }) => {
    if (path === '/api/v1/pharmacies/') return json(route, sites);
    if (path === '/api/v1/roster-owner/') return json(route, collection([booking(posts.length < 2)]));
    if (path === '/api/v1/attendance/roster/period/') return json(route, { period_id: 501, status: 'PUBLISHED', staff_view: [], stacked_view: [], vacant_slots: [] });
    if (method === 'POST' && path === publicationPath) {
      posts.push(route.request().postDataJSON());
      if (posts.length === 1) return json(route, fixtureRetainedWarning(warning), 409);
      if (posts.length === 2) return json(route, { slot_id: slotId, is_unpublished: false });
      return json(route, { detail: 'Unexpected replay.' }, 400);
    }
  });
  await page.goto(roster);
  const dialog = await openSelectedSlot(page);
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'No notification' }).click();
  await dialog.getByRole('button', { name: 'Republish shift', exact: true }).press('Enter');
  await expect(dialog.getByText(warning, { exact: true })).toBeVisible();
  expect(posts).toEqual([{ slot_id: slotId, notify: 'none' }]);
  await dialog.getByRole('button', { name: 'Acknowledge and republish', exact: true }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Shift republished successfully.')).toBeVisible();
  expect(posts).toEqual([{ slot_id: slotId, notify: 'none' }, {
    slot_id: slotId, notify: 'none', acknowledged_warning_keys: ['fixture-approved-leave'],
  }]);
  expect(manager.unexpected).toEqual([]);
});

test('an exact still-unpublished read restores the reviewed action but does not send it', async ({ page, baseURL }, info) => {
  test.skip(baseline, 'The lost-response baseline is captured in the connected case above.');
  const posts = [], reads = [];
  const manager = await install(page, baseURL, orgManager, async (route, { path, method, url }) => {
    if (path === '/api/v1/pharmacies/') return json(route, sites);
    if (path === '/api/v1/roster-owner/') {
      reads.push({ ...Object.fromEntries(url.searchParams) });
      return json(route, collection([booking(true)]));
    }
    if (path === '/api/v1/attendance/roster/period/') return json(route, { period_id: 501, status: 'PUBLISHED', staff_view: [], stacked_view: [], vacant_slots: [] });
    if (method === 'POST' && path === publicationPath) {
      posts.push(route.request().postDataJSON());
      return json(route, { slot_id: slotId + 1, is_unpublished: false });
    }
  });
  await page.setViewportSize({ width: 390, height: 960 });
  await page.goto(roster);
  const dialog = await openSelectedSlot(page);
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'No notification' }).click();
  await dialog.getByRole('button', { name: 'Republish shift', exact: true }).press('Enter');
  const recovery = dialog.getByRole('alert').filter({ hasText: 'Publication not yet confirmed' });
  await expect(recovery).toBeVisible();
  if (process.env.CT_ORG_COVER_CAPTURE) await page.screenshot({ path: info.outputPath('unconfirmed-narrow.png') });
  await recovery.getByRole('button', { name: 'Check shift status' }).press('Enter');
  await expect(dialog.getByRole('button', { name: 'Republish shift', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('combobox')).toHaveText('No notification');
  await expect(page.getByText('This shift is still unpublished. Review your notification choice before republishing.')).toBeVisible();
  expect(reads.filter(query => query.start_date === day && query.end_date === day)).toEqual([
    { pharmacy: '102', start_date: day, end_date: day, page: '1' },
  ]);
  expect(posts).toEqual([{ slot_id: slotId, notify: 'none' }]);
  expect(manager.unexpected).toEqual([]);
});

function fixtureRetainedWarning(message) {
  return { code: 'ROSTER_WARNINGS_REQUIRE_ACKNOWLEDGEMENT', warnings: [{
    type: 'APPROVED_LEAVE_RETAINED', message, warning_key: 'fixture-approved-leave',
  }] };
}
