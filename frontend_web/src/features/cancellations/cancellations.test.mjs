import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, textOf, tick } from './testHarness.mjs';

const caseId = '826ec7d7-c83f-4d48-a048-ac820087e226';
const token = 'eyJjYXNlIjoiMTIzIn0:1vTest:synthetic_signature';
const row = (changes = {}) => ({ assignment_id: 1, shift_id: 20, slot_id: 3, date: '2026-12-10', start_time: '22:00', end_time: '06:00',
  start_at: '2026-12-10T11:00:00Z', end_at: '2026-12-10T19:00:00Z', timezone: 'Australia/Sydney', rate: '60', agreed_pay: '480',
  fee_percent: 0, fee_amount: '0.00', booking_source: 'PLATFORM', source_visibility: 'PLATFORM', pharmacy_id: 8, worker_id: 11,
  party: 'worker', parties: ['worker'], can_cancel: true, can_report_no_show: false, pharmacy_name: 'Synthetic pharmacy', worker_name: 'Synthetic worker', ...changes });
const preview = (changes = {}) => ({ shift_id: 20, pharmacy_id: 8, worker_id: 11, kind: 'cancel', party: 'worker', occurrences: [row()],
  fee_amount: '0.00', super_amount: '0.00', fee_recipient: 'none', policy_version: '1', preview_token: 'signed-preview', ...changes });
const item = (changes = {}) => ({ id: caseId, shift_id: 20, pharmacy_id: 8, worker_id: 11, kind: 'cancel', state: 'cancelled', reason: 'Synthetic reason',
  initiator: 'worker', snapshot: preview(), fee_amount: '0.00', fee_state: 'waived', incident_state: 'pending', platform_remedy: 'choice_required',
  cancelled_at: '2026-12-09T11:00:00Z', created_at: '2026-12-09T11:00:00Z', response_due_at: null, appeal_until: '2026-12-23T11:00:00Z', support_due_at: null,
  resolution_summary: '', can_agree: false, can_respond: false, can_dispute: true, can_appeal: true, can_invoice: false,
  can_request_remedy: false, can_release_no_show: false, can_waive_replacement: false, can_decline_replacement: false,
  available_remedies: [], repost_audiences: [], invoice_id: null, invoice_workspace: null, referral_url: null, replacement_worker_id: null, replacement_review_url: null,
  actions: [{ id: 1, kind: 'cancelled', summary: 'Original cancellation retained.', before: {}, after: {}, created_at: '2026-12-09T11:00:00Z' }], ...changes });
const board = (changes = {}) => ({ bookings: [row()], cases: [], reliability: { qualifying_incidents: 0, warning_active: false, warning_since: null,
  clears_at: null, pending_reviews: 0, restriction: null }, ...changes });
const boardUi = (changes = {}) => page('./BookingCancellationsPage.tsx', { name: 'CancellationBoard', props: { filters: {}, generation: 1 }, ...changes });

test('actual board loads only explicit current pharmacy/member filters and displays accepted overnight facts', async () => {
  const ui = boardUi({ props: { filters: { pharmacy_id: 8, worker_id: 11 }, generation: 1 } });
  assert.equal(ui.requests[0].path, '/booking-cancellations/?pharmacy_id=8&worker_id=11');
  assert.match(ui.text, /Loading current bookings/);
  await ui.resolve(0, board());
  assert.match(ui.text, /Synthetic pharmacy/);
  assert.match(ui.nodes('FormControlLabel')[0].label, /Australia\/Sydney/);
  assert.match(ui.text, /No active reliability warning/);
});

test('actual fee preview and explicit confirmation use canonical selection and preserve retry identity', async () => {
  const pharmacyRow = row({ party: 'pharmacy', parties: ['pharmacy'], fee_percent: 5, fee_amount: '24.00' });
  const terms = preview({ party: 'pharmacy', occurrences: [pharmacyRow], fee_amount: '24.00', fee_recipient: 'worker' });
  const ui = boardUi({ auth: { user: { id: 22, role: 'OWNER' } } });
  await ui.resolve(0, board({ bookings: [pharmacyRow] }));
  ui.check(ui.nodes('FormControlLabel')[0].label);
  ui.press('Review current fee preview');
  assert.deepEqual(ui.requests[1].body, { assignment_ids: [1], kind: 'cancel', party: 'pharmacy' });
  await ui.resolve(1, terms);
  assert.match(ui.text, /Payable to the worker/);
  assert.match(ui.text, /Platform refunds are reviewed separately/);
  assert.equal(ui.button('Confirm reviewed cancellation').disabled, true);
  ui.change('Reason for this decision', 'Unable to attend');
  const retained = ui.button('Confirm reviewed cancellation');
  retained.onClick(); retained.onClick(); ui.render();
  assert.equal(ui.requests.length, 3);
  const first = ui.requests[2].body;
  assert.equal(first.reason, 'Unable to attend'); assert.equal(first.preview_token, 'signed-preview');
  await ui.reject(2, new Error('synthetic interrupted response'));
  assert.match(ui.text, /request could not be confirmed/);
  ui.press('Confirm reviewed cancellation');
  assert.equal(ui.requests[3].body.request_key, first.request_key);
  await ui.resolve(3, item({ initiator: 'pharmacy', snapshot: terms, fee_amount: '24.00', fee_state: 'assessed' }));
  assert.match(ui.text, /cancellation is recorded/);
  assert.equal(ui.nodes('CancellationCaseCard').length, 1);
  assert.equal(ui.nodes('Checkbox').length, 0);
});

