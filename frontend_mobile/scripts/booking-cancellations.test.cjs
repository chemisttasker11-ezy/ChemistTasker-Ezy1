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
  fee_amount: '0.00', super_amount: '0.00', fee_recipient: 'none', policy_version: 'synthetic', preview_token: 'current-fee-preview' };
const record = (values = {}) => ({ id: caseId, shift_id: 31, pharmacy_id: 21, worker_id: 11, kind: 'cancel', state: 'cancelled', reason: 'Synthetic reason', initiator: 'worker',
  snapshot: preview, fee_amount: '0.00', fee_state: 'assessed', incident_state: 'pending', platform_remedy: 'not_requested', cancelled_at: '2030-01-01T00:00:00Z',
  created_at: '2030-01-01T00:00:00Z', response_due_at: null, appeal_until: null, support_due_at: null, resolution_summary: '',
  can_agree: false, can_respond: false, can_dispute: false, can_appeal: false, can_invoice: false, can_request_remedy: false,
  can_release_no_show: false, can_waive_replacement: false, can_decline_replacement: false, available_remedies: [], repost_audiences: [], invoice_id: null,
  referral_url: null, replacement_worker_id: null, replacement_review_url: null, invoice_workspace: null, actions: [], ...values });
const board = (cases = []) => ({ cases, bookings: [{ ...occurrence, pharmacy_id: 21, worker_id: 11, party: 'worker', parties: ['worker'], can_cancel: true, can_report_no_show: false }],
  reliability: { qualifying_incidents: 0, warning_active: false, warning_since: null, clears_at: null, pending_reviews: 0, restriction: null } });

function harness({ referral = false, cases = [], initial = board(cases), params = {}, online = true } = {}) {
  const scheduler = createHookScheduler(), calls = [], routes = [], shares = [], timers = [], handoffs = [];
  let user = { id: 11, role: 'PHARMACIST' }, generation = 1, uuid = 0, networkListener, appListener;
  let read = () => Promise.resolve(referral ? { shift_id: 31, application_url: '/unused', applied: true, already_suggested: false, can_consent: true } : initial);
  let write = (path, body) => Promise.resolve(path.includes('cancellation-preview') ? { ...preview, kind: body.kind } : record({ kind: body.kind || 'cancel' }));
  let handoff = () => Promise.resolve('/admin/shifts/31');
  const transport = { fetchApi(path, options = {}) { const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, method: options.method || 'GET', body }); return options.method === 'POST' ? write(path, body) : read(path); } };
  const core = load('../shared-core/src/domains/shifts/cancellations.ts', { '../../transport/application': transport },
    { setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {} });
  const common = { react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value }, Share: { share: value => { shares.push(value); return Promise.resolve(); } }, AppState: { addEventListener: (_name, fn) => { appListener = fn; return { remove() {} }; } } },
    '@react-native-community/netinfo': { addEventListener: fn => { networkListener = fn; fn({ isConnected: online, isInternetReachable: online }); return () => {}; } },
    'expo-crypto': { randomUUID: () => `uuid-${++uuid}` }, 'expo-router': { useLocalSearchParams: () => referral ? { token, ...params } : params,
      useRouter: () => ({ push: value => routes.push(value), replace: value => routes.push(value), back() {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'CardContent' }), Checkbox: { Item: 'Checkbox' },
      RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' }, Text: 'Text', TextInput: 'TextInput' },
    '@chemisttasker/shared-core': core, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/context/AuthContext': { useAuth: () => ({ user, isLoading: false, hasCapability: () => true }) }, '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/constants/tokens': { colors: { pageBg: '#fff', border: '#ddd', status: { red: { fg: '#b00' } } }, space: { lg: 24, md: 16, '3xl': 48 } },
    '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
    '@/roles/shared/shifts/publicShiftRoute': { resolvePublicShiftHandoffRoute: options => { handoffs.push(options); return handoff(options); } },
  };
  const Component = load(`features/cancellations/${referral ? 'ReplacementReferralScreen' : 'BookingCancellationsScreen'}.tsx`, common).default;
  return { scheduler, Component, calls, routes, shares, timers, handoffs, handoff: fn => { handoff = fn; }, settle: () => scheduler.settle(Component),
    read: fn => { read = fn; }, write: fn => { write = fn; }, change: value => { user = value; }, expire: () => { generation++; },
    network: value => networkListener({ isConnected: value, isInternetReachable: value }), resume: () => appListener?.('active'), params };
}
const button = (nodes, label) => { const row = nodes.find(node => node.type === 'Button' && text(node) === label); assert.ok(row, label); return row; };
const click = (nodes, label) => button(nodes, label).props.onPress();
const input = (nodes, label, value) => nodes.find(node => node.type === 'TextInput' && node.props.label === label).props.onChangeText(value);
const select = nodes => nodes.find(node => node.type === 'Checkbox').props.onPress();

