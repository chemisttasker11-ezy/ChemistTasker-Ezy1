import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const post = {
  id: 51, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Sydney' },
  visibility: 'PLATFORM', allowed_escalation_levels: ['PLATFORM'],
  role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  slots: [{ id: 61, date: '2026-12-09', start_time: '22:00:00', end_time: '06:00:00' }],
  slot_assignments: [{ slot_id: 61, user_id: 4 }],
};
const start = '/dashboard/owner/shift-center';
const previewRoute = '/shifts/51/whole-post-cancellation-preview/';
const preview = {
  shift_id: 51,
  worker_previews: [
    { worker_id: 4, shift_id: 51, pharmacy_id: 101, party: 'pharmacy', kind: 'cancel', fee_amount: '24.00',
      occurrences: [{ assignment_id: 81, date: '2026-12-09', start_time: '22:00:00', end_time: '06:00:00',
        end_at: '2026-12-10T06:00:00+11:00', fee_amount: '24.00' }] },
    { worker_id: 6, shift_id: 51, pharmacy_id: 101, party: 'pharmacy', kind: 'cancel', fee_amount: '0.00',
      occurrences: [{ assignment_id: 86, date: '2026-12-10', start_time: '12:00:00', end_time: '14:00:00',
        end_at: '2026-12-10T14:00:00+11:00', fee_amount: '0.00', booking_kind: 'OWN_TEAM_POSTING' }] },
  ],
  unassigned_future_occurrences: [{ slot_id: 61, date: '2026-12-11', start_at: '2026-12-11T00:15:00+11:00' }],
  released_booking_occurrences: [{ assignment_id: 83, slot_id: 62, date: '2026-12-12' }],
  checkout_review_occurrences: [{ slot_id: 63, date: '2026-12-13', start_at: '2026-12-13T09:00:00+11:00' }],
  blocked_assignments: [{ assignment_id: 84, reason: 'existing_case' }],
  completed_assignment_ids: [85], has_offers_awaiting_payment: true,
};

function shiftFixture(path) {
  if (['active', 'confirmed', 'history'].some(section => path.endsWith(`/shifts/${section}/`))) return [post];
  if (path.endsWith('/shifts/51/member_status/')) return [];
}

test.use({ timezoneId: 'America/Los_Angeles' });

