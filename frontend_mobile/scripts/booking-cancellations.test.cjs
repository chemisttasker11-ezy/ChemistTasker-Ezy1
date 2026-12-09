const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join(' ') : text(node?.props?.children || '');

const caseId = '826ec7d7-c83f-4d48-a048-ac820087e226';
const token = 'eyJjYXNlIjoic3ludGhldGljIn0:1vTest:synthetic_signature';
const occurrence = { assignment_id: 71, shift_id: 31, slot_id: 51, date: '2030-01-03', start_time: '09:00:00', end_time: '17:00:00',
  start_at: '2030-01-03T09:00:00+11:00', end_at: '2030-01-03T17:00:00+11:00', timezone: 'Australia/Sydney', rate: '80.00', agreed_pay: '640.00',
  fee_percent: 0, fee_amount: '0.00', booking_source: 'PLATFORM', source_visibility: 'PLATFORM' };
const preview = { shift_id: 31, pharmacy_id: 21, worker_id: 11, kind: 'cancel', party: 'worker', occurrences: [occurrence],
  fee_amount: '0.00', super_amount: '0.00', fee_recipient: 'none', policy_version: 'synthetic', preview_token: 'current-fee-preview',
  manager_approval_required: true, approval_mode: 'standard' };
const record = (values = {}) => ({ id: caseId, shift_id: 31, pharmacy_id: 21, worker_id: 11, kind: 'cancel', state: 'cancelled', reason: 'Synthetic reason', initiator: 'worker',
  snapshot: preview, fee_amount: '0.00', fee_state: 'assessed', incident_state: 'pending', platform_remedy: 'not_requested', cancelled_at: '2030-01-01T00:00:00Z',
  created_at: '2030-01-01T00:00:00Z', response_due_at: null, appeal_until: null, support_due_at: null, resolution_summary: '',
  can_agree: false, can_respond: false, can_dispute: false, can_appeal: false, can_invoice: false, can_request_remedy: false,
  can_release_no_show: false, can_waive_replacement: false, can_decline_replacement: false, available_remedies: [], repost_audiences: [], invoice_id: null,
  can_review_worker_request: false, can_withdraw_worker_request: false, approval_requires_attestation: false,
  referral_url: null, replacement_worker_id: null, replacement_review_url: null, invoice_workspace: null, actions: [], ...values });
const board = (cases = []) => ({ cases, bookings: [{ ...occurrence, pharmacy_id: 21, worker_id: 11, party: 'worker', parties: ['worker'], can_cancel: true, can_report_no_show: false }],
  reliability: { qualifying_incidents: 0, warning_active: false, warning_since: null, clears_at: null, pending_reviews: 0, restriction: null } });