test('worker cancellation preview displays zero payment without a pharmacy payment instruction', async () => {
  const ui = boardUi(); await ui.resolve(0, board());
  ui.check(ui.nodes('FormControlLabel')[0].label); ui.press('Review current fee preview'); await ui.resolve(1, preview());
  assert.match(ui.text, /Workers are not charged monetary cancellation penalties/);
  assert.match(ui.text, /No cancellation payment applies/);
  assert.doesNotMatch(ui.text, /Payable to the pharmacy/);
  assert.doesNotMatch(ui.text, /refund/i);
});

test('checking an interrupted cancellation reads the same scoped board without making another cancellation request', async () => {
  const ui = boardUi({ props: { filters: { pharmacy_id: 8 }, generation: 1 } });
  await ui.resolve(0, board());
  ui.check(ui.nodes('FormControlLabel')[0].label);
  ui.press('Review current fee preview');
  await ui.resolve(1, preview());
  ui.change('Reason for this decision', 'Synthetic reason');
  ui.press('Confirm reviewed cancellation');
  await ui.reject(2, new Error('synthetic interrupted response'));
  ui.press('Check recorded result');
  assert.equal(ui.requests[3].path, '/booking-cancellations/?pharmacy_id=8');
  assert.equal(ui.requests[3].body, undefined);
  await ui.resolve(3, board({ bookings: [], cases: [item()] }));
  assert.equal(ui.requests.length, 4);
  assert.equal(ui.nodes('CancellationCaseCard').length, 1);
  assert.equal(ui.nodes('Button').some(node => node.children === 'Confirm reviewed cancellation'), false);
});

test('worker requests manager approval without claiming release or automatic expiry', async () => {
  const ui = boardUi(); await ui.resolve(0, board());
  ui.check(ui.nodes('FormControlLabel')[0].label); ui.change('Reason for this decision', 'Please review my request');
  ui.press('Review current fee preview');
  const terms = preview({ manager_approval_required: true, approval_mode: 'urgent' });
  await ui.resolve(1, terms);
  assert.match(ui.text, /booking remains confirmed/); assert.match(ui.text, /Waiting does not automatically cancel/);
  assert.equal(ui.nodes('Button').some(node => node.children === 'Confirm reviewed cancellation'), false);
  ui.press('Send reviewed cancellation request');
  assert.equal(ui.requests[2].body.party, 'worker'); assert.equal(ui.requests[2].body.kind, 'cancel');
  await ui.resolve(2, item({ state: 'awaiting_approval', snapshot: terms }));
  assert.match(ui.text, /request is recorded/); assert.match(ui.text, /booking stays confirmed/);
});

test('cross-worker selection is refused before a preview request; exact case route excludes booking actions', async () => {
  const ui = boardUi(); await ui.resolve(0, board({ bookings: [row(), row({ assignment_id: 2, worker_id: 12 })] }));
  ui.nodes('Checkbox')[0].onChange({}, true); ui.render();
  ui.nodes('Checkbox')[1].onChange({}, true); ui.render();
  ui.press('Review current fee preview');
  assert.equal(ui.requests.length, 1); assert.match(ui.text, /one worker on one posting/);
  const target = boardUi({ props: { filters: {}, generation: 1, caseId } });
  await target.resolve(0, board({ cases: [item(), item({ id: '11111111-1111-4111-8111-111111111111' })] }));
  assert.equal(target.nodes('CancellationCaseCard').length, 1);
  assert.equal(target.nodes('Checkbox').length, 0);
});

test('mutual proposal and no-show UI use distinct canonical actions and response explanation', async () => {
  for (const kind of ['mutual', 'no_show']) {
    const ui = boardUi(); await ui.resolve(0, board({ bookings: [row({ parties: ['pharmacy'], party: 'pharmacy', can_report_no_show: true })] }));
    ui.check(ui.nodes('FormControlLabel')[0].label);
    ui.nodes('RadioGroup')[1].onChange({}, kind); ui.render();
    ui.change('Reason for this decision', 'Please review'); ui.press('Review current fee preview');
    assert.equal(ui.requests[1].body.kind, kind); assert.equal(ui.requests[1].body.party, 'pharmacy');
    await ui.resolve(1, preview({ kind, party: 'pharmacy', fee_amount: '0.00' }));
    assert.match(ui.text, kind === 'mutual' ? /Work stays confirmed until both parties/ : /not an immediate fee or incident finding/);
  }
});

test('offline, slow response, empty and zero-result states are meaningful and recoverable', async () => {
  const ui = boardUi({ navigator: { onLine: false } });
  assert.equal(ui.requests.length, 0); assert.match(ui.text, /You are offline/); assert.equal(ui.button('Refresh current bookings').disabled, true);
  ui.env.navigator.onLine = true; ui.event('online'); ui.press('Refresh current bookings');
  ui.slow(); assert.match(ui.text, /taking longer than usual/);
  await ui.resolve(0, board({ bookings: [] }));
  assert.match(ui.text, /no confirmed posted work/); assert.doesNotMatch(ui.text, /taking longer than usual/);
  ui.press('Refresh current bookings'); await ui.resolve(1, board());
  ui.change('Search current bookings and cases', 'nonexistent');
  assert.match(ui.text, /No results match/);
});

test('session expiry and permission loss remove previously loaded case data', async () => {
  for (const status of [401, 403, 404]) {
    const ui = boardUi(); await ui.resolve(0, board({ cases: [item()] }));
    ui.press('Refresh current bookings'); await ui.reject(1, { status });
    assert.equal(ui.nodes('CancellationCaseCard').length, 0);
    assert.match(ui.text, status === 401 ? /session expired/ : /no longer have access/);
  }
});

