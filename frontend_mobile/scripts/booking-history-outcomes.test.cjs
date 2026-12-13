// Mount the two real History screens and their shared Expo outcome list.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, deferred, jsx, load } = require('./m4-notification-harness.cjs');

const caseId = '7bc87dd4-0116-490d-9f0c-76d9fdda6140';
const asPlain = value => JSON.parse(JSON.stringify(value));
const receipt = (outcome, extra = {}) => ({
  key: outcome, outcome, state: null, workDates: ['2026-12-02'], pharmacyName: 'Synthetic pharmacy',
  workerName: 'Synthetic worker', caseId: null, ...extra,
});
const page = (results = [], next = null) => ({ results, next });
const label = row => typeof row === 'string' ? row
  : Array.isArray(row) ? row.map(label).join(' ')
  : row && typeof row === 'object' ? label(row.props?.children) : '';
const copy = rows => rows.filter(row => row.type === 'Text').map(label).join('\n');

function mount(side) {
  const hooks = createHookScheduler();
  const worker = side === 'worker';
  const scope = {
    user: { id: 17, role: worker ? 'PHARMACIST' : 'OWNER' }, session: 1,
    site: worker ? null : 42, workspace: worker ? 'platform' : null, canManage: true, ready: true,
    rosterSites: new Set([42, 43]),
  };
  const requests = [], responses = [], routes = [];
  const worked = { id: 55, pharmacyDetail: { id: 42, name: 'Completed pharmacy' }, canCopyForNewPost: true };
  const core = {
    fetchBookingHistoryOutcomes: args => {
      requests.push(asPlain(args));
      if (!responses.length) return Promise.reject(new Error('Unexpected request'));
      const next = responses.shift();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    fetchHistoryShifts: async () => [worked], fetchMyHistoryShifts: async () => [worked],
    fetchRatingsSummaryService: async () => null,
  };
  const visibleDialog = props => props.visible ? jsx('Dialog', props) : null;
  Object.assign(visibleDialog, { Content: 'Dialog.Content', Actions: 'Dialog.Actions', Title: 'Dialog.Title' });
  const flatList = props => jsx('OutcomeList', { ...props, ListEmptyComponent: props.data.length ? undefined : props.ListEmptyComponent, children: [
    ...props.data.map((item, index) => props.renderItem({ item, index })),
  ] });
  const scopeHook = () => ({
    persona: worker ? (scope.user.role === 'OTHER_STAFF' ? 'otherstaff' : 'pharmacist') : 'owner',
    canManageShifts: scope.canManage, ready: scope.ready, scopedPharmacyId: worker ? null : scope.site,
    workspace: scope.workspace, scopeKey: [scope.user.id, scope.site, scope.workspace].join(':'),
  });
  const common = {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { FlatList: flatList, View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
      RefreshControl: 'RefreshControl', StyleSheet: { create: styles => styles } },
    'expo-router': { useFocusEffect: hooks.useFocusEffect, useRouter: () => ({ push: route => routes.push(asPlain(route)) }) },
    '@/context/AuthContext': { useAuth: () => ({ user: scope.user, isLoading: false, hasCapability: (capability, id) => capability === 'MANAGE_ROSTER' && scope.rosterSites.has(id) }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: scope.site }) },
    '@/utils/authSession': { getSessionGeneration: () => scope.session },
    '@/components/ui/Dialog': { Dialog: visibleDialog },
    'react-native-paper': { Text: 'Text', Button: 'Button', Dialog: visibleDialog, Portal: 'Portal', Snackbar: 'Snackbar', TextInput: 'TextInput' },
    '@/components/ui': { ContentState: 'ContentState' }, '@/components/ui/Button': { Button: 'Button' }, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'Selector' }, 'lucide-react-native': {},
    '@chemisttasker/shared-core': core, '@/constants/tokens': { colors: { status: { amber: {} } }, font: { outfit: {}, inter: {} }, radius: {}, space: {}, touch: { min: 44 } },
    './useShiftSurface': { useShiftSurface: scopeHook },
    './ConfirmedShiftsView': { filterShiftsByPharmacy: (shifts, id) => id == null ? shifts : shifts.filter(row => row.pharmacyDetail.id === id) },
    './OwnerAssignedShiftBoard': { __esModule: true, default: 'AssignedBoard' }, './WorkerProfileDialog': { WorkerProfileDialog: 'WorkerProfile' },
    '@/features/ratings/PharmacyWorkerBlockControl': { __esModule: true, default: 'WorkerBlockControl' },
    './WorkerBookedShifts': { BookedShiftsState: 'CompletedEmpty', PharmacyDetailsDialog: 'CompletedDetails',
      WorkerBookedShiftCard: props => jsx('CompletedCard', { ...props, children: props.actions }) },
    './historyShiftCopyRoute': load('roles/shared/shifts/historyShiftCopyRoute.ts', {}),
    './shiftsScreenLogic': { createInitialRatingState: target => ({ target }), isRatingSaveDisabled: () => true },
  };
  const root = 'roles/shared/shifts/';
  common['./BookingHistoryOutcomes'] = load(root + 'BookingHistoryOutcomes.tsx', common);
  common['./HistoryShiftsView'] = load(root + 'HistoryShiftsView.tsx', common);
  const Screen = worker ? load(root + 'WorkerHistoryShiftsView.tsx', common).default : common['./HistoryShiftsView'].default;
  const render = () => jsx(Screen, worker
    ? { invoiceRoute: scope.user.role === 'OTHER_STAFF' ? '/otherstaff/invoice/new' : '/pharmacist/invoice/new' } : {});
  const settle = () => hooks.settle(render);
  const focus = async () => { await settle(); hooks.focus(); return settle(); };
  const select = async (value = 'outcomes') => {
    const control = (await settle()).find(row => row.type === 'Selector');
    assert.ok(control, 'History selector should be visible');
    control.props.onValueChange(value);
    return settle();
  };
  return { scope, requests, responses, routes, settle, focus, select, blur: hooks.blur, unmount: hooks.unmount };
}