function harness({ referral = false, cases = [], initial = board(cases), params = {}, online = true, realHandoff = false } = {}) {
  const scheduler = createHookScheduler(), calls = [], routes = [], shares = [], timers = [], handoffs = [], selections = [];
  let user = { id: 11, role: 'PHARMACIST' }, generation = 1, uuid = 0, networkListener, appListener;
  let read = () => Promise.resolve(referral ? { shift_id: 31, application_url: '/unused', applied: true, already_suggested: false, can_consent: true } : initial);
  let write = (path, body) => Promise.resolve(path.includes('cancellation-preview')
    ? { ...preview, kind: body.kind, manager_approval_required: body.kind === 'cancel' && body.party === 'worker' }
    : record({ kind: body.kind || 'cancel', ...(body.kind === 'cancel' && body.party === 'worker' ? { state: 'awaiting_approval' } : {}) }));
  let handoff = () => Promise.resolve('/admin/shifts/31');
  if (realHandoff) {
    const policy = load('../shared-core/src/policy/accessPolicy.ts', {
      '../constants/capabilities': load('../shared-core/src/constants/capabilities.ts', {}),
      '../constants/roles': load('../shared-core/src/constants/roles.ts', {}),
    });
    const targetPolicy = load('../shared-core/src/domains/shifts/sharedHandoff.ts', { '../../policy/accessPolicy': policy });
    handoff = load('roles/shared/shifts/publicShiftRoute.ts', {
      '@chemisttasker/shared-core': { ...targetPolicy, resolvePersonaSelection: () => { throw Error('An old selected persona cannot authorize the case target'); } },
      './shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
      '@/utils/mobilePersona': { readPersonaSelection: () => { throw Error('Must select the actual case target'); },
        selectAdminPersona: async (account, assignmentId) => { selections.push({ account: account.id, assignmentId });
          return account.admin_assignments.find(row => row.id === assignmentId) ?? null; } },
    }).resolvePublicShiftHandoffRoute;
  }
  const transport = { fetchApi(path, options = {}) { const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, method: options.method || 'GET', body }); return options.method === 'POST' ? write(path, body) : read(path); } };
  const core = load('../shared-core/src/domains/shifts/cancellations.ts', { '../../transport/application': transport },
    { setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {} });
  Object.assign(core, load('../shared-core/src/domains/shifts/remainingWork.ts', {}));
  const common = { react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', Pressable: 'Pressable', View: 'View', StyleSheet: { create: value => value }, Share: { share: value => { shares.push(value); return Promise.resolve(); } }, AppState: { addEventListener: (_name, fn) => { appListener = fn; return { remove() {} }; } } },
    '@react-native-community/netinfo': { addEventListener: fn => { networkListener = fn; fn({ isConnected: online, isInternetReachable: online }); return () => {}; } },
    'expo-crypto': { randomUUID: () => `uuid-${++uuid}` }, 'expo-router': { useLocalSearchParams: () => referral ? { token, ...params } : params,
      useRouter: () => ({ push: value => routes.push(value), replace: value => routes.push(value), back() {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'CardContent' }), Checkbox: Object.assign(function check() { return jsx('CheckMark', {}); }, { Item: 'Checkbox' }),
      RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' }, Text: 'Text', TextInput: 'TextInput' },
    '@chemisttasker/shared-core': core, '@/components/ui/Button': { Button: 'Button' }, '@/components/ui/TextField': { TextField: 'TextInput' }, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/context/AuthContext': { useAuth: () => ({ user, isLoading: false, hasCapability: () => true }) }, '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/constants/tokens': { colors: { pageBg: '#fff', border: '#ddd', tone: { violet: {} }, status: { red: { fg: '#b00' }, amber: {} } }, font: { inter: {}, outfit: {} }, radius: {}, touch: { min: 44 }, space: { lg: 24, md: 16, '3xl': 48 } },
    '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
    '@/roles/shared/shifts/publicShiftRoute': { resolvePublicShiftHandoffRoute: options => { handoffs.push(options); return handoff(options); } },
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'GuardedDatePicker', GuardedTimePickerModal: 'GuardedTimePicker' },
  };
  const Component = load(`features/cancellations/${referral ? 'ReplacementReferralScreen' : 'BookingCancellationsScreen'}.tsx`, common).default;
  return { scheduler, Component, calls, routes, shares, timers, handoffs, selections, handoff: fn => { handoff = fn; }, settle: () => scheduler.settle(Component),
    read: fn => { read = fn; }, write: fn => { write = fn; }, change: value => { user = value; }, expire: () => { generation++; },
    network: value => networkListener({ isConnected: value, isInternetReachable: value }), resume: () => appListener?.('active'), params };
}
const button = (nodes, label) => { const row = nodes.find(node => node.type === 'Button' && (node.props.label || text(node)) === label); assert.ok(row, label); return row; };
const click = (nodes, label) => button(nodes, label).props.onPress();
const input = (nodes, label, value) => nodes.find(node => node.type === 'TextInput' && node.props.label === label).props.onChangeText(value);
const bookingChoices = nodes => nodes.filter(node => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox');
const select = nodes => (bookingChoices(nodes)[0] ?? nodes.find(node => node.type === 'Checkbox')).props.onPress();

test('case status shows the projected state without remedy wording', async () => {
  for (const [state, label] of [['resolved', 'resolved'], ['response_due', 'response due'], ['disputed', 'disputed']]) {
    const h = harness({ cases: [record({ state, platform_remedy: '' })] });
    const nodes = await h.settle();
    const status = text(nodes.find(node => node.props?.testID === `cancellation-status-${caseId}`));
    assert.equal(status.split(' · ')[0].replace(/\s+/g, ' ').trim(), `Status: ${label}`);
    assert.ok(nodes.every(node => !/refund|repost/i.test(text(node))));
    h.scheduler.unmount();
  }
});

test('actual native screen requests manager approval, retains confirmed work and suppresses duplicate requests', async () => {
  const h = harness(); let nodes = await h.settle(); select(nodes); nodes = await h.settle();
  input(nodes, 'Reason for the other party and support', 'Cannot attend'); nodes = await h.settle();
  click(nodes, 'Review fees and affected work'); nodes = await h.settle();
  assert.deepEqual(h.calls.at(-1).body, { assignment_ids: [71], kind: 'cancel', party: 'worker' });
  assert.ok(nodes.some(node => text(node).includes('$0.00')));
  assert.ok(nodes.some(node => text(node).includes('Workers do not pay a monetary cancellation penalty')));
  assert.ok(nodes.every(node => !/refund/i.test(text(node))));
  const pending = deferred(); h.write(() => pending.promise);
  assert.ok(nodes.some(node => text(node).includes('booking remains confirmed until the pharmacy manager approves')));
  const confirm = button(nodes, 'Send cancellation request'); confirm.props.onPress(); confirm.props.onPress();
  assert.equal(h.calls.filter(row => row.path === '/shifts/31/cancellations/').length, 1);
  assert.equal(h.calls.at(-1).body.preview_token, 'current-fee-preview');
  pending.resolve(record({ state: 'awaiting_approval' })); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('Your cancellation request is recorded.')));
  assert.ok(nodes.some(node => text(node).includes('booking remains confirmed'))); h.scheduler.unmount();
});

test('mutual cancellation sends a proposal and only server-enabled actions appear', async () => {
  const h = harness(); let nodes = await h.settle(); select(nodes); nodes = await h.settle();
  nodes.find(node => node.type === 'RadioGroup' && node.props.value === 'cancel').props.onValueChange('mutual');
  input(nodes, 'Reason for the other party and support', 'Both wish to discuss'); nodes = await h.settle();
  click(nodes, 'Review fees and affected work'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('booking stays confirmed')));
  click(nodes, 'Send mutual cancellation proposal'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('other party must agree')));
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Agree to mutual cancellation'), false); h.scheduler.unmount();
});