test('changed account generation and unmount ignore pending results and retained action handlers', async () => {
  const ui = boardUi(); const refresh = ui.button('Refresh current bookings');
  ui.env.generation++; await ui.resolve(0, board({ cases: [item()] }));
  assert.equal(ui.nodes('CancellationCaseCard').length, 0); refresh.onClick(); assert.equal(ui.requests.length, 1);
  const closed = boardUi(); closed.unmount(); closed.requests[0].resolve(board()); await tick(); assert.equal(closed.lateWrites, 0);
});

test('page boundary refuses invalid filters and remounts for account, session and authority changes', () => {
  const bad = page('./BookingCancellationsPage.tsx', { params: new URLSearchParams('pharmacy_id=8&pharmacy_id=9') });
  assert.match(bad.text, /invalid/); assert.equal(bad.requests.length, 0);
  const ui = page('./BookingCancellationsPage.tsx'); const first = ui.tree.key;
  ui.env.auth = { ...ui.env.auth, user: { ...ui.env.auth.user, id: 12 } }; ui.render(); assert.notEqual(ui.tree.key, first);
  const second = ui.tree.key; ui.env.generation++; ui.render(); assert.notEqual(ui.tree.key, second);
  const third = ui.tree.key; ui.env.auth.adminAssignments = [{ pharmacy_id: 8, capabilities: [] }]; ui.render(); assert.notEqual(ui.tree.key, third);
});

const cardUi = (changes = {}) => {
  const actions = [];
  const props = { item: item(changes), controller: { getPendingAction() { return null; }, async caseAction(...values) { actions.push(values); } }, busy: false };
  const ui = page('./CancellationCaseCard.tsx', { props });
  return { ui, actions, props };
};

test('case status shows the projected state without remedy wording', () => {
  const { ui } = cardUi({ state: 'resolved', platform_remedy: '' });
  assert.match(ui.text, /Status:\s+resolved/);
  assert.doesNotMatch(ui.text, /refund|repost/i);
  assert.match(cardUi({ state: 'disputed', platform_remedy: '' }).ui.text, /Status:\s+disputed/);
});

test('case financial review uses neutral wording for the booked worker', () => {
  for (const user of [{ id: 11, role: 'OWNER' }, { id: 22, role: 'OWNER' }, { id: 23, role: 'PHARMACY_MANAGER' }]) {
    const { ui } = cardUi({ fee_state: 'review', platform_remedy: '' });
    ui.env.auth.user = user; ui.render();
    assert.match(ui.text, /A financial review remains open/);
    if (user.id === 11) assert.doesNotMatch(ui.text, /refund/i);
    else assert.match(ui.text, /This status does not confirm a refund or an amended invoice/);
  }
});

test('ordinary no-show response does not offer or silently discard private dispute evidence', () => {
  const { ui, actions } = cardUi({ can_respond: true });
  ui.press('Respond to no-show report');
  assert.equal(ui.nodes('TextField').some(field => field.label === 'Private supporting evidence for support (optional)'), false);
  assert.match(ui.text, /Use the dispute action/);
  ui.change('Message for the other party and support', 'I arrived and called the pharmacy.');
  ui.press('Confirm this action');
  assert.deepEqual(actions[0][1], { action: 'response', message: 'I arrived and called the pharmacy.' });
});

test('actual controller retains an interrupted decision and closes it after authoritative acknowledgement', async () => {
  const { ui, props } = cardUi({ state: 'awaiting_approval', can_review_worker_request: true });
  const controller = ui.shared.createCancellationController({
    isCurrent: () => true, isOnline: () => true,
    newRequestKey: () => '11111111-1111-4111-8111-000000000001',
    onChange: state => {
      const latest = state.data?.cases.find(row => row.id === caseId);
      if (latest) props.item = latest;
      props.busy = state.busy;
    },
  });
  props.controller = controller;
  controller.load(); await ui.resolve(0, { bookings: [], cases: [props.item], reliability: null });
  ui.press('Approve worker cancellation'); ui.change('Message for the other party and support', 'Reviewed with the worker.');
  ui.press('Confirm this action'); const body = ui.requests[1].body;
  await ui.reject(1, new Error('synthetic interrupted acknowledgement'));
  assert.equal(ui.nodes('TextField').find(field => field.label === 'Message for the other party and support').value, 'Reviewed with the worker.');
  ui.press('Confirm this action'); assert.deepEqual(ui.requests[2].body, body);
  const staleConfirm = ui.button('Confirm this action').onClick;
  await ui.resolve(2, item({ state: 'cancelled', can_review_worker_request: false, actions: [{ id: 1, kind: 'approve_worker', summary: 'Approval recorded', created_at: '2026-12-09T12:00:00Z' }] }));
  assert.equal(ui.nodes('Button').some(button => textOf(button.children) === 'Confirm this action'), false);
  assert.equal(ui.nodes('TextField').some(field => field.label === 'Message for the other party and support'), false);
  staleConfirm(); await tick(); assert.equal(ui.requests.length, 3);
  controller.dispose();
});

test('confirmed replacement waiver is explicit and does not describe a worker monetary penalty', () => {
  const { ui, actions } = cardUi({ can_waive_replacement: true });
  ui.press('Accept replacement and waive consequences'); assert.equal(actions.length, 0);
  assert.match(ui.text, /must already be confirmed for every cancelled occurrence/);
  ui.press('Confirm this action'); assert.deepEqual(actions[0][1], { action: 'waive_replacement' });
  assert.doesNotMatch(ui.text, /Accept replacement and waive fee/);
});