function buttons(rows, title) { return rows.filter(row => row.type === 'Button' && (row.props.label || label(row)) === title); }
function press(rows, title) {
  const [control] = buttons(rows, title);
  assert.ok(control, 'Missing visible button: ' + title);
  control.props.onPress();
}
const listKeys = rows => Array.from(rows.find(row => row.type === 'OutcomeList')?.props.data ?? [], row => row.key);

test('pharmacy History keeps worked actions separate and shows scoped, truthful receipts', async () => {
  const h = mount('pharmacy');
  const initial = await h.focus();
  const board = initial.find(row => row.type === 'AssignedBoard');
  assert.equal(board?.props.shifts[0].id, 55);
  assert.equal(board.props.canCopyShift(board.props.shifts[0]), true);
  assert.deepEqual(h.requests, [], 'existing shift history is the default');
  h.responses.push(page([
    receipt('offer_expired', { caseId }), receipt('cancelled', { caseId, reason: 'PRIVATE REASON' }),
    receipt('no_show_reported'), receipt('no_show_confirmed'), receipt('no_show_dismissed'), receipt('no_show_reviewed'),
  ]));
  const rows = await h.select();
  assert.deepEqual(h.requests, [{ side: 'pharmacy', pharmacyId: 42 }]);
  for (const status of ['Offer expired', 'No booking confirmed', 'Cancelled', 'No-show reported', 'Awaiting review',
    'No-show confirmed', 'No-show report dismissed', 'No-show report reviewed', '2 Dec 2026', 'Synthetic worker']) assert.ok(copy(rows).includes(status), status);
  assert.doesNotMatch(copy(rows), /PRIVATE REASON/);
  assert.ok(!rows.some(row => row.type === 'AssignedBoard'));
  assert.equal(buttons(rows, 'View booking case').length, 1, 'expired offers are never booking cases');
  press(rows, 'View booking case');
  assert.deepEqual(h.routes, [{ pathname: '/booking-cancellations', params: { caseId, pharmacy_id: '42' } }]);
  assert.ok((await h.select('history')).some(row => row.type === 'AssignedBoard'));
  h.unmount();
});

test('worker account outcomes distinguish slow loading, and do not turn outcomes into work or disclose names not needed there', async () => {
  const h = mount('worker');
  const initial = await h.focus();
  assert.ok(initial.some(row => row.type === 'CompletedCard'));
  assert.equal(buttons(initial, 'Create invoice').length, 1);
  assert.equal(buttons(initial, 'Rate pharmacy').length, 1);
  const pending = deferred();
  h.responses.push(pending.promise);
  const loading = await h.select();
  assert.ok(loading.some(row => row.type === 'Spinner'));
  assert.doesNotMatch(copy(loading), /No booking outcomes yet/);
  pending.resolve(page([
    receipt('offer_expired', { pharmacyName: 'PRIVATE EXPIRED PHARMACY', workerName: 'UNNEEDED NAME', workDates: ['bad input', '2026-12-02'] }),
    receipt('no_show_dismissed', { caseId }),
  ]));
  const rows = await h.settle();
  assert.deepEqual(h.requests, [{ side: 'worker' }]);
  assert.match(copy(rows), /Past outcomes for your account/);
  assert.match(copy(rows), /Offer expired\nNo booking confirmed/);
  assert.match(copy(rows), /2 Dec 2026/);
  assert.doesNotMatch(copy(rows), /UNNEEDED NAME|PRIVATE EXPIRED PHARMACY|bad input/);
  assert.equal(buttons(rows, 'Create invoice').length, 0);
  assert.equal(buttons(rows, 'Rate pharmacy').length, 0);
  press(rows, 'View booking case');
  assert.deepEqual(h.routes, [{ pathname: '/booking-cancellations', params: { caseId } }]);
  h.unmount();
});