test('Active post opens a pharmacy-local preview without any cancellation or payment writes', async ({ page }) => {
  const previewCalls = [], mutations = [];
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && /\/(shifts|billing|booking-cancellations)\//.test(path))
      mutations.push(path);
    if (path.endsWith(previewRoute)) {
      previewCalls.push({ method, body: route.request().postData() });
      return json(route, preview);
    }
    const data = shiftFixture(path);
    if (data) return json(route, data);
  });
  await page.goto(`${start}/active?workspace=internal&pharmacy_id=101`);
  expect(previewCalls).toEqual([]);
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  expect(previewCalls).toEqual([]);
  await page.getByRole('button', { name: 'Preview whole-post cancellation', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Whole-post cancellation preview' });
  await expect(panel.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toBeVisible();
  await expect(panel.getByText('Worker 2 · Estimated cancellation pay: $0.00')).toBeVisible();
  await expect(panel.getByText('9 Dec 2026 · 22:00 to 06:00 on 10 Dec 2026 · $24.00')).toBeVisible();
  await expect(panel.getByText('11 Dec 2026 · 00:15')).toBeVisible();
  for (const heading of ['Open future dates', 'Offers or dates that need payment review',
    'Previously released bookings', 'Bookings that need a separate review', 'Completed bookings']) {
    await expect(panel.getByRole('heading', { name: heading })).toBeVisible();
  }
  await expect(panel.getByText(/platform booking-fee refunds are not checked/)).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Close preview' }).click();
  await expect(panel).toHaveCount(0);
  expect(previewCalls).toEqual([{ method: 'GET', body: null }]);
  // Candidate/member list code can make ordinary unrelated reads. Neither this
  // preview nor the card pathway should write a cancellation or payment.
  expect(mutations.filter(path => /cancell|refund|payment|checkout/.test(path))).toEqual([]);
});

test('Confirmed post is reachable, and a rejected or malformed preview never keeps previous details', async ({ page }) => {
  let tries = 0;
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (path.endsWith(previewRoute)) {
      expect(method).toBe('GET');
      tries += 1;
      if (tries === 2) return json(route, { detail: 'Current access changed' }, 403);
      if (tries === 3) return json(route, { ...preview, shift_id: 99 });
      return json(route, preview);
    }
    const data = shiftFixture(path);
    if (data) return json(route, data);
  });
  await page.goto(`${start}/confirmed?workspace=internal&pharmacy_id=101`);
  await page.getByRole('button', { name: 'View booked dates' }).click();
  const button = page.getByRole('button', { name: 'Preview whole-post cancellation' });
  await button.click();
  await expect(page.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toBeVisible();
  await page.getByRole('button', { name: 'Close preview' }).click();
  await button.click();
  await expect(page.getByText('This post can’t be reviewed here.')).toBeVisible();
  await expect(page.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close preview' }).click();
  await button.click();
  await expect(page.getByText('We couldn’t load this preview.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toBeVisible();
  expect(tries).toBe(4);
});

test('closing a loading preview discards the delayed result and reopening requests a fresh preview', async ({ page }) => {
  let reads = 0, release;
  const wait = new Promise(resolve => { release = resolve; });
  await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith(previewRoute)) {
      const attempt = ++reads;
      if (attempt === 1) await wait;
      return json(route, attempt === 1 ? preview : { ...preview, worker_previews: [] });
    }
    const data = shiftFixture(path);
    if (data) return json(route, data);
  });
  await page.goto(`${start}/active?workspace=internal&pharmacy_id=101`);
  await page.getByRole('button', { name: 'Manage candidates' }).click();
  const button = page.getByRole('button', { name: 'Preview whole-post cancellation' });
  await button.click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading the current post' })).toBeVisible();
  await expect.poll(() => reads).toBe(1);
  await page.getByRole('button', { name: 'Close preview' }).click();
  await button.click();
  await expect(page.getByRole('heading', { name: 'Open future dates' })).toBeVisible();
  release();
  await expect(page.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toHaveCount(0);
  expect(reads).toBe(2);
});

test('manager History does not request a whole-post preview', async ({ page }) => {
  let requests = 0;
  await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith(previewRoute)) { requests += 1; return json(route, preview); }
    const data = shiftFixture(path);
    if (data) return json(route, data);
  });
  await page.goto(`${start}/history?workspace=internal&pharmacy_id=101`);
  await page.getByRole('button', { name: 'View dates', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Preview whole-post cancellation' })).toHaveCount(0);
  expect(requests).toBe(0);
});

const rosterOnly = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(row => ({
  ...row, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'],
})) };
const orgWide = { ...roleUsers.organization, memberships: roleUsers.organization.memberships.map(membership => ({
  ...membership, organization_pharmacies: [{ id: 101, name: 'Smoke Pharmacy' }],
})) };
for (const [persona, user, path] of [
  ['delegated roster admin', rosterOnly, '/dashboard/admin/101/shift-center/active'],
  ['organisation admin', orgWide, '/dashboard/organization/shift-center/active'],
]) {
  test(`${persona} can read a whole-post preview for the current pharmacy`, async ({ page }) => {
    const methods = [];
    await installApiFixture(page, user, async (route, { path: url, method }) => {
      if (url.endsWith('/pharmacies/')) return json(route, [{ id: 101, name: 'Smoke Pharmacy' }]);
      if (url.endsWith(previewRoute)) { methods.push(method); return json(route, preview); }
      const data = shiftFixture(url);
      if (data) return json(route, data);
    });
    await page.goto(`${path}?workspace=internal&pharmacy_id=101`);
    await page.getByRole('button', { name: 'Manage candidates' }).click();
    await page.getByRole('button', { name: 'Preview whole-post cancellation' }).click();
    await expect(page.getByText('Worker 1 · Estimated cancellation pay: $24.00')).toBeVisible();
    expect(methods).toEqual(['GET']);
  });
}
