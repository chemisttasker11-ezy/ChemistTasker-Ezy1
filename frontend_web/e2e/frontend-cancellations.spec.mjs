import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.describe.configure({ retries: 0 });

const caseId = '826ec7d7-c83f-4d48-a048-ac820087e226';
const token = 'eyJjYXNlIjoiMTIzIn0:1vTest:synthetic_signature';
const occurrence = (extra = {}) => ({ assignment_id: 901, shift_id: 501, slot_id: 701, date: '2026-12-10',
  start_time: '22:00', end_time: '06:00', start_at: '2026-12-10T11:00:00Z', end_at: '2026-12-10T19:00:00Z',
  timezone: 'Australia/Sydney', rate: '60.00', agreed_pay: '480.00', fee_percent: 5, fee_amount: '24.00',
  booking_source: 'PLATFORM', source_visibility: 'PLATFORM', pharmacy_id: 101, worker_id: 4,
  party: 'pharmacy', parties: ['pharmacy'], can_cancel: true, can_report_no_show: true,
  pharmacy_name: 'Smoke Pharmacy', worker_name: 'Synthetic worker', ...extra });
const preview = (extra = {}) => ({ shift_id: 501, pharmacy_id: 101, worker_id: 4, party: 'pharmacy', kind: 'cancel',
  fee_amount: '24.00', super_amount: '0.00', fee_recipient: 'worker', policy_version: '1',
  preview_token: 'synthetic-signed-preview', occurrences: [occurrence()], ...extra });
const record = (extra = {}) => ({ id: caseId, shift_id: 501, pharmacy_id: 101, worker_id: 4, kind: 'cancel',
  pharmacy_name: 'Smoke Pharmacy', worker_name: 'Synthetic worker', initiator: 'pharmacy', state: 'cancelled',
  reason: 'Synthetic cancellation reason', snapshot: preview(), fee_amount: '24.00', fee_state: 'assessed',
  incident_state: 'not_applicable', platform_remedy: 'none', cancelled_at: '2026-12-08T09:00:00Z',
  created_at: '2026-12-08T09:00:00Z', response_due_at: null, appeal_until: '2026-12-22T09:00:00Z',
  support_due_at: null, resolution_summary: '', can_agree: false, can_respond: false,
  can_dispute: true, can_appeal: false, can_invoice: false, can_request_remedy: false,
  can_release_no_show: false, can_waive_replacement: false, can_decline_replacement: false,
  available_remedies: [], repost_audiences: [], invoice_id: null, invoice_workspace: null,
  referral_url: null, replacement_worker_id: null, replacement_review_url: null,
  actions: [{ id: 1, kind: 'cancelled', summary: 'Cancellation recorded.', before: {}, after: {}, created_at: '2026-12-08T09:00:00Z' }], ...extra });
const board = (extra = {}) => ({ bookings: [occurrence()], cases: [], reliability: {
  qualifying_incidents: 0, warning_active: false, warning_since: null, clears_at: null, pending_reviews: 0, restriction: null,
}, ...extra });

