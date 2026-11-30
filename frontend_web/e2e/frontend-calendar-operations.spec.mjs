import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const day = '2026-11-30';
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-30T02:00:00Z')); });
const scope = (id, extra = {}) => ({ id, pharmacy_id: id, name: `Calendar pharmacy ${id}`, timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null, ...extra });
const event = (id, title, date = day) => ({ id, title, date, all_day: true, source: 'manual', description: 'Visible calendar details' });
const audit = (id, title, action = 'delete') => ({ id, entity_type: 'event', entity_id: id + 10, actor_id: 1, action,
  created_at: '2026-11-30T00:00:00Z', before: { title, description: 'Deleted audit detail', date: day }, after: {} });

test('confirmed booked locum sees the working-day calendar without membership or write access', async ({ page }) => {
  const user = { ...roleUsers.pharmacist, memberships: [], admin_assignments: [] };
  const protectedCalls = [], feed = [];
  await installApiFixture(page, user, (route, { path, method, url }) => {
    if (path.endsWith('/calendar-scope/')) return json(route, [scope(701, { can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: [day] })]);
    if (path.endsWith('/calendar-feed/')) { feed.push(url.searchParams.get('pharmacy_id')); return json(route, { events: [event(1, 'Working-day handover'), event(2, 'Another day private event', '2026-11-29'), { ...event(3, 'Private staff birthday'), source: 'birthday' }], work_notes: [{ id: 4, title: 'Working-day note', date: day, status: 'OPEN', assignees: [] }] }); }
    if (path.includes('/calendar-daily/') || path.includes('/calendar-history/') || path.includes('/memberships/') || (method !== 'GET' && (path.includes('/calendar-events/') || path.includes('/work-notes/')))) protectedCalls.push(path);
  });
  await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=701&date=${day}`);
  await expect(page.getByText('Working-day handover', { exact: true })).toBeVisible();
  await expect(page.getByText(/Read-only calendar for your confirmed working days/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Event', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Add Work Note', exact: true })).toBeDisabled();
  await expect(page.getByText('Private staff birthday', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Another day private event', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Show calendar history|Mark Done|Edit|Delete/, exact: true })).toHaveCount(0);
  expect(feed.every(id => id === '701')).toBe(true);
  expect(protectedCalls).toEqual([]);
});

test('manager daily overview and complete deleted history retain retry while communications-only scope excludes workforce', async ({ page }) => {
  let historyFails = true;
  const dailyCalls = [], historyCalls = [];
  await installApiFixture(page, roleUsers.owner, (route, { path, url }) => {
    if (path.endsWith('/calendar-scope/')) return json(route, [scope(101), scope(102, { can_daily_overview: false })]);
    if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [] });
    if (path.endsWith('/calendar-daily/')) {
      const id = Number(url.searchParams.get('pharmacy_id')); dailyCalls.push(id);
      return json(route, { ...emptyCalendarDay(id, url.searchParams.get('date')), available_worker_count: 1,
        roster: [{ assignment_id: 11, worker_id: 7, worker_name: 'Current pharmacy worker', role: 'PHARMACIST', kind: 'STAFF_ROSTER', publication_status: 'PUBLISHED', start_at: '2026-11-29T23:00:00Z', end_at: '2026-11-30T07:00:00Z', available_intervals: [{ start_at: '2026-11-30T01:00:00Z', end_at: '2026-11-30T07:00:00Z' }], released_for_cover: false, leave_ids: [21], counts_as_staffing: true }],
        approved_leave: [{ id: 21, worker_id: 7, worker_name: 'Current pharmacy worker', leave_type: 'ANNUAL', start_at: '2026-11-29T23:00:00Z', end_at: '2026-11-30T01:00:00Z', staffing_decisions: [{ assignment_id: 11, action: 'no_cover_needed' }] }],
        cover: [{ id: 31, status: 'OPEN', audience: 'COMMUNITY', work_date: day, original_assignment_id: 12, filled_assignment_id: null, shift_id: 41, leave_id: 21, start_at: '2026-11-30T00:00:00Z', end_at: '2026-11-30T02:00:00Z' }] });
    }
    if (path.endsWith('/calendar-history/')) {
      const id = Number(url.searchParams.get('pharmacy_id')), before = url.searchParams.get('before'); historyCalls.push({ id, before });
      if (id === 102) return json(route, { results: [audit(80, 'Communications pharmacy deletion')], next_before: null });
      if (!before) return json(route, { results: [audit(100, 'Deleted handover')], next_before: 90 });
      return historyFails ? json(route, { detail: 'Unavailable' }, 503) : json(route, { results: [audit(89, 'Older deleted reminder')], next_before: null });
    }
  });
  await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${day}`);
  await expect(page.getByText('1 available worker', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Approved leave', exact: true })).toBeVisible();
  await expect(page.getByText(/Available intervals:/)).toBeVisible();
  await expect(page.getByText('No filled assignment', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Show calendar history', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deleted: Deleted handover', exact: true })).toBeVisible();
  await page.getByText('Recorded values before and after', { exact: true }).click();
  await expect(page.getByText('Before: Deleted audit detail', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Load older changes', exact: true }).click();
  await expect(page.getByText('Calendar history could not be loaded. Please try again.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deleted: Deleted handover', exact: true })).toBeVisible();
  historyFails = false;
  await page.getByRole('button', { name: 'Retry history', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deleted: Older deleted reminder', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Pharmacy', exact: true }).click();
  await page.getByRole('option', { name: 'Calendar pharmacy 102', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Daily overview/ })).toHaveCount(0);
  await expect(page.getByText(/Current pharmacy worker/)).toHaveCount(0);
  await expect(page.getByText(/Deleted handover/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show calendar history', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deleted: Communications pharmacy deletion' })).toBeVisible();
  expect(dailyCalls.every(id => id === 101)).toBe(true);
  expect(historyCalls.filter(call => call.before === '90')).toHaveLength(2);
});

test('scope refresh revocation removes calendar content and ignores a delayed old daily response', async ({ page }) => {
  let revoked = false, dailyRequested = false, release;
  const held = new Promise(resolve => { release = resolve; });
  await installApiFixture(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/calendar-scope/')) return json(route, revoked ? [] : [scope(101)]);
    if (path.endsWith('/calendar-feed/')) return json(route, { events: [event(1, 'Former pharmacy private event')], work_notes: [] });
    if (path.endsWith('/calendar-daily/')) { dailyRequested = true; await held; return json(route, { ...emptyCalendarDay(101, url.searchParams.get('date')), available_worker_count: 99 }); }
  });
  await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${day}`);
  await expect(page.getByText('Former pharmacy private event', { exact: true })).toBeVisible();
  await expect.poll(() => dailyRequested).toBe(true);
  revoked = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(/No pharmacy calendar is available/)).toBeVisible();
  release();
  await expect(page.getByText('Former pharmacy private event', { exact: true })).toHaveCount(0);
  await expect(page.getByText('99 available workers', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add Event', exact: true })).toHaveCount(0);
});