test('case dispute separates shareable message from private evidence and retains ambiguous retry identity', async () => {
  const h = harness({ cases: [record({ can_dispute: true })] }); let nodes = await h.settle();
  click(nodes, 'Dispute this cancellation'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  input(nodes, 'Message for the other party and support', 'Please review the decision');
  input(nodes, 'Private supporting evidence for support (optional)', 'Synthetic private evidence'); nodes = await h.settle();
  h.write(() => Promise.reject(new Error('Ambiguous network result')));
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  const first = h.calls.at(-1).body;
  assert.equal(first.action, 'dispute'); assert.equal(first.evidence, 'Synthetic private evidence');
  h.write(() => Promise.resolve(record({ state: 'disputed', actions: [{ id: 1, kind: 'disputed', created_at: '2030-01-01T00:00:00Z', summary: 'Review requested' }] })));
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  assert.equal(h.calls.at(-1).body.request_key, first.request_key);
  assert.ok(nodes.some(node => text(node).includes('The action is recorded.'))); h.scheduler.unmount();
});

test('no-show release requires separate explicit attestation and does not request a refund', async () => {
  const h = harness({ cases: [record({ kind: 'no_show', can_release_no_show: true })] }); let nodes = await h.settle();
  click(nodes, 'Release no-show work for cover'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('workers do not pay a monetary cancellation penalty')));
  click(nodes, 'Confirm this action'); assert.equal(h.calls.filter(row => row.method === 'POST').length, 0);
  nodes.find(node => node.type === 'Checkbox' && node.props.label.includes('has not arrived')).props.onPress(); nodes = await h.settle();
  click(nodes, 'Confirm this action'); await h.settle();
  assert.equal(h.calls.at(-1).body.action, 'release_no_show'); assert.equal(h.calls.at(-1).body.attested, true);
  assert.equal(h.calls.some(row => row.body?.action === 'refund'), false); h.scheduler.unmount();
});

test('changing repost from Public to a private audience cannot keep a hidden matching-worker notification request', async () => {
  const h = harness({ cases: [record({ can_request_remedy: true, available_remedies: ['repost'], repost_audiences: ['PLATFORM', 'OWNER_CHAIN'] })] });
  let nodes = await h.settle(); click(nodes, 'Repost the cancelled work'); nodes = await h.settle();
  nodes.find(node => node.type === 'RadioGroup').props.onValueChange('PLATFORM'); nodes = await h.settle();
  nodes.find(node => node.type === 'Checkbox' && node.props.label.includes('Notify matching')).props.onPress(); nodes = await h.settle();
  nodes.find(node => node.type === 'RadioGroup').props.onValueChange('OWNER_CHAIN'); nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'Checkbox' && node.props.label.includes('Notify matching')), false);
  click(nodes, 'Confirm this action'); await h.settle();
  assert.equal(h.calls.at(-1).body.target_visibility, 'OWNER_CHAIN');
  assert.equal(h.calls.at(-1).body.notify_matches, false); h.scheduler.unmount();
});

test('real screen clears private case data on denial and shows a recoverable offline/slow request state', async () => {
  const h = harness({ cases: [record()] }); let nodes = await h.settle();
  h.network(false); nodes = await h.settle(); assert.equal(button(nodes, 'Refresh bookings and cases').props.disabled, true);
  assert.ok(nodes.some(node => text(node).includes('You are offline')));
  h.network(true); nodes = await h.settle(); const waiting = deferred(); h.read(() => waiting.promise);
  click(nodes, 'Refresh bookings and cases'); await h.scheduler.flush(); h.timers.at(-1)(); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('taking longer')));
  waiting.reject({ status: 403 }); nodes = await h.settle();
  assert.equal(nodes.some(node => text(node).includes('Synthetic reason')), false);
  assert.ok(nodes.some(node => text(node).includes('no longer have access'))); h.scheduler.unmount();
});

test('late reads and retained old actions cannot cross account, filter or logout boundaries', async () => {
  const h = harness(); const late = deferred(); h.read(() => late.promise); h.scheduler.render(h.Component); await h.scheduler.flush();
  h.change({ id: 22, role: 'PHARMACIST' }); h.read(() => Promise.resolve(board([]))); await h.settle();
  late.resolve(board([record({ reason: 'Old account private reason' })])); let nodes = await h.settle();
  assert.equal(nodes.some(node => text(node).includes('Old account private reason')), false);
  const oldRefresh = button(nodes, 'Refresh bookings and cases'); const count = h.calls.length; h.expire(); oldRefresh.props.onPress(); await h.scheduler.flush();
  assert.equal(h.calls.length, count);
  h.params.pharmacy_id = 'evil'; nodes = await h.settle(); assert.ok(nodes.some(node => text(node).includes('invalid'))); h.scheduler.unmount();
});

