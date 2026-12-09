import { test, expect } from '@playwright/test';
import { baseCapabilities, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.describe('attendance corrections in pharmacy time (C039-N1)', () => {
  test.use({ timezoneId: 'UTC' });

  for (const [timezone, timestamp, local = '2026-01-12T17:00', edited = '2026-01-12T18:00', expectedEdit] of [
    ['Australia/Brisbane', '2026-01-12T07:00:00.000Z'],
    ['Australia/Sydney', '2026-01-12T06:00:00.000Z'],
    ['Australia/Sydney', '2026-04-04T15:30:12.345Z', '2026-04-05T02:30', '2026-04-05T02:45', '2026-04-04T15:45:00.000Z'],
    ['Australia/Sydney', '2026-04-04T16:30:12.345Z', '2026-04-05T02:30', '2026-04-05T02:45', '2026-04-04T15:45:00.000Z'],
  ]) {
    test(`an owner can save unchanged and edited times for ${timezone} ${timestamp}`, async ({ page }) => {
      // Winter's current offset must not decide which occurrence of an edited rollback time is used.
      await page.clock.setFixedTime(new Date('2026-07-01T00:00:00Z'));
      const corrections = [];
      await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
        if (path.endsWith('/pharmacies/')) return json(route, [{ id: 101, name: 'Smoke Pharmacy', timezone }]);
        if (path.endsWith('/attendance/manager/pending/')) return json(route, [{
          provisional_id: 1, session_id: 2, worker_name: 'Test Worker', worker_email: 'worker@example.test',
          started_at: timestamp, ended_at: timestamp, cover_type: 'UNROSTERED_LOCAL', status: 'PENDING',
        }]);
        if (path.includes('/attendance/manager/timeline/')) return json(route, {
          session_id: 2, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy', pharmacy_timezone: timezone, worker_name: 'Test Worker',
          is_provisional: true, timeline: [{ event_id: 3, event_type: 'CLOCK_OUT', original_timestamp: timestamp,
            effective_timestamp: timestamp, is_corrected: false }],
        });
        if (method === 'POST' && path.includes('/attendance/manager/correct/')) {
          corrections.push(route.request().postDataJSON());
          return json(route, { correction_id: 4 });
        }
      });
      await page.goto('/dashboard/owner/attendance-reviews');
      await page.getByRole('button', { name: 'Clock times' }).click();
      const edit = page.getByRole('button', { name: 'Correct clock out time' });
      await edit.click();
      const input = page.getByLabel('Correct date and time');
      await expect(input).toHaveValue(local);
      await page.getByLabel('Reason').fill('Confirm the recorded time');
      await page.getByRole('button', { name: 'Save correction' }).click();
      await expect.poll(() => corrections.length).toBe(1);
      expect(corrections[0].corrected_timestamp).toBe(timestamp);
      await expect(page.getByRole('button', { name: 'Save correction' })).toBeHidden();

      await edit.click();
      await input.fill(edited);
      await page.getByLabel('Reason').fill('Confirm the corrected time');
      await page.getByRole('button', { name: 'Save correction' }).click();
      await expect.poll(() => corrections.length).toBe(2);
      expect(corrections[1].corrected_timestamp).toBe(expectedEdit ?? new Date(Date.parse(timestamp) + 3600000).toISOString());
    });
  }
});

