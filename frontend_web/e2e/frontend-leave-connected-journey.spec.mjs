import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const requestsPath = '/api/v1/workforce/leave/';
const balancesPath = '/api/v1/workforce/leave-balances/';
const workerPath = '/dashboard/my-leave';
const managerPath = '/dashboard/workforce/leave?pharmacy_id=101';
const start = '2030-01-07T01:00:00.000Z';
const end = '2030-01-07T03:00:00.000Z';
const leaveId = 31;
const note = 'Fixture: appointment';
const managerNote = 'Fixture: confirmed';
const estimateToken = 'synthetic-connected-estimate';

test.describe.configure({ retries: 0 });
test('the same synthetic leave request moves from worker submission to manager review and back to the worker', async ({ browser, baseURL }, info) => {
  test.setTimeout(60_000);
  expect(new URL(baseURL).hostname).toBe('127.0.0.1');
  const workerContext = await browser.newContext({
    baseURL, viewport: { width: 390, height: 920 }, locale: 'en-AU',
    timezoneId: 'Australia/Brisbane', reducedMotion: 'reduce',
  });
  const managerContext = await browser.newContext({
    baseURL, viewport: { width: 1440, height: 920 }, locale: 'en-AU',
    timezoneId: 'Australia/Brisbane', reducedMotion: 'reduce',
  });
  try {
    const [worker, manager] = await Promise.all([workerContext.newPage(), managerContext.newPage()]);
    const origin = new URL(baseURL).origin;
    const account = {
      account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy',
      worker_id: 4, worker_name: 'Connected fixture worker', account_code: 'ANNUAL', unit: 'hours',
      revision: 1, status: 'READY', as_of: start, opening_as_of: start, posted: '8',
      approved_commitments: '0', available: '8', history: [],
    };
    const committedAccount = { ...account, revision: 2, approved_commitments: '2', available: '6' };
    const assignment = {
      assignment_id: 901, start_at: start, end_at: end, timezone: 'Australia/Brisbane',
      can_request_cover: false, role: 'PHARMACIST',
    };
    let leave;
    const allowedWrites = [];
    const unexpected = [];
    const install = async (page, role) => {
      await page.route('**/*', route => {
        const actual = new URL(route.request().url());
        return actual.origin === origin ? route.continue() : route.abort();
      });
      await page.routeWebSocket('**/*', ws => ws.close());
      await installApiFixture(page, roleUsers[role], async (route, { method, path, url }) => {
        if (url.origin !== origin) return route.abort();
        if (path.endsWith('/pharmacies/') && method === 'GET') {
          return json(route, [{ id: 101, name: 'Smoke Pharmacy', payroll_enabled: false }]);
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
        if (method !== 'GET' && path.startsWith('/api/v1/workforce/')) {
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
    await manager.getByRole('option', { name: /Keep marked as leave/ }).click();
    await review.getByRole('textbox', { name: /manager note/i }).fill(managerNote);
    await approve.press('Enter');
    await expect(manager.getByText('Leave approved. Staffing choices have been recorded.', { exact: true })).toBeVisible();
    await expect(manager.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);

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
          assignment_id: 901, start_at: start, end_at: end, action: 'KEEP',
        }], balance_token: estimateToken,
      }],
    ]);
    expect(unexpected).toEqual([]);
    if (process.env.CT_LEAVE_JOURNEY_CAPTURE === '1') {
      await worker.screenshot({ path: info.outputPath('worker-approved.png'), animations: 'disabled' });
      await manager.screenshot({ path: info.outputPath('manager-confirmed.png'), animations: 'disabled' });
    }
  } finally {
    await Promise.all([workerContext.close(), managerContext.close()]);
  }
});