test('invalid case links offer a direct return without reading or changing the invalid selection', async () => {
  const h = harness({ params: { caseId: 'malformed-case', pharmacy_id: '21' } });
  const nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('This booking link is invalid')));
  assert.deepEqual(h.calls, []);
  click(nodes, 'Review my own bookings');
  assert.deepEqual(h.routes, ['/booking-cancellations']);
  assert.deepEqual(h.calls, []);
  h.scheduler.unmount();
});

test('empty and selected-case zero-results states remain explicit without inventing another account case', async () => {
  const h = harness({ initial: { ...board(), bookings: [] }, params: { caseId } }); const nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('unavailable to your current account')));
  assert.equal(h.calls.length, 1); assert.equal(nodes.some(node => text(node).includes('Synthetic reason')), false); h.scheduler.unmount();
});

test('replacement consent uses canonical API, explicit consent and the same UUID on uncertain retry', async () => {
  const h = harness({ referral: true }); let nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm consent').props.disabled, true);
  select(nodes); nodes = await h.settle(); h.write(() => Promise.reject(new Error('Lost response')));
  click(nodes, 'Confirm consent'); nodes = await h.settle(); const first = h.calls.at(-1).body;
  h.write(() => Promise.resolve({ shift_id: 31, applied: true, already_suggested: true, can_consent: true, application_url: '/unused' }));
  click(nodes, 'Confirm consent'); nodes = await h.settle();
  assert.equal(h.calls.at(-1).body.request_key, first.request_key); assert.equal(first.token, token); assert.equal(first.consent, true);
  assert.ok(nodes.some(node => text(node).includes('Your consent is recorded'))); h.scheduler.unmount();
});

test('replacement cannot consent before applying and old-account resolution cannot render its result', async () => {
  const h = harness({ referral: true }); h.read(() => Promise.resolve({ shift_id: 31, applied: false, already_suggested: false, can_consent: false, application_url: 'https://evil.test' }));
  let nodes = await h.settle(); assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Confirm consent'), false);
  click(nodes, 'Review shift'); assert.equal(h.routes.length, 1); assert.match(h.routes[0], /^\/pharmacist\/shifts\/31/);
  const pending = deferred(); h.read(() => pending.promise); click(nodes, 'Refresh invitation'); h.change(null); await h.settle();
  pending.resolve({ shift_id: 31, applied: true, can_consent: true }); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('Sign in'))); assert.equal(nodes.some(node => node.type === 'Checkbox'), false); h.scheduler.unmount();
});

test('manager replacement review targets the case pharmacy and rejects a late account handoff', async () => {
  const h = harness({ cases: [record({ replacement_review_url: '/dashboard/owner/shifts/31' })] });
  h.change({ id: 22, role: 'OWNER' }); let nodes = await h.settle();
  const pending = deferred(); h.handoff(() => pending.promise);
  click(nodes, 'Review suggested replacement');
  assert.equal(h.handoffs[0].targetPharmacyId, 21);
  assert.equal(h.handoffs[0].shiftId, 31);
  assert.equal(h.handoffs[0].canManageShift, true);
  h.expire(); pending.resolve('/admin/shifts/31'); await h.settle();
  assert.equal(h.routes.length, 0); h.scheduler.unmount();
});

test('missing current manager authority cannot navigate a replacement and absent server permission hides the action', async () => {
  const h = harness({ cases: [record({ replacement_review_url: '/dashboard/owner/shifts/31' })] });
  h.handoff(() => Promise.resolve(null)); let nodes = await h.settle();
  click(nodes, 'Review suggested replacement'); nodes = await h.settle();
  assert.equal(h.routes.length, 0);
  assert.ok(nodes.some(node => text(node).includes('unavailable in your current pharmacy role')));
  h.read(() => Promise.resolve(board([record()]))); click(nodes, 'Refresh bookings and cases'); nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Review suggested replacement'), false);
  h.scheduler.unmount();
});

test('canonical invoice navigation selects the authorized issued or received workspace and fences logout', async () => {
  for (const [invoice_workspace, expected] of [['issued', '/finance?invoice=17'], ['received', '/finance/received/17']]) {
    const h = harness({ cases: [record({ invoice_id: 17, invoice_workspace })] }); const nodes = await h.settle();
    click(nodes, 'Review cancellation invoice'); assert.equal(h.routes[0], expected);
    h.expire(); click(nodes, 'Review cancellation invoice'); assert.equal(h.routes.length, 1); h.scheduler.unmount();
  }
  const h = harness({ cases: [record({ invoice_id: 17 })] }); const nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Review cancellation invoice'), false);
  h.scheduler.unmount();
});

test('replacement navigation requires positive integer case target IDs even when a server link is present', async () => {
  for (const ids of [{ shift_id: null }, { pharmacy_id: null }, { shift_id: 0 }, { pharmacy_id: -1 }, { shift_id: '31' }, { pharmacy_id: 1.5 }]) {
    const h = harness({ cases: [record({ replacement_review_url: '/dashboard/owner/shifts/31', ...ids })] });
    const nodes = await h.settle();
    assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Review suggested replacement'), false);
    assert.equal(h.handoffs.length, 0); h.scheduler.unmount();
  }
});