test('pharmacy reviews server cancellation pay and retries an interrupted confirmation with the same identity', async ({ page }) => {
  const creates = [], previews = [];
  await installApiFixture(page, roleUsers.owner, async (route, { path, method, url }) => {
    if (path.endsWith('/booking-cancellations/') && method === 'GET') {
      expect(url.searchParams.get('pharmacy_id')).toBe('101');
      return json(route, board());
    }
    if (path.endsWith('/shifts/501/cancellation-preview/')) { previews.push(route.request().postDataJSON()); return json(route, preview()); }
    if (path.endsWith('/shifts/501/cancellations/')) {
      creates.push(route.request().postDataJSON());
      if (creates.length === 1) { await route.abort('failed'); return true; }
      return json(route, record({ invoice_id: 901, invoice_workspace: 'received' }));
    }
  });
  await page.goto('/dashboard/booking-cancellations?pharmacy_id=101');
  await expect(page.getByRole('heading', { name: 'Cancellations and incidents', exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: /Australia\/Sydney/ }).check();
  await page.getByRole('button', { name: 'Review current fee preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cancellation pay: $24.00', exact: true })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Review the selected work' }).getByRole('listitem').filter({ hasText: 'Australia/Sydney' }))
    .toContainText(/10 Dec 2026.*10:00 pm.*11 Dec 2026.*6:00 am/i);
  await expect(page.getByText(/Payable to the worker/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm reviewed cancellation', exact: true })).toBeDisabled();
  expect(creates).toHaveLength(0);
  const reason = page.getByRole('textbox', { name: 'Reason for this decision' });
  await expect(reason).toHaveAccessibleDescription('The other party and support can see this reason.');
  await reason.fill('Synthetic cancellation reason');
  await page.getByRole('button', { name: 'Confirm reviewed cancellation', exact: true }).click();
  await expect(page.getByText(/request could not be confirmed/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Review the selected work' }).getByRole('button', { name: 'Check recorded result' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm reviewed cancellation', exact: true }).click();
  await expect(page.getByText(/The cancellation is recorded/)).toBeVisible();
  expect(previews).toEqual([{ assignment_ids: [901], party: 'pharmacy', kind: 'cancel' }]);
  expect(creates).toHaveLength(2);
  expect(creates[0].request_key).toBe(creates[1].request_key);
  expect(creates[1].preview_token).toBe('synthetic-signed-preview');
  await expect(page.getByRole('link', { name: 'Review cancellation invoice', exact: true }))
    .toHaveAttribute('href', '/dashboard/booking-cancellation-invoice?invoice=901&workspace=received');
});

test('no-show cover release is explicitly attested and private dispute proof is submitted separately', async ({ page }) => {
  const actions = [];
  const pending = record({ kind: 'no_show', state: 'pending', fee_amount: '0.00', fee_state: 'waived',
    snapshot: preview({ kind: 'no_show', fee_amount: '0.00', fee_recipient: 'none' }),
    response_due_at: '2026-12-12T11:00:00Z', can_release_no_show: true });
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (path.endsWith('/booking-cancellations/') && method === 'GET') return json(route, board({ bookings: [], cases: [pending] }));
    if (path.endsWith(`/booking-cancellations/${caseId}/`) && method === 'POST') {
      const body = route.request().postDataJSON(); actions.push(body);
      return json(route, { ...pending, can_release_no_show: false,
        actions: [...pending.actions, { id: actions.length + 1, kind: body.action, summary: 'Shared case history updated.', before: {}, after: {}, created_at: '2026-12-10T11:00:00Z' }] });
    }
  });
  await page.goto(`/dashboard/booking-cancellations/${caseId}`);
  await page.getByRole('button', { name: 'Release no-show work for cover', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm this action', exact: true })).toBeDisabled();
  expect(actions).toHaveLength(0);
  await page.getByRole('checkbox', { name: 'I confirm the booked worker has not arrived and this work needs cover' }).check();
  await page.getByRole('button', { name: 'Confirm this action', exact: true }).click();
  await expect(page.getByText(/The action is recorded/)).toBeVisible();
  expect(actions[0]).toMatchObject({ action: 'release_no_show', attested: true });
  await page.getByRole('button', { name: 'Dispute this cancellation', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message for the other party and support', exact: true }).fill('Shared explanation');
  await page.getByRole('textbox', { name: 'Private supporting evidence for support (optional)', exact: true }).fill('Synthetic private proof');
  await page.getByRole('button', { name: 'Confirm this action', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Private supporting evidence for support (optional)', exact: true })).toHaveCount(0);
  expect(actions[1]).toMatchObject({ action: 'dispute', message: 'Shared explanation', evidence: 'Synthetic private proof' });
  await expect(page.getByText('Synthetic private proof', { exact: true })).toHaveCount(0);
});

test('replacement referral uses ordinary worker application and explicit consent with a return to the app', async ({ page }) => {
  const requests = [];
  const referral = { shift_id: 501, application_url: 'https://untrusted.synthetic.test/never-follow', applied: true, already_suggested: false, can_consent: true };
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (path.endsWith('/booking-cancellation-referral/') && method === 'GET') {
      expect(url.searchParams.get('token')).toBe(token); return json(route, referral);
    }
    if (path.endsWith('/booking-cancellation-referral/') && method === 'POST') {
      requests.push(route.request().postDataJSON()); return json(route, { ...referral, already_suggested: true });
    }
  });
  await page.goto(`/dashboard/booking-cancellation-referral?token=${encodeURIComponent(token)}`);
  await expect(page.getByRole('link', { name: 'Review shift and apply', exact: true })).toHaveAttribute('href', '/dashboard/pharmacist/shifts/501');
  await expect(page.getByRole('button', { name: 'Confirm replacement consent', exact: true })).toBeDisabled();
  expect(requests).toHaveLength(0);
  const handoff = new URL(await page.getByRole('link', { name: 'Open this invitation in the app', exact: true }).getAttribute('href'), page.url());
  expect(handoff.pathname).toBe('/mobile-checkout-return'); expect(handoff.searchParams.get('token')).toBe(token);
  await page.getByRole('checkbox', { name: 'I consent to the pharmacy considering me as the suggested replacement' }).check();
  await page.getByRole('button', { name: 'Confirm replacement consent', exact: true }).click();
  await expect(page.getByText(/consent is recorded/)).toBeVisible();
  expect(requests).toHaveLength(1); expect(requests[0]).toMatchObject({ consent: true, token });
});

test('empty cancellation search can be cleared directly without losing the pharmacy filter', async ({ page }) => {
  const calls = [];
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/') && method === 'GET') return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/booking-cancellations/')) {
      calls.push([method, url.searchParams.get('pharmacy_id')]);
      return json(route, board({ cases: [record()] }));
    }
  });
  await page.goto('/dashboard/booking-cancellations?pharmacy_id=101');
  await expect(page.getByText('Reason: Synthetic cancellation reason')).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search current bookings and cases' });
  await search.fill('No matching case');
  await expect(page.getByText('No results match this search.')).toBeVisible();
  const before = [...calls];
  await page.getByRole('button', { name: 'Clear search', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(page.getByText('Reason: Synthetic cancellation reason')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('101');
  expect(calls).toEqual(before);
  expect(calls.every(([method, pharmacy]) => method === 'GET' && pharmacy === '101')).toBe(true);
});

test('current permission loss removes case contents and invalid pharmacy filters never fetch the board', async ({ page }) => {
  let denied = false;
  const requests = [];
  await installApiFixture(page, roleUsers.owner, async (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/') && method === 'GET') return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/booking-cancellations/') && method === 'GET') {
      requests.push(url.search);
      return denied ? json(route, { detail: 'Current access withdrawn.' }, 403)
        : json(route, board({ cases: [record({ reason: 'Private authorized case reason' })] }));
    }
  });
  await page.goto('/dashboard/booking-cancellations?pharmacy_id=101');
  await expect(page.getByText('Reason: Private authorized case reason', { exact: true })).toBeVisible();
  denied = true;
  await page.getByRole('button', { name: 'Refresh current bookings', exact: true }).click();
  await expect(page.getByText(/no longer have access to this booking/)).toBeVisible();
  await expect(page.getByText('Reason: Private authorized case reason', { exact: true })).toHaveCount(0);
  for (const query of ['pharmacy_id=0', 'pharmacy_id=', 'pharmacy_id=not-a-pharmacy', 'pharmacy_id=101&pharmacy_id=102', 'pharmacy_id=9007199254740992']) {
    await page.goto(`/dashboard/booking-cancellations?${query}`);
    // Observe the completed owner workspace transition, not its transient invalid page.
    await expect(page).toHaveURL(url => url.searchParams.get('workspace') === 'internal');
    expect(new URL(page.url()).searchParams.getAll('pharmacy_id')).toEqual(new URLSearchParams(query).getAll('pharmacy_id'));
    await expect(page.getByText('This booking selection is invalid.', { exact: true })).toBeVisible();
    expect(requests).toHaveLength(2);
  }
  // A deliberate selection can recover the URL; the server's current denial still applies.
  await page.getByRole('button', { name: /^Select pharmacy workspace\./ }).click();
  await page.getByRole('menuitem', { name: /Smoke Pharmacy/ }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('workspace') === 'internal' && url.searchParams.getAll('pharmacy_id').join() === '101');
  await expect(page.getByText(/no longer have access to this booking/)).toBeVisible();
  await expect(page.getByText('Reason: Private authorized case reason', { exact: true })).toHaveCount(0);
  expect(requests).toHaveLength(3);
});

test('workspace normalization defaults missing pharmacy scope and preserves an explicit valid selection', async ({ page }) => {
  const pharmacies = [...roleUsers.owner.pharmacies, { id: 102, name: 'West Pharmacy' }];
  const user = { ...roleUsers.owner, pharmacies, memberships: [...roleUsers.owner.memberships,
    { id: 1021, pharmacy_id: 102, pharmacy_name: 'West Pharmacy', role: 'OWNER', status: 'ACCEPTED', is_active: true }] };
  const requests = [];
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/') && method === 'GET') return json(route, pharmacies);
    if (path.endsWith('/booking-cancellations/') && method === 'GET') {
      requests.push(url.searchParams.getAll('pharmacy_id'));
      return json(route, board({ bookings: [], cases: [] }));
    }
  });
  for (const [query, expected] of [['', '101'], ['?pharmacy_id=102', '102']]) {
    const before = requests.length;
    await page.goto(`/dashboard/booking-cancellations${query}`);
    await expect(page).toHaveURL(url => url.searchParams.get('workspace') === 'internal' && url.searchParams.getAll('pharmacy_id').join() === expected);
    await expect(page.getByRole('heading', { name: 'Cancellations and incidents', exact: true })).toBeVisible();
    await expect.poll(() => requests.slice(before).some(values => values.length === 1 && values[0] === expected)).toBe(true);
    if (query) expect(requests.slice(before).every(values => values.length === 1 && values[0] === expected)).toBe(true);
  }
});

