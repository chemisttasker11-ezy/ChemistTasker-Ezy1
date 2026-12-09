import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.describe.configure({ retries: 0 });
test.use({ locale: 'en-US', timezoneId: 'Australia/Sydney' });

const at = '2030-01-07T01:00:00Z';
const account = { account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: 'Smoke Pharmacy',
  worker_id: 4, worker_name: 'Synthetic worker', account_code: 'ANNUAL', unit: 'hours', revision: 3,
  status: 'READY', as_of: at, opening_as_of: at, posted: '8.000000', approved_commitments: '0.000000', available: '8.000000', history: [] };
const estimate = { status: 'READY', account, requested_quantity: '2.125000', unit: 'hours', approval_token: 'synthetic-current-estimate' };
const leave = { id: 31, worker_name: 'Synthetic worker', pharmacy_name: 'Smoke Pharmacy', leave_type: 'ANNUAL',
  start_at: at, end_at: '2030-01-07T03:07:30Z', timezone: 'Australia/Brisbane', status: 'PENDING',
  affected_assignments: [], leave_balance: estimate };

async function install(page, user, extra) {
  await installApiFixture(page, user, async (route, ctx) => {
    const result = await extra(route, ctx);
    if (result !== undefined) return result;
    if (ctx.path.endsWith('/pharmacies/')) return json(route, [{ id: 101, name: 'Smoke Pharmacy' }]);
  });
}