test('real screen and shared handoff select pharmacy B instead of a previously selected pharmacy A', async () => {
  const h = harness({ realHandoff: true, cases: [record({ replacement_review_url: '/dashboard/admin/21/shifts/31' })] });
  h.change({ id: 22, role: 'PHARMACY_MANAGER', admin_assignments: [
    { id: 1, pharmacy_id: 99, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] },
    { id: 2, pharmacy_id: 21, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] },
  ] });
  let nodes = await h.settle(); click(nodes, 'Review suggested replacement'); await h.settle();
  assert.deepEqual(h.selections, [{ account: 22, assignmentId: 2 }]);
  assert.deepEqual(h.routes, ['/admin/shifts/31']);
  h.read(() => Promise.resolve(board([record({ pharmacy_id: 123, replacement_review_url: '/dashboard/admin/123/shifts/31' })])));
  click(nodes, 'Refresh bookings and cases'); nodes = await h.settle();
  click(nodes, 'Review suggested replacement'); nodes = await h.settle();
  assert.equal(h.selections.length, 1); assert.equal(h.routes.length, 1);
  assert.ok(nodes.some(node => text(node).includes('unavailable in your current pharmacy role')));
  h.scheduler.unmount();
});

test('manager approval uses server-required attestation and a reason, preserving request identity after interrupted response', async () => {
  const h = harness({ cases: [record({ state: 'awaiting_approval', can_review_worker_request: true, approval_requires_attestation: true })] });
  h.change({ id: 22, role: 'OWNER' }); let nodes = await h.settle();
  click(nodes, 'Approve worker cancellation'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  input(nodes, 'Message for the other party and support', 'Confirmed the selected work was not performed'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  nodes.find(node => node.type === 'Checkbox' && node.props.label.includes('has not performed')).props.onPress(); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, false);
  h.write(() => Promise.reject(new Error('Connection interrupted after approval')));
  click(nodes, 'Confirm this action'); nodes = await h.settle(); const first = h.calls.at(-1).body;
  assert.equal(first.action, 'approve_worker'); assert.equal(first.attested, true); assert.equal('evidence' in first, false);
  h.write(() => Promise.resolve(record({ state: 'cancelled', actions: [{ id: 2, kind: 'approved', created_at: '2030-01-01T00:00:00Z', summary: 'Approved by manager' }] })));
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  assert.equal(h.calls.at(-1).body.request_key, first.request_key);
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Confirm this action'), false); h.scheduler.unmount();
});

test('worker withdrawal keeps the confirmed-booking explanation and cannot expose manager self-approval', async () => {
  const h = harness({ cases: [record({ state: 'awaiting_approval', can_withdraw_worker_request: true })] });
  h.change({ id: 11, role: 'OWNER' }); let nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'Button' && ['Approve worker cancellation', 'Decline worker cancellation'].includes(text(node))), false);
  click(nodes, 'Withdraw cancellation request'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('keeps the booking confirmed')));
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  input(nodes, 'Message for the other party and support', 'I can attend as booked'); nodes = await h.settle();
  click(nodes, 'Confirm this action'); await h.settle();
  assert.equal(h.calls.at(-1).body.action, 'withdraw_worker'); assert.equal('attested' in h.calls.at(-1).body, false);
  h.scheduler.unmount();
});

test('pharmacy-initiated cancellation still displays approved positive worker pay and confirms directly', async () => {
  const initial = board(); initial.bookings[0] = { ...initial.bookings[0], party: 'pharmacy', parties: ['pharmacy'] };
  const h = harness({ initial }); h.change({ id: 22, role: 'OWNER' });
  h.write(() => Promise.resolve({ ...preview, party: 'pharmacy', fee_recipient: 'worker', fee_amount: '32.00',
    occurrences: [{ ...occurrence, fee_amount: '32.00', fee_percent: 5 }], manager_approval_required: false }));
  let nodes = await h.settle(); select(nodes); nodes = await h.settle();
  input(nodes, 'Reason for the other party and support', 'Pharmacy needs to cancel'); nodes = await h.settle();
  click(nodes, 'Review fees and affected work'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('$32.00')));
  assert.ok(nodes.some(node => text(node).includes('Recipient: booked worker')));
  assert.ok(nodes.some(node => text(node).includes('Platform booking-fee refunds are separate.')));
  assert.ok(button(nodes, 'Confirm cancellation')); h.scheduler.unmount();
});

test('native case copy keeps review status and hides refund wording from the booked worker', async () => {
  for (const user of [{ id: 11, role: 'OWNER' }, { id: 22, role: 'OWNER' }, { id: 23, role: 'PHARMACY_MANAGER' }]) {
    const h = harness({ cases: [record({ fee_state: 'review', platform_remedy: '' })] });
    h.change(user);
    const nodes = await h.settle();
    assert.ok(nodes.some(node => text(node).includes('A financial review remains open')));
    assert.ok(nodes.some(node => text(node).includes('Workers do not pay a monetary cancellation penalty')));
    if (user.id === 11) assert.ok(nodes.every(node => !/refund/i.test(text(node))));
    else {
      assert.ok(nodes.some(node => text(node).includes('platform refund or replacement are handled separately')));
      assert.ok(nodes.some(node => text(node).includes('This status does not confirm a refund or an amended invoice.')));
    }
    h.scheduler.unmount();
  }
});

