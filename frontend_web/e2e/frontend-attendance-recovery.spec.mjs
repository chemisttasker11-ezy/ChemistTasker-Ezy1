import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ viewport: { width: 390, height: 960 }, timezoneId: 'UTC' });

test('J07: a roster manager without Manage Staff refreshes a stale recovery and reviews the new version', async ({ page }) => {
  const readPath = '/workforce/timesheets/11/';
  const savePath = `${readPath}use-rostered-times/`;
  const date = '2026-11-24';
  const pharmacy = { id: 101, name: 'Smoke Pharmacy' };
  const worker = { id: 71, name: 'Test Worker' };
  const timezone = 'Australia/Brisbane';
  const row = {
    date, assignment_id: 23, session_id: null, rostered_start: `${date}T08:00:00+10:00`,
    rostered_end: `${date}T16:00:00+10:00`, actual_start: null, actual_end: null,
    worked_minutes: 0, planned_break_minutes: 30, recorded_break_minutes: 0,
  };
  const timesheet = (revision, day = row) => ({
    id: 11, worker, pharmacy, status: 'NEEDS_REVIEW', period_status: 'OPEN', period_timezone: timezone,
    revision_number: revision, needs_rebuild: false, worked_minutes: day.worked_minutes,
    rostered_minutes: 480, planned_break_minutes: 30, recorded_break_minutes: 0, contracted_minutes: null,
    approved_leave_minutes: 0, reviewed_minutes: 0, blocking_checks: 0, warning_checks: 0,
    comments_count: 0, comments: [], checks: [], period_start: '2026-11-23', period_end: '2026-11-29',
    snapshot: { period: { timezone }, days: [day], leave: [] },
  });

  const writes = [], recalculations = [];
  let current = timesheet(3);
  let reads = 0;
  const rosterManager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(row => ({
    ...row, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
  })) };
  await installApiFixture(page, rosterManager, async (route, { method, path }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [{ ...pharmacy, timezone }]);
    if (method === 'GET' && path.endsWith(readPath)) {
      reads++;
      return json(route, current);
    }
    if (method === 'GET' && path.endsWith(`${readPath}correction-requests/`)) {
      return json(route, { timesheet_id: 11, contexts: [], requests: [] });
    }
    if (method === 'POST' && path.endsWith(`${readPath}recalculate/`)) recalculations.push(path);
    if (method === 'POST' && path.endsWith(savePath)) {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (body.revision_number === 3) {
        current = timesheet(4, { ...row, rostered_start: `${date}T09:00:00+10:00` });
        return json(route, { code: 'ROSTERED_RECOVERY_CONFLICT', error: 'Timesheet changed. Recalculate and review the current revision before recovering times.' }, 409);
      }
      current = timesheet(5, {
        ...current.snapshot.days[0], session_id: 17, actual_start: current.snapshot.days[0].rostered_start,
        actual_end: row.rostered_end, worked_minutes: 420,
      });
      return json(route, current);
    }
  });

  await page.goto('/dashboard/workforce/timesheets?timesheet=11');
  await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
  const entry = page.getByRole('button', { name: 'Use rostered times', exact: true });
  const recovery = page.getByRole('dialog', { name: 'Use rostered times', exact: true });
  const confirmation = recovery.getByRole('checkbox', { name: /confirmed with the worker/ });
  const reason = recovery.getByRole('textbox', { name: 'Reason for recovery' });
  const save = recovery.getByRole('button', { name: 'Save rostered hours' });
  await entry.click();
  await confirmation.check();
  await reason.fill('Confirmed the original roster.');
  await save.click();

  await expect(recovery.getByRole('alert')).toContainText('Timesheet changed.');
  await expect(reason).toBeDisabled();
  await expect(save).toHaveCount(0);
  const readsBeforeRefresh = reads;
  await recovery.getByRole('button', { name: 'Refresh timesheet' }).press('Enter');
  await expect(recovery).toHaveCount(0);
  await expect(page.getByText('Version 4', { exact: true })).toBeVisible();
  expect(reads).toBe(readsBeforeRefresh + 1);
  expect(writes).toHaveLength(1);
  expect(recalculations).toEqual([]);

  await entry.click();
  await expect(recovery.getByText(/9:00/)).toBeVisible();
  await expect(confirmation).not.toBeChecked();
  await expect(reason).toHaveValue('');
  await expect(save).toBeDisabled();
  await confirmation.check();
  await reason.fill('Confirmed the revised roster.');
  await save.click();
  await expect(page.getByText('Version 5', { exact: true })).toBeVisible();
  expect(writes).toEqual([
    { assignment_id: 23, session_id: null, revision_number: 3, confirmed_worked: true, reason: 'Confirmed the original roster.' },
    { assignment_id: 23, session_id: null, revision_number: 4, confirmed_worked: true, reason: 'Confirmed the revised roster.' },
  ]);
  expect(recalculations).toEqual([]);
});
