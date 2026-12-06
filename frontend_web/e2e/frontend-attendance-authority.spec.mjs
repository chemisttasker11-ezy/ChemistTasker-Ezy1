import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', resolved_timezone: 'Australia/Sydney' };
const rosterManager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(row => ({
  ...row, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };
const open = {
  provisional_id: 71, session_id: 81, worker_id: 17, worker_name: 'Open Shift Worker', worker_email: 'open@example.test',
  started_at: '2026-12-04T11:00:00Z', ended_at: null, cover_type: 'UNBOOKED_LOCUM_COVER', status: 'PENDING',
};
const closed = {
  ...open, provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Overnight Cover Worker',
  worker_email: 'closed@example.test', started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T18:00:00Z',
};

test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Australia/Brisbane' });

test('roster manager sees Sydney overnight facts and reads back a stale approval without resubmitting', async ({ page }) => {
  const reads = [], writes = [];
  let rows = [open, closed];
  await installApiFixture(page, rosterManager, async (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
    if (path.endsWith('/attendance/manager/pending/') && method === 'GET') {
      reads.push(url.searchParams.get('pharmacy_id'));
      return json(route, rows);
    }
    if (path.endsWith('/attendance/manager/approve/') && method === 'POST') {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 1) {
        rows = [{ ...closed, ended_at: null }, open];
        return json(route, { error: 'Synthetic internal shift changed' }, 409);
      }
      rows = [open];
      return json(route, { status: 'APPROVED', assignment_id: 13, slot_id: 14, shift_id: 15 });
    }
  });
  await page.goto('/dashboard/admin/101/attendance-reviews');
  await expect(page.getByText('Pharmacy local time', { exact: true })).toBeVisible();
  const waiting = page.getByRole('article', { name: open.worker_name });
  const ready = page.getByRole('article', { name: closed.worker_name });
  await expect(waiting).toContainText('Needs clock-out');
  await expect(waiting.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  await expect(waiting.getByRole('button', { name: 'Clock times', exact: true })).toBeEnabled();
  await expect(ready).toContainText('Ready to review');
  await expect(ready).toContainText(/3 Dec 2026.*10:00 pm AEDT.*4 Dec 2026.*5:00 am AEDT/i);
  await expect(ready).not.toContainText('9:00 pm');
  await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=101');
  await ready.getByRole('button', { name: 'Approve', exact: true }).click();
  const approval = page.getByRole('dialog', { name: /Approve Overnight Cover Worker/ });
  await expect(approval).toContainText('It does not pay the worker');
  await approval.getByRole('textbox', { name: 'Note (optional)' }).fill('Synthetic original evidence');
  await approval.getByRole('button', { name: 'Approve hours' }).click();
  await expect(approval.getByRole('alert')).toContainText('No decision is retried automatically');
  await expect(approval.getByRole('button', { name: 'Approve hours' })).toHaveCount(0);
  await approval.getByRole('button', { name: 'Refresh review list' }).press('Enter');
  await expect(approval).toHaveCount(0);
  await expect(ready).toContainText('Needs clock-out');
  expect(reads).toEqual(['101', '101']);
  expect(writes).toHaveLength(1);
  await expect(ready.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  rows = [open, closed];
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await ready.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(approval.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('');
  await approval.getByRole('textbox', { name: 'Note (optional)' }).fill('Synthetic current evidence');
  await approval.getByRole('button', { name: 'Approve hours' }).click();
  await expect(page.getByText('Approved hours for Overnight Cover Worker.', { exact: true })).toBeVisible();
  expect(writes).toEqual([
    { provisional_id: 72, reason: 'Synthetic original evidence' },
    { provisional_id: 72, reason: 'Synthetic current evidence' },
  ]);
});

test('loss of current attendance authority removes private records and offers a scoped retry', async ({ page }) => {
  const reads = [], writes = [];
  let allowed = true;
  await installApiFixture(page, rosterManager, async (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [{ ...pharmacy, resolved_timezone: null }]);
    if (path.endsWith('/attendance/manager/pending/')) {
      reads.push(url.searchParams.get('pharmacy_id'));
      return allowed ? json(route, [open]) : json(route, { detail: 'Synthetic internal permission error' }, 403);
    }
    if (method === 'POST' && path.includes('/attendance/manager/')) writes.push(path);
  });
  await page.goto('/dashboard/admin/101/attendance-reviews');
  await expect(page.getByText('Pharmacy time zone unavailable. Recorded times are shown in UTC.')).toBeVisible();
  const worker = page.getByRole('article', { name: open.worker_name });
  await expect(worker).toContainText(/11:00 am UTC/i);
  allowed = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Attendance access is unavailable', { exact: true })).toBeVisible();
  await expect(worker).toHaveCount(0);
  await expect(page.getByText('Synthetic internal permission error')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open dashboard', exact: true })).toBeEnabled();
  allowed = true;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(worker).toBeVisible();
  expect(reads).toEqual(['101', '101', '101']);
  expect(writes).toEqual([]);
});
