import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('leave review refreshes read-only, then saves the fresh balance and an explicit choice per shift', async ({ page }) => {
  const range = day => ({
    start_at: `2030-01-${day}T09:00:00+10:00`,
    end_at: `2030-01-${day}T13:00:00+10:00`,
    timezone: 'Australia/Brisbane',
  });
  const first = { ...range('07'), assignment_id: 901, can_request_cover: true, role: 'PHARMACIST', cover_audiences: ['PLATFORM'] };
  const second = { ...range('08'), assignment_id: 902, can_request_cover: false, role: 'PHARMACIST' };
  const latest = { ...second, start_at: '2030-01-08T10:00:00+10:00' };
  const account = {
    account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy', worker_id: 4,
    worker_name: 'Synthetic worker', account_code: 'ANNUAL', unit: 'hours', revision: 3, status: 'READY',
    as_of: first.start_at, opening_as_of: first.start_at, posted: '16.000000', approved_commitments: '0.000000',
    available: '16.000000', history: [],
  };
  const record = { id: 31, worker_name: 'Synthetic worker', pharmacy_name: 'Smoke Pharmacy', leave_type: 'ANNUAL',
    start_at: first.start_at, end_at: second.end_at, timezone: 'Australia/Brisbane', status: 'PENDING' };
  const decisions = [], coverWrites = [], reads = [];
  let stale = false, approved = false, coverOpened = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
  await installApiFixture(page, roleUsers.owner, async (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [{ id: 101, name: 'Smoke Pharmacy', payroll_enabled: false }]);
    const freshBalance = stale ? { ...account, available: '14.000000', revision: 4 } : account;
    if (method === 'GET' && path.endsWith('/workforce/leave-balances/')) {
      reads.push({ resource: 'balances', pharmacy: url.searchParams.get('pharmacy_id') });
      return json(route, [freshBalance]);
    }
    if (method === 'GET' && path.endsWith('/workforce/leave/')) {
      reads.push({ resource: 'requests', pharmacy: url.searchParams.get('pharmacy_id') });
      if (approved) return json(route, url.searchParams.get('status') === 'APPROVED' ? [{
        ...record, status: 'APPROVED', affected_assignments: [coverOpened ? {
          ...first, cover_vacancy: { id: 501, shift_id: 99, status: 'OPEN', audience: 'PLATFORM' },
        } : first, latest],
        staffing_decisions: [{ assignment_id: 901, action: 'NEEDS_COVER' }, { assignment_id: 902, action: 'KEEP' }],
      }] : []);
      return json(route, [{
        ...record, affected_assignments: [first, stale ? latest : second],
        leave_balance: { status: 'READY', account: freshBalance, requested_quantity: '8', unit: 'hours',
          approval_token: stale ? 'fresh-demo-token' : 'original-demo-token' },
      }]);
    }
    if (method === 'POST' && path.endsWith('/workforce/leave/31/decision/')) {
      decisions.push(route.request().postDataJSON());
      if (!stale) {
        stale = true;
        return json(route, { error: 'The balance changed. Refresh before approval.' }, 409);
      }
      approved = true;
      return json(route, { ...record, status: 'APPROVED' });
    }
    if (method === 'POST' && path.endsWith('/attendance/roster/manager/open-cover/')) {
      coverWrites.push(route.request().postDataJSON());
      if (coverWrites.length === 1) return json(route, { error: 'The roster shift changed. Refresh before opening cover.' }, 409);
      // The server committed, but the browser lost the response. A read must reconcile before any repeat.
      coverOpened = true;
      await route.abort('failed');
      return true;
    }
  });
  await page.goto('/dashboard/workforce/leave?pharmacy_id=101');
  const reviewButton = page.getByRole('button', { name: 'Review approval', exact: true });
  await expect(page.getByRole('heading', { name: 'Leave requests', level: 1 })).toBeVisible();
  await reviewButton.press('Enter');
  const review = page.getByRole('dialog', { name: 'Approve leave and review staffing', exact: true });
  const approve = review.getByRole('button', { name: 'Approve leave', exact: true });
  const choose = async (fresh) => {
    const shifts = review.getByRole('combobox');
    await expect(shifts).toHaveCount(2);
    await expect(shifts.nth(1)).toHaveAccessibleName(fresh ? /10:00/ : /9:00/);
    await shifts.nth(0).click();
    await page.getByRole('option', { name: 'Mark as needing cover' }).click();
    await expect(approve).toBeDisabled();
    await shifts.nth(1).click();
    await expect(page.getByRole('option', { name: 'Mark as needing cover' })).toHaveCount(0);
    await page.getByRole('option', { name: /Keep marked as leave/ }).click();
  };
  await expect(approve).toBeDisabled();
  await choose(false);
  await approve.press('Enter');
  const conflict = review.getByRole('alert').filter({ hasText: 'Nothing was saved.' });
  await expect(conflict).toBeFocused();
  await expect(approve).toBeDisabled();
  const priorReads = reads.length;
  await conflict.getByRole('button', { name: 'Refresh', exact: true }).press('Enter');
  await expect(review).toHaveCount(0);
  await expect(reviewButton).toBeFocused();
  await expect.poll(() => reads.length).toBe(priorReads + 2);
  expect(decisions).toHaveLength(1);
  await reviewButton.press('Enter');
  await expect(review.getByText('Available: 14 hours', { exact: true })).toBeVisible();
  await expect(approve).toBeDisabled();
  await choose(true);
  await approve.press('Enter');
  await expect(page.getByText('Leave approved. Staffing choices have been recorded.', { exact: true })).toBeVisible();
  expect(decisions).toEqual([
    { decision: 'APPROVED', manager_note: '', staffing_decisions: [
      { assignment_id: 901, start_at: first.start_at, end_at: first.end_at, action: 'NEEDS_COVER' },
      { assignment_id: 902, start_at: second.start_at, end_at: second.end_at, action: 'KEEP' },
    ], balance_token: 'original-demo-token' },
    { decision: 'APPROVED', manager_note: '', staffing_decisions: [
      { assignment_id: 901, start_at: first.start_at, end_at: first.end_at, action: 'NEEDS_COVER' },
      { assignment_id: 902, start_at: latest.start_at, end_at: latest.end_at, action: 'KEEP' },
    ], balance_token: 'fresh-demo-token' },
  ]);
  expect(coverWrites).toEqual([]);
  expect(reads.every(item => item.pharmacy === '101')).toBe(true);

  await page.getByRole('combobox', { name: 'Status', exact: true }).click();
  await page.getByRole('option', { name: 'Approved', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open outside cover', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Open outside cover', exact: true }).press('Enter');
  const cover = page.getByRole('dialog', { name: 'Open outside cover', exact: true });
  await expect(cover.getByRole('link', { name: 'Open roster', exact: true })).toHaveAttribute('href',
    '/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101');
  await cover.getByRole('combobox', { name: /Cover audience/ }).click();
  await page.getByRole('option', { name: 'Public board' }).click();
  await cover.getByRole('spinbutton', { name: /Outside hourly rate/ }).fill('70');
  const submitCover = cover.getByRole('button', { name: 'Open cover', exact: true });
  await submitCover.press('Enter');
  await expect(cover.getByRole('alert', { name: '' }).filter({ hasText: 'The roster shift changed.' })).toBeVisible();
  await expect(submitCover).toBeDisabled();
  await cover.getByRole('button', { name: 'Refresh shift details', exact: true }).press('Enter');
  await expect(cover).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open outside cover', exact: true })).toBeVisible();
  const coverRequest = { assignment_id: 901, expected_start_at: first.start_at, expected_end_at: first.end_at,
    visibility: 'PLATFORM', fixed_rate: '70' };
  expect(coverWrites).toEqual([coverRequest]);

  await page.getByRole('button', { name: 'Open outside cover', exact: true }).press('Enter');
  await cover.getByRole('combobox', { name: /Cover audience/ }).click();
  await page.getByRole('option', { name: 'Public board' }).click();
  await cover.getByRole('spinbutton', { name: /Outside hourly rate/ }).fill('70');
  await submitCover.press('Enter');
  await expect(cover.getByText(/couldn’t tell whether cover opened/)).toBeVisible();
  await expect(submitCover).toBeDisabled();
  const beforeCoverRefresh = reads.length;
  await cover.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  await expect(cover).toHaveCount(0);
  await page.getByRole('button', { name: 'Open outside cover', exact: true }).press('Enter');
  await expect(cover.getByText(/couldn’t tell whether cover opened/)).toBeVisible();
  await expect(submitCover).toBeDisabled();
  expect(coverWrites).toHaveLength(2);
  expect(reads).toHaveLength(beforeCoverRefresh);
  await cover.getByRole('button', { name: 'Refresh shift details', exact: true }).press('Enter');
  await expect(cover).toHaveCount(0);
  await expect(page.getByText('Cover open', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open outside cover', exact: true })).toHaveCount(0);
  expect(coverWrites).toEqual([coverRequest, coverRequest]);
});
