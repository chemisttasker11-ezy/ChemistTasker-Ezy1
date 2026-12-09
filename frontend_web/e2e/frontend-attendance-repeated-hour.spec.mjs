import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const start = '2027-04-03T14:30:00Z';
const breakStart = '2027-04-03T15:30:00Z';
const breakEnd = '2027-04-03T16:30:00Z';
const end = '2027-04-03T17:30:00Z';
const date = '2027-04-04';
const from = '2027-03-29';
const to = '2027-04-11';
const worker = { id: 18, name: 'Synthetic overnight worker' };
const sites = [
  { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', resolved_timezone: 'Australia/Sydney' },
  { id: 102, name: 'Brisbane River Pharmacy', state: 'QLD', resolved_timezone: 'Australia/Brisbane' },
];
const manager = {
  ...roleUsers.admin,
  memberships: sites.map((pharmacy, i) => ({
    ...roleUsers.admin.memberships[0], id: 100 + i, pharmacy_id: pharmacy.id, pharmacy_name: pharmacy.name,
  })),
  admin_assignments: sites.map((pharmacy, i) => ({
    id: 200 + i, pharmacy_id: pharmacy.id, pharmacy_name: pharmacy.name,
    admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
  })),
};
const originPath = '/api/v1';

async function install(page, baseURL, pharmacy) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Repeated-hour fixture requires loopback.');
  const reads = [], writes = [], unexpected = [];
  const { id, resolved_timezone: timezone } = pharmacy;
  const sessionId = id + 300, periodId = id + 500, sheetId = id + 600;
  const review = {
    provisional_id: id + 200, session_id: sessionId, worker_id: worker.id, worker_name: worker.name,
    worker_email: 'overnight@example.test', started_at: start, ended_at: end,
    cover_type: 'UNBOOKED_LOCUM_COVER', status: 'PENDING',
  };
  const timeline = {
    session_id: sessionId, pharmacy_id: id, pharmacy_name: pharmacy.name, pharmacy_timezone: timezone,
    worker_id: worker.id, worker_name: worker.name, is_provisional: true,
    timeline: [['CLOCK_IN', start], ['BREAK_START', breakStart], ['BREAK_END', breakEnd], ['CLOCK_OUT', end]].map(([event, time], i) => ({
      event_id: i + 1, event_type: event, original_timestamp: time, effective_timestamp: time,
      is_corrected: false, correction_id: null, correction_reason: null, ...(event === 'BREAK_START' && { break_kind: 'PAID' }),
    })),
  };
  const sheet = {
    id: sheetId, period_id: periodId, pharmacy, worker, status: 'NEEDS_REVIEW', period_status: 'OPEN',
    period_timezone: timezone, revision_number: 1, needs_rebuild: false,
    worked_minutes: 180, rostered_minutes: 180, planned_break_minutes: 0, recorded_break_minutes: 60,
    contracted_minutes: null, approved_leave_minutes: 0, reviewed_minutes: 0,
    blocking_checks: 0, warning_checks: 0, comments_count: 0, comments: [], checks: [],
    period_start: from, period_end: to,
    snapshot: {
      period: { start_date: from, end_date: to, timezone }, pharmacy, leave: [],
      days: [{
        date, assignment_id: id + 400, session_id: sessionId, rostered_start: start, rostered_end: end,
        actual_start: start, actual_end: end, worked_minutes: 180, planned_break_minutes: 0,
        recorded_break_minutes: 60, recorded_paid_break_minutes: 60, recorded_unpaid_break_minutes: 0,
      }],
    },
  };

  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort());
  await installApiFixture(page, manager, async (route, { path, method, url }) => {
    if (new URL(route.request().url()).origin !== origin) { await route.abort(); return true; }
    if (path === `${originPath}/users/ws-ticket/`) return json(route, {}, 503);
    if (method !== 'GET' && path !== `${originPath}/users/token/refresh/`) {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, sites);
    const api = path.slice(originPath.length);
    if (api === '/attendance/manager/pending/' || api === '/workforce/timesheet-periods/') {
      const scope = url.searchParams.get('pharmacy_id');
      reads.push([api, scope]);
      if (scope !== String(id)) return json(route, {}, 422);
      if (api.startsWith('/attendance/')) return json(route, [review]);
      return json(route, [{ id: periodId, pharmacy_id: id, start_date: from, end_date: to, timezone, status: 'OPEN' }]);
    }
    if (api === `/attendance/manager/timeline/${sessionId}/`) { reads.push([api]); return json(route, timeline); }
    if (api === '/attendance/manager/kiosk-review/pending/' || api === '/attendance/manager/worker-pins/') return;
    if (api === `/workforce/timesheet-periods/${periodId}/summary/`) return json(route, {
      period_id: periodId, pharmacy_id: id, status: 'OPEN', total_timesheets: 1,
      blocking_timesheets: 0, warning_checks: 0, pending_leave_requests: 0, open_sessions: 0, ready_timesheets: 0,
    });
    if (api === '/workforce/timesheets/' && url.searchParams.get('period_id') === String(periodId)) return json(route, [sheet]);
    if (api === `/workforce/timesheets/${sheetId}/`) { reads.push([api]); return json(route, sheet); }
    if (api === `/workforce/timesheets/${sheetId}/correction-requests/`) return json(route, { timesheet_id: sheetId, contexts: [], requests: [] });
    if (!api.startsWith('/attendance/') && !api.startsWith('/workforce/')) return;
    unexpected.push([method, path, url.search]);
    return json(route, {}, 422);
  });
  return { reads, writes, unexpected };
}