test('dispute and appeal require explicit confirmation and keep support evidence separate', () => {
  for (const label of ['Dispute this cancellation', 'Appeal the decision']) {
    const { ui, actions } = cardUi(); ui.press(label);
    assert.equal(actions.length, 0); assert.equal(ui.button('Confirm this action').disabled, true);
    ui.change('Message for the other party and support', 'Shared explanation');
    ui.change('Private supporting evidence for support (optional)', 'Private support proof');
    assert.match(ui.text, /Private evidence is available to authorized support/);
    ui.press('Confirm this action');
    assert.equal(actions[0][0], caseId); assert.equal(actions[0][1].message, 'Shared explanation'); assert.equal(actions[0][1].evidence, 'Private support proof');
  }
});

test('release for cover requires its separate no-show attestation', () => {
  const { ui, actions } = cardUi({ can_release_no_show: true }); ui.press('Release no-show work for cover');
  assert.equal(ui.button('Confirm this action').disabled, true);
  ui.check('I confirm the booked worker has not arrived and this work needs cover'); ui.press('Confirm this action');
  assert.deepEqual(actions[0][1], { action: 'release_no_show', attested: true });
  assert.match(ui.text, /48-hour response window remains open/);
});

test('manager review needs a reason, explicit confirmation and server-required unperformed-work attestation', () => {
  const { ui, actions } = cardUi({ state: 'awaiting_approval', can_review_worker_request: true, approval_requires_attestation: true,
    snapshot: preview({ manager_approval_required: true, approval_mode: 'urgent', requested_at: '2026-12-09T11:00:00Z' }) });
  assert.match(ui.text, /booking remains confirmed/); assert.match(ui.text, /Cancellation requested/);
  ui.press('Approve worker cancellation'); assert.equal(actions.length, 0);
  assert.equal(ui.button('Confirm this action').disabled, true);
  ui.change('Message for the other party and support', 'Reviewed unperformed work with the worker');
  assert.equal(ui.button('Confirm this action').disabled, true);
  assert.equal(ui.nodes('TextField').some(field => field.label === 'Private supporting evidence for support (optional)'), false);
  ui.check('I confirm the worker has not performed the selected work being released'); ui.press('Confirm this action');
  assert.deepEqual(actions[0][1], { action: 'approve_worker', message: 'Reviewed unperformed work with the worker', attested: true });
});

test('decline and withdrawal keep work confirmed and require an explanation without invented proof', () => {
  for (const [flag, label, action] of [['can_review_worker_request', 'Decline worker cancellation', 'decline_worker'],
                                     ['can_withdraw_worker_request', 'Withdraw cancellation request', 'withdraw_worker']]) {
    const { ui, actions } = cardUi({ state: 'awaiting_approval', [flag]: true });
    ui.press(label); assert.equal(ui.button('Confirm this action').disabled, true); assert.match(ui.text, /keeps.*booking confirmed/);
    ui.change('Message for the other party and support', 'Shared decision reason'); ui.press('Confirm this action');
    assert.deepEqual(actions[0][1], { action, message: 'Shared decision reason' });
  }
  const { ui } = cardUi({ state: 'awaiting_approval', can_review_worker_request: false, can_withdraw_worker_request: true });
  assert.equal(ui.nodes('Button').some(node => node.children === 'Approve worker cancellation'), false);
  assert.equal(ui.nodes('Button').some(node => node.children === 'Decline worker cancellation'), false);
});

test('reposting accepts only current allowed audience and sends optional matching consent only for public', () => {
  const { ui, actions } = cardUi({ can_request_remedy: true, available_remedies: ['refund', 'repost'], repost_audiences: ['OWNER_CHAIN', 'PLATFORM'] });
  ui.press('Repost the cancelled work'); assert.equal(ui.button('Confirm this action').disabled, true);
  ui.nodes('RadioGroup')[0].onChange({}, 'PLATFORM'); ui.render(); ui.check('Notify matching workers who opted in');
  ui.nodes('RadioGroup')[0].onChange({}, 'OWNER_CHAIN'); ui.render(); ui.press('Confirm this action');
  assert.deepEqual(actions[0][1], { action: 'repost', target_visibility: 'OWNER_CHAIN', notify_matches: false });
  ui.press('Request platform refund'); assert.equal(actions.length, 1); ui.press('Confirm this action');
  assert.deepEqual(actions[1][1], { action: 'refund' });
});

test('canonical invoice and replacement links require authorized finite destinations', () => {
  const { ui } = cardUi({ invoice_id: 44, invoice_workspace: 'issued', replacement_worker_id: 12, replacement_review_url: '/dashboard/admin/8/shifts/20' });
  assert.equal(ui.button('Review cancellation invoice').to, '/dashboard/booking-cancellation-invoice?invoice=44&workspace=issued');
  const received = cardUi({ invoice_id: 44, invoice_workspace: 'received' });
  assert.equal(received.ui.button('Review cancellation invoice').to, '/dashboard/booking-cancellation-invoice?invoice=44&workspace=received');
  for (const invoice_workspace of [null, undefined, 'other', '//evil.example.test']) {
    assert.equal(cardUi({ invoice_id: 44, invoice_workspace }).ui.nodes('Button').some(node => node.children === 'Review cancellation invoice'), false);
  }
  assert.equal(ui.button('Review suggested replacement').to, '/dashboard/admin/8/shifts/20');
  for (const url of ['https://evil.example.test', '/dashboard/admin/9/shifts/20', '/dashboard/admin/8/shifts/999', '/dashboard/owner/shifts/20?token=secret']) {
    const other = cardUi({ replacement_review_url: url });
    assert.equal(other.ui.nodes('Button').some(node => node.children === 'Review suggested replacement'), false);
  }
  assert.equal(cardUi().ui.nodes('Button').some(node => node.children === 'Review suggested replacement'), false);
});