test('actual native screen previews the chosen occurrences and suppresses duplicate confirmations', async () => {
  const h = harness(); let nodes = await h.settle(); select(nodes); nodes = await h.settle();
  input(nodes, 'Reason for the other party and support', 'Cannot attend'); nodes = await h.settle();
  click(nodes, 'Review fees and affected work'); nodes = await h.settle();
  assert.deepEqual(h.calls.at(-1).body, { assignment_ids: [71], kind: 'cancel', party: 'worker' });
  assert.ok(nodes.some(node => text(node).includes('$0.00')));
  assert.ok(nodes.some(node => text(node).includes('Workers do not pay a monetary cancellation penalty')));
  const pending = deferred(); h.write(() => pending.promise);
  const confirm = button(nodes, 'Confirm cancellation'); confirm.props.onPress(); confirm.props.onPress();
  assert.equal(h.calls.filter(row => row.path === '/shifts/31/cancellations/').length, 1);
  assert.equal(h.calls.at(-1).body.preview_token, 'current-fee-preview');
  pending.resolve(record()); nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('The cancellation is recorded.'))); h.scheduler.unmount();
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

test('empty and selected-case zero-results states remain explicit without inventing another account case', async () => {
  const h = harness({ initial: { ...board(), bookings: [] }, params: { caseId } }); const nodes = await h.settle();
  assert.ok(nodes.some(node => text(node).includes('unavailable to your current account')));
  assert.equal(h.calls.length, 1); assert.equal(nodes.some(node => text(node).includes('Synthetic reason')), false); h.scheduler.unmount();
});

test('replacement consent uses canonical API, explicit consent and the same UUID on uncertain retry', async () => {
  const h = harness({ referral: true }); let nodes = await h.settle();
  assert.equal(button(nodes, 'Confirm replacement consent').props.disabled, true);
  select(nodes); nodes = await h.settle(); h.write(() => Promise.reject(new Error('Lost response')));
  click(nodes, 'Confirm replacement consent'); nodes = await h.settle(); const first = h.calls.at(-1).body;
  h.write(() => Promise.resolve({ shift_id: 31, applied: true, already_suggested: true, can_consent: true, application_url: '/unused' }));
  click(nodes, 'Confirm replacement consent'); nodes = await h.settle();
  assert.equal(h.calls.at(-1).body.request_key, first.request_key); assert.equal(first.token, token); assert.equal(first.consent, true);
  assert.ok(nodes.some(node => text(node).includes('Your consent is recorded'))); h.scheduler.unmount();
});

test('replacement cannot consent before applying and old-account resolution cannot render its result', async () => {
  const h = harness({ referral: true }); h.read(() => Promise.resolve({ shift_id: 31, applied: false, already_suggested: false, can_consent: false, application_url: 'https://evil.test' }));
  let nodes = await h.settle(); assert.equal(nodes.some(node => node.type === 'Button' && text(node) === 'Confirm replacement consent'), false);
  click(nodes, 'Review shift and apply'); assert.equal(h.routes.length, 1); assert.match(h.routes[0], /^\/pharmacist\/shifts\/31/);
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
