import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('owner refreshes a stale retained-shift cover review without submitting cover again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  const assignment = {
    assignment_id: 77, shift_id: 8, slot_id: 5, worker_id: 17, worker_name: 'Retained roster worker',
    kind: 'INTERNAL_ROSTER', start_at: '2026-12-04T09:00:00+10:00', end_at: '2026-12-04T17:00:00+10:00',
    timezone: 'Australia/Brisbane', role: 'PHARMACIST', can_request_cover: true, needs_unpublish: false,
    cover_audiences: ['FULL_PART_TIME', 'PLATFORM'], cover_vacancy: null,
  };
  const workspaceReads = [], coverCommands = [];
  let published = false;
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (method === 'GET' && path.endsWith('/workforce/roster/workspace/')) {
      workspaceReads.push({ pharmacy: url.searchParams.get('pharmacy_id'), week: url.searchParams.get('week_start') });
      return json(route, {
        period_id: 501, status: published ? 'PUBLISHED' : 'DRAFT', draft_revision: 3, published_revision: published ? 3 : 0,
        validation: { errors: [], warnings: [] }, summary: { coverage_shortfalls: 0 }, coverage_view: [],
        removed_member_work: [{ ...assignment, needs_unpublish: published }],
      });
    }
    if (method === 'POST' && path.endsWith('/attendance/roster/manager/open-cover/')) {
      coverCommands.push(route.request().postDataJSON());
      return json(route, { error: 'The roster assignment changed since review. Refresh before opening cover.' }, 400);
    }
  });
  await page.goto('/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101');
  await expect(page.getByText(/Retained roster worker/)).toBeVisible();
  const review = page.getByRole('button', { name: 'Review open cover' });
  await review.click();
  const dialog = page.getByRole('dialog', { name: 'Open this shift for cover' });
  await dialog.getByRole('combobox', { name: 'Cover audience' }).click();
  await page.getByRole('option', { name: 'Own staff' }).click();
  await dialog.getByRole('button', { name: 'Open cover', exact: true }).click();
  await expect(dialog.getByText(/The roster assignment changed since review/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Open cover', exact: true })).toBeDisabled();
  expect(coverCommands).toEqual([{
    assignment_id: 77, expected_start_at: assignment.start_at, expected_end_at: assignment.end_at, visibility: 'FULL_PART_TIME',
  }]);

  const before = workspaceReads.length;
  published = true;
  await dialog.getByRole('button', { name: 'Refresh assignments' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Unpublish this shift in the roster before opening cover/)).toBeVisible();
  await expect(review).toBeDisabled();
  expect(coverCommands).toHaveLength(1);
  expect(workspaceReads.length).toBeGreaterThan(before);
  expect(workspaceReads.every(row => row.pharmacy === '101' && row.week === '2026-11-30')).toBe(true);
});