test('replacement link clipboard failure retains an explicit private copy field without persistent storage', async () => {
  const { ui } = cardUi({ referral_url: `/dashboard/booking-cancellation-referral?token=${encodeURIComponent(token)}` });
  ui.env.navigator.clipboard.writeText = async () => { throw new Error('clipboard unavailable'); };
  ui.press('Copy replacement invitation'); await tick(); ui.render();
  assert.match(ui.text, /Select and copy/);
  assert.equal(new URL(ui.nodes('TextField')[0].value).searchParams.get('token'), token);
  assert.equal(new URL(ui.nodes('TextField')[0].value).hostname, 'public.synthetic.example.test');
});

const referralUi = (options = {}) => page('./ReplacementReferralPage.tsx', { name: 'ReferralContent', props: { token, role: 'PHARMACIST', generation: 1 }, ...options });
const referral = (changes = {}) => ({ shift_id: 20, application_url: '/untrusted-do-not-follow', applied: true, already_suggested: false, can_consent: true, ...changes });

test('replacement candidate uses ordinary own-worker application, explicit consent and stable retry UUID', async () => {
  const ui = referralUi(); await ui.resolve(0, referral());
  assert.equal(ui.button('Review shift and apply').to, '/dashboard/pharmacist/shifts/20');
  const app = new URL(ui.button('Open this invitation in the app').href, 'https://synthetic.example.test');
  assert.equal(app.searchParams.get('path'), 'booking-cancellations/referral'); assert.equal(app.searchParams.get('token'), token);
  assert.equal(ui.button('Confirm replacement consent').disabled, true);
  ui.check('I consent to the pharmacy considering me as the suggested replacement');
  const retained = ui.button('Confirm replacement consent'); retained.onClick(); retained.onClick(); ui.render();
  assert.equal(ui.requests.length, 2); assert.equal(ui.requests[1].body.consent, true);
  await ui.reject(1, new Error('interrupted'));
  ui.press('Confirm replacement consent'); assert.equal(ui.requests[2].body.request_key, ui.requests[1].body.request_key);
  await ui.resolve(2, referral({ already_suggested: true })); assert.match(ui.text, /consent is recorded/);
  ui.press('Refresh invitation');
  assert.equal(ui.requests[3].path, ui.requests[0].path);
  assert.notEqual(ui.requests[3].options.method, 'POST');
  await ui.reject(3, { status: 503 });
  assert.match(ui.text, /consent is recorded/);
  assert.match(ui.text, /Couldn’t check this invitation/);
  assert.equal(ui.requests.filter(item => item.options.method === 'POST').length, 2);
});

test('replacement stale account, permission withdrawal and malformed link cannot retain protected content', async () => {
  const stale = referralUi(); stale.env.generation++; await stale.resolve(0, referral());
  assert.equal(stale.nodes('FormControlLabel').length, 0);
  const denied = referralUi(); await denied.resolve(0, referral());
  denied.check('I consent to the pharmacy considering me as the suggested replacement'); denied.press('Confirm replacement consent');
  await denied.reject(1, { status: 403 }); assert.match(denied.text, /no longer have access/); assert.equal(denied.nodes('FormControlLabel').length, 0);
  for (const query of ['token=bad', `token=${encodeURIComponent(token)}&token=extra`]) {
    const malformed = page('./ReplacementReferralPage.tsx', { params: new URLSearchParams(query) });
    assert.match(malformed.text, /invalid or incomplete/); assert.equal(malformed.requests.length, 0);
  }
});

test('replacement offline and slow paths recover by explicit refresh without implying a booking', async () => {
  const ui = referralUi({ navigator: { onLine: false } }); assert.equal(ui.requests.length, 0); assert.match(ui.text, /offline/);
  ui.env.navigator.onLine = true; ui.event('online'); ui.press('Retry invitation check'); ui.slow(); assert.match(ui.text, /taking longer/);
  await ui.resolve(0, referral({ applied: false, can_consent: false }));
  assert.match(ui.text, /After applying, return/); assert.match(ui.text, /Consent does not confirm/);
  assert.equal(ui.nodes('Checkbox').length, 0);
});

test('cancellation invoice reuses the authorized issued or received workspace and remounts on session or mode change', () => {
  const ui = page('./CancellationInvoicePage.tsx', { auth: { user: { id: 11, role: 'PHARMACIST' } }, params: new URLSearchParams('invoice=44&workspace=issued') });
  assert.equal(ui.nodes('FinanceWorkspace')[0].receivedMode, false);
  const before = ui.tree.props.children.key; ui.env.generation++; ui.render(); assert.notEqual(ui.tree.props.children.key, before);
  const issued = ui.tree.props.children.key; ui.env.params.set('workspace', 'received'); ui.render();
  assert.notEqual(ui.tree.props.children.key, issued); assert.equal(ui.nodes('FinanceWorkspace')[0].receivedMode, true);
  const pharmacy = page('./CancellationInvoicePage.tsx', { auth: { user: { id: 30, role: 'OWNER' } }, params: new URLSearchParams('invoice=44&workspace=received') });
  assert.equal(pharmacy.nodes('FinanceWorkspace')[0].receivedMode, true);
  const legacy = page('./CancellationInvoicePage.tsx', { params: new URLSearchParams('invoice=44') });
  assert.equal(legacy.nodes('FinanceWorkspace')[0].receivedMode, false);
  for (const query of ['invoice=44&invoice=45', 'invoice=44&workspace=issued&workspace=received', 'invoice=44&workspace=other', 'invoice=44&workspace=']) {
    const bad = page('./CancellationInvoicePage.tsx', { params: new URLSearchParams(query) });
    assert.equal(bad.nodes('FinanceWorkspace').length, 0); assert.match(bad.text, /valid cancellation invoice/);
  }
});

