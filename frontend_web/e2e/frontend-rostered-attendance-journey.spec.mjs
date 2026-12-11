import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const otherPharmacy = { id: 101, name: 'Harbour Day Pharmacy', resolved_timezone: 'Australia/Brisbane' };
const selectedPharmacy = { id: 102, name: 'River Night Pharmacy', resolved_timezone: 'Australia/Sydney' };
const sites = [otherPharmacy, selectedPharmacy];
const date = '2026-12-03';
const worker = { id: 51, name: 'River Cover Worker' };
const otherWorker = { id: 52, name: 'River Other Worker' };
const detailPrefix = '/api/v1/workforce/timesheets/';
const attendancePage = '/dashboard/admin/102/attendance-reviews?workspace=internal&pharmacy_id=102';
const timesheetsPage = '/dashboard/workforce/timesheets?pharmacy_id=102';
const started = '2026-12-03T22:00:00+11:00';
const finished = '2026-12-04T05:00:00+11:00';
const reasonText = 'Confirmed the overnight start and finish with this worker.';

const rosterManager = {
  ...roleUsers.admin,
  memberships: sites.map((pharmacy, index) => ({
    ...roleUsers.admin.memberships[0], id: 100 + index, pharmacy_id: pharmacy.id, pharmacy_name: pharmacy.name,
  })),
  admin_assignments: sites.map((pharmacy, index) => ({
    id: 200 + index, pharmacy_id: pharmacy.id, pharmacy_name: pharmacy.name,
    admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
  })),
};

function makeDay(assignmentId, props = {}) {
  return {
    date, assignment_id: assignmentId, session_id: null,
    rostered_start: started, rostered_end: finished, actual_start: null, actual_end: null,
    worked_minutes: 0, planned_break_minutes: 30, recorded_break_minutes: 0, ...props,
  };
}

function makeSheet(id, person, day, revision, locked) {
  return {
    id, period_id: 602, pharmacy: selectedPharmacy, worker: person,
    status: locked ? 'APPROVED' : 'NEEDS_REVIEW', period_status: locked ? 'LOCKED' : 'OPEN',
    period_timezone: selectedPharmacy.resolved_timezone, revision_number: revision, needs_rebuild: false,
    worked_minutes: day.worked_minutes, rostered_minutes: 420, planned_break_minutes: 30,
    recorded_break_minutes: day.recorded_break_minutes, contracted_minutes: null, approved_leave_minutes: 0,
    reviewed_minutes: 0, blocking_checks: 0, warning_checks: 0, comments_count: 0, comments: [], checks: [],
    period_start: '2026-11-30', period_end: '2026-12-13',
    snapshot: {
      period: { start_date: '2026-11-30', end_date: '2026-12-13', timezone: selectedPharmacy.resolved_timezone },
      pharmacy: selectedPharmacy, days: [day], leave: [],
    },
  };
}

async function fixture(page, baseURL, user, locked = false) {
  const reads = [], writes = [], unexpected = [];
  let saved = false;
  const siteId = String(selectedPharmacy.id);
  const lifecycle = locked ? 'LOCKED' : 'OPEN';
  const unrelatedDay = makeDay(62);
  const draftDay = makeDay(61);
  const correctedDay = makeDay(61, {
    session_id: 801, actual_start: started, actual_end: finished, worked_minutes: 420,
  });
  const savedSheet = () => makeSheet(72, worker, saved ? correctedDay : draftDay, saved ? 4 : 3, locked);
  const peerSheet = makeSheet(73, otherWorker, unrelatedDay, 8, locked);

  // The real Vite UI is under test; synthetic fixture replies are local to this
  // test and never forwarded to Django, an external provider or a live site.
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.fallback() : route.abort());
  await installApiFixture(page, user, async (route, { method, path, url }) => {
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, sites);
    if (!path.startsWith('/api/v1/attendance/') && !path.startsWith('/api/v1/workforce/')) return;

    if (method === 'GET') {
      if (path.endsWith('/attendance/manager/pending/')) {
        const pharmacy = url.searchParams.get('pharmacy_id');
        reads.push(['queue', pharmacy]);
        if (pharmacy === siteId) return json(route, []);
      } else if (path.endsWith('/attendance/manager/kiosk-review/pending/') ||
                 path.endsWith('/attendance/manager/worker-pins/')) {
        const pharmacy = url.searchParams.get('pharmacy_id');
        const pins = path.endsWith('/worker-pins/');
        reads.push([pins ? 'pins' : 'kiosk', pharmacy]);
        if (pharmacy === siteId) return json(route, pins ? { workers: [] } : []);
      } else if (path.endsWith('/workforce/timesheet-periods/')) {
        const pharmacy = url.searchParams.get('pharmacy_id');
        reads.push(['periods', pharmacy]);
        if (pharmacy === siteId) return json(route, [{
          id: 602, pharmacy_id: selectedPharmacy.id, start_date: '2026-11-30',
          end_date: '2026-12-13', timezone: selectedPharmacy.resolved_timezone, status: lifecycle,
        }]);
      } else if (path.endsWith('/workforce/timesheet-periods/602/summary/')) {
        reads.push(['summary', '602']);
        return json(route, {
          period_id: 602, pharmacy_id: selectedPharmacy.id, status: lifecycle, total_timesheets: 2,
          blocking_timesheets: 0, warning_checks: 0, pending_leave_requests: 0, open_sessions: 0,
          ready_timesheets: 0,
        });
      } else if (path === detailPrefix) {
        const periodId = url.searchParams.get('period_id');
        reads.push(['rows', periodId]);
        if (periodId === '602') return json(route, [savedSheet(), peerSheet]);
      } else if (path === `${detailPrefix}72/`) {
        reads.push(['detail', '72', saved ? 'saved' : 'before']);
        return json(route, savedSheet());
      } else if (path === `${detailPrefix}72/correction-requests/`) {
        return json(route, { timesheet_id: 72, contexts: [], requests: [] });
      }
    } else if (method === 'POST' && path === `${detailPrefix}72/use-rostered-times/` && !locked && !saved) {
      const body = route.request().postDataJSON();
      writes.push([method, path, body]);
      if (body.assignment_id !== 61 || body.session_id !== null || body.revision_number !== 3 ||
          body.reason !== reasonText || body.confirmed_worked !== true) {
        return json(route, { detail: 'The selected roster instructions do not match.' }, 422);
      }
      saved = true;
      return json(route, savedSheet());
    }

    unexpected.push([method, path, url.search]);
    return json(route, { detail: 'Unexpected isolated journey request.' }, 422);
  });
  return { reads, writes, unexpected };
}