test('a site-specific internal worker History does not request or show account-wide outcomes', async () => {
  const h = mount('worker');
  h.scope.user.role = 'OTHER_STAFF';
  h.scope.workspace = 'internal';
  h.scope.site = 42;
  const rows = await h.focus();
  assert.ok(rows.some(row => row.type === 'CompletedCard'));
  assert.ok(!rows.some(row => row.type === 'Selector'));
  assert.deepEqual(h.requests, []);
  h.unmount();
});

test('pagination retains fresh receipts on transient failure and retries only the same scoped cursor', async () => {
  const h = mount('pharmacy');
  await h.focus();
  h.responses.push(page([receipt('cancelled', { caseId })], 'opaque +/ token'));
  const first = await h.select();
  const fail = deferred();
  h.responses.push(fail.promise);
  press(first, 'Load more booking outcomes');
  press(first, 'Load more booking outcomes');
  assert.deepEqual(h.requests, [{ side: 'pharmacy', pharmacyId: 42 },
    { side: 'pharmacy', pharmacyId: 42, cursor: 'opaque +/ token' }]);
  fail.reject(new Error('PRIVATE SERVER BODY'));
  const retry = await h.settle();
  assert.deepEqual(listKeys(retry), ['cancelled']);
  assert.match(copy(retry), /Could not load booking outcomes/);
  assert.doesNotMatch(copy(retry), /PRIVATE SERVER BODY/);
  h.responses.push(page([receipt('cancelled', { caseId }), receipt('no_show_confirmed')]));
  press(retry, 'Try again');
  const final = await h.settle();
  assert.deepEqual(listKeys(final), ['cancelled', 'no_show_confirmed']);
  assert.deepEqual(h.requests.at(-1), h.requests.at(-2));
  assert.equal(buttons(final, 'Load more booking outcomes').length, 0);
  h.unmount();
});

test('blur, same-account renewal, pharmacy changes and denial fence cached cases and delayed results', async () => {
  const h = mount('pharmacy');
  await h.focus();
  h.responses.push(page([receipt('cancelled', { caseId })], 'page2'));
  const first = await h.select();
  const stale = deferred();
  h.responses.push(stale.promise);
  press(first, 'Load more booking outcomes');
  h.blur();
  press(first, 'View booking case');
  stale.resolve(page([receipt('no_show_confirmed', { pharmacyName: 'LATE SITE DATA' })]));
  const unfocused = await h.settle();
  assert.doesNotMatch(copy(unfocused), /LATE SITE DATA|Synthetic pharmacy/);
  h.responses.push(page([receipt('cancelled', { caseId })], 'fresh-cursor'));
  const refocused = await h.focus();
  const forbidden = Object.assign(Error('PRIVATE FORBIDDEN DETAIL'), { status: 403 });
  h.responses.push(forbidden);
  press(refocused, 'Load more booking outcomes');
  const denied = await h.settle();
  press(refocused, 'View booking case');
  assert.deepEqual(h.routes, []);
  assert.deepEqual(listKeys(denied), []);
  assert.doesNotMatch(copy(denied), /PRIVATE FORBIDDEN DETAIL|Synthetic pharmacy|No booking outcomes yet/);
  assert.match(copy(denied), /unavailable for this account or pharmacy/);

  h.responses.push(page());
  press(denied, 'Try again');
  assert.match(copy(await h.settle()), /No booking outcomes yet/);
  assert.deepEqual(h.requests.at(-1), { side: 'pharmacy', pharmacyId: 42 }, 'authority failure retries from a fresh first page');

  h.scope.site = 43;
  assert.ok(!(await h.settle()).some(row => row.type === 'OutcomeList'));
  h.responses.push(page([receipt('cancelled', { caseId })]));
  const newSite = await h.select();
  assert.deepEqual(h.requests.at(-1), { side: 'pharmacy', pharmacyId: 43 });
  h.scope.session++;
  press(newSite, 'View booking case');
  assert.deepEqual(h.routes, []);
  assert.ok(!(await h.settle()).some(row => row.type === 'OutcomeList'));
  h.scope.canManage = false;
  assert.ok(!(await h.settle()).some(row => row.type === 'Selector'));
  h.unmount();
});