test('attendance approvals ignore a prior pharmacy response after the picker changes', async ({ page }) => {
  let releaseFirst;
  const firstResponse = new Promise(resolve => { releaseFirst = resolve; });
  const reads = [];
  const pendingPath = '/attendance/manager/pending/';
  const pending = (id, name) => [{
    provisional_id: id, session_id: id, worker_id: id, worker_name: name, worker_email: 'worker@example.test',
    started_at: '2026-12-02T09:00:00+10:00', ended_at: '2026-12-02T12:00:00+10:00',
    cover_type: 'UNROSTERED_LOCAL', status: 'PENDING',
  }];
  await installApiFixture(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [{ id: 101, name: 'First Test Pharmacy' }, { id: 102, name: 'Second Test Pharmacy' }]);
    if (path.endsWith(pendingPath)) {
      const id = new URL(route.request().url()).searchParams.get('pharmacy_id');
      reads.push(id);
      if (id === '101') {
        await firstResponse;
        return json(route, pending(41, 'First Site Worker'));
      }
      if (id === '102') return json(route, pending(42, 'Second Site Worker'));
      return json(route, [], 400);
    }
  });
  await page.goto('/dashboard/owner/attendance-reviews');
  await expect.poll(() => reads).toEqual(['101']);
  const workspace = page.getByRole('button', { name: /^Select pharmacy workspace\./ });
  await workspace.press('Enter');
  const workspaces = page.getByRole('menu', { name: 'Available pharmacy workspaces' });
  await workspaces.getByRole('menuitem', { name: /Second Test Pharmacy/ }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/attendance-reviews'
    && url.searchParams.get('pharmacy_id') === '102');
  await expect(page.getByRole('heading', { name: 'Second Site Worker', exact: true })).toBeVisible();
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(pendingPath)
    && new URL(response.url()).searchParams.get('pharmacy_id') === '101');
  releaseFirst();
  await (await oldResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(workspace).toHaveAccessibleName(/^Select pharmacy workspace\. Second Test Pharmacy\./);
  await expect(page.getByRole('heading', { name: 'First Site Worker', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Approve Second Site Worker');
  expect(reads).toEqual(['101', '102']);
});

async function openAuthenticatedRoute(page, user, path) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  const communityRequests = [];
  await installApiFixture(page, user, async (route, { path: apiPath }) => {
    if (user.role === 'EXPLORER' && apiPath.includes('/community-shifts/')) {
      communityRequests.push(apiPath);
      return json(route, [{ id: 999, description: 'FORBIDDEN_EXPLORER_COMMUNITY_CONTENT' }]);
    }
  });
  await page.goto(path);
  if (path.endsWith('/availability')) {
    // Maps may retry externally. The availability controls can render independently.
    await expect(page.getByRole('heading', { name: 'Set Your Availability' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save Location' })).toBeVisible();
  } else {
    await page.waitForLoadState('networkidle');
  }

  const expectedPath =
    path.split('?')[0].endsWith('/pharmacy-hub')
      ? '/dashboard/pharmacy-hub'
      : /^\/dashboard\/explorer\/shifts\/(community|confirmed|history)\/?$/.test(path.split('?')[0])
        ? '/dashboard/explorer/shifts/public'
        : path.split('?')[0];
  await expect.poll(() => new URL(page.url()).pathname, { message: `canonical route while opening ${path}` }).toBe(expectedPath);
  await expect(page.locator('body')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Page not found');
  await expect(page.locator('body')).not.toContainText('Not Found');
  await expect(page.locator('body')).not.toContainText('Application error');
  if (user.role === 'EXPLORER') {
    // GM-24-Q22: the retired URL must redirect without mounting a Community
    // view or fetching its data. Real API denial is pinned separately by the
    // legacy-membership regression in memberships.test_explorer_upgrade_invites.
    expect(communityRequests, 'Explorer must not request Community shift data').toEqual([]);
    await expect(page.getByRole('heading', { name: 'Community Shifts', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Community Shifts', exact: true })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('FORBIDDEN_EXPLORER_COMMUNITY_CONTENT');
  }
  expect(pageErrors, `page errors while opening ${path}`).toEqual([]);

  const actionableConsoleErrors = consoleErrors.filter(
    (message) =>
      !message.includes('Failed to load resource') &&
      !message.includes('net::ERR') &&
      !message.includes('Warning:') &&
      !message.includes('Google Maps JavaScript API error: ApiProjectMapError') &&
      !message.startsWith('Failed to load Google Maps script, retrying in '),
  );
  expect(actionableConsoleErrors, `console errors while opening ${path}`).toEqual([]);
}

test.describe('authenticated route breadth', () => {
  const cases = [
    ['Owner roster', roleUsers.owner, '/dashboard/owner/manage-pharmacies/roster'],
    ['Owner attendance', roleUsers.owner, '/dashboard/owner/attendance'],
    ['Owner post shift', roleUsers.owner, '/dashboard/owner/post-shift'],
    ['Owner active shift centre', roleUsers.owner, '/dashboard/owner/shift-center/active'],
    ['Owner learning', roleUsers.owner, '/dashboard/owner/learning'],
    ['Owner calendar', roleUsers.owner, '/dashboard/owner/calendar'],
    ['Owner manage pharmacies', roleUsers.owner, '/dashboard/owner/manage-pharmacies'],
    ['Owner invoices', roleUsers.owner, '/dashboard/owner/invoice'],
    ['Owner chat', roleUsers.owner, '/dashboard/owner/chat'],
    ['Owner pharmacy hub', roleUsers.owner, '/dashboard/owner/pharmacy-hub'],

    ['Admin manage pharmacies', roleUsers.admin, '/dashboard/admin/101/manage-pharmacies'],
    ['Admin roster', roleUsers.admin, '/dashboard/admin/101/manage-pharmacies/roster'],
    ['Admin post shift', roleUsers.admin, '/dashboard/admin/101/post-shift'],
    ['Admin active shift centre', roleUsers.admin, '/dashboard/admin/101/shift-center/active'],
    ['Admin calendar', roleUsers.admin, '/dashboard/admin/101/calendar'],
    ['Admin invoices', roleUsers.admin, '/dashboard/admin/101/invoice'],
    ['Admin chat', roleUsers.admin, '/dashboard/admin/101/chat'],

    ['Organisation invite staff', roleUsers.organization, '/dashboard/organization/invite'],
    ['Organisation roster', roleUsers.organization, '/dashboard/organization/manage-pharmacies/roster'],
    ['Organisation post shift', roleUsers.organization, '/dashboard/organization/post-shift'],
    ['Organisation active shift centre', roleUsers.organization, '/dashboard/organization/shift-center/active'],
    ['Organisation learning', roleUsers.organization, '/dashboard/organization/learning'],
    ['Organisation invoices', roleUsers.organization, '/dashboard/organization/invoice'],
    ['Organisation chat', roleUsers.organization, '/dashboard/organization/chat'],
    ['Organisation pharmacy hub', roleUsers.organization, '/dashboard/organization/pharmacy-hub'],

    ['Pharmacist onboarding', roleUsers.pharmacist, '/dashboard/pharmacist/onboarding'],
    ['Pharmacist roster', roleUsers.pharmacist, '/dashboard/pharmacist/shifts/roster'],
    ['Pharmacist attendance', roleUsers.pharmacist, '/dashboard/pharmacist/attendance'],
    ['Pharmacist availability', roleUsers.pharmacist, '/dashboard/pharmacist/availability'],
    ['Pharmacist learning', roleUsers.pharmacist, '/dashboard/pharmacist/learning'],
    ['Pharmacist calendar', roleUsers.pharmacist, '/dashboard/pharmacist/calendar'],
    ['Pharmacist talent', roleUsers.pharmacist, '/dashboard/pharmacist/interests'],
    ['Pharmacist invoices', roleUsers.pharmacist, '/dashboard/pharmacist/invoice'],
    ['Pharmacist chat', roleUsers.pharmacist, '/dashboard/pharmacist/chat'],
    ['Pharmacist pharmacy hub', roleUsers.pharmacist, '/dashboard/pharmacist/pharmacy-hub'],

    ['Other Staff roster', roleUsers.otherstaff, '/dashboard/otherstaff/shifts/roster'],
    ['Other Staff attendance', roleUsers.otherstaff, '/dashboard/otherstaff/attendance'],
    ['Other Staff availability', roleUsers.otherstaff, '/dashboard/otherstaff/availability'],
    ['Other Staff learning', roleUsers.otherstaff, '/dashboard/otherstaff/learning'],
    ['Other Staff talent', roleUsers.otherstaff, '/dashboard/otherstaff/interests'],
    ['Other Staff invoices', roleUsers.otherstaff, '/dashboard/otherstaff/invoice'],
    ['Other Staff chat', roleUsers.otherstaff, '/dashboard/otherstaff/chat'],
    ['Other Staff pharmacy hub', roleUsers.otherstaff, '/dashboard/otherstaff/pharmacy-hub'],

    ['Explorer onboarding', roleUsers.explorer, '/dashboard/explorer/onboarding'],
    ['Explorer public shifts', roleUsers.explorer, '/dashboard/explorer/shifts/public'],
    ['Explorer community shifts', roleUsers.explorer, '/dashboard/explorer/shifts/community'],
    ['Explorer confirmed shifts', roleUsers.explorer, '/dashboard/explorer/shifts/confirmed'],
    ['Explorer history', roleUsers.explorer, '/dashboard/explorer/shifts/history'],
    ['Explorer availability', roleUsers.explorer, '/dashboard/explorer/availability'],
    ['Explorer talent', roleUsers.explorer, '/dashboard/explorer/interests'],
    ['Explorer learning', roleUsers.explorer, '/dashboard/explorer/learning'],
    ['Explorer calendar', roleUsers.explorer, '/dashboard/explorer/calendar'],
    ['Explorer chat', roleUsers.explorer, '/dashboard/explorer/chat'],

    ['Manager leave review', roleUsers.admin, '/dashboard/workforce/leave'],
  ];

  for (const [name, user, path] of cases) {
    test(name, async ({ page }) => {
      await openAuthenticatedRoute(page, user, path);
    });
  }
});

test('manager leave approval requires every staffing choice and confirms the pharmacy-scoped decision once', async ({ page }) => {
  await installApiFixture(page, roleUsers.admin);

  let decided = false;
  let decisionPosts = 0;
  let observedDecision = null;
  let releaseDecision;
  const decisionHeld = new Promise((resolve) => { releaseDecision = resolve; });
  const affectedAssignments = [
    { assignment_id: 901, start_at: '2026-09-28T09:00:00+10:00', end_at: '2026-09-28T13:00:00+10:00', timezone: 'Australia/Brisbane', can_request_cover: true },
    { assignment_id: 902, start_at: '2026-09-28T14:00:00+10:00', end_at: '2026-09-28T17:00:00+10:00', timezone: 'Australia/Brisbane', can_request_cover: false },
  ];

  await page.route('**/api/v1/pharmacies/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path.endsWith('/pharmacies/')) {
      return json(route, [{ id: 101, name: 'Smoke Pharmacy' }]);
    }
    return route.fallback();
  });

  await page.route('**/api/v1/workforce/leave/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname.endsWith('/workforce/leave/')) {
      expect(url.searchParams.get('pharmacy_id')).toBe('101');
      expect(url.searchParams.get('status')).toBe('PENDING');
      return json(route, decided ? [] : [{
        id: 801,
        worker_name: 'Smoke Worker',
        pharmacy_name: 'Smoke Pharmacy',
        leave_type: 'ANNUAL',
        start_at: '2026-09-28T09:00:00+10:00',
        end_at: '2026-09-28T17:00:00+10:00',
        note: 'Smoke leave',
        status: 'PENDING',
        timezone: 'Australia/Brisbane',
        affected_assignments: affectedAssignments,
      }]);
    }

    if (request.method() === 'POST' && url.pathname.endsWith('/workforce/leave/801/decision/')) {
      decisionPosts += 1;
      observedDecision = {
        method: request.method(),
        path: url.pathname,
        body: request.postDataJSON(),
      };
      await decisionHeld;
      decided = true;
      return json(route, { id: 801, status: 'APPROVED' });
    }

    return route.fallback();
  });

  await page.goto('/dashboard/workforce/leave');
  await expect(page.getByText('Smoke Worker')).toBeVisible();

  await page.getByRole('button', { name: 'Review approval' }).click();
  const approval = page.getByRole('dialog', { name: 'Approve leave and review staffing' });
  const confirm = approval.getByRole('button', { name: 'Approve leave', exact: true });
  await expect(confirm).toBeDisabled();
  await approval.getByRole('button', { name: 'Cancel' }).click();
  await expect(approval).toBeHidden();
  expect(decisionPosts).toBe(0);

  await page.getByRole('button', { name: 'Review approval' }).click();
  await expect(confirm).toBeDisabled();
  await approval.getByLabel('Manager note (optional)').fill('Approved in smoke');
  await approval.getByRole('combobox').nth(0).click();
  await page.getByRole('option', { name: 'Mark as needing cover' }).click();
  await expect(confirm).toBeDisabled();
  await approval.getByRole('combobox').nth(1).click();
  await expect(page.getByRole('option', { name: 'Mark as needing cover' })).toHaveCount(0);
  await page.getByRole('option', { name: 'Keep marked as leave — no cover requested' }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(approval.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await expect.poll(() => decisionPosts).toBe(1);
  releaseDecision();

  await expect(page.getByText('No leave requests match the selected filters.')).toBeVisible();
  await expect(page.getByText('Leave approved. Staffing choices have been recorded.')).toBeVisible();
  expect(decisionPosts).toBe(1);
  expect(observedDecision).toEqual({
    method: 'POST',
    path: '/api/v1/workforce/leave/801/decision/',
    body: {
      decision: 'APPROVED',
      manager_note: 'Approved in smoke',
      staffing_decisions: affectedAssignments.map(({ assignment_id, start_at, end_at }, index) => ({
        assignment_id, start_at, end_at, action: index === 0 ? 'NEEDS_COVER' : 'KEEP',
      })),
    },
  });
});

test('worker leave form validates required fields and submits pharmacy-local times once', async ({ page }) => {
  await installApiFixture(page, roleUsers.otherstaff);

  let createPosts = 0;
  let observedCreate = null;

  await page.route('**/api/v1/workforce/leave/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname.endsWith('/workforce/leave/')) {
      return json(route, []);
    }

    if (request.method() === 'POST' && url.pathname.endsWith('/workforce/leave/')) {
      createPosts += 1;
      observedCreate = {
        method: request.method(),
        path: url.pathname,
        body: request.postDataJSON(),
      };
      return json(route, { id: 802, status: 'PENDING' });
    }

    return route.fallback();
  });

  await page.goto('/dashboard/my-leave');
  await page.getByRole('button', { name: 'Request leave' }).click();

  const submit = page.getByRole('button', { name: 'Submit' });
  await expect(submit).toBeDisabled();

  await page.getByLabel('Start').fill('2026-09-28T09:00');
  await page.getByLabel('End').fill('2026-09-28T17:00');
  await page.getByLabel('Note').fill('Smoke leave request');
  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(createPosts).toBe(1);
  expect(observedCreate).not.toBeNull();
  expect(observedCreate.method).toBe('POST');
  expect(observedCreate.path).toBe('/api/v1/workforce/leave/');
  expect(observedCreate.body).toEqual({
    membership_id: 703,
    leave_type: 'ANNUAL',
    note: 'Smoke leave request',
    pharmacy_local_start: '2026-09-28T09:00',
    pharmacy_local_end: '2026-09-28T17:00',
  });
});

test('worker QR clock-in uses the existing attendance contract once and renders success', async ({ page }) => {
  await installApiFixture(page, roleUsers.pharmacist);

  let clockInPosts = 0;
  let observedClockIn = null;

  await page.route('**/api/v1/attendance/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/worker/status/')) {
      return json(route, { has_active_session: false, session_id: null, pharmacy_id: null, pharmacy_name: null });
    }
    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/roster/worker/')) {
      return json(route, { worker_id: roleUsers.pharmacist.id, total_shifts: 0, shifts: [] });
    }
    if (request.method() === 'POST' && url.pathname.endsWith('/attendance/worker/clock-in/')) {
      clockInPosts += 1;
      observedClockIn = {
        method: request.method(),
        path: url.pathname,
        body: request.postDataJSON(),
      };
      return json(route, { is_provisional: false, pharmacy_name: 'Smoke Pharmacy' });
    }

    return route.fallback();
  });

  await page.goto('/dashboard/pharmacist/attendance');
  await expect(page.getByRole('region', { name: 'Published shifts' }).getByRole('heading', { name: 'No published shifts yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Scan pharmacy QR' }).click();
  await page.getByLabel('QR code').fill('smoke-qr-token');
  await page.getByRole('button', { name: 'Clock in', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText('Clocked in successfully at Smoke Pharmacy.');
  expect(clockInPosts).toBe(1);
  expect(observedClockIn).toEqual({
    method: 'POST',
    path: '/api/v1/attendance/worker/clock-in/',
    body: { qr_token: 'smoke-qr-token' },
  });
});

test('worker QR clock-in handles server failure without duplicate submission or dead-end', async ({ page }) => {
  await installApiFixture(page, roleUsers.pharmacist);

  let clockInPosts = 0;

  await page.route('**/api/v1/attendance/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/worker/status/')) {
      return json(route, { has_active_session: false, session_id: null, pharmacy_id: null, pharmacy_name: null });
    }
    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/roster/worker/')) {
      return json(route, { worker_id: roleUsers.pharmacist.id, total_shifts: 0, shifts: [] });
    }
    if (request.method() === 'POST' && url.pathname.endsWith('/attendance/worker/clock-in/')) {
      clockInPosts += 1;
      return json(route, { detail: 'Smoke server failure' }, 500);
    }

    return route.fallback();
  });

  await page.goto('/dashboard/pharmacist/attendance');
  await expect(page.getByRole('region', { name: 'Published shifts' }).getByRole('heading', { name: 'No published shifts yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Scan pharmacy QR' }).click();
  await page.getByLabel('QR code').fill('smoke-failing-token');
  const confirm = page.getByRole('button', { name: 'Clock in', exact: true });
  await confirm.click();

  await expect(page.getByRole('alert')).toContainText('Request failed with status 500');
  await expect(confirm).toBeEnabled();
  expect(clockInPosts).toBe(1);
});