async function capture(page, testInfo, name) {
  const path = testInfo.outputPath(name);
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('worker sees recorded zero and uninitialized balance before the first request, with read-only history on desktop and phone', async ({ page }, testInfo) => {
  const zero = { ...account, posted: '0.000000', available: '0.000000', history: [{ id: 21, kind: 'OPENING', quantity: '0.000000', policy_version: 1,
    source_type: 'CERTIFIED_OPENING', source_key: 'synthetic-opening', source_version: '1', effective_at: at, recorded_at: at, reverses_id: null, leave_id: null }] };
  const unknown = { ...account, account_id: null, account_code: 'PERSONAL', status: 'UNINITIALIZED', posted: null, approved_commitments: null, available: null, as_of: null, opening_as_of: null };
  await install(page, roleUsers.pharmacist, async (route, { path, url }) => {
    if (path.endsWith('/workforce/leave/')) return json(route, []);
    if (path.endsWith('/workforce/leave-balances/')) {
      expect(url.searchParams.has('pharmacy_id')).toBe(false);
      return json(route, [zero, unknown]);
    }
  });
  await page.goto('/dashboard/my-leave');
  await expect(page.getByRole('heading', { name: 'Leave balances', exact: true })).toBeVisible();
  await expect(page.getByText('No leave requests yet.', { exact: true })).toBeVisible();
  await expect(page.getByText('Available: 0 hours', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Certified opening balance not yet recorded.', { exact: true })).toBeVisible();
  await expect(page.getByText('As of: Not recorded', { exact: true })).toBeVisible();
  await expect(page.getByText('As of: 7 Jan 2030, 12:00:00 pm AEDT', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show balance history', exact: true }).click();
  await expect(page.getByText('#21 · OPENING · 0 hours', { exact: true })).toBeVisible();
  await expect(page.getByText('Source: CERTIFIED_OPENING · synthetic-opening', { exact: true })).toBeVisible();
  await expect(page.getByText('Effective: 7 Jan 2030, 12:00:00 pm AEDT · Recorded: 7 Jan 2030, 12:00:00 pm AEDT', { exact: true })).toBeVisible();
  await capture(page, testInfo, 'worker-balances-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Leave balances', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture(page, testInfo, 'worker-balances-phone.png');
});

test('manager sees the requested amount and cannot approve an insufficient balance', async ({ page }, testInfo) => {
  const decisions = [];
  const insufficientAccount = { ...account, posted: '1.000000', available: '1.000000' };
  await install(page, roleUsers.owner, async (route, { path, method, url }) => {
    if (path.endsWith('/workforce/leave/')) return json(route, [{ ...leave, leave_balance: { ...estimate, account: insufficientAccount, status: 'INSUFFICIENT', approval_token: null } }]);
    if (path.endsWith('/workforce/leave-balances/')) {
      expect(url.searchParams.get('pharmacy_id')).toBe('101'); return json(route, [insufficientAccount]);
    }
    if (path.endsWith('/workforce/leave/31/decision/') && method === 'POST') { decisions.push(route.request().postDataJSON()); return json(route, {}, 409); }
  });
  await page.goto('/dashboard/workforce/leave?pharmacy_id=101');
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Requested amount: 2.125 hours', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Available entitlement is insufficient/)).toBeVisible();
  await expect(dialog.getByText('Posted: 1 hour', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Available: 1 hour', { exact: true })).toBeVisible();
  await expect(dialog.getByText('As of: 7 Jan 2030, 12:00:00 pm AEDT', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve leave', exact: true })).toBeDisabled();
  expect(decisions).toHaveLength(0);
  await capture(page, testInfo, 'manager-insufficient-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog.getByRole('button', { name: 'Approve leave', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve leave', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture(page, testInfo, 'manager-insufficient-phone.png');
});

test('a conflicting approval remains blocked until refresh and only the fresh token is sent on the next review', async ({ page }) => {
  const decisions = [];
  let stale = false, approved = false;
  await install(page, roleUsers.owner, async (route, { path, method }) => {
    if (path.endsWith('/workforce/leave/')) return json(route, approved ? [] : [{ ...leave, leave_balance: { ...estimate, approval_token: stale ? 'synthetic-refreshed-estimate' : estimate.approval_token } }]);
    if (path.endsWith('/workforce/leave-balances/')) return json(route, [account]);
    if (path.endsWith('/workforce/leave/31/decision/') && method === 'POST') {
      decisions.push(route.request().postDataJSON());
      if (!stale) { stale = true; return json(route, { error: 'The balance changed. Refresh before approval.' }, 409); }
      approved = true; return json(route, { ...leave, status: 'APPROVED' });
    }
  });
  await page.goto('/dashboard/workforce/leave?pharmacy_id=101');
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Approve leave', exact: true }).click();
  await expect(dialog.getByText('The balance changed. Refresh before approval.', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve leave', exact: true })).toBeDisabled();
  expect(decisions).toEqual([{ decision: 'APPROVED', manager_note: '', staffing_decisions: [], balance_token: 'synthetic-current-estimate' }]);
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Review approval', exact: true }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Approve leave', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Approve leave', exact: true }).click();
  await expect(page.getByText('Leave approved. Staffing choices have been recorded.', { exact: true })).toBeVisible();
  expect(decisions).toHaveLength(2);
  expect(decisions[1]).toEqual({ decision: 'APPROVED', manager_note: '', staffing_decisions: [], balance_token: 'synthetic-refreshed-estimate' });
});

test('current balance permission loss clears the previous pharmacy content and approval actions', async ({ page }) => {
  let denied = false;
  await install(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith('/workforce/leave/')) return json(route, [leave]);
    if (path.endsWith('/workforce/leave-balances/')) return denied
      ? json(route, { error: 'Current balance access withdrawn.' }, 403) : json(route, [account]);
  });
  await page.goto('/dashboard/workforce/leave?pharmacy_id=101');
  await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toBeVisible();
  await expect(page.getByText('Available: 8 hours', { exact: true }).first()).toBeVisible();
  denied = true;
  await page.getByRole('button', { name: 'Refresh leave balances', exact: true }).click();
  await expect(page.getByText('You do not have permission to manage leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);
  await expect(page.getByText('Available: 8 hours', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Synthetic worker', { exact: true })).toHaveCount(0);
});

for (const action of ['Approve', 'Reject']) {
  test(`current scope denial during leave ${action.toLowerCase()} clears stale rows and actions`, async ({ page }) => {
    let denied = false;
    const decisions = [];
    await install(page, roleUsers.owner, async (route, { path, method }) => {
      if (path.endsWith('/workforce/leave/')) return denied ? json(route, { error: 'Scope revoked' }, 403) : json(route, [leave]);
      if (path.endsWith('/workforce/leave-balances/')) return denied ? json(route, { error: 'Scope revoked' }, 403) : json(route, [account]);
      if (path.endsWith('/workforce/leave/31/decision/') && method === 'POST') {
        decisions.push(route.request().postDataJSON());
        return json(route, { error: 'Scope revoked' }, 403);
      }
    });
    await page.goto('/dashboard/workforce/leave?pharmacy_id=101');
    await expect(page.getByText('Synthetic worker', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: action === 'Approve' ? 'Review approval' : 'Reject', exact: true }).click();
    const dialog = page.getByRole('dialog');
    if (action === 'Reject') await dialog.getByRole('textbox', { name: 'Rejection reason' }).fill('Synthetic fixture reason');
    denied = true;
    await dialog.getByRole('button', { name: `${action} leave`, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('You do not have permission to manage leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.', { exact: true })).toBeVisible();
    await expect(page.getByText('Synthetic worker', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Available: 8 hours', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reject', exact: true })).toHaveCount(0);
    expect(decisions.map(row => row.decision)).toEqual([action === 'Approve' ? 'APPROVED' : 'REJECTED']);
  });
}

test('explicit invalid pharmacy links make no balance or leave reads until the manager selects a pharmacy', async ({ page }) => {
  const reads = [];
  await install(page, roleUsers.owner, async (route, { path, url }) => {
    if (path.endsWith('/workforce/leave/') || path.endsWith('/workforce/leave-balances/')) {
      reads.push({ path, pharmacy: url.searchParams.getAll('pharmacy_id') });
      return json(route, path.endsWith('/workforce/leave/') ? [leave] : [account]);
    }
  });
  for (const query of ['pharmacy_id=', 'pharmacy_id=0', 'pharmacy_id=invalid', 'pharmacy_id=999', 'pharmacy_id=101&pharmacy_id=102']) {
    await page.goto(`/dashboard/workforce/leave?${query}`);
    await expect(page.getByText('This pharmacy link is invalid or unavailable. Select an authorized pharmacy to review leave.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toHaveCount(0);
    expect(reads).toHaveLength(0);
  }
  await page.getByRole('combobox', { name: 'Pharmacy', exact: true }).click();
  await page.getByRole('option', { name: 'Smoke Pharmacy', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review approval', exact: true })).toBeVisible();
  // React development mode may replay read effects. Both resources must be
  // loaded only after the deliberate selection, and every read keeps its scope.
  expect(new Set(reads.map(row => row.path))).toEqual(new Set(['/api/v1/workforce/leave/', '/api/v1/workforce/leave-balances/']));
  expect(reads.every(row => row.pharmacy.length === 1 && row.pharmacy[0] === '101')).toBe(true);
});