test('real route guard permits existing cancellation work while keeping replacement participation frozen', () => {
  for (const pathname of ['/dashboard/booking-cancellations', `/dashboard/booking-cancellations/${caseId}`, '/dashboard/booking-cancellation-invoice',
                          '/dashboard/booking-cancellation-referral', '/dashboard/booking-cancellations/referral', '/dashboard/pharmacist/shifts/20']) {
    const ui = page('../../components/ProtectedRoute.tsx', { props: { children: { type: 'ProtectedChild', props: {} } },
      location: { pathname, search: '', hash: '' }, ahpra: { loading: false, summary: { state: 'suspended', frozen: true }, refusal: null } });
    if (pathname === '/dashboard/booking-cancellations' || pathname.endsWith(caseId) || pathname === '/dashboard/booking-cancellation-invoice') {
      assert.equal(ui.tree.type, 'ProtectedChild', pathname);
    } else assert.match(ui.text, /Account Access Paused/, pathname);
  }
});

test('unauthenticated replacement route preserves its token in the canonical sign-in return', () => {
  const ui = page('../../components/ProtectedRoute.tsx', { auth: { user: null, isLoading: false }, props: { children: null },
    location: { pathname: '/dashboard/booking-cancellation-referral', search: `?token=${encodeURIComponent(token)}`, hash: '' } });
  const to = new URL(ui.env.navigations[0], 'https://synthetic.example.test');
  assert.equal(new URL(to.searchParams.get('next'), 'https://synthetic.example.test').searchParams.get('token'), token);
});

test('verified cancellation receipts quarantine unknown or cross-origin paths before canonical receipt lookup', () => {
  const ui = boardUi();
  const notices = ui.load(new URL('../notifications/marketplaceNotification.ts', import.meta.url));
  const payload = { kind: 'booking_cancellation_update' };
  assert.equal(notices.verifiedAccountAlertPath(`/dashboard/booking-cancellations/${caseId}`, payload), `/dashboard/booking-cancellations/${caseId}`);
  for (const path of [`https://evil.example.test/dashboard/booking-cancellations/${caseId}`, '/dashboard/booking-cancellations/not-a-case', `/dashboard/booking-cancellations/${caseId}?token=x`]) {
    assert.equal(notices.verifiedAccountAlertPath(path, payload), null);
  }
  assert.equal(notices.verifiedAccountAlertPath('/dashboard/alerts', { kind: 'booking_cancellation_other' }), null);
  assert.equal(notices.verifiedAccountAlertFamily(payload), 'booking_cancellation_update');
});

test('membership removal uses the returned current worker and pharmacy in its actual cancellation handoff', async () => {
  let closed = 0;
  const ui = page('../workforce/MembershipRemovalDialog.tsx', { shared: {
    getMembershipRemovalImpact: async () => ({ membership_id: 71, pharmacy_id: 8, worker_id: 12,
      assignments: [], confirmed_bookings: [{ shift_id: 20, date: '2026-12-10' }], review_token: 'synthetic', roster_url: null }),
  }, props: { membershipId: 71, pharmacyId: 8, name: 'Synthetic member', onClose: () => { closed++; }, onRemoved() {} } });
  // The production outer wrapper supplies the account-scoped keyed child.
  const child = ui.tree;
  assert.equal(child.type.name, 'RemovalReview');
  const inner = page('../workforce/MembershipRemovalDialog.tsx', { name: 'RemovalReview', shared: ui.env.shared,
    props: child.props });
  await tick(); inner.render(); inner.press('Review confirmed-booking cancellation');
  assert.equal(closed, 1);
  assert.deepEqual(inner.env.navigations, ['/dashboard/booking-cancellations?pharmacy_id=8&worker_id=12']);
});

test('actual ratings inbox presents server reliability separately from stars and clears it on access loss', async () => {
  const calls = [];
  const ui = page('../ratings/ReceivedRatingsPage.tsx', { name: 'RatingsContent',
    props: { accountId: 11, dashboardPath: '/dashboard/pharmacist/overview' }, shared: {
      fetchReceivedRatingsService: params => new Promise((resolve, reject) => calls.push({ params, resolve, reject })),
    } });
  assert.deepEqual(calls[0].params, { pharmacyId: undefined, page: 1 });
  calls[0].resolve({ targetType: 'worker', targetId: 11, results: [], next: null, previous: null,
    summary: { average: 4.5, count: 2, reliability: { completedBookings: 9, qualifyingIncidents: 3, warningActive: true } } });
  await tick(); ui.render();
  assert.match(ui.text, /4.5 out of 5/); assert.match(ui.text, /3\s+reviewed qualifying incidents/);
  assert.match(ui.text, /Reliability is separate from star ratings/);
  assert.equal(ui.button('Review my cases and reliability').to, '/dashboard/booking-cancellations');
  ui.press('Refresh'); calls[1].reject(new ui.shared.ApiError('Ratings unavailable', 403, null)); await tick(); ui.render();
  assert.equal(ui.nodes('RouteAccessDenied').length, 1); assert.doesNotMatch(ui.text, /reliability warning/);
});

const remainingWindow = { original_assignment_id: 1, original_slot_id: 3, start_at: '2030-01-02T22:00:00Z',
  end_at: '2030-01-03T06:00:00Z', timezone: 'Australia/Sydney', reason: null };
const remainingAttestation = 'I confirm this future window is the work still needing replacement';
const enterRemaining = ui => {
  ui.press('Prepare remaining work for replacement');
  ui.change('Remaining work start in pharmacy timezone', '2030-01-03T11:15');
  ui.change('Remaining unpaid break minutes', '0');
  ui.check(remainingAttestation);
};