test('worker cancellation records a manager request and permits reasoned withdrawal without claiming release', async ({ page }) => {
  const requests = [];
  const work = occurrence({ party: 'worker', parties: ['worker'], fee_percent: 0, fee_amount: '0.00', can_report_no_show: false });
  const terms = preview({ party: 'worker', occurrences: [work], fee_amount: '0.00', fee_recipient: 'none',
    manager_approval_required: true, approval_mode: 'urgent' });
  const pending = record({ initiator: 'worker', state: 'awaiting_approval', fee_amount: '0.00', fee_state: 'waived',
    snapshot: { ...terms, requested_at: '2026-12-09T11:00:00Z' }, cancelled_at: null,
    can_dispute: false, can_review_worker_request: false, can_withdraw_worker_request: true });
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path.endsWith('/booking-cancellations/') && method === 'GET') return json(route, board({ bookings: [work] }));
    if (path.endsWith('/shifts/501/cancellation-preview/')) return json(route, terms);
    if (path.endsWith('/shifts/501/cancellations/')) {
      requests.push(route.request().postDataJSON()); return json(route, pending);
    }
    if (path.endsWith(`/booking-cancellations/${caseId}/`)) {
      requests.push(route.request().postDataJSON());
      return json(route, { ...pending, state: 'withdrawn', can_withdraw_worker_request: false,
        actions: [...pending.actions, { id: 2, kind: 'withdraw_worker', summary: 'Request withdrawn; booking retained.', before: {}, after: {}, created_at: '2026-12-09T12:00:00Z' }] });
    }
  });
  await page.goto('/dashboard/booking-cancellations');
  await page.getByRole('checkbox', { name: /Australia\/Sydney/ }).check();
  await page.getByRole('textbox', { name: 'Reason for this decision' }).fill('Please review this request');
  await page.getByRole('button', { name: 'Review current fee preview', exact: true }).click();
  await expect(page.getByText(/Waiting does not automatically cancel/)).toBeVisible();
  await page.getByRole('button', { name: 'Send reviewed cancellation request', exact: true }).click();
  await expect(page.getByText(/Your cancellation request is recorded/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve worker cancellation', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Withdraw cancellation request', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm this action', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Message for the other party and support', exact: true }).fill('I can perform the booking');
  await page.getByRole('button', { name: 'Confirm this action', exact: true }).click();
  await expect(page.getByText('Request withdrawn; booking retained.', { exact: true })).toBeVisible();
  expect(requests[1]).toMatchObject({ action: 'withdraw_worker', message: 'I can perform the booking' });
});