test('no-show reply collects the supported shared message without suggesting unsupported private evidence', async () => {
  const h = harness({ cases: [record({ kind: 'no_show', state: 'no_show_reported', can_respond: true })] });
  let nodes = await h.settle(); click(nodes, 'Respond to no-show report'); nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'TextInput' && node.props.label.includes('Private supporting evidence')), false);
  input(nodes, 'Message for the other party and support', 'I arrived and contacted the pharmacy'); nodes = await h.settle();
  click(nodes, 'Confirm this action'); await h.settle();
  assert.equal(h.calls.at(-1).body.message, 'I arrived and contacted the pharmacy');
  assert.equal('evidence' in h.calls.at(-1).body, false); h.scheduler.unmount();
});

const remainingWindow = { original_assignment_id: 71, original_slot_id: 51, start_at: occurrence.start_at,
  end_at: occurrence.end_at, timezone: occurrence.timezone, reason: null };
const remainingAttestation = 'I confirm this future window is the work still needing replacement';
async function enterRemaining(h) {
  let nodes = await h.settle(); click(nodes, 'Prepare remaining work for replacement'); nodes = await h.settle();
  nodes.find(node => node.type === 'GuardedDatePicker').props.onConfirm({ date: new Date('2030-01-03T12:00:00') }); nodes = await h.settle();
  nodes.find(node => node.type === 'GuardedTimePicker').props.onConfirm({ hours: 11, minutes: 15 }); nodes = await h.settle();
  input(nodes, 'Remaining unpaid break minutes', '0');
  nodes.find(node => node.type === 'Checkbox' && node.props.label === remainingAttestation).props.onPress();
  return h.settle();
}

test('native remaining-work preparation uses explicit guarded pharmacy date/time, break and attestation', async () => {
  const h = harness({ cases: [record({ can_prepare_remaining: true, remaining_work: remainingWindow })] });
  let nodes = await h.settle(); click(nodes, 'Prepare remaining work for replacement'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  assert.equal(nodes.find(node => node.type === 'TextInput' && node.props.label === 'Remaining unpaid break minutes').props.value, '');
  assert.ok(nodes.some(node => text(node).includes('Australia/Sydney')));
  nodes.find(node => node.type === 'GuardedDatePicker').props.onConfirm({ date: new Date('2030-01-03T12:00:00') }); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  nodes.find(node => node.type === 'GuardedTimePicker').props.onConfirm({ hours: 11, minutes: 15 }); nodes = await h.settle();
  input(nodes, 'Remaining unpaid break minutes', '0'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm this action').props.disabled, true);
  nodes.find(node => node.type === 'Checkbox' && node.props.label === remainingAttestation).props.onPress(); nodes = await h.settle();
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  assert.deepEqual(h.calls.find(row => row.method === 'POST').body, { action: 'prepare_remaining', remaining_start_at: '2030-01-03T00:15:00.000Z',
    remaining_unpaid_break_minutes: 0, attested: true, request_key: 'uuid-1' });
  h.scheduler.unmount();
  const forbidden = harness({ cases: [record({ can_prepare_remaining: false, remaining_work: remainingWindow })] });
  assert.equal((await forbidden.settle()).some(node => node.type === 'Button' && text(node) === 'Prepare remaining work for replacement'), false);
  forbidden.scheduler.unmount();
});

test('native uncertain preparation restores immutable pending fields after empty and changed-eligibility reads', async () => {
  const h = harness({ cases: [record({ can_prepare_remaining: true, remaining_work: remainingWindow })] });
  let nodes = await enterRemaining(h);
  const oldTime = nodes.find(node => node.type === 'GuardedTimePicker').props.onConfirm;
  h.write(() => Promise.reject(new Error('response lost'))); click(nodes, 'Confirm this action'); nodes = await h.settle();
  const sent = h.calls.find(row => row.method === 'POST').body;
  oldTime({ hours: 12, minutes: 45 }); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).replace(/\s+/g, ' ').includes('Remaining work time: 11:15')));
  assert.equal(nodes.find(node => node.type === 'TextInput' && node.props.label === 'Remaining unpaid break minutes').props.disabled, true);
  h.read(() => Promise.resolve(board([]))); click(nodes, 'Refresh bookings and cases'); nodes = await h.settle();
  h.read(() => Promise.resolve(board([record({ can_prepare_remaining: false, remaining_work: null })])));
  click(nodes, 'Refresh bookings and cases'); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('request is unconfirmed')));
  assert.equal(button(nodes, 'Confirm this action').props.disabled, false);
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  assert.deepEqual(h.calls.filter(row => row.method === 'POST').at(-1).body, sent);
  h.read(() => Promise.resolve(board([record({ can_prepare_remaining: false, replacement_occurrences: [{ id: 2, original_assignment_id: 71, slot_id: 52,
    date: '2030-01-03', start_at: sent.remaining_start_at, end_at: occurrence.end_at, timezone: occurrence.timezone, unpaid_break_minutes: 0, request_key: sent.request_key }] })])));
  click(nodes, 'Refresh bookings and cases'); nodes = await h.settle();
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Confirm this action'), false);
  assert.ok(nodes.some(node => text(node).replace(/\s+/g, ' ').includes('Unpaid break: 0 minutes'))); h.scheduler.unmount();
});

