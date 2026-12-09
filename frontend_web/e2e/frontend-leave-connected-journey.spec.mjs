import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const requestsPath = '/api/v1/workforce/leave/';
const balancesPath = '/api/v1/workforce/leave-balances/';
const openCoverPath = '/api/v1/attendance/roster/manager/open-cover/';
const rosterPath = '/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101';
const workerPath = '/dashboard/my-leave';
const managerPath = '/dashboard/workforce/leave?pharmacy_id=101';
const start = '2030-01-07T01:00:00.000Z';
const end = '2030-01-07T03:00:00.000Z';
const leaveId = 31;
const note = 'Fixture: appointment';
const managerNote = 'Fixture: confirmed';
const estimateToken = 'synthetic-connected-estimate';

test.describe.configure({ retries: 0 });
for (const action of ['KEEP', 'NEEDS_COVER']) {
  test(`the same leave request moves from worker to manager and back: ${action}`, async ({ browser, baseURL }, info) => {
    test.setTimeout(60_000);
    await verifyConnectedLeave({ browser, baseURL }, info, action);
  });
}

async function verifyConnectedLeave({ browser, baseURL }, info, action) {
  const needsCover = action === 'NEEDS_COVER';
  expect(new URL(baseURL).hostname).toBe('127.0.0.1');
  const workerContext = await browser.newContext({
    baseURL, viewport: { width: 390, height: 920 }, locale: 'en-AU',
    timezoneId: 'Australia/Brisbane', reducedMotion: 'reduce',
  });
  const managerContext = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 920 }, locale: 'en-AU',
    timezoneId: 'Australia/Perth', reducedMotion: 'reduce',
  });
  try {
    const [worker, manager] = await Promise.all([workerContext.newPage(), managerContext.newPage()]);
    const origin = new URL(baseURL).origin;
    await Promise.all([worker, manager].map(page => page.clock.setFixedTime(new Date('2030-01-07T00:00:00Z'))));
    const pharmacy = { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane', payroll_enabled: false };
    const otherPharmacy = { id: 102, name: 'Other fixture pharmacy', timezone: 'Australia/Perth', payroll_enabled: false };
    const owner = { ...roleUsers.owner, pharmacies: [otherPharmacy, pharmacy] };
    const account = {
      account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy',
      worker_id: 4, worker_name: 'Connected fixture worker', account_code: 'ANNUAL', unit: 'hours',
      revision: 1, status: 'READY', as_of: start, opening_as_of: start, posted: '8',
      approved_commitments: '0', available: '8', history: [],
    };
    const committedAccount = { ...account, revision: 2, approved_commitments: '2', available: '6' };
    const assignment = {
      assignment_id: 901, start_at: start, end_at: end, timezone: 'Australia/Brisbane',
      can_request_cover: needsCover, role: 'PHARMACIST',
      ...(needsCover ? { cover_audiences: ['LOCUM_CASUAL'] } : {}),
    };
    const coverCommand = { assignment_id: 901, expected_start_at: start, expected_end_at: end,
      visibility: 'LOCUM_CASUAL', fixed_rate: '75.00' };
    let leave, vacancy;
    const rosterReads = [];
    const allowedWrites = [];
    const unexpected = [];
    const install = async (page, role) => {
      await page.route('**/*', route => {
        const actual = new URL(route.request().url());
        return actual.origin === origin ? route.continue() : route.abort();
      });
      await page.routeWebSocket('**/*', ws => ws.close());
      await installApiFixture(page, role === 'owner' ? owner : roleUsers[role], async (route, { method, path, url }) => {
        if (url.origin !== origin) return route.abort();
        if (path.endsWith('/pharmacies/') && method === 'GET') {
          return json(route, role === 'owner' ? [otherPharmacy, pharmacy] : [pharmacy]);
        }
        if (method === 'GET' && [requestsPath, balancesPath].includes(path)) {
          const scope = url.searchParams.getAll('pharmacy_id');
          if (JSON.stringify(scope) !== JSON.stringify(role === 'owner' ? ['101'] : [])) {
            unexpected.push([role, method, path, url.search]);
            return json(route, {}, 418);
          }
          if (path === balancesPath) {
            return json(route, [leave?.status === 'APPROVED' ? committedAccount : account]);
          }
          const status = url.searchParams.get('status');
          return json(route, leave && (!status || leave.status === status) ? [leave] : []);
        }
        if (role === 'pharmacist' && method === 'POST' && path === requestsPath && !leave) {
          const body = route.request().postDataJSON();
          allowedWrites.push([role, path, body]);
          leave = {
            id: leaveId, pharmacy_id: 101, user_id: 4, pharmacy_name: 'Smoke Pharmacy', worker_name: 'Connected fixture worker',
            ...body, timezone: 'Australia/Brisbane', status: 'PENDING', affected_assignments: [assignment],
            leave_balance: { status: 'READY', account, requested_quantity: '2', unit: 'hours', approval_token: estimateToken },
          };
          return json(route, leave, 201);
        }
        if (role === 'owner' && method === 'POST' && path === `${requestsPath}${leaveId}/decision/` && leave?.status === 'PENDING') {
          const body = route.request().postDataJSON();
          allowedWrites.push([role, path, body]);
          leave = {
            ...leave, status: body.decision, manager_note: body.manager_note, staffing_decisions: body.staffing_decisions,
            leave_balance: { status: 'COMMITTED', account: committedAccount, unit: 'hours', requested_quantity: '2',
              policy_version: 1, commitment_id: 81, reversed: false, approval_token: null },
            pay_treatment: { version: 1, policy: 'EMPLOYMENT_LEAVE_CLASSIFICATION_V1', classification: 'PAID',
              timezone: 'Australia/Brisbane', start_at: start, end_at: end },
          };
          return json(route, { id: leaveId, status: leave.status });
        }
        if (role === 'owner' && method === 'POST' && path === openCoverPath
          && leave?.status === 'APPROVED' && !vacancy
          && leave.staffing_decisions.some(choice => choice.assignment_id === assignment.assignment_id && choice.action === 'NEEDS_COVER')) {
          const body = route.request().postDataJSON();
          allowedWrites.push([role, path, body]);
          if (Object.keys(coverCommand).length !== Object.keys(body ?? {}).length
            || Object.entries(coverCommand).some(([key, value]) => body[key] !== value)) {
            return json(route, { detail: 'The fixture requires the exact reviewed assignment, window, audience and rate.' }, 400);
          }
          vacancy = { id: 501, shift_id: 926, slot_id: 77, assignment_id: 901, work_date: '2030-01-07',
            status: 'OPEN', audience: 'LOCUM_CASUAL', filled_assignment_id: null, requires_republish: true };
          leave = { ...leave, affected_assignments: [{ ...assignment, can_request_cover: false, cover_vacancy: vacancy }] };
          return json(route, vacancy);
        }
        if (role === 'owner' && method === 'GET' && path === '/api/v1/roster-owner/') {
          const query = Object.fromEntries(url.searchParams);
          rosterReads.push(query);
          const results = query.pharmacy === '101' && vacancy
            && query.start_date <= vacancy.work_date && query.end_date >= vacancy.work_date ? [{
            id: assignment.assignment_id, shift: vacancy.shift_id, slot: vacancy.slot_id, slot_date: vacancy.work_date, user: 4,
            slot_start_time: '11:00:00', slot_end_time: '13:00:00', is_rostered: true,
            is_published_roster: true, is_unpublished: true,
            slot_detail: { id: vacancy.slot_id, date: vacancy.work_date, start_time: '11:00:00', end_time: '13:00:00',
              is_published_roster: true, is_unpublished: true },
            shift_detail: { id: vacancy.shift_id, pharmacy_name: pharmacy.name, role_needed: 'PHARMACIST', visibility: vacancy.audience },
            user_detail: { id: 4, first_name: 'Connected fixture', last_name: 'worker' },
            leave_request: { id: leaveId, status: 'APPROVED', leave_type: 'ANNUAL', requester_name: 'Connected fixture worker' },
          }] : [];
          return json(route, { results, count: results.length, next: null, previous: null });
        }
        if (role === 'owner' && method === 'GET' && path === '/api/v1/attendance/roster/period/') {
          return json(route, { period_id: 501, draft_revision: 2, published_revision: 1, status: 'PUBLISHED',
            staff_view: [], stacked_view: [], vacant_slots: [] });
        }
        if (method !== 'GET' && path.startsWith('/api/v1/')
          && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
          unexpected.push([role, method, path, url.search]);
          return json(route, {}, 418);
        }
      });
    };
    await Promise.all([install(worker, 'pharmacist'), install(manager, 'owner')]);

    await worker.goto(workerPath);
    await expect(worker.getByText('No leave requests yet.', { exact: true })).toBeVisible();
    await expect(worker.getByText('Available: 8 hours', { exact: true })).toBeVisible();
    await worker.getByRole('button', { name: 'Request leave', exact: true }).press('Enter');
    const request = worker.getByRole('dialog').filter({ has: worker.getByRole('heading', { name: 'Request leave' }) });
    await expect(request.getByText('Smoke Pharmacy', { exact: true })).toBeVisible();
    await request.getByLabel('Start', { exact: true }).fill('2030-01-07T11:00');
    await request.getByLabel('End', { exact: true }).fill('2030-01-07T13:00');
    await request.getByRole('textbox', { name: 'Note', exact: true }).fill(note);
    await request.getByRole('button', { name: 'Submit', exact: true }).press('Enter');
    await expect(request).toHaveCount(0);
    await expect(worker.getByText('PENDING', { exact: true })).toBeVisible();
    await expect(worker.getByRole('button', { name: 'Cancel request', exact: true })).toBeVisible();

    await manager.goto(managerPath);
    await expect(manager.getByRole('heading', { name: 'Leave requests', level: 1 })).toBeVisible();
    await expect(manager.getByText('Connected fixture worker', { exact: true }).first()).toBeVisible();
    await manager.getByRole('button', { name: 'Review approval', exact: true }).press('Enter');
    const review = manager.getByRole('dialog', { name: 'Approve leave and review staffing', exact: true });
    await expect(review.getByText('Requested amount: 2 hours', { exact: true })).toBeVisible();
    const approve = review.getByRole('button', { name: 'Approve leave', exact: true });
    await expect(approve).toBeDisabled();
    await review.getByRole('combobox').click();
    await manager.getByRole('option', { name: needsCover ? 'Mark as needing cover' : /Keep marked as leave/ }).click();
    await review.getByRole('textbox', { name: /manager note/i }).fill(managerNote);
    await approve.press('Enter');
    await expect(manager.getByText('Leave approved. Staffing choices have been recorded.', { exact: true })).toBeVisible();
    await expect(manager.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);
    expect(allowedWrites.map(([, path]) => path)).toEqual([requestsPath, `${requestsPath}${leaveId}/decision/`]);
    expect(vacancy).toBeUndefined();
    await manager.getByRole('combobox', { name: 'Status', exact: true }).click();
    await manager.getByRole('option', { name: 'Approved', exact: true }).click();
    const approvedRow = manager.getByRole('article').filter({ has: manager.getByRole('heading', { name: 'Connected fixture worker', exact: true }) });
    await expect(approvedRow.getByText('Approved', { exact: true })).toBeVisible();
    const openOutside = approvedRow.getByRole('button', { name: 'Open outside cover', exact: true });
    if (needsCover) {
      await expect(approvedRow.getByText('Needs cover', { exact: true })).toBeVisible();
      await expect(approvedRow.getByText('Cover open', { exact: true })).toHaveCount(0);
      await openOutside.press('Enter');
      const cover = manager.getByRole('dialog', { name: 'Open outside cover', exact: true });
      await expect(cover.getByRole('heading', { level: 3 })).toHaveText(/11:00 am to 1:00 pm AEST/i);
      const open = cover.getByRole('button', { name: 'Open cover', exact: true });
      await expect(open).toBeDisabled();
      await cover.getByRole('combobox', { name: /Cover audience/ }).click();
      await manager.getByRole('option', { name: 'Favourite locums and casuals', exact: true }).click();
      await expect(open).toBeDisabled();
      await cover.getByRole('spinbutton', { name: /Outside hourly rate/ }).fill('75.00');
      await open.press('Enter');
      await expect(cover).toHaveCount(0);
      await expect(manager.getByText('Cover is prepared, but not shared yet. Publish the roster change to share it.', { exact: true })).toBeVisible();
      await expect(approvedRow.getByText('Cover open', { exact: true })).toBeVisible();
      await expect(openOutside).toHaveCount(0);
      const roster = approvedRow.getByRole('link', { name: 'Review in roster', exact: true });
      await expect(roster).toHaveAttribute('href', rosterPath);
      if (process.env.CT_LEAVE_JOURNEY_CAPTURE === '1') {
        await manager.screenshot({ path: info.outputPath('manager-prepared.png'), animations: 'disabled' });
      }
      await roster.press('Enter');
      await expect(manager.getByRole('heading', { name: 'Workforce roster', level: 1 })).toBeVisible();
      await expect(manager.getByRole('tab', { name: pharmacy.name, exact: true })).toHaveAttribute('aria-selected', 'true');
      await manager.getByRole('group', { name: 'Roster view', exact: true }).getByRole('button', { name: 'Calendar', exact: true }).click();
      const slot = manager.getByRole('button', { name: /Connected fixture worker.*Manage shift/i });
      await expect(slot).toBeVisible();
      await slot.press('Enter');
      const rosterReview = manager.getByRole('dialog');
      await expect(rosterReview.getByText('UNPUBLISHED · HIDDEN FROM WORKERS')).toBeVisible();
      await expect(rosterReview.getByRole('button', { name: 'Republish shift', exact: true })).toBeEnabled();
      expect(rosterReads).not.toHaveLength(0);
      expect(rosterReads.every(query => query.pharmacy === '101')).toBe(true);
      expect(rosterReads.some(query => query.start_date <= vacancy.work_date && query.end_date >= vacancy.work_date)).toBe(true);
    } else {
      await expect(openOutside).toHaveCount(0);
    }

    await expect(worker.getByText('PENDING', { exact: true })).toBeVisible();
    await worker.getByRole('button', { name: 'Refresh leave balances', exact: true }).press('Enter');
    await expect(worker.getByText(`APPROVED · ${managerNote}`, { exact: true })).toBeVisible();
    await expect(worker.getByText('Available: 6 hours', { exact: true })).toHaveCount(2);
    await expect(worker.getByText('Reserved: 2 hours.', { exact: true })).toBeVisible();
    await expect(worker.getByText('Leave pay classification: Paid.', { exact: true })).toBeVisible();
    await expect(worker.getByRole('button', { name: 'Cancel request', exact: true })).toHaveCount(0);
    expect(await worker.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(allowedWrites).toEqual([
      ['pharmacist', requestsPath, { membership_id: 702, leave_type: 'ANNUAL', start_at: start, end_at: end, note }],
      ['owner', `${requestsPath}${leaveId}/decision/`, {
        decision: 'APPROVED', manager_note: managerNote, staffing_decisions: [{
          assignment_id: 901, start_at: start, end_at: end, action,
        }], balance_token: estimateToken,
      }],
      ...(needsCover ? [['owner', openCoverPath, coverCommand]] : []),
    ]);
    expect(unexpected).toEqual([]);
    if (process.env.CT_LEAVE_JOURNEY_CAPTURE === '1') {
      await worker.screenshot({ path: info.outputPath('worker-approved.png'), animations: 'disabled' });
      await manager.screenshot({ path: info.outputPath(needsCover ? 'manager-unpublished-roster.png' : 'manager-confirmed.png'), animations: 'disabled' });
    }
  } finally {
    await Promise.all([workerContext.close(), managerContext.close()]);
  }
}