test('remaining-work form requires explicit pharmacy minute, unpaid break and attestation before submission', () => {
  const { ui, actions } = cardUi({ can_prepare_remaining: true, remaining_work: remainingWindow });
  ui.press('Prepare remaining work for replacement');
  assert.match(ui.text, /Australia\/Sydney/); assert.match(ui.text, /does not confirm a new worker or a refund/);
  assert.equal(ui.button('Confirm this action').disabled, true);
  ui.change('Remaining work start in pharmacy timezone', '2030-01-03T11:15');
  assert.equal(ui.button('Confirm this action').disabled, true);
  ui.change('Remaining unpaid break minutes', '0');
  assert.equal(ui.button('Confirm this action').disabled, true);
  ui.check(remainingAttestation); ui.press('Confirm this action');
  assert.deepEqual(actions[0], [caseId, { action: 'prepare_remaining', remaining_start_at: '2030-01-03T00:15:00.000Z', remaining_unpaid_break_minutes: 0, attested: true }]);
  const forbidden = cardUi({ can_prepare_remaining: false, remaining_work: remainingWindow });
  assert.equal(forbidden.ui.nodes('Button').some(button => textOf(button.children) === 'Prepare remaining work for replacement'), false);
});

test('remaining-work form refuses invalid, ambiguous and out-of-window choices without a request', () => {
  const { ui, actions } = cardUi({ can_prepare_remaining: true, remaining_work: remainingWindow });
  enterRemaining(ui);
  for (const value of ['2030-02-30T11:15', '2030-01-03T08:00', '2030-01-03T17:00', '2030-10-06T02:30', '2030-04-07T02:30']) {
    ui.change('Remaining work start in pharmacy timezone', value);
    assert.equal(ui.button('Confirm this action').disabled, true, value); ui.button('Confirm this action').onClick();
  }
  ui.change('Remaining work start in pharmacy timezone', '2030-01-03T11:15');
  for (const value of ['', '-1', '1.5', '345']) {
    ui.change('Remaining unpaid break minutes', value);
    assert.equal(ui.button('Confirm this action').disabled, true, value); ui.button('Confirm this action').onClick();
  }
  assert.deepEqual(actions, []);
});

test('uncertain remaining-work action preserves exact fields and retry identity through an ineligible refresh', async () => {
  const { ui, props } = cardUi({ can_prepare_remaining: true, remaining_work: remainingWindow });
  const controller = ui.shared.createCancellationController({ isCurrent: () => true, isOnline: () => true,
    newRequestKey: () => '11111111-1111-4111-8111-000000000001', onChange: state => {
      const latest = state.data?.cases.find(row => row.id === caseId); if (latest) props.item = latest;
      props.busy = state.busy;
    } });
  props.controller = controller; controller.load(); await ui.resolve(0, { bookings: [], cases: [props.item], reliability: null });
  enterRemaining(ui);
  const staleChange = ui.nodes('TextField').find(field => field.label === 'Remaining work start in pharmacy timezone').onChange;
  ui.press('Confirm this action'); const sent = ui.requests[1].body;
  staleChange({ target: { value: '2030-01-03T12:15' } });
  await ui.reject(1, new Error('acknowledgement interrupted'));
  assert.equal(ui.nodes('TextField').find(field => field.label === 'Remaining work start in pharmacy timezone').value, '2030-01-03T11:15');
  assert.equal(ui.nodes('TextField').find(field => field.label === 'Remaining unpaid break minutes').disabled, true);
  controller.load(); await ui.resolve(2, { bookings: [], cases: [item({ can_prepare_remaining: false, remaining_work: null })], reliability: null });
  assert.match(ui.text, /request is unconfirmed/); assert.equal(ui.button('Close action').disabled, true);
  ui.press('Confirm this action'); assert.deepEqual(ui.requests[3].body, sent);
  await ui.reject(3, { status: 503 });
  controller.load();
  await ui.resolve(4, { bookings: [], cases: [item({ can_prepare_remaining: false, remaining_work: null,
    replacement_occurrences: [{ id: 3, original_assignment_id: 1, slot_id: 30, date: '2030-01-03', start_at: sent.remaining_start_at,
      end_at: remainingWindow.end_at, timezone: remainingWindow.timezone, unpaid_break_minutes: 0, request_key: sent.request_key }] })], reliability: null });
  assert.equal(controller.getPendingAction(caseId), null);
  assert.equal(ui.nodes('Button').some(button => textOf(button.children) === 'Confirm this action'), false);
  assert.match(ui.text, /Replacement window:/); assert.match(ui.text.replace(/\s+/g, ' '), /Unpaid break: 0 minutes/);
  assert.match(ui.text, /Original cancellation retained/); controller.dispose();
});

test('remaining-work confirmation rechecks the clock and refuses an old-session callback', () => {
  const { ui, actions } = cardUi({ can_prepare_remaining: true, remaining_work: remainingWindow }); enterRemaining(ui);
  const confirm = ui.button('Confirm this action').onClick, now = Date.now;
  try { Date.now = () => Date.parse('2030-01-03T00:16:00Z'); confirm(); ui.render(); }
  finally { Date.now = now; }
  assert.match(ui.text, /Choose a future start/); assert.deepEqual(actions, []);
  ui.env.generation++; confirm(); assert.deepEqual(actions, []);
});