test('native remaining-work picker and confirmation callbacks cannot survive account or session replacement', async () => {
  for (const change of [h => h.change({ id: 22, role: 'PHARMACIST' }), h => h.expire()]) {
    const h = harness({ cases: [record({ can_prepare_remaining: true, remaining_work: remainingWindow })] });
    let nodes = await enterRemaining(h);
    const oldDate = nodes.find(node => node.type === 'GuardedDatePicker').props.onConfirm;
    const oldTime = nodes.find(node => node.type === 'GuardedTimePicker').props.onConfirm;
    const confirm = button(nodes, 'Confirm this action').props.onPress;
    change(h); nodes = await h.settle(); oldDate({ date: new Date('2030-01-03T12:00:00') }); oldTime({ hours: 12, minutes: 45 }); confirm(); await h.settle();
    assert.equal(h.calls.filter(row => row.method === 'POST').length, 0); h.scheduler.unmount();
  }
});

test('native remaining-work form refuses missing, fractional and work-length unpaid breaks', async () => {
  const h = harness({ cases: [record({ can_prepare_remaining: true, remaining_work: remainingWindow })] });
  let nodes = await enterRemaining(h);
  for (const value of ['', '-1', '0.5', '345']) {
    input(nodes, 'Remaining unpaid break minutes', value); nodes = await h.settle();
    assert.equal(button(nodes, 'Confirm this action').props.disabled, true, value); click(nodes, 'Confirm this action');
  }
  assert.equal(h.calls.filter(row => row.method === 'POST').length, 0); h.scheduler.unmount();
});

test('native case keeps the platform refund quote separate from worker pay and retries without an amount', async () => {
  const eligible = record({ initiator: 'pharmacy', can_request_remedy: true, available_remedies: ['refund'],
    platform_booking_fee_refund_amount_cents: 2000, fee_amount: '48.00',
    snapshot: { ...preview, party: 'pharmacy', fee_amount: '48.00', fee_recipient: 'worker' } });
  const owner = { id: 12, role: 'OWNER' };
  const h = harness({ cases: [eligible] }); h.change(owner);
  let nodes = await h.settle();
  assert.ok(nodes.some(node => /Worker cancellation pay\s*:\s*\$48\.00/.test(text(node))));
  click(nodes, 'Request platform refund'); nodes = await h.settle();
  assert.ok(nodes.some(node => /\$20\.00\s*AUD is a partial refund of the platform booking fee/.test(text(node))));
  assert.ok(nodes.some(node => text(node).includes('does not change any worker cancellation pay or invoice')));
  assert.equal(h.calls.some(row => row.method === 'POST'), false);
  h.write(() => Promise.reject(new Error('uncertain connection')));
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  const request = h.calls.at(-1).body;
  assert.deepEqual(request, { action: 'refund', request_key: 'uuid-1' });
  h.write(() => Promise.resolve({ ...eligible, can_request_remedy: false, available_remedies: [],
    platform_booking_fee_refund_amount_cents: undefined, platform_remedy: 'refund_pending' }));
  click(nodes, 'Confirm this action'); nodes = await h.settle();
  assert.deepEqual(h.calls.at(-1).body, request);
  assert.ok(nodes.some(node => text(node).includes('refund pending')));
  assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Request platform refund'), false);
  h.scheduler.unmount();
  for (const changes of [{ platform_booking_fee_refund_amount_cents: undefined },
    { platform_booking_fee_refund_amount_cents: 0 }, { platform_booking_fee_refund_amount_cents: '2000' },
    { can_request_remedy: false }, { available_remedies: [] }]) {
    const read = harness({ cases: [{ ...eligible, ...changes }] }); read.change(owner);
    const current = await read.settle();
    assert.equal(current.some(node => node.type === 'Button' && text(node) === 'Request platform refund'), false);
    read.scheduler.unmount();
  }
});

test('focused native no-show report stays on the selected posting and waits for explicit submit', async () => {
  const eligible = { ...board().bookings[0], party: 'pharmacy', parties: ['pharmacy'], can_cancel: false, can_report_no_show: true };
  const h = harness({ params: { pharmacy_id: '21', shift_id: '31', intent: 'report_no_show' },
    initial: { ...board(), bookings: [eligible, { ...eligible, assignment_id: 72, shift_id: 32 }] } });
  let nodes = await h.settle();
  assert.equal(h.calls[0].path, '/booking-cancellations/?pharmacy_id=21&shift_id=31&intent=report_no_show');
  assert.equal(bookingChoices(nodes).length, 1);
  assert.ok(nodes.some(node => text(node).includes('missing clock-in does not establish')));
  assert.equal(h.calls.length, 1);
  select(nodes); nodes = await h.settle();
  assert.equal(nodes.filter(node => node.type === 'RadioGroup').length, 0);
  input(nodes, 'Reason for the other party and support', 'Confirmed actual non-attendance.');
  nodes = await h.settle();
  click(nodes, 'Review no-show report'); nodes = await h.settle();
  assert.deepEqual(h.calls[1].body, { assignment_ids: [71], kind: 'no_show', party: 'pharmacy' });
  click(nodes, 'Submit no-show report'); nodes = await h.settle();
  assert.equal(h.calls[2].body.kind, 'no_show');
  assert.ok(nodes.some(node => text(node).includes('worker has 48 hours to respond')));
  h.scheduler.unmount();
});