test('worker roster acknowledgement reviews the updated published week before retrying', async ({ page }) => {
  await installApiFixture(page, roleUsers.pharmacist);

  const originalPublication = '2026-09-27T08:00:00.123456+00:00';
  const revisedPublication = '2026-09-27T08:06:00.654321+00:00';
  let publishedAt = originalPublication;
  let acknowledged = false;
  const reads = [];
  const acknowledgePosts = [];

  await page.route('**/api/v1/attendance/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/worker/status/')) {
      return json(route, { has_active_session: false, session_id: null, pharmacy_id: null, pharmacy_name: null });
    }
    if (request.method() === 'GET' && url.pathname.endsWith('/attendance/roster/worker/')) {
      reads.push({ publishedAt, acknowledged });
      return json(route, {
        worker_id: roleUsers.pharmacist.id,
        total_shifts: 1,
        shifts: [{
          assignment_id: 991,
          period_id: 501,
          pharmacy_id: 101,
          pharmacy_name: 'Smoke Pharmacy',
          slot_date: '2026-09-29',
          start_time: publishedAt === originalPublication ? '09:00:00' : '10:00:00',
          end_time: '17:00:00',
          role: 'PHARMACIST',
          can_acknowledge: true,
          published_at: publishedAt,
          is_acknowledged: acknowledged,
        }],
      });
    }
    if (request.method() === 'POST' && url.pathname.endsWith('/attendance/roster/acknowledge/')) {
      const body = request.postDataJSON();
      acknowledgePosts.push({
        path: url.pathname,
        body,
      });
      if (acknowledgePosts.length === 1) publishedAt = revisedPublication;
      if (body.period_id !== 501 || body.published_at !== publishedAt) {
        return json(route, {
          code: 'ROSTER_ACK_PUBLICATION_CHANGED',
          error: 'Review the current published roster before acknowledging it.',
        }, 409);
      }
      acknowledged = true;
      return json(route, {
        status: 'ACKNOWLEDGED',
        period_id: 501,
        acknowledged_at: '2026-09-27T08:10:00.000000+00:00',
        notes: '',
      });
    }

    return route.fallback();
  });

  await page.goto('/dashboard/pharmacist/attendance');
  const published = page.getByRole('region', { name: 'Published shifts' });
  const acknowledge = published.getByRole('button', { name: 'Acknowledge week' });
  await expect(published.getByRole('heading', { name: 'Smoke Pharmacy' })).toBeVisible();
  await expect(published.getByText('09:00 – 17:00', { exact: false })).toBeVisible();
  await acknowledge.click();

  await expect(published.getByRole('alert')).toContainText('Review the updated shifts before acknowledging this week.');
  await expect(published.getByText('10:00 – 17:00', { exact: false })).toBeVisible();
  await expect(published.getByText('Acknowledged', { exact: true })).toHaveCount(0);
  expect(acknowledgePosts).toEqual([{
    path: '/api/v1/attendance/roster/acknowledge/',
    body: { period_id: 501, published_at: originalPublication },
  }]);

  await acknowledge.click();
  await expect(published.getByText('Acknowledged', { exact: true })).toBeVisible();
  await expect(acknowledge).toHaveCount(0);
  expect(acknowledgePosts[1]).toEqual({
    path: '/api/v1/attendance/roster/acknowledge/',
    body: { period_id: 501, published_at: revisedPublication },
  });
  expect(acknowledgePosts).toHaveLength(2);
  expect(reads.at(-1)).toEqual({ publishedAt: revisedPublication, acknowledged: true });
});