test('the exact manager site capability is necessary even when the generic shift surface stays enabled', async () => {
  const h = mount('pharmacy');
  await h.focus();
  h.responses.push(page([receipt('cancelled', { caseId, pharmacyName: 'PRIVATE SITE' })], 'page2'));
  const cached = await h.select();
  const late = deferred();
  h.responses.push(late.promise);
  press(cached, 'Load more booking outcomes');
  h.scope.rosterSites.delete(42);
  assert.equal(h.scope.canManage, true, 'the general management capability must not be the test guard');
  press(cached, 'View booking case');
  assert.deepEqual(h.routes, [], 'a held case cannot open after exact-site authority is lost');
  const revoked = await h.settle();
  assert.ok(!revoked.some(row => row.type === 'Selector' || row.type === 'OutcomeList'));
  late.resolve(page([receipt('no_show_confirmed', { pharmacyName: 'LATE PRIVATE SITE' })]));
  assert.doesNotMatch(copy(await h.settle()), /PRIVATE SITE/);
  assert.deepEqual(h.requests, [{ side: 'pharmacy', pharmacyId: 42 }, { side: 'pharmacy', pharmacyId: 42, cursor: 'page2' }]);

  h.scope.rosterSites.add(42);
  const restored = await h.settle();
  assert.ok(restored.some(row => row.type === 'Selector'));
  assert.ok(!restored.some(row => row.type === 'OutcomeList'), 'an access restoration does not reopen an old selection');
  h.responses.push(page([receipt('cancelled', { caseId })]));
  await h.select();
  assert.deepEqual(h.requests.at(-1), { side: 'pharmacy', pharmacyId: 42 });
  h.unmount();
});

test('blocked or empty booking outcomes can take the user directly back to completed work', async t => {
  for (const failure of [Object.assign(Error('PRIVATE FORBIDDEN'), { status: 403 }), null]) {
    const h = mount('worker');
    try {
      await h.focus();
      h.responses.push(failure ?? page());
      const rows = await h.select();
      const before = asPlain(h.requests);
      assert.equal(buttons(rows, 'Back to shift history').length, 1);
      assert.equal(buttons(rows, 'Try again').length, failure ? 1 : 0, 'the scoped retry remains only where applicable');
      assert.doesNotMatch(copy(rows), /PRIVATE FORBIDDEN/);
      press(rows, 'Back to shift history');
      const history = await h.settle();
      assert.ok(history.some(row => row.type === 'CompletedCard'));
      assert.ok(!history.some(row => row.type === 'OutcomeList'));
      assert.deepEqual(h.requests, before, 'the return does not retry outcomes');
      assert.deepEqual(h.routes, [], 'return uses the existing authorized history section');
    } finally { h.unmount(); }
  }
});

test('outcome cards identify the kind and distinct valid dates without turning an expired offer into a booking', async t => {
  const h = mount('worker'); t.after(h.unmount);
  await h.focus();
  h.responses.push(page([
    receipt('no_show_reported', { caseId, workDates: ['2026-12-04', '2026-12-04', 'bad date', '2026-12-31'] }),
    receipt('offer_expired', { pharmacyName: 'PRIVATE EXPIRED', caseId }),
  ]));
  const rows = await h.select();
  const headings = rows.filter(row => row.type === 'Text' && row.props.accessibilityRole === 'header').map(label);
  assert.deepEqual(headings.sort(), ['Booking outcomes', 'No-show reported', 'Offer expired']);
  assert.match(copy(rows), /Awaiting review/);
  assert.match(copy(rows), /Booking dates\n4 Dec 2026\n31 Dec 2026/);
  assert.match(copy(rows), /Offer dates\n2 Dec 2026/);
  assert.doesNotMatch(copy(rows), /PRIVATE EXPIRED|bad date/);
  assert.equal(buttons(rows, 'View booking case').length, 1);
});

test('worked history hands the selected shift and pharmacy to the worker invoice route, never an outcome', async () => {
  for (const [role, base] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff']]) {
    const h = mount('worker');
    h.scope.user.role = role;
    const worked = await h.focus();
    press(worked, 'Create invoice');
    assert.deepEqual(h.routes, [`/${base}/invoice/new?shiftId=55&pharmacyId=42`]);
    h.responses.push(page([receipt('cancelled', { caseId })]));
    assert.equal(buttons(await h.select(), 'Create invoice').length, 0);
    assert.deepEqual(h.requests, [{ side: 'worker' }]);
    h.unmount();
  }
});