test.use({ timezoneId: 'Australia/Brisbane', locale: 'en-AU', viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });

for (const [siteIndex, startLocal, endLocal, startClock, endClock, breakClocks] of [
  [0, /1:30\s*am AEDT/i, /3:30\s*am AEST/i, /0?1:30\s*am/i, /0?3:30\s*am/i, [/0?2:30:00\s*am AEDT/i, /0?2:30:00\s*am AEST/i]],
  [1, /12:30\s*am AEST/i, /3:30\s*am AEST/i, /12:30\s*am/i, /0?3:30\s*am/i, [/0?1:30:00\s*am AEST/i, /0?2:30:00\s*am AEST/i]],
]) {
  const pharmacy = sites[siteIndex];
  test(`${pharmacy.state} attendance review distinguishes real clock instants and retains three hours in Timesheets`, async ({ page, baseURL }, testInfo) => {
    const { reads, writes, unexpected } = await install(page, baseURL, pharmacy);
    await page.goto(`/dashboard/admin/${pharmacy.id}/attendance-reviews`);
    const review = page.getByRole('article', { name: worker.name });
    await expect(review).toContainText(startLocal);
    await expect(review).toContainText(endLocal);
    await expect(review).toContainText('3 h 00 min');
    await expect(page.getByText('Pharmacy local time', { exact: true })).toBeVisible();
    const clockTimes = review.getByRole('button', { name: 'Clock times', exact: true });
    await clockTimes.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Clock times' });
    const table = dialog.getByRole('table');
    await expect(table.getByRole('row').filter({ hasText: 'Break end' })).toBeVisible();
    const startOfBreak = table.getByRole('row').filter({ hasText: 'Break start' }).getByRole('cell').nth(1);
    const endOfBreak = table.getByRole('row').filter({ hasText: 'Break end' }).getByRole('cell').nth(1);
    console.log(JSON.stringify({ state: pharmacy.state, timeline: [await startOfBreak.innerText(), await endOfBreak.innerText()] }));
    await expect.soft(startOfBreak).toContainText(breakClocks[0], { timeout: 1500 });
    await expect.soft(endOfBreak).toContainText(breakClocks[1], { timeout: 1500 });
    if (process.env.CT_ATTENDANCE_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`${pharmacy.state}-clock-times.png`), animations: 'disabled' });
    }
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(clockTimes).toBeFocused();
    const openSheets = page.getByRole('link', { name: 'Open rostered timesheets' });
    await expect(openSheets).toHaveAttribute('href', `/dashboard/workforce/timesheets?pharmacy_id=${pharmacy.id}`);
    await openSheets.press('Enter');
    await page.getByRole('button', { name: `Review ${worker.name}'s timesheet` }).press('Enter');
    await expect(page.getByRole('heading', { name: worker.name, exact: true })).toBeVisible();
    await expect(page.getByText('3 h 00 min worked', { exact: true })).toBeVisible();
    await expect(page.getByText(startClock, { exact: true })).toHaveCount(2);
    await expect(page.getByText(endClock, { exact: true })).toHaveCount(2);
    await expect(page.getByText('Recorded: 60 min paid (included in worked time) · 0 min unpaid.', { exact: true })).toBeVisible();
    expect(reads).toEqual([
      ['/attendance/manager/pending/', String(pharmacy.id)], [`/attendance/manager/timeline/${pharmacy.id + 300}/`],
      ['/workforce/timesheet-periods/', String(pharmacy.id)], [`/workforce/timesheets/${pharmacy.id + 600}/`],
    ]);
    expect(writes).toEqual([]);
    expect(unexpected).toEqual([]);
  });
}