test('owner pharmacy selector lists all authorised locations and delegates Admin-only pharmacies', async ({ page }) => {
  const owner = {
    ...roleUsers.owner,
    id: 610,
    memberships: [
      { pharmacy_id: 101, pharmacy_name: 'Alpha Owner Pharmacy', role: 'OWNER', status: 'ACCEPTED', is_active: true },
      { pharmacy_id: 102, pharmacy_name: 'Beta Owner Pharmacy', role: 'OWNER', status: 'ACCEPTED', is_active: true },
    ],
    admin_assignments: [
      { id: 701, pharmacy_id: 101, pharmacy_name: 'Alpha Owner Pharmacy', admin_level: 'OWNER', capabilities: baseCapabilities, is_active: true },
      { id: 702, pharmacy_id: 102, pharmacy_name: 'Beta Owner Pharmacy', admin_level: 'OWNER', capabilities: baseCapabilities, is_active: true },
      { id: 703, pharmacy_id: 103, pharmacy_name: 'Gamma Managed Pharmacy', admin_level: 'FULL_ADMIN', capabilities: baseCapabilities, is_active: true },
      { id: 704, pharmacy_id: 104, pharmacy_name: 'Delta Managed Pharmacy', admin_level: 'FULL_ADMIN', capabilities: baseCapabilities, is_active: true },
    ],
  };
  await installApiFixture(page, owner);
  await page.route('**/api/v1/pharmacies/**', (route) => json(route, [
    { id: 101, name: 'Alpha Owner Pharmacy' },
    { id: 102, name: 'Beta Owner Pharmacy' },
    { id: 103, name: 'Gamma Managed Pharmacy' },
    { id: 104, name: 'Delta Managed Pharmacy' },
  ]));
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101');
  const selector = page.getByRole('button', { name: /Select pharmacy workspace/ });
  await expect(selector).toBeVisible();
  await selector.click();
  const menu = page.getByRole('menu', { name: 'Available pharmacy workspaces' });
  await expect(menu).toContainText('4 pharmacies available');
  for (const name of ['Alpha Owner Pharmacy', 'Beta Owner Pharmacy', 'Gamma Managed Pharmacy', 'Delta Managed Pharmacy']) {
    await expect(menu).toContainText(name);
  }
  await menu.getByRole('menuitem', { name: /Gamma Managed Pharmacy/ }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/dashboard/admin/103/overview');
});


for (const action of ['edit', 'delete']) {
  test(`pharmacy action=${action} link opens only when the API allows editing`, async ({ context }) => {
    const writes = [];
    // Cold load of the shared link in a fresh tab (own sessionStorage), no in-app click-through.
    const openInFreshTab = async (canEdit) => {
      const page = await context.newPage();
      await installApiFixture(page, roleUsers.owner);
      await page.route('**/api/v1/pharmacies/**', (route) => {
        const request = route.request();
        if (request.method() !== 'GET') {
          writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
          return json(route, {});
        }
        return json(route, [{ id: 101, name: 'Linked Pharmacy', can_edit: canEdit }]);
      });
      await page.goto(`/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=${action}`);
      return { page, dialog: page.getByRole('dialog', { name: action === 'edit' ? 'Edit Pharmacy' : 'Delete Pharmacy' }) };
    };

    const allowed = await openInFreshTab(true);
    await expect(allowed.dialog).toBeVisible();
    expect(new URL(allowed.page.url()).searchParams.get('pharmacyId')).toBe('101');

    const denied = await openInFreshTab(false);
    await expect(denied.page.getByText('Linked Pharmacy').first()).toBeVisible();
    await expect.poll(() => new URL(denied.page.url()).searchParams.get('action')).toBeNull();
    expect(new URL(denied.page.url()).searchParams.get('pharmacyId')).toBe('101');
    await expect(denied.dialog).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test(`pharmacy action=${action} does not hydrate revoked legacy pharmacy data`, async ({ page }) => {
    await installApiFixture(page, roleUsers.owner);
    let revoked = false;
    let releaseFresh;
    const heldFresh = new Promise((resolve) => { releaseFresh = resolve; });
    const writes = [];
    await page.route('**/api/v1/pharmacies/**', async (route) => {
      if (route.request().method() !== 'GET') {
        writes.push(route.request().method());
        return json(route, {});
      }
      if (revoked) {
        await heldFresh;
        return json(route, { detail: 'Permission revoked' }, 403);
      }
      return json(route, [{ id: 101, name: 'Linked Pharmacy', can_edit: true }]);
    });
    await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101');
    await expect(page.getByText('Linked Pharmacy').first()).toBeVisible();
    await page.evaluate(() => {
      sessionStorage.setItem('pharmacyPage.cache.v3:legacy', JSON.stringify({
        owner: 'legacy',
        pharmacies: [{ id: 101, name: 'Private Revoked Pharmacy', can_edit: true }],
        memberships: { 101: [{ user_details: { first_name: 'Private Revoked Staff' } }] },
        admin_assignments: { 101: [{ user_details: { first_name: 'Private Revoked Admin' } }] },
      }));
    });
    revoked = true;
    const requested = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/pharmacies/'));
    await page.goto(`/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=${action}`);
    await requested;
    await expect(page.locator('body')).not.toContainText(/Private Revoked (Pharmacy|Staff|Admin)/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('pharmacyPage.cache.')))).toEqual([]);
    releaseFresh();
    await expect(page.getByRole('alert')).toHaveText('This account can’t access these pharmacies. Return to your overview.');
    await expect(page.getByRole('link', { name: 'Back to overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    // GM01-Q15: the refusal offers the shared access-request dialog; opening and cancelling sends nothing.
    const contactPosts = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/users/contact/')) contactPosts.push(request.url());
    });
    await page.getByRole('button', { name: 'Ask for access', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Request access' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(contactPosts).toEqual([]);
    expect(writes).toEqual([]);
  });

  test(`pharmacy action=${action} in-app link waits for a focus refetch that revokes can_edit`, async ({ page }) => {
    const user = { ...roleUsers.owner };
    await installApiFixture(page, user);
    let canEdit = true;
    let releaseRefetch;
    const refetchHeld = new Promise((resolve) => { releaseRefetch = resolve; });
    const writes = [];
    await page.route('**/api/v1/pharmacies/**', async (route) => {
      const request = route.request();
      if (request.method() !== 'GET') {
        writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
        return json(route, {});
      }
      // Keep the replacement request in flight until the link has been followed.
      if (!canEdit) await refetchHeld;
      return json(route, [{ id: 101, name: 'Linked Pharmacy', can_edit: canEdit }]);
    });
    const dialog = page.getByRole('dialog', { name: action === 'edit' ? 'Edit Pharmacy' : 'Delete Pharmacy' });
    await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101');
    await expect(page.getByText('Linked Pharmacy').first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    // A focus re-check returns a changed user, so the page refetches pharmacies; the answer now revokes editing.
    canEdit = false;
    user.first_name = 'Refreshed';
    const refetch = page.waitForRequest((request) => request.method() === 'GET' && request.url().includes('/api/v1/pharmacies/'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await refetch;
    await page.evaluate((url) => {
      window.history.pushState({}, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, `/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=${action}`);

    await expect(dialog).toHaveCount(0);
    releaseRefetch();
    await expect.poll(() => new URL(page.url()).searchParams.get('action')).toBeNull();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}

test('pharmacy edit dialog keeps unsaved typing through a same-user focus refetch', async ({ page }) => {
  const user = { ...roleUsers.owner };
  await installApiFixture(page, user);
  let held = false;
  let releaseRefetch;
  const refetchHeld = new Promise((resolve) => { releaseRefetch = resolve; });
  await page.route('**/api/v1/pharmacies/**', async (route) => {
    if (route.request().method() !== 'GET') return json(route, {});
    if (held) await refetchHeld;
    return json(route, [{ id: 101, name: held ? 'Updated on server' : 'Linked Pharmacy', can_edit: true }]);
  });
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=edit');
  const dialog = page.getByRole('dialog', { name: 'Edit Pharmacy' });
  await expect(dialog).toBeVisible();
  await page.waitForLoadState('networkidle');
  const nameField = dialog.getByLabel('Pharmacy Name');
  await nameField.fill('Unsaved New Name');
  await expect(nameField).toHaveValue('Unsaved New Name');
  await expect.poll(() => new URL(page.url()).searchParams.get('action')).toBeNull();

  held = true;
  user.first_name = 'Refreshed';
  const refetch = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/pharmacies/'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refetch;
  await expect(dialog).toBeVisible();
  await expect(nameField).toHaveValue('Unsaved New Name');
  const refetched = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/pharmacies/'));
  releaseRefetch();
  await refetched;
  await page.waitForLoadState('networkidle');
  await expect(dialog).toBeVisible();
  await expect(nameField).toHaveValue('Unsaved New Name');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.evaluate(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('action', 'edit');
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(dialog).toBeVisible();
  await expect(nameField).toHaveValue('Updated on server');
});

test('pharmacy edit permission revocation closes an unsaved draft while retaining read access', async ({ page }) => {
  const user = { ...roleUsers.owner };
  await installApiFixture(page, user);
  let canEdit = true;
  const writes = [];
  await page.route('**/api/v1/pharmacies/**', (route) => {
    if (route.request().method() !== 'GET') {
      writes.push(route.request().method());
      return json(route, {});
    }
    return json(route, [{ id: 101, name: 'Readable Pharmacy', can_edit: canEdit }]);
  });
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=edit');
  const dialog = page.getByRole('dialog', { name: 'Edit Pharmacy' });
  await expect(dialog).toBeVisible();
  await page.waitForLoadState('networkidle');
  await dialog.getByLabel('Pharmacy Name').fill('Private unsaved draft');
  canEdit = false;
  user.first_name = 'Read only';
  const refetched = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/pharmacies/'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refetched;
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('main')).toContainText('Readable Pharmacy');
  await expect(page.locator('body')).not.toContainText('Private unsaved draft');
  await page.evaluate(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('action', 'edit');
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect.poll(() => new URL(page.url()).searchParams.get('action')).toBeNull();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([]);
});

test('pharmacy edit dialog closes when a same-user focus refetch no longer returns the pharmacy', async ({ page }) => {
  const user = { ...roleUsers.owner };
  await installApiFixture(page, user);
  let revoked = false;
  await page.route('**/api/v1/pharmacies/**', (route) => {
    if (route.request().method() !== 'GET') return json(route, {});
    return json(route, revoked ? [] : [{ id: 101, name: 'Revoked Pharmacy', can_edit: true }]);
  });
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101&action=edit');
  const dialog = page.getByRole('dialog', { name: 'Edit Pharmacy' });
  await expect(dialog).toBeVisible();
  await page.waitForLoadState('networkidle');
  revoked = true;
  user.first_name = 'Revoked';
  const refetched = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/pharmacies/'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refetched;
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('Revoked Pharmacy');
});

test('pharmacy never shows the previous organisation scope after a same-user org scope change', async ({ page }) => {
  const orgMembership = (organization_id, pharmacyId) => ({
    id: 1100 + organization_id, organization_id, role: 'ORG_STAFF', capabilities: baseCapabilities, pharmacies: [{ id: pharmacyId }],
  });
  const user = { ...roleUsers.owner, memberships: [orgMembership(301, 101)] };
  let switched = false;
  let releaseFresh;
  const heldFresh = new Promise((resolve) => { releaseFresh = resolve; });
  await installApiFixture(page, user, async (route, { path, method }) => {
    if (method !== 'GET') return undefined;
    if (path.endsWith('/memberships/')) return json(route, [{
      id: 501, role: 'PHARMACIST', status: 'ACCEPTED', is_active: true,
      user_details: { first_name: switched ? 'Org B Staff' : 'Org A Staff' },
    }]);
    if (path.endsWith('/pharmacies/')) {
      if (switched) await heldFresh;
      return json(route, [{ id: 101, name: 'Org A Pharmacy', can_edit: true }, { id: 102, name: 'Org B Pharmacy', can_edit: true }]);
    }
    return undefined;
  });
  await page.goto('/dashboard/owner/manage-pharmacies?view=detail&pharmacyId=101&pharmacy_id=101');
  await expect(page.getByRole('main').getByText('Org A Pharmacy').first()).toBeVisible();
  await page.getByRole('tab', { name: /^Staff/ }).click();
  await expect(page.getByText('Org A Staff', { exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');

  // Same user, same role; only the organisation scope changes on the focus re-check.
  switched = true;
  user.memberships = [orgMembership(302, 102)];
  const requested = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/pharmacies/'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await requested;
  await expect(page.getByRole('main')).not.toContainText(/Org A (Pharmacy|Staff)/);
  const fresh = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/pharmacies/'));
  releaseFresh();
  await fresh;
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('main')).not.toContainText(/Org A (Pharmacy|Staff)/);
});

for (const outcome of ['failure', 'success']) {
  test(`pharmacy cache isolates same-tab logout and login while the next user's request is delayed (${outcome})`, async ({ page }) => {
    const ownerA = { ...roleUsers.owner, first_name: 'Account A' };
    const ownerB = {
      ...roleUsers.owner, id: 12, username: 'owner-b', email: 'owner-b@example.test',
      memberships: [{ pharmacy_id: 102, pharmacy_name: 'Account B Pharmacy', role: 'OWNER' }],
      pharmacies: [{ id: 102, name: 'Account B Pharmacy' }],
    };
    let currentUser = ownerA;
    let logoutRequests = 0;
    let releaseB;
    const heldB = new Promise((resolve) => { releaseB = resolve; });
    await installApiFixture(page, ownerA, async (route, { path }) => {
      if (path.endsWith('/users/me/')) return json(route, currentUser ?? {}, currentUser ? 200 : 401);
      if (path.endsWith('/users/logout/')) {
        logoutRequests += 1;
        currentUser = null;
        return json(route, {});
      }
      if (path.endsWith('/users/login/')) {
        currentUser = ownerB;
        return json(route, { access: 'owner-b-access', user: ownerB });
      }
      if (path.endsWith('/pharmacies/')) {
        if (currentUser?.id === ownerB.id) {
          await heldB;
          return outcome === 'failure'
            ? json(route, { detail: 'Unavailable' }, 503)
            : json(route, [{ id: 102, name: 'Account B Pharmacy', can_edit: true }]);
        }
        return json(route, [{ id: 101, name: 'Private A Pharmacy', can_edit: true }]);
      }
      if (path.endsWith('/memberships/')) return json(route, currentUser?.id === ownerA.id ? [{
        id: 901, role: 'PHARMACIST', employment_type: 'FULL_TIME', status: 'ACCEPTED', is_active: true,
        user_details: { first_name: 'Private A Staff', email: 'staff-a@example.test' },
      }] : []);
      if (path.endsWith('/pharmacy-admins/')) return json(route, currentUser?.id === ownerA.id ? [{
        id: 902, pharmacy: 101, admin_level: 'FULL_ADMIN', is_active: true,
        user_details: { first_name: 'Private A Admin', email: 'admin-a@example.test' },
      }] : []);
    });
    await page.goto('/dashboard/owner/manage-pharmacies?view=detail&pharmacyId=101&pharmacy_id=101');
    await expect(page.getByText('Private A Pharmacy').first()).toBeVisible();
    await page.getByRole('tab', { name: /^Staff/ }).click();
    await expect(page.getByText('Private A Staff', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /^Admins/ }).click();
    await expect(page.getByText('Private A Admin', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('pharmacyPage.cache.')))).toEqual([]);
    await page.evaluate(() => {
      for (const key of ['saved_shift_ids', 'applied_shift_ids', 'applied_slot_ids', 'rejected_shift_ids', 'rejected_slot_ids', 'counter_offer_map']) localStorage.setItem(key, '[101]');
      for (const key of ['owner-pharmacy-setup-skipped', 'ct:hub-draft:community', 'ct:comment-draft:7', 'ct:route:/shifts']) sessionStorage.setItem(key, 'Private A draft');
      localStorage.setItem('ct-theme-mode', 'dark');
    });

    // Use the real logout flow and login form in this tab; sessionStorage survives navigation.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/dashboard/owner/logout');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('pharmacyPage.cache.')))).toEqual([]);
    expect(await page.evaluate(() => [
      ...Object.values(localStorage).filter((value) => value === '[101]'),
      ...Object.values(sessionStorage).filter((value) => value === 'Private A draft'),
    ])).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('ct-theme-mode'))).toBe('dark');
    const trackLeaks = () => {
      window.pharmacyLeaks = [];
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of [record.target, ...record.addedNodes]) {
            if (/Private A (Pharmacy|Staff|Admin)|staff-a@example.test|admin-a@example.test/.test(node.textContent || '')) {
              window.pharmacyLeaks.push(node.textContent);
            }
          }
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    };
    await page.addInitScript(trackLeaks);
    await page.evaluate(trackLeaks);
    await page.getByLabel('Email', { exact: true }).fill(ownerB.email);
    await page.getByLabel('Password', { exact: true }).fill('test-password');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname, { message: 'Account B must land on the owner overview after signing in' }).toBe('/dashboard/owner/overview');
    expect(logoutRequests, 'A single logout must not race the next account login').toBe(1);
    const requestB = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith('/pharmacies/'));
    await page.goto('/dashboard/owner/manage-pharmacies');
    await requestB;
    await expect(page.getByRole('main')).not.toContainText('Account B Pharmacy');
    await expect(page.locator('body')).not.toContainText(/Private A (Pharmacy|Staff|Admin)/);
    expect(await page.evaluate(() => window.pharmacyLeaks)).toEqual([]);
    const responseB = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/pharmacies/'));
    releaseB();
    await responseB;
    await page.waitForLoadState('networkidle');
    await expect(page.locator('body')).not.toContainText(/Private A (Pharmacy|Staff|Admin)/);
    expect(await page.evaluate(() => window.pharmacyLeaks)).toEqual([]);
    if (outcome === 'success') await expect(page.getByRole('main').getByText('Account B Pharmacy', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('pharmacyPage.cache.')).some(
      ([, value]) => /Private A (Pharmacy|Staff|Admin)/.test(value),
    ))).toBe(false);
  });
}

for (const outcome of ['forbidden', 'unavailable']) {
  test(`pharmacy hides prior team data after a failed access re-check (${outcome})`, async ({ page }) => {
    const user = { ...roleUsers.owner };
    let revoked = false;
    let releaseFresh;
    const heldFresh = new Promise((resolve) => { releaseFresh = resolve; });
    await installApiFixture(page, user, (route, { path }) => {
      if (path.endsWith('/memberships/')) return json(route, [{
        id: 301, role: 'PHARMACIST', status: 'ACCEPTED', is_active: true,
        user_details: { first_name: 'Sensitive Former Staff' },
      }]);
      if (path.endsWith('/pharmacy-admins/')) return json(route, [{
        id: 401, pharmacy: 101, admin_level: 'FULL_ADMIN', is_active: true,
        user_details: { first_name: 'Sensitive Former Admin' },
      }]);
    });
    await page.route('**/api/v1/pharmacies/**', async (route) => {
      if (route.request().method() !== 'GET') return json(route, {});
      if (!revoked) return json(route, [{ id: 101, name: 'Sensitive Former Pharmacy', can_edit: true }]);
      await heldFresh;
      return json(route, { detail: 'Access unavailable' }, outcome === 'forbidden' ? 403 : 503);
    });
    await page.goto('/dashboard/owner/manage-pharmacies?view=detail&pharmacyId=101&pharmacy_id=101');
    await expect(page.getByText('Sensitive Former Pharmacy').first()).toBeVisible();
    await page.getByRole('tab', { name: /^Staff/ }).click();
    await expect(page.getByText('Sensitive Former Staff', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /^Admins/ }).click();
    await expect(page.getByText('Sensitive Former Admin', { exact: true })).toBeVisible();
    revoked = true;
    user.first_name = 'Permissions Changed';
    const requested = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/pharmacies/'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await requested;
    releaseFresh();
    if (outcome === 'forbidden') {
      await expect(page.getByRole('alert')).toHaveText('This account can’t access these pharmacies. Return to your overview.');
      await expect(page.getByRole('link', { name: 'Back to overview' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ask for access', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    } else {
      await expect(page.getByRole('button', { name: 'Ask for access', exact: true })).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveText('We couldn’t check your pharmacy access. Try again to continue.');
      await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    }
    // The page, not the shell's workspace selector (its own pharmacy list), owns the team data under test.
    await expect(page.getByRole('main')).not.toContainText(/Sensitive Former (Pharmacy|Staff|Admin)/);
  });
}

test('pharmacy detail shell selection keeps both scope params on the selected pharmacy without a loop', async ({ page }) => {
  await installApiFixture(page, {
    ...roleUsers.owner,
    memberships: [101, 102].map((pharmacy_id) => ({ pharmacy_id, role: 'OWNER' })),
  });
  await page.route('**/api/v1/pharmacies/**', (route) => json(route, [
    { id: 101, name: 'First Pharmacy', can_edit: true },
    { id: 102, name: 'Second Pharmacy', can_edit: true },
  ]));
  await page.goto('/dashboard/owner/manage-pharmacies?view=detail&pharmacyId=101&pharmacy_id=101');
  await expect(page.getByRole('heading', { name: 'First Pharmacy', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const navigations = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
  await page.getByRole('button', { name: /Select pharmacy workspace/ }).click();
  await page.getByRole('menu', { name: 'Available pharmacy workspaces' }).getByRole('menuitem', { name: /Second Pharmacy/ }).click();
  await expect(page.getByRole('heading', { name: 'Second Pharmacy', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const params = new URL(page.url()).searchParams;
  expect(params.get('pharmacyId')).toBe('102');
  expect(params.get('pharmacy_id')).toBe('102');
  expect(params.get('view')).toBe('detail');
  expect(navigations.length).toBeGreaterThan(0);
  expect(navigations.length).toBeLessThanOrEqual(3);
  expect(navigations.every((url) => new URL(url).searchParams.get('pharmacyId') === '102')).toBe(true);
});

test('pharmacy view=detail link survives a cold load', async ({ page }) => {
  await installApiFixture(page, roleUsers.owner);
  await page.route('**/api/v1/pharmacies/**', (route) => json(route, [{ id: 101, name: 'Linked Pharmacy', can_edit: true }]));
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101');
  await expect(page.getByText('Linked Pharmacy').first()).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('pharmacyId')).toBe('101');
  expect(new URL(page.url()).searchParams.get('view')).toBe('detail');
});

test('pharmacy create asks for a retry after a lost response and shows one already-saved notice on 409', async ({ page }) => {
  await installApiFixture(page, roleUsers.owner);
  const createKeys = [];
  await page.route('**/api/v1/pharmacies/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path.endsWith('/pharmacies/')) {
      createKeys.push(request.headers()['idempotency-key']);
      // First submit: the response never arrives. Second: the key was already used with other details.
      if (createKeys.length === 1) return route.abort('failed');
      return json(route, { detail: 'Idempotency-Key was already used with different details.', pharmacy_id: 101 }, 409);
    }
    if (path.endsWith('/pharmacies/101/')) return json(route, { id: 101, name: 'Saved Pharmacy', can_edit: true });
    return json(route, [{ id: 101, name: 'Saved Pharmacy', can_edit: true }]);
  });
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101');
  await page.getByRole('button', { name: 'Add Pharmacy' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Pharmacy Name').fill('New Pharmacy');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('ABN').first().fill('51824753556');
  for (let tab = 1; tab < 5; tab += 1) await dialog.getByRole('button', { name: 'Next' }).click();
  for (const label of ['Weekday Rate', 'Saturday Rate', 'Sunday Rate', 'Public Holiday Rate']) {
    await dialog.getByLabel(label).fill('50');
  }
  await dialog.getByRole('button', { name: 'Next' }).click();
  const create = dialog.getByRole('button', { name: 'Create Pharmacy' });

  await create.click();
  await expect(page.getByText("We couldn't confirm the pharmacy was saved. Press Save again — it won't create a duplicate.")).toBeVisible();
  await expect(page.getByText('An unexpected error occurred.')).toHaveCount(0);

  await create.click();
  const alreadySaved = page.getByText('This pharmacy was already saved earlier with different details.', { exact: false });
  await expect(alreadySaved).toBeVisible();
  await expect(alreadySaved).toHaveCount(1);
  expect(createKeys).toHaveLength(2);
  expect(createKeys[1]).toBe(createKeys[0]);
});

test('pharmacy create keeps its key when the 409 recovery read fails', async ({ page }) => {
  await installApiFixture(page, roleUsers.owner);
  const createKeys = [];
  await page.route('**/api/v1/pharmacies/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path.endsWith('/pharmacies/')) {
      createKeys.push(request.headers()['idempotency-key']);
      return json(route, { detail: 'Idempotency-Key was already used with different details.', pharmacy_id: 202 }, 409);
    }
    if (path.endsWith('/pharmacies/202/')) return route.abort('failed');
    if (path.endsWith('/pharmacies/101/')) return json(route, { id: 101, name: 'Saved Pharmacy', can_edit: true });
    return json(route, [{ id: 101, name: 'Saved Pharmacy', can_edit: true }]);
  });
  await page.goto('/dashboard/owner/manage-pharmacies?workspace=internal&pharmacy_id=101');
  await page.getByRole('button', { name: 'Add Pharmacy' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Pharmacy Name').fill('New Pharmacy');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('ABN').first().fill('51824753556');
  for (let tab = 1; tab < 5; tab += 1) await dialog.getByRole('button', { name: 'Next' }).click();
  for (const label of ['Weekday Rate', 'Saturday Rate', 'Sunday Rate', 'Public Holiday Rate']) {
    await dialog.getByLabel(label).fill('50');
  }
  await dialog.getByRole('button', { name: 'Next' }).click();
  const create = dialog.getByRole('button', { name: 'Create Pharmacy' });
  const notOpened = page.getByText('The saved pharmacy could not be opened.', { exact: false });

  await create.click();
  await expect(notOpened).toBeVisible();
  await create.click();
  await expect.poll(() => createKeys.length).toBe(2);
  await expect(notOpened).toBeVisible();
  expect(createKeys[1]).toBe(createKeys[0]);
});

// Calendar, post-shift and roster links carry their own `pharmacy` param (dashboardRouteScope, roster emails).
for (const [name, path] of [
  ['roster email', '/dashboard/owner/manage-pharmacies/roster?pharmacy=102'],
  ['roster', '/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy_id=102&pharmacy=102'],
  ['calendar', '/dashboard/owner/calendar?workspace=internal&pharmacy_id=102&pharmacy=102'],
  ['post-shift', '/dashboard/owner/post-shift?workspace=internal&pharmacy_id=102&pharmacy=102'],
]) {
  test(`${name} pharmacy link survives a cold load in a fresh tab`, async ({ context }) => {
    const page = await context.newPage();
    await installApiFixture(page, roleUsers.owner);
    const rosterQueries = [];
    await page.route('**/api/v1/pharmacies/**', (route) => json(route, [
      { id: 101, name: 'Smoke Pharmacy', can_edit: true },
      { id: 102, name: 'Linked Pharmacy', can_edit: true },
    ]));
    page.on('request', (request) => {
      if (request.url().includes('/roster-owner/')) rosterQueries.push(new URL(request.url()).searchParams.toString());
    });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).searchParams.get('pharmacy')).toBe('102');
    // The calendar page re-syncs pharmacy_id from its own memberships list, which the fixture keeps at 101.
    if (name !== 'calendar') expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('102');
    if (name.startsWith('roster')) {
      // The roster reads `pharmacy` once on mount, so the normalised URL must still pick 102 on reload.
      rosterQueries.length = 0;
      await page.reload();
      await expect.poll(() => rosterQueries.some((query) => /(^|&)pharmacy(_id)?=102(&|$)/.test(query))).toBe(true);
      expect(rosterQueries.some((query) => /(^|&)pharmacy(_id)?=101(&|$)/.test(query))).toBe(false);
    }
  });
}

test('owner sidebar collapses without losing access to navigation or widening the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await installApiFixture(page, roleUsers.owner);
  await page.goto('/dashboard/owner/overview');
  const sidebar = page.locator('aside[aria-label="Dashboard navigation"]');
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Overview' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1281);
  await sidebar.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(sidebar.getByRole('button', { name: 'Manage Pharmacies', exact: true })).toBeVisible();
});


test('owner navigation presents nested pharmacy tools on demand without losing the active page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await installApiFixture(page, roleUsers.owner);
  await page.goto('/dashboard/owner/overview?workspace=internal&pharmacy_id=101');

  const sidebar = page.locator('aside[aria-label="Dashboard navigation"]');
  await expect(sidebar.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByRole('button', { name: 'Internal Roster' })).toHaveCount(0);

  await sidebar.getByRole('button', { name: 'Expand Manage Pharmacies subpages' }).click();
  await expect(sidebar.getByRole('button', { name: 'Internal Roster' })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Internal Roster' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/dashboard/owner/manage-pharmacies/roster');
  await expect(sidebar.getByRole('button', { name: 'Internal Roster' })).toHaveAttribute('aria-current', 'page');

  await sidebar.getByRole('button', { name: 'Collapse Manage Pharmacies subpages' }).click();
  await expect(sidebar.getByRole('button', { name: 'Internal Roster' })).toHaveCount(0);
});

test('collapsed owner icon rail keeps all nested routes available through an accessible submenu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await installApiFixture(page, roleUsers.owner);
  await page.goto('/dashboard/owner/overview?workspace=internal&pharmacy_id=101');

  const sidebar = page.locator('aside[aria-label="Dashboard navigation"]');
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await sidebar.getByRole('button', { name: 'Manage Pharmacies menu' }).click();
  const flyout = page.getByRole('menu', { name: 'Manage Pharmacies pages' });
  await expect(flyout.getByRole('menuitem', { name: 'My Pharmacies' })).toBeVisible();
  await expect(flyout.getByRole('menuitem', { name: 'Internal Roster' })).toBeVisible();
  await flyout.getByRole('menuitem', { name: 'Internal Roster' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/dashboard/owner/manage-pharmacies/roster');
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1281);
});


test('authenticated Owner pages render the public type families rather than system fallbacks', async ({ page }) => {
  await installApiFixture(page, roleUsers.owner);
  await page.goto('/dashboard/owner/overview?workspace=internal&pharmacy_id=101');

  const heading = page.getByRole('heading', { level: 1, name: 'Pharmacy operations', exact: true });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS('font-family', /Outfit/);
  await expect(page.locator('body')).toHaveCSS('font-family', /Inter/);

  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = Array.from(document.fonts).filter((face) => face.status === 'loaded');
    return {
      inter: loaded.some((face) => face.family.replaceAll('"', '') === 'Inter'),
      outfit: loaded.some((face) => face.family.replaceAll('"', '') === 'Outfit'),
    };
  });
  expect(fonts).toEqual({ inter: true, outfit: true });
});