test('pharmacy refund quotes are separate from worker pay and require a current server action', () => {
  const allowed = { initiator: 'pharmacy', platform_remedy: 'not_requested', can_request_remedy: true,
    available_remedies: ['refund'], platform_booking_fee_refund_amount_cents: 2000, fee_amount: '48.00',
    snapshot: preview({ party: 'pharmacy', fee_amount: '48.00', fee_recipient: 'worker' }) };
  const hasRefund = ui => ui.nodes('Button').some(node => textOf(node.children) === 'Request platform refund');
  const { ui, actions, props } = cardUi(allowed);
  assert.match(ui.text, /Worker cancellation pay\s*:\s*\$48\.00/);
  ui.press('Request platform refund');
  assert.match(ui.text, /\$20\.00\s*AUD is a partial refund of the platform booking fee/);
  assert.match(ui.text, /does not change any worker cancellation pay or invoice/);
  assert.equal(actions.length, 0);
  const staleConfirmation = ui.button('Confirm this action');
  props.item = item({ ...allowed, can_request_remedy: false, available_remedies: [], platform_booking_fee_refund_amount_cents: undefined });
  ui.render(); staleConfirmation.onClick();
  assert.equal(hasRefund(ui), false); assert.equal(actions.length, 0);
  for (const invalid of [undefined, 0, 2000.5, '2000']) {
    const fixture = cardUi({ ...allowed, platform_booking_fee_refund_amount_cents: invalid });
    assert.equal(hasRefund(fixture.ui), false);
  }
  assert.equal(hasRefund(cardUi({ ...allowed, available_remedies: [] }).ui), false);
  const eligible = cardUi(allowed);
  eligible.ui.press('Request platform refund'); eligible.ui.press('Confirm this action');
  assert.deepEqual(eligible.actions[0][1], { action: 'refund' });
});

test('a posting-specific no-show board requires explicit booked work and never previews a cancellation', async () => {
  const filters = { pharmacy_id: 8, shift_id: 20, intent: 'report_no_show' };
  const eligible = row({ party: 'pharmacy', parties: ['pharmacy'], can_cancel: false, can_report_no_show: true });
  const ui = boardUi({ props: { filters, generation: 1 } });
  assert.equal(ui.requests[0].path, '/booking-cancellations/?pharmacy_id=8&shift_id=20&intent=report_no_show');
  await ui.resolve(0, board({ bookings: [eligible, row({ assignment_id: 2, shift_id: 21, can_report_no_show: true }),
    row({ assignment_id: 3, can_report_no_show: false })] }));
  assert.match(ui.text, /missing clock-in does not establish/);
  assert.equal(ui.nodes('Checkbox').length, 1);
  assert.equal(ui.requests.length, 1);
  ui.check(ui.nodes('FormControlLabel')[0].label);
  assert.equal(ui.nodes('RadioGroup').length, 0);
  ui.press('Review no-show report');
  assert.deepEqual(ui.requests[1].body, { assignment_ids: [1], kind: 'no_show', party: 'pharmacy' });
  const terms = preview({ party: 'pharmacy', kind: 'no_show', occurrences: [eligible] });
  await ui.resolve(1, terms);
  assert.equal(ui.button('Confirm reviewed report').disabled, true);
  ui.change('Reason for this decision', 'Confirmed the actual non-attendance.');
  ui.press('Confirm reviewed report');
  assert.equal(ui.requests[2].body.kind, 'no_show');
  await ui.resolve(2, item({ initiator: 'pharmacy', kind: 'no_show', state: 'response_due', snapshot: terms }));
  assert.match(ui.text, /worker has 48 hours to respond/);
});

test('replacement refusal offers only a local cases link and leaves no passive recheck or private actions', async () => {
  for (const status of [401, 403, 404, 410]) {
    const ui = referralUi();
    if (status === 403) {
      await ui.resolve(0, referral());
      ui.event('focus');
    }
    const deniedAt = ui.requests.length - 1;
    await ui.reject(deniedAt, { status, payload: { detail: 'Synthetic private refusal' } });
    assert.match(ui.text, /expired or isn’t available/);
    assert.doesNotMatch(ui.text, /Synthetic private refusal|Open this invitation in the app|Confirm replacement consent|Refresh invitation|Retry invitation check|Review shift and apply/);
    assert.equal(ui.button('My bookings and cases').to, '/dashboard/booking-cancellations');
    ui.event('focus');
    assert.equal(ui.requests.length, deniedAt + 1);
    assert.ok(ui.requests.every(read => !read.options.method || read.options.method === 'GET'));
  }
  const malformed = page('./ReplacementReferralPage.tsx', { params: new URLSearchParams('token=invalid') });
  assert.equal(malformed.button('My bookings and cases').to, '/dashboard/booking-cancellations');
  assert.equal(malformed.requests.length, 0);
});

test('temporary invitation read offers one explicit same-token retry without consent or app handoff', async () => {
  const ui = referralUi();
  await ui.reject(0, { status: 503, payload: { detail: 'Synthetic private outage' } });
  assert.match(ui.text, /Couldn’t check this invitation/);
  assert.doesNotMatch(ui.text, /expired|Synthetic private outage|Open this invitation in the app|Confirm replacement consent/);
  ui.event('focus');
  assert.equal(ui.requests.length, 1);
  const retry = ui.button('Retry invitation check').onClick;
  retry(); retry(); ui.render();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.requests[0].path, ui.requests[1].path);
  assert.ok(ui.requests.every(read => !read.options.method || read.options.method === 'GET'));
  await ui.resolve(1, referral({ already_suggested: true }));
  assert.match(ui.text, /already has your replacement suggestion/);
  assert.equal(ui.button('Review shift and apply').to, '/dashboard/pharmacist/shifts/20');
  assert.ok(ui.button('Open this invitation in the app').href);
});