test.use({ viewport: { width: 390, height: 945 }, timezoneId: 'UTC', locale: 'en-AU', reducedMotion: 'reduce' });

const review = page => page.getByRole('button', { name: `Review ${worker.name}'s timesheet`, exact: true });
const detailTitle = page => page.getByRole('heading', { name: worker.name, level: 2, exact: true });
const recoveryButton = page => page.getByRole('button', { name: 'Use rostered times', exact: true });

async function openWorker(page) {
  await review(page).press('Enter');
  await expect(detailTitle(page)).toBeVisible();
}

test('J07: delegated roster manager recovers one overnight row, reloads it, and returns to the same queue', async ({ page, baseURL }) => {
  const { reads, writes, unexpected } = await fixture(page, baseURL, rosterManager);
  await page.goto(attendancePage);
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
  const handoff = page.getByRole('link', { name: 'Open rostered timesheets', exact: true });
  await expect(handoff).toHaveAttribute('href', timesheetsPage);
  await handoff.press('Enter');
  await expect(page).toHaveURL(`${baseURL}${timesheetsPage}`);
  // A delegated Admin is pinned to the active site: no picker, but the page names it.
  await expect(page.getByRole('combobox', { name: 'Pharmacy' })).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(`Pharmacy: ${selectedPharmacy.name}`);
  await expect(page.getByRole('button', { name: `Review ${otherWorker.name}'s timesheet` })).toBeVisible();
  await openWorker(page);
  await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
  await recoveryButton(page).press('Enter');

  const recovery = page.getByRole('dialog', { name: 'Use rostered times' });
  await expect(recovery).toContainText(worker.name);
  await expect(recovery).toContainText('Pharmacy local time');
  await expect(recovery).toContainText(/Start:.*10:00\s?pm/i);
  await expect(recovery).toContainText(/Finish:.*5:00\s?am/i);
  await expect(recovery).toContainText('Planned breaks are not added as actual breaks');
  const save = recovery.getByRole('button', { name: 'Save rostered hours' });
  await expect(save).toBeDisabled();
  await recovery.getByRole('checkbox', { name: /confirmed with the worker/ }).check();
  await recovery.getByRole('textbox', { name: 'Reason for recovery' }).fill(reasonText);
  await save.press('Enter');
  await expect(recovery).toHaveCount(0);
  await expect(page.getByText('Version 4', { exact: true })).toBeVisible();
  await expect(page.getByText('7 h 00 min worked', { exact: true })).toBeVisible();
  await expect(page.getByText(/Recorded: 0 min paid .* 0 min unpaid/)).toBeVisible();
  expect(writes).toEqual([['POST', `${detailPrefix}72/use-rostered-times/`, {
    assignment_id: 61, session_id: null, revision_number: 3, reason: reasonText, confirmed_worked: true,
  }]]);

  await page.reload();
  await openWorker(page);
  await expect(page.getByText('Version 4', { exact: true })).toBeVisible();
  await expect(page.getByText('7 h 00 min worked', { exact: true })).toBeVisible();
  expect(reads.filter(([kind]) => kind === 'detail')).toEqual([['detail', '72', 'before'], ['detail', '72', 'saved']]);
  expect(writes).toHaveLength(1);

  await page.getByRole('button', { name: 'Close timesheet' }).press('Enter');
  await expect(detailTitle(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(`${baseURL}${attendancePage}`);
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
  await expect(handoff).toHaveAttribute('href', timesheetsPage);
  for (const kind of ['queue', 'kiosk', 'periods']) {
    expect(reads.filter(([read]) => read === kind)).toEqual([[kind, '102'], [kind, '102']]);
  }
  // A roster manager cannot manage worker PINs (server: is_authorized_kiosk_manager), so the list is never requested.
  expect(reads.filter(([read]) => read === 'pins')).toEqual([]);
  expect(unexpected).toEqual([]);
  expect(writes).toHaveLength(1);
});

test('J07: a locked rostered timesheet is visible but cannot start recovery', async ({ page, baseURL }) => {
  const { writes, unexpected } = await fixture(page, baseURL, rosterManager, true);
  await page.goto(timesheetsPage);
  await openWorker(page);
  await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
  await expect(recoveryButton(page)).toBeDisabled();
  await expect(page.getByRole('dialog', { name: 'Use rostered times' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close timesheet' }).press('Enter');
  await expect(review(page)).toBeFocused();
  expect(writes).toEqual([]);
  expect(unexpected).toEqual([]);
});

test('J07: staff without roster permission cannot open the manager route or read the worker’s data', async ({ page, baseURL }) => {
  const { reads, writes, unexpected } = await fixture(page, baseURL, roleUsers.pharmacist);
  await page.goto(`${timesheetsPage}&timesheet=72`);
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to my dashboard' })).toBeVisible();
  await expect(detailTitle(page)).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
  expect(unexpected).toEqual([]);
});