test('owner opens an exact no-show report from a confirmed shift card and only submits explicitly', async ({ page }) => {
  const reads = [], previews = [], reports = [];
  let atStart = false;
  await installApiFixture(page, roleUsers.owner, async (route, { path, method, url }) => {
    if (path.endsWith('/shifts/confirmed/')) return json(route, [{
      id: 501, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Smoke Pharmacy' },
      visibility: 'PLATFORM', role_needed: 'PHARMACIST', employment_type: 'LOCUM',
      slots: [{ id: 701, date: '2026-12-10', start_time: '22:00:00', end_time: '06:00:00' }],
      slot_assignments: [{ slot_id: 701, user_id: 4 }],
    }]);
    if (path.endsWith('/booking-cancellations/') && method === 'GET') {
      reads.push(Object.fromEntries(url.searchParams));
      return json(route, board({ bookings: atStart ? [occurrence({ can_cancel: false })] : [] }));
    }
    if (path.endsWith('/shifts/501/cancellation-preview/')) {
      previews.push(route.request().postDataJSON());
      return json(route, preview({ kind: 'no_show', fee_amount: '0.00', fee_recipient: 'none' }));
    }
    if (path.endsWith('/shifts/501/cancellations/')) {
      reports.push(route.request().postDataJSON());
      return json(route, record({ kind: 'no_show', state: 'response_due', cancelled_at: null }));
    }
  });
  await page.goto('/dashboard/owner/shift-center/confirmed?workspace=internal&pharmacy_id=101');
  await page.getByRole('button', { name: 'View booked dates' }).click();
  await page.getByRole('link', { name: 'Report a no-show', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Report a no-show · Posting #501' })).toBeVisible();
  await expect(page.getByText(/missing clock-in does not establish/)).toBeVisible();
  await expect(page.getByText(/no confirmed work on this posting is currently eligible/i)).toBeVisible();
  expect(reads[0]).toEqual({ pharmacy_id: '101', shift_id: '501', intent: 'report_no_show' });
  expect(previews).toHaveLength(0);
  expect(reports).toHaveLength(0);
  atStart = true;
  await page.getByRole('button', { name: 'Refresh current bookings' }).click();
  await page.getByRole('checkbox', { name: /Australia\/Sydney/ }).check();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.getByRole('button', { name: 'Review no-show report' }).click();
  await expect(page.getByRole('button', { name: 'Confirm reviewed report' })).toBeDisabled();
  expect(previews).toEqual([{ assignment_ids: [901], kind: 'no_show', party: 'pharmacy' }]);
  expect(reports).toHaveLength(0);
  await page.getByRole('textbox', { name: 'Reason for this decision' }).fill('Confirmed actual non-attendance.');
  await page.getByRole('button', { name: 'Confirm reviewed report' }).click();
  await expect(page.getByText(/worker has 48 hours to respond/)).toBeVisible();
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ assignment_ids: [901], kind: 'no_show', party: 'pharmacy' });
});