test('native confirmed booking preview has a direct reason recovery path with no implicit write', async t => {
  const fixture = board();
  fixture.bookings[0].pharmacy_name = 'West River Community Pharmacy and Compounding Centre';
  fixture.bookings[0].worker_name = 'Alexandra M. Stevenson';
  const h = harness({ initial: fixture }); t.after(h.scheduler.unmount);
  let nodes = await h.settle();
  assert.match(bookingChoices(nodes)[0].props.accessibilityLabel, /West River.*Alexandra.*Australia\/Sydney/);
  assert.equal(bookingChoices(nodes)[0].props.accessibilityState.checked, false);
  assert.equal(bookingChoices(nodes)[0].props['aria-checked'], false);
  assert.ok(nodes.some(node => node.type === 'Text' && text(node) === 'Select'));
  assert.match(bookingChoices(nodes)[0].props.accessibilityLabel, /Thu, 3 Jan 2030 · 9:00\s+am to 5:00\s+pm AEDT/);
  select(nodes); nodes = await h.settle();
  assert.equal(bookingChoices(nodes)[0].props.accessibilityState.checked, true);
  assert.equal(bookingChoices(nodes)[0].props['aria-checked'], true);
  assert.ok(nodes.some(node => node.type === 'Text' && text(node) === 'Selected'));
  click(nodes, 'Review fees and affected work'); nodes = await h.settle();
  assert.ok(nodes.some(node => node.props.accessibilityRole === 'header' && text(node) === 'Review before confirming'));
  assert.ok(nodes.some(node => node.props.accessibilityRole === 'header' && text(node) === 'Manager approval required'));
  assert.equal(button(nodes, 'Send cancellation request').props.disabled, true);
  let focus = 0;
  nodes.find(node => node.type === 'TextInput' && node.props.label === 'Reason for the other party and support').props.ref.current = { focus: () => focus++ };
  click(nodes, 'Add a reason before sending');
  assert.equal(focus, 1);
  assert.equal(h.calls.filter(row => row.path === '/shifts/31/cancellations/').length, 0);
  input(nodes, 'Reason for the other party and support', 'Synthetic reason supplied');
  nodes = await h.settle();
  assert.equal(button(nodes, 'Send cancellation request').props.disabled, false);
  assert.equal(nodes.some(node => node.props.label === 'Add a reason before sending'), false);
});

test('native booking selection preserves both pharmacy calendar dates and both offsets when they differ', async t => {
  const fixture = board();
  fixture.bookings[0] = { ...fixture.bookings[0], start_at: '2030-04-06T22:00:00+11:00', end_at: '2030-04-07T06:00:00+10:00' };
  const h = harness({ initial: fixture }); t.after(h.scheduler.unmount);
  const nodes = await h.settle();
  assert.match(bookingChoices(nodes)[0].props.accessibilityLabel, /Sat, 6 Apr 2030, 10:00 pm AEDT to Sun, 7 Apr 2030, 6:00 am AEST/);
});

test('expired and malformed replacement links go to bookings without retrying or submitting consent', async () => {
  const h = harness({ referral: true });
  h.read(() => Promise.reject({ status: 404, message: 'Synthetic original diagnostic' }));
  let nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('Invitation unavailable')));
  assert.ok(!nodes.some(node => text(node).includes('Synthetic original diagnostic')));
  assert.ok(!nodes.some(node => node.type === 'Button' && ['Refresh invitation', 'Confirm consent'].includes(text(node))));
  h.resume(); await h.settle();
  click(nodes, 'Open my bookings');
  assert.deepEqual(h.routes, ['/booking-cancellations']);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].method, 'GET');
  h.scheduler.unmount();

  const invalid = harness({ referral: true, params: { token: 'incomplete' } });
  nodes = await invalid.settle(); click(nodes, 'Open my bookings');
  assert.deepEqual(invalid.routes, ['/booking-cancellations']);
  assert.deepEqual(invalid.calls, []);
  invalid.scheduler.unmount();
});

test('replacement invitation reloads the same link after reconnecting, without granting consent', async () => {
  const h = harness({ referral: true, online: false });
  let nodes = await h.settle();
  assert.equal(button(nodes, 'Refresh invitation').props.disabled, true);
  assert.deepEqual(h.calls, []);
  h.network(true);
  nodes = await h.settle();
  assert.equal(button(nodes, 'Refresh invitation').props.disabled, false);
  click(nodes, 'Refresh invitation'); nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm consent').props.disabled, true);
  assert.deepEqual(h.calls, [{ path: '/booking-cancellation-referral/?token=' + encodeURIComponent(token), method: 'GET', body: undefined }]);
  h.scheduler.unmount();
});
