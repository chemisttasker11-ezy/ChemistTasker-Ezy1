// M5-03: render the actual assignment board, including presses and props (not source assertions).
process.env.TZ = 'Australia/Sydney';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');

const root = path.resolve(__dirname, '..');
const jsx = (type, props) => ({ type, props: props || {} });
const roleIcons = new Proxy({}, { get: (_, name) => String(name) });
const tokens = {
  colors: {
    primary: '#5222B8', primarySoft: '#EFE7FF', border: '#D8DCE9',
    textPrimary: '#06214A', textSecondary: '#52617D', textMuted: '#63708C',
    surfaceBg: '#FFFFFF', subtleBg: '#F8F9FC',
    status: {
      green: { bg: '#E4F5EA', fg: '#17663A', solid: '#117A50' },
      amber: { bg: '#FDF0D9', fg: '#8A4B00', solid: '#A15C07' },
      red: { bg: '#FDE8E7', fg: '#B42318', solid: '#C9364A' },
    },
    tone: { blue: { bg: '#E6F1FC', fg: '#0063A8' }, magenta: { bg: '#FCE6F8', fg: '#A3008F' } },
  },
  radius: { card: 20, sheet: 24, nested: 14, control: 12 },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 20 },
};
function load(relative, imports) {
  const sourcePath = process.env.M5_BASE_DIR && fs.existsSync(path.join(process.env.M5_BASE_DIR, path.basename(relative)))
    ? path.join(process.env.M5_BASE_DIR, path.basename(relative)) : path.join(root, relative);
  const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    }, fileName: relative,
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, console, Date, Set, Map, URLSearchParams,
    require(name) {
      if (!Object.prototype.hasOwnProperty.call(imports, name)) {
        throw new Error('Unmocked import ' + name + ' in ' + relative);
      }
      const m = imports[name];
      return m && typeof m === 'object' && 'default' in m && !m.__esModule
        ? { __esModule: true, ...m } : m;
    },
  }, { filename: relative });
  return module.exports;
}
function find(node, predicate, list = []) {
  if (Array.isArray(node)) node.forEach(x => find(x, predicate, list));
  else if (node && typeof node === 'object') {
    if (predicate(node)) list.push(node);
    if (typeof node.type === 'function') find(node.type(node.props), predicate, list);
    else find(node.props && node.props.children, predicate, list);
  }
  return list;
}
function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node.type === 'function') return textOf(node.type(node.props));
  return textOf(node.props && node.props.children);
}
function boardHarness(screenWidth = 360, fontScale = 1, actor = null) {
  const navigation = [];
  const slots = [];
  let index = 0;
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], update => {
        slots[i] = typeof update === 'function' ? update(slots[i]) : update;
      }];
    },
  };
  react.default = react;
  const paper = Object.fromEntries(['Button','Card','Chip','Surface','Text'].map(x => [x,x]));
  function Card(props) { return jsx('Card', props); }
  Card.Content = 'Card.Content';
  paper.Card = Card;
  const cancellation = load('features/cancellations/CancellationLink.tsx', {
    '@chemisttasker/shared-core': load('../shared-core/src/policy/accessPolicy.ts', {
      '../constants/capabilities': load('../shared-core/src/constants/capabilities.ts', {}),
      '../constants/roles': load('../shared-core/src/constants/roles.ts', {}),
    }),
    '@/context/AuthContext': { useAuth: () => ({ user: actor }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    'expo-router': { useRouter: () => ({ push: target => navigation.push(target) }) },
  });
  const actual = load('roles/shared/shifts/OwnerAssignedShiftBoard.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      ScrollView: 'ScrollView', StyleSheet: { create: styles => styles },
      TouchableOpacity: 'TouchableOpacity', View: 'View',
      useWindowDimensions: () => ({ width: screenWidth, height: 800, fontScale }),
    },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    'lucide-react-native': roleIcons, '@/constants/tokens': tokens,
    './BookingChanges': { BookingChanges: 'BookingChanges' },
    './BookingAgreements': { BookingAgreements: 'BookingAgreements' },
    '@/features/booking-notes/BookingNotes': { BookingNotes: 'BookingNotes' },
    '@/features/cancellations/CancellationLink': cancellation,
  });
  return {
    render(props) { index = 0; return actual.default(props); },
    find, textOf, navigation,
  };
}
const sample = {
  id: 12, pharmacyDetail: { name: 'Pharmacy A', id: 7, streetAddress: 'Sydney' },
  roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', uiIsUrgent: true,
  slots: [
    { id: 34, date: '2026-11-08', startTime: '09:00', endTime: '17:00', rate: 70 },
    { id: 35, date: '2026-11-09', startTime: '09:00', endTime: '17:00', rate: 70 },
    { id: 36, date: '2026-11-10', startTime: '09:00', endTime: '17:00', rate: 70 },
  ],
  slotAssignments: [
    { slotId: 34, userId: 41, user: { firstName: 'Ada', lastName: 'Lee' } },
    { slotId: 35, userId: 42, user: { firstName: 'Ben', lastName: 'Ray' } },
  ],
  interestedUsersCount: 3,
};
const props = (mode, overrides = {}) => ({
  emptyText: 'Web empty helper', loading: false, mode, shifts: [sample],
  title: 'Shift board', onViewAssigned() {}, onRateAssigned() {}, ...overrides,
});
const buttons = (tree, label) => find(tree, x => x.type === 'Button' &&
  textOf(x) === label);
function openDates(harness, mode, options) {
  let tree = harness.render(props(mode, options));
  const toggles = buttons(tree, mode === 'history' ? 'View dates' : 'View booked dates');
  assert.equal(toggles.length, 1, 'explicit dates control exists');
  assert.deepEqual(JSON.parse(JSON.stringify(toggles[0].props.accessibilityState)), { expanded: false });
  toggles[0].props.onPress();
  tree = harness.render(props(mode, options));
  return tree;
}
function openCard(harness, mode, options) {
  const p = props(mode, options);
  const tree = harness.render(p);
  harness.find(tree, x => x.type === 'Card')[0].props.onPress();
  return harness.render(p);
}

test('confirmed and historical assigned boards expose booking notes beside the agreement for their own post', () => {
  for (const mode of ['confirmed', 'history']) {
    const h = boardHarness();
    assert.equal(h.find(h.render(props(mode)), node => node.type === 'BookingNotes').length, 0);
    const tree = openDates(h, mode);
    const controls = h.find(tree, node => node.type === 'BookingNotes');
    assert.equal(controls.length, 1); assert.equal(controls[0].props.shiftId, sample.id);
    assert.equal(Boolean(controls[0].props.readOnly), false);
    assert.equal(h.find(tree, node => node.type === 'BookingAgreements').length, 1);
  }
});

test('assigned boards execute the real cancellation control with the current pharmacy context', () => {
  for (const mode of ['confirmed', 'history']) {
    for (const pharmacyId of [undefined, 7, 19]) {
      const h = boardHarness();
      const options = { shifts: [{ ...sample, pharmacyId }] };
      const label = 'Review cancellations and incidents';
      assert.equal(buttons(h.render(props(mode, options)), label).length, 0);
      const tree = openDates(h, mode, options);
      const controls = buttons(tree, label);
      assert.equal(controls.length, 1);
      assert.equal(h.find(tree, node => node.type === 'BookingNotes').length, 1);
      assert.equal(h.find(tree, node => node.type === 'BookingAgreements').length, 1);
      controls[0].props.onPress();
      assert.deepEqual(h.navigation, [pharmacyId
        ? `/booking-cancellations?pharmacy_id=${pharmacyId}`
        : '/booking-cancellations']);
    }
  }
});

test('the actual native shift card opens a direct no-show report only for its owner', () => {
  const owner = { id: 91, role: 'OWNER', memberships: [{ pharmacy_id: 7, role: 'OWNER' }] };
  const h = boardHarness(360, 1, owner);
  const actions = buttons(openDates(h, 'confirmed'), 'Report a no-show');
  assert.equal(actions.length, 1);
  actions[0].props.onPress();
  assert.deepEqual(h.navigation, ['/booking-cancellations?pharmacy_id=7&shift_id=12&intent=report_no_show']);
  assert.equal(buttons(openDates(boardHarness(360, 1, owner), 'history'), 'Report a no-show').length, 0);
  const other = boardHarness(360, 1, { ...owner, memberships: [{ pharmacy_id: 8, role: 'OWNER' }] });
  assert.equal(buttons(openDates(other, 'confirmed'), 'Report a no-show').length, 0);
});

test('R status_pill: exact confirmed and partially booked history summaries before expanding', () => {
  const h = boardHarness();
  assert.match(h.textOf(h.render(props('confirmed'))), /Confirmed\s*·\s*2 dates booked/);
  const h2 = boardHarness();
  const lessBooked = { ...sample, slotAssignments: sample.slotAssignments.slice(0, 1) };
  assert.match(h2.textOf(h2.render(props('history', { shifts: [lessBooked] }))),
    /Completed\s*·\s*1 of 3 dates booked/);
});
test('R dates_toggle: labelled accessible control and collapsed until requested', () => {
  for (const mode of ['confirmed', 'history']) {
    const h = boardHarness();
    const collapsed = h.render(props(mode));
    assert.equal(h.find(collapsed, x => x.type === 'Text' && h.textOf(x) === 'Booked').length, 0);
    const expanded = openDates(h, mode);
    assert.equal(buttons(expanded, 'Hide dates').length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(buttons(expanded, 'Hide dates')[0].props.accessibilityState)), { expanded: true });
  }
});
test('R date_rows: date status, unfilled explanation and profile button', () => {
  const confirmed = boardHarness();
  assert.match(confirmed.textOf(openCard(confirmed, 'confirmed')), /Booked/);
  assert.ok(buttons(confirmed.render(props('confirmed')), 'Hide dates').length);
  const history = boardHarness();
  const historyTree = openCard(history, 'history');
  const txt = history.textOf(historyTree);
  assert.match(txt, /Worked/);
  assert.match(txt, /Not filled/);
  assert.match(txt, /No one was booked for this date\./);
  assert.equal(buttons(historyTree, 'View profile').length, 2);
  assert.equal(buttons(historyTree, 'View Assigned').length, 0);
});
test('R message_action: row Message only on Confirmed, not History', () => {
  const confirmed = boardHarness();
  const messageCalls = [];
  const tree = openCard(confirmed, 'confirmed', { onMessageAssigned: id => messageCalls.push(id) });
  assert.equal(buttons(tree, 'Message').length, 2);
  buttons(tree, 'Message')[0].props.onPress();
  assert.deepEqual(messageCalls, [41]);
  const history = boardHarness();
  assert.equal(buttons(openCard(history, 'history'), 'Message').length, 0);
});
test('R copy: display labels and true board empty states', () => {
  const h = boardHarness();
  const full = h.textOf(h.render(props('confirmed')));
  assert.match(full, /Interested/);
  assert.doesNotMatch(full, /Interests/);
  assert.match(full, /Pharmacist/);
  assert.doesNotMatch(full, /PHARMACIST/);
  assert.match(full, /Locum/);
  assert.doesNotMatch(full, /LOCUM/);
  for (const [mode, heading] of [
    ['confirmed', 'No confirmed shifts yet'], ['history', 'No past shifts yet'],
  ]) {
    const empty = h.textOf(h.render(props(mode, { shifts: [] })));
    assert.match(empty, new RegExp(heading));
  }
});
test('C board_press: existing card press still toggles and has the correct assigned rows', () => {
  const h = boardHarness();
  const closed = h.render(props('confirmed'));
  const card = h.find(closed, x => x.type === 'Card')[0];
  assert.ok(card && typeof card.props.onPress === 'function');
  card.props.onPress();
  const opened = h.render(props('confirmed'));
  assert.match(h.textOf(opened), /Ada Lee/);
  assert.match(h.textOf(opened), /Ben Ray/);
});
test('C profile_rate: existing callbacks keep the exact user and slot ids and rate only in history', () => {
  const viewed = [], rated = [];
  const confirmed = boardHarness();
  const cProps = props('confirmed', {
    onViewAssigned: (...args) => viewed.push(args),
  });
  let c = confirmed.render(cProps);
  confirmed.find(c, x => x.type === 'Card')[0].props.onPress();
  c = confirmed.render(cProps);
  const profile = buttons(c, 'View Assigned')[0] || buttons(c, 'View profile')[0];
  assert.ok(profile);
  profile.props.onPress();
  assert.deepEqual(viewed, [[12, 34, 41]]);
  const history = boardHarness();
  const hProps = props('history', { onRateAssigned: id => rated.push(id) });
  let t = history.render(hProps);
  history.find(t, x => x.type === 'Card')[0].props.onPress();
  t = history.render(hProps);
  buttons(t, 'Rate')[0].props.onPress();
  assert.deepEqual(rated, [41]);
});

// Exercise the complete containers, preserving hook state and effect cleanup across renders.
function containerHarness(mode, overrides = {}) {
  const state = { surface: { scopeKey: 'a', persona: 'owner', scopedPharmacyId: null, ready: true, canManageShifts: true },
    user: { role: 'OWNER', id: 1 }, session: 0, focused: true, allowed: [7] };
  const slots = [], effects = [];
  let cursor = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(value) { const i = cursor++; return slots[i] ||= { current: value }; },
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) {
      const old = slots[i]; effects.push(() => { if (old?.cleanup) old.cleanup(); slots[i] = { deps, cleanup: fn() }; }); } },
  }; react.default = react;
  const calls = { chats: [], navigation: [], profile: [], rating: [], saved: [], activation: [], fetch: 0 };
  const core = {
    fetchAllConfirmedShifts: async () => { calls.fetch++; return [sample]; },
    fetchHistoryShifts: async () => { calls.fetch++; return [sample]; },
    fetchDeferredPayrollOffersService: async () => [],
    activateShiftOfferPayrollService: async id => calls.activation.push(id),
    viewAssignedShiftProfileService: async args => { calls.profile.push(args); return { id: args.userId }; },
    getRepeatWorkPrompt: async () => ({ mode: 'initial' }),
    submitRepeatWorkResponse: async args => { calls.saved.push(args); },
    fetchMyRatingForTargetService: async args => { calls.rating.push(args); return { stars: 4, comment: 'Great' }; },
    createRatingService: async args => { calls.saved.push(args); }, ...overrides,
  };
  const payroll = load('roles/shared/shifts/confirmedPayroll.ts', {});
  const policy = load('roles/shared/shifts/shiftSurface.ts', {});
  const logic = load('roles/shared/shifts/shiftsScreenLogic.ts', { './shiftSurface': policy });
  const paper = Object.fromEntries(['Button', 'Card', 'Snackbar', 'Text', 'Dialog', 'Portal', 'TextInput'].map(x => [x, x]));
  paper.Card = Object.assign(function Card(p) { return jsx('Card', p); }, { Content: 'Card.Content' });
  paper.Dialog = Object.assign(function Dialog(p) { return jsx('Dialog', p); }, { Title: 'Dialog.Title', Content: 'Dialog.Content', Actions: 'Dialog.Actions' });
  const common = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', Pressable: 'Pressable', StyleSheet: { create: s => s } },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, '@chemisttasker/shared-core': core,
    '@/components/ui': { ContentState: 'ContentState' }, '@/constants/tokens': tokens,
    './OwnerAssignedShiftBoard': { default: 'Board' }, './useShiftSurface': { useShiftSurface: () => state.surface },
    './WorkerProfileDialog': { WorkerProfileDialog: 'WorkerProfileDialog' },
    '@/features/ratings/PharmacyWorkerBlockControl': { default: 'PharmacyWorkerBlockControl' },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
    './confirmedPayroll': payroll, '@/context/AuthContext': { useAuth: () => ({ user: state.user,
      hasCapability: (cap, id) => cap === 'MANAGE_ROSTER' && state.allowed.includes(id) }) },
    'expo-router': { useRouter: () => ({ push: x => calls.navigation.push(x) }),
      useFocusEffect: action => react.useEffect(() => state.focused ? action() : undefined, [action, state.focused]) },
    './historyShiftCopyRoute': load('roles/shared/shifts/historyShiftCopyRoute.ts', {}),
    './BookingHistoryOutcomes': { BookingHistorySections: ({ children }) => children },
    '@/utils/chatRoutes': load('utils/chatRoutes.ts', {}),
    '../chat/hooks': { startDirectChat: args => { calls.chats.push(args); return overrides.chat(args); } },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    'lucide-react-native': roleIcons, './shiftsScreenLogic': logic,
  };
  const confirmed = load('roles/shared/shifts/ConfirmedShiftsView.tsx', common);
  common['./ConfirmedShiftsView'] = confirmed;
  const component = mode === 'confirmed' ? confirmed : load('roles/shared/shifts/HistoryShiftsView.tsx', common);
  function render() {
    cursor = 0;
    let tree = component.default();
    if (mode === 'confirmed') tree = tree.type(tree.props);
    while (effects.length) effects.shift()();
    return tree;
  }
  function unmount() { for (const slot of slots) if (slot?.cleanup) slot.cleanup(); }
  return { state, calls, render, unmount };
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const one = (tree, type) => find(tree, x => x.type === type)[0];
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('R message navigation: same-render lock, separate users and persona routes; old account completion ignored', async () => {
  const requests = [];
  const h = containerHarness('confirmed', { chat: () => { const d = deferred(); requests.push(d); return d.promise; } });
  let tree = h.render(); await flush(); tree = h.render();
  const message = one(tree, 'Board').props.onMessageAssigned;
  assert.equal(typeof message, 'function');
  message(41); message(41); message(42);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.chats)), [{ userId: 41 }, { userId: 42 }]);
  requests[1].resolve({ id: 102 }); await flush();
  assert.equal(h.calls.navigation[0].pathname, '/owner/messages/102');
  h.unmount();
  const admin = containerHarness('confirmed', { chat: async () => ({ id: 77 }) });
  admin.state.surface = { scopeKey: 'b', persona: 'admin', scopedPharmacyId: 7 };
  tree = admin.render(); await flush(); tree = admin.render();
  requests[0].resolve({ id: 101 }); await flush();
  assert.equal(h.calls.navigation.length, 1);
  one(tree, 'Board').props.onMessageAssigned(41); await flush();
  assert.equal(admin.calls.navigation[0].pathname, '/admin/messages/77');
});

test('C confirmed scope, profile, payroll activation and load retry', async () => {
  let attempts = 0;
  const { ApiError } = load('../shared-core/src/transport/errors.ts', {
    '../domains/onboarding/ahpra': { reportAhpraError: () => null },
  });
  const offer = id => ({ id, paymentPreferenceSnapshot: 'TFN', engagementKind: 'SHIFT_EMPLOYMENT', settlementChannel: 'TIMESHEET_ONLY', engagementTermsSnapshot: { payrollActivationRequired: true, pharmacyId: id, workerName: `Worker ${id}` } });
  const h = containerHarness('confirmed', {
    fetchAllConfirmedShifts: async () => { if (!attempts++) throw new ApiError('offline', 503, null); return [sample, { ...sample, id: 13, pharmacyDetail: { id: 8 } }]; },
    fetchDeferredPayrollOffersService: async () => [offer(7), offer(8)],
  });
  h.state.surface = { scopeKey: 'admin-a', persona: 'admin', scopedPharmacyId: 7 };
  h.render(); await flush(); let tree = h.render();
  assert.equal(one(tree, 'ContentState').props.description, 'offline');
  one(tree, 'ContentState').props.onAction(); await flush(); tree = h.render();
  const board = one(tree, 'Board'); assert.deepEqual(Array.from(board.props.shifts, x => x.id), [12]);
  assert.match(textOf(tree), /Worker 7/); assert.doesNotMatch(textOf(tree), /Worker 8/);
  buttons(tree, 'Activate payroll')[0].props.onPress(); await flush();
  assert.deepEqual(h.calls.activation, [7]);
  board.props.onViewAssigned(12, 34, 41); await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.profile)), [{ type: 'confirmed', shiftId: 12, slotId: 34, userId: 41 }]);
});

test('C history rating loads existing values and persists them', async () => {
  const h = containerHarness('history'); h.render(); await flush(); let tree = h.render();
  one(tree, 'Board').props.onRateAssigned(41); await flush(); tree = h.render();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.rating)), [{ targetType: 'worker', targetId: 41 }]);
  assert.equal(one(tree, 'TextInput').props.value, 'Great');
  assert.equal(find(tree, x => x.type === 'Pressable' && x.props.accessibilityLabel === '4 stars')[0].props.accessibilityState.checked, true);
  buttons(tree, 'Save Rating')[0].props.onPress(); await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.saved)), [{ direction: 'OWNER_TO_WORKER', ratee_user: 41, stars: 4, comment: 'Great' }]);
});

test('R rating double tap sends one save', async () => {
  const h = containerHarness('history'); h.render(); await flush(); let tree = h.render();
  one(tree, 'Board').props.onRateAssigned(41); await flush(); tree = h.render();
  const save = buttons(tree, 'Save Rating')[0].props.onPress;
  save(); save(); await flush();
  assert.equal(h.calls.saved.length, 1);
});

test('C same-account older direct chat completing last never hijacks navigation', async () => {
  const requests = [];
  const h = containerHarness('confirmed', {
    chat: () => {
      const pending = deferred();
      requests.push(pending);
      return pending.promise;
    },
  });
  h.render(); await flush();
  const board = one(h.render(), 'Board');
  const message = board.props.onMessageAssigned;
  message(41);
  message(42);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.chats)), [{ userId: 41 }, { userId: 42 }]);

  // The second request is the last action the owner asked for, so its room wins.
  requests[1].resolve({ id: 502 });
  await flush();
  assert.equal(h.calls.navigation.length, 1);
  assert.equal(h.calls.navigation[0].pathname, '/owner/messages/502');

  // Completing the first request afterwards must not navigate back to it.
  requests[0].resolve({ id: 501 });
  await flush();
  assert.equal(h.calls.navigation.length, 1, 'a stale first request cannot navigate');
  h.unmount();
});

test('C deferred payroll activation locks same-render duplicate taps until request settles', async () => {
  const pending = deferred();
  const offer = {
    id: 7,
    paymentPreferenceSnapshot: 'TFN',
    engagementKind: 'SHIFT_EMPLOYMENT',
    settlementChannel: 'TIMESHEET_ONLY',
    engagementTermsSnapshot: {
      payrollActivationRequired: true, pharmacyId: 7, workerName: 'Worker 7',
    },
  };
  let h;
  h = containerHarness('confirmed', {
    fetchDeferredPayrollOffersService: async () => [offer],
    activateShiftOfferPayrollService: async id => {
      h.calls.activation.push(id);
      return pending.promise;
    },
  });
  h.render(); await flush();
  const tree = h.render();
  const action = buttons(tree, 'Activate payroll')[0];
  assert.ok(action, 'the real confirmed board exposes eligible payroll activation');
  const tap = action.props.onPress;
  tap();
  tap();
  assert.deepEqual(h.calls.activation, [7], 'two taps from one render must make only one request');
  pending.resolve();
  await flush();
  assert.deepEqual(h.calls.activation, [7]);
  h.unmount();
});

test('R 360dp large text keeps one full-width slot card and unclipped actions', () => {
  const h = boardHarness(360, 1.3);
  const params = props('confirmed', { onMessageAssigned() {} });
  let tree = h.render(params);
  h.find(tree, x => x.type === 'Card')[0].props.onPress();
  tree = h.render(params);
  const cell = h.find(tree, x => x.type === 'TouchableOpacity')[0];
  assert.ok(cell, 'real mounted board exposes an assigned date cell');
  const layout = Array.isArray(cell.props.style) ? cell.props.style : [cell.props.style];
  assert.ok(layout.some(row => row && row.width === '100%'),
    'at 360 dp and large text, slot cells need a full width to keep actions readable');
  assert.equal(buttons(tree, 'Message').length, 2, 'contact actions remain available');
  assert.equal(buttons(tree, 'View profile').length, 2, 'profile actions remain available');
});

test('R child date and action presses stop parent card toggling', () => {
  const h = boardHarness();
  const values = props('confirmed', { onMessageAssigned() {} });
  let tree = h.render(values);
  const dateToggle = buttons(tree, 'View booked dates')[0];
  assert.ok(dateToggle, 'date toggle exists');
  let stopped = false;
  dateToggle.props.onPress({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true, 'the date toggle must not bubble to the parent card');
  tree = h.render(values);
  const message = buttons(tree, 'Message')[0];
  assert.ok(message, 'the expanded board exposes a contact action');
  stopped = false;
  message.props.onPress({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true, 'Message action must not collapse the date card');
  const viewProfile = buttons(tree, 'View profile')[0];
  stopped = false;
  viewProfile.props.onPress({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true, 'View profile must not trigger the parent card');
});

// The real Shifts tab with the real surface policy and the real Confirmed/History containers; services are counted.
function shiftsScreenHarness(who) {
  const slots = [], effects = [];
  let cursor = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef(value) { const i = cursor++; return slots[i] ||= { current: value }; },
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) {
      const old = slots[i]; effects.push(() => { if (old?.cleanup) old.cleanup(); slots[i] = { deps, cleanup: fn() }; }); } },
  }; react.default = react;
  const calls = {}, mounted = [];
  const count = name => async () => { calls[name] = (calls[name] || 0) + 1; return []; };
  const core = Object.fromEntries(['fetchAllConfirmedShifts', 'fetchDeferredPayrollOffersService', 'fetchHistoryShifts',
    'fetchMyConfirmedShifts', 'fetchMyHistoryShifts', 'fetchRatingsSummaryService', 'fetchMyRatingForTargetService', 'getRepeatWorkPrompt', 'submitRepeatWorkResponse',
    'createRatingService', 'viewAssignedShiftProfileService', 'activateShiftOfferPayrollService'].map(name => [name, count(name)]));
  for (const [name, responses] of [
    ['fetchMyConfirmedShifts', who.confirmedResponses],
    ['fetchMyHistoryShifts', who.historyResponses],
  ]) {
    if (!responses) continue;
    core[name] = async () => {
      const index = calls[name] || 0;
      calls[name] = index + 1;
      const response = responses[index];
      if (response instanceof Error) throw response;
      return response ?? [];
    };
  }
  const destinations = [];
  const router = { push(path) { destinations.push(path); }, setParams() {} };
  const expo = { useRouter: () => router, usePathname: () => who.pathname,
    useFocusEffect: action => react.useEffect(action, [action]),
    useLocalSearchParams: () => ({ section: who.section }) };
  const workspace = { workspace: who.workspace ?? 'internal', canUsePlatform: true, selectedPharmacyId: 7, isLoading: false };
  const policy = load('roles/shared/shifts/shiftSurface.ts', {});
  const logic = load('roles/shared/shifts/shiftsScreenLogic.ts', { './shiftSurface': policy });
  const surfaceHook = load('roles/shared/shifts/useShiftSurface.ts', {
    react, 'expo-router': expo,
    '@/context/AuthContext': { useAuth: () => ({ user: { role: who.role, id: 91 },
      hasCapability: (cap, pharmacyId) => (who.caps || []).includes(`${cap}:${pharmacyId}`) }) },
    '@/context/WorkspaceContext': { useWorkspace: () => workspace },
    '@/context/AdminWorkspaceContext': { useOptionalAdminWorkspace: () => who.pathname.startsWith('/admin')
      ? { activePharmacyId: 7, isLoading: false } : null },
    '@/roles/shared/dashboard/ManagerHome': { orgCapabilities: () => ({ roster: Boolean(who.orgRoster) }) },
    './shiftSurface': policy,
  });
  const paper = Object.fromEntries(['Button', 'Card', 'Snackbar', 'Text', 'Dialog', 'Portal', 'TextInput'].map(x => [x, x]));
  paper.Dialog = Object.assign(function Dialog(p) { return jsx('Dialog', p); }, { Title: 'Dialog.Title', Content: 'Dialog.Content', Actions: 'Dialog.Actions' });
  const screenTokens = { ...tokens, font: { inter: { regular: '', semiBold: '' } },
    type: { bodySmall: { fontSize: 14, lineHeight: 20 }, labelLarge: { fontSize: 15, lineHeight: 20 } } };
  const common = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
      RefreshControl: 'RefreshControl', StyleSheet: { create: s => s } },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, '@chemisttasker/shared-core': core,
    '@/components/ui': { ContentState: 'ContentState', IconTile: 'IconTile', ScalePressable: 'ScalePressable', tabPanelProps: () => ({}) },
    '@/constants/tokens': screenTokens, './OwnerAssignedShiftBoard': { default: 'Board' },
    './useShiftSurface': surfaceHook, './WorkerProfileDialog': { WorkerProfileDialog: 'WorkerProfileDialog' },
    './historyShiftCopyRoute': load('roles/shared/shifts/historyShiftCopyRoute.ts', {}),
    './BookingHistoryOutcomes': { BookingHistorySections: ({ children }) => children },
    '@/features/ratings/PharmacyWorkerBlockControl': { default: 'PharmacyWorkerBlockControl' },
    '@/utils/authSession': { getSessionGeneration: () => 0 },
    './confirmedPayroll': load('roles/shared/shifts/confirmedPayroll.ts', {}),
    '@/context/AuthContext': { useAuth: () => ({ user: { role: who.role, id: 91 } }) },
    '@/context/WorkspaceContext': { useWorkspace: () => workspace },
    'expo-router': expo, '@/utils/chatRoutes': load('utils/chatRoutes.ts', {}),
    '../chat/hooks': { startDirectChat: async () => ({}) },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    'lucide-react-native': roleIcons, './shiftsScreenLogic': logic, './shiftSurface': policy,
    './WorkerBookedShifts': { BookedShiftsState: 'BookedShiftsState', PharmacyDetailsDialog: 'PharmacyDetailsDialog',
      WorkerBookedShiftCard: props => jsx('WorkerBookedShiftCard', { ...props, children: props.actions }) },
    './ShiftSectionTabs': { ShiftSectionTabs: 'ShiftSectionTabs', useShiftSection: sections =>
      [policy.pickShiftSection(sections, who.section), () => {}] },
  };
  common['./ConfirmedShiftsView'] = load('roles/shared/shifts/ConfirmedShiftsView.tsx', common);
  common['./HistoryShiftsView'] = load('roles/shared/shifts/HistoryShiftsView.tsx', common);
  if (who.realWorkerCards) {
    const booked = load('roles/shared/shifts/WorkerBookedShifts.tsx', {
      ...common, 'react-native': { ...common['react-native'], Platform: { select: urls => urls.default }, Linking: {} },
      '@/features/cancellations/CancellationLink': { default: 'CancellationLink' },
      '@/features/booking-notes/BookingNotes': { BookingNotes: 'BookingNotes' },
      './BookingAgreements': { BookingAgreements: 'BookingAgreements' },
      './BookingChanges': { BookingChanges: 'BookingChanges' },
      './ShiftTermsSummary': { ShiftTermsSummary: 'ShiftTermsSummary' },
      '@chemisttasker/shared-core': { ...load('../shared-core/src/utils/slotDisplay.ts', {}), ...core, bookedShiftRateLabel: () => 'Agreed rate', hasVisibleBookedShiftBonus: () => false },
      '../../../features/nextShift/confirmedShiftTimezone': load('features/nextShift/confirmedShiftTimezone.ts', {}),
    });
    common['./WorkerBookedShifts'] = { ...booked, PharmacyDetailsDialog: 'PharmacyDetailsDialog' };
  }
  common['./WorkerConfirmedShiftsView'] = load('roles/shared/shifts/WorkerConfirmedShiftsView.tsx', common);
  common['./WorkerHistoryShiftsView'] = load('roles/shared/shifts/WorkerHistoryShiftsView.tsx', common);
  const board = name => ({ default: function Board() { mounted.push(name); return jsx('Board', { name }); } });
  Object.assign(common, { './ActiveShiftsPage': board('active'), './PublicShiftsView': board('public'),
    './CommunityShiftsView': board('community') });
  const screen = load('roles/shared/shifts/ShiftsScreen.tsx', common);
  const workerRoute = who.pathname.match(/^\/(pharmacist|otherstaff)\/shifts$/);
  const persona = workerRoute?.[1];
  const workerScreen = persona === 'pharmacist' ? 'pharmacist/shifts/index.tsx' : 'otherstaff/shifts.tsx';
  const workerImport = persona === 'pharmacist' ? '@/roles/pharmacist/shifts/index' : '@/roles/otherstaff/shifts';
  const rendered = persona
    ? load(`app/${persona}/shifts/index.tsx`, {
        [workerImport]: load(`roles/${workerScreen}`, {
          '@/roles/shared/shifts/ShiftsScreen': screen,
        }),
      })
    : screen;
  const expand = node => {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props && node.props.children) } };
  };
  async function open() {
    let tree;
    for (let pass = 0; pass < 3; pass++) {
      cursor = 0; mounted.length = 0; tree = expand(rendered.default());
      while (effects.length) effects.shift()();
      await flush();
    }
    return tree;
  }
  return { calls, mounted, destinations, open, renderWorkerHistoryCard(shift) {
    const card = common['./WorkerBookedShifts'].WorkerBookedShiftCard;
    return expand(jsx(card, { shift, mode: 'history', actions: jsx('Button', { children: 'Rate your shift' }) }));
  } };
}

test('worker Confirmed route shows exact assigned wall dates and changes rather than recurring templates', async () => {
  const slots = [{ id: 55, date: '2026-01-01', startTime: '08:00', endTime: '16:00' }];
  const assignedOccurrences = [
    { assignmentId: 71, slotId: 55, date: '2027-01-08', startTime: '19:00', endTime: '08:00', timezone: 'Australia/Brisbane', displayTimezone: null },
    { assignmentId: 72, slotId: 55, date: '2027-01-10', startTime: '10:00', endTime: '18:00', timezone: 'Australia/Brisbane', displayTimezone: 'Australia/Sydney' },
    { assignmentId: 73, slotId: 55, date: '2027-01-16', startTime: '11:00', endTime: '20:00', timezone: 'Australia/Brisbane', displayTimezone: null },
  ];
  const bookingChanges = [
    { assignmentId: 72, occurrenceId: '55:2027-01-10', date: '2027-01-10', version: 'frozen-known' },
    { assignmentId: 73, occurrenceId: '55:2027-01-16', date: '2027-01-16', version: 'frozen-unknown' },
    { assignmentId: 72, occurrenceId: '55:2026-01-01', date: '2026-01-01', version: 'template-mismatch' },
  ];
  const who = { role: 'PHARMACIST', pathname: '/pharmacist/shifts', section: 'confirmed', realWorkerCards: true };
  const row = { id: 109, pharmacy: 7, pharmacyDetail: { id: 7, name: 'Test site' }, slots, bookingChanges };
  const h = shiftsScreenHarness({ ...who, confirmedResponses: [[{ ...row, assignedOccurrences }]] });
  const tree = await h.open();
  const text = textOf(tree);
  assert.match(text, /8 Jan 2027.*7:00 PM.*8:00 AM/);
  assert.match(text, /Pharmacy time zone unavailable/);
  assert.match(text, /Sydney time/);
  assert.match(text, /Confirmed.*3.*dates/);
  assert.doesNotMatch(text, /1 Jan 2026|Brisbane time|4:00 PM/);
  assert.deepEqual(find(tree, x => x.type === 'BookingChanges').map(x => x.props.change.version), ['frozen-known', 'frozen-unknown']);
  assert.match(text, /Pharmacy details/);
  for (const type of ['BookingAgreements', 'BookingNotes', 'CancellationLink']) {
    assert.equal(find(tree, x => x.type === type).length, 1, type);
  }

  const unknown = shiftsScreenHarness({ ...who, confirmedResponses: [[{ ...row, assignedOccurrences: [] }]] });
  assert.doesNotMatch(textOf(await unknown.open()), /1 Jan 2026/);
  const older = shiftsScreenHarness({ ...who, confirmedResponses: [[{ ...row, bookingChanges: [] }]] });
  assert.match(textOf(await older.open()), /1 Jan 2026/);

  const history = h.renderWorkerHistoryCard({ ...row, assignedOccurrences });
  assert.match(textOf(history), /1 Jan 2026.*8:00 AM.*4:00 PM.*Worked.*1.*date/);
  assert.match(textOf(history), /Rate your shift/);
  assert.doesNotMatch(textOf(history), /Jan 2027|Pharmacy time zone unavailable/);
  assert.equal(find(history, x => x.type === 'BookingChanges').length, 0, 'terminal History never mounts live change actions');
});
const POSTER_REQUESTS = ['fetchAllConfirmedShifts', 'fetchDeferredPayrollOffersService', 'fetchHistoryShifts'];
const sam = { role: 'PHARMACIST', pathname: '/admin/shifts' };

test('R Shifts tab: Sam (admin shell, no MANAGE_ROSTER) opening Active/Confirmed/History makes zero poster or payroll requests', async () => {
  for (const section of ['confirmed', 'history', 'active']) {
    const h = shiftsScreenHarness({ ...sam, section });
    const tree = await h.open();
    assert.deepEqual(POSTER_REQUESTS.filter(name => h.calls[name]), [], `${section}: no poster/payroll requests`);
    assert.deepEqual(h.mounted, [], `${section}: no poster panel mounts`);
    assert.equal(find(tree, x => x.type === 'ContentState')[0]?.props.kind, 'forbidden', `${section}: no-access state`);
  }
});

test('C Shifts tab: owner, org admin with manage_roster and an admin with MANAGE_ROSTER still load poster lists; pharmacist loads its own', async () => {
  const posters = [
    { role: 'OWNER', pathname: '/owner/shifts' },
    { role: 'ORG_ADMIN', pathname: '/organization/shifts', orgRoster: true },
    { ...sam, caps: ['MANAGE_ROSTER:7'] },
  ];
  for (const who of posters) {
    const confirmed = shiftsScreenHarness({ ...who, section: 'confirmed' });
    await confirmed.open();
    assert.equal(confirmed.calls.fetchAllConfirmedShifts, 1, `${who.pathname} confirmed list`);
    assert.equal(confirmed.calls.fetchDeferredPayrollOffersService, 1, `${who.pathname} payroll`);
    const history = shiftsScreenHarness({ ...who, section: 'history' });
    await history.open();
    assert.equal(history.calls.fetchHistoryShifts, 1, `${who.pathname} history list`);
    const active = shiftsScreenHarness({ ...who, section: 'active' });
    await active.open();
    assert.deepEqual(active.mounted, ['active'], `${who.pathname} active panel mounts`);
  }
  const pharmacist = { role: 'PHARMACIST', pathname: '/pharmacist/shifts' };
  const confirmed = shiftsScreenHarness({ ...pharmacist, section: 'confirmed' });
  await confirmed.open();
  assert.equal(confirmed.calls.fetchMyConfirmedShifts, 1, 'pharmacist confirmed');
  const history = shiftsScreenHarness({ ...pharmacist, section: 'history' });
  await history.open();
  assert.equal(history.calls.fetchMyHistoryShifts, 1, 'pharmacist history');
  const board = shiftsScreenHarness({ ...pharmacist, section: 'community' });
  await board.open();
  assert.deepEqual(board.mounted, ['community'], 'pharmacist worker board');
  for (const h of [confirmed, history, board]) assert.deepEqual(POSTER_REQUESTS.filter(name => h.calls[name]), []);
});


test('worker confirmed shifts hide raw read errors, allow retry and retain the list on refresh failure', async () => {
  const internalText = 'Internal upstream transport detail';
  const failure = Object.assign(new Error('Internal transport exception'), {
    response: { data: { detail: internalText } },
  });
  const h = shiftsScreenHarness({ role: 'PHARMACIST', pathname: '/pharmacist/shifts',
    section: 'confirmed', confirmedResponses: [failure, [{ id: 109, pharmacy: 7 }], failure, { unexpected: [] }, []] });
  let tree = await h.open();
  const state = find(tree, x => x.type === 'ContentState')[0];
  assert.equal(state?.props.kind, 'error');
  assert.equal(state.props.title, 'Could not load confirmed shifts');
  assert.equal(state.props.description, 'Try again to check your confirmed shifts.');
  assert.doesNotMatch(JSON.stringify(tree), /Internal (upstream|transport)/);
  state.props.onAction();
  tree = await h.open();
  assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard')[0]?.props.shift.id, 109);
  assert.doesNotMatch(textOf(tree), /Showing the last loaded details/);
  const scrollView = find(tree, x => x.type === 'ScrollView')[0];
  scrollView.props.refreshControl.props.onRefresh();
  tree = await h.open();
  assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard')[0]?.props.shift.id, 109);
  const notice = find(tree, x => x.props.accessibilityRole === 'alert')[0];
  assert.equal(textOf(notice), 'Could not refresh confirmed shifts. Showing the last loaded details.');
  assert.doesNotMatch(JSON.stringify(tree), /Internal (upstream|transport)/);
  buttons(tree, 'Refresh')[0].props.onPress();
  tree = await h.open();
  assert.match(textOf(tree), /Showing the last loaded details/);
  assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard')[0]?.props.shift.id, 109);
  buttons(tree, 'Refresh')[0].props.onPress();
  tree = await h.open();
  assert.doesNotMatch(textOf(tree), /Showing the last loaded details/);
  assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 1);
  assert.deepEqual(h.calls, { fetchMyConfirmedShifts: 5 });
});

for (const [persona, role] of [['pharmacist', 'PHARMACIST'], ['otherstaff', 'OTHER_STAFF']]) {
  const pathname = `/${persona}/shifts`;
  const booked = { id: 109, pharmacy: 7, pharmacyDetail: { id: 7, name: 'Synthetic North Pharmacy' } };
  const denied = Object.assign(new Error('Unexpected private payload'), { status: 403 });
  const expired = Object.assign(new Error('Unexpected auth payload'), { response: { status: 401 } });
  const failed = Object.assign(new Error('Unexpected transport payload'), { status: 503 });

  test(`${pathname} Confirmed removes cached records and pharmacy details on confirmed access loss`, async () => {
    const h = shiftsScreenHarness({ role, pathname, section: 'confirmed', confirmedResponses: [[booked], denied, []] });
    let tree = await h.open();
    buttons(tree, 'Pharmacy details')[0].props.onPress();
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'PharmacyDetailsDialog')[0].props.pharmacy.id, 7);
    find(tree, x => x.type === 'ScrollView')[0].props.refreshControl.props.onRefresh();
    tree = await h.open();
    const state = find(tree, x => x.type === 'ContentState')[0];
    assert.equal(state?.props.kind, 'forbidden');
    assert.equal(state.props.actionLabel, 'Check access again');
    assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard' || x.type === 'PharmacyDetailsDialog' || x.type === 'BookedShiftsState').length, 0);
    state.props.onAction();
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 1);
    assert.equal(find(tree, x => x.type === 'PharmacyDetailsDialog')[0].props.pharmacy, null);
    assert.deepEqual(h.calls, { fetchMyConfirmedShifts: 3 });
  });

  test(`${pathname} History distinguishes temporary or malformed refresh, denied access and successful empty`, async () => {
    const h = shiftsScreenHarness({ role, pathname, section: 'history',
      historyResponses: [[booked], failed, { malformed: [] }, expired, []] });
    let tree = await h.open();
    buttons(tree, 'Create invoice')[0].props.onPress();
    assert.deepEqual(h.destinations, [`/${persona}/invoice/new?shiftId=109&pharmacyId=7`]);
    buttons(tree, 'Details')[0].props.onPress();
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'PharmacyDetailsDialog')[0].props.pharmacy.id, 7);
    find(tree, x => x.type === 'ScrollView')[0].props.refreshControl.props.onRefresh();
    tree = await h.open();
    assert.match(textOf(tree), /Could not refresh shift history.*Showing the last loaded details/);
    assert.ok(buttons(tree, 'Create invoice').length);
    assert.doesNotMatch(JSON.stringify(tree), /Unexpected transport payload/);
    buttons(tree, 'Refresh')[0].props.onPress();
    tree = await h.open();
    assert.match(textOf(tree), /Showing the last loaded details/);
    assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 0);
    buttons(tree, 'Refresh')[0].props.onPress();
    tree = await h.open();
    const state = find(tree, x => x.type === 'ContentState')[0];
    assert.equal(state?.props.kind, 'forbidden');
    assert.equal(state.props.actionLabel, 'Check access again');
    assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard').length, 0);
    assert.equal(find(tree, x => x.type === 'PharmacyDetailsDialog')[0].props.pharmacy, null);
    assert.equal(buttons(tree, 'Create invoice').length, 0);
    assert.doesNotMatch(JSON.stringify(tree), /Unexpected auth payload/);
    state.props.onAction();
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 1);
    assert.equal(h.calls.fetchMyHistoryShifts, 5);
    assert.equal(h.calls.fetchRatingsSummaryService, 1);
  });
}

for (const section of ['confirmed', 'history']) {
  test(`worker ${section}: a slow earlier refresh cannot restore details after a newer denial`, async () => {
    let finishEarlier;
    const earlier = new Promise(resolve => { finishEarlier = resolve; });
    const row = { id: 109, pharmacy: 7, pharmacyDetail: { id: 7, name: 'Last visible site' } };
    const denial = Object.assign(new Error('Expected denial'), { status: 404 });
    const h = shiftsScreenHarness({ role: 'OTHER_STAFF', pathname: '/otherstaff/shifts', section,
      [`${section}Responses`]: [[row], earlier, denial] });
    let tree = await h.open();
    const refresh = find(tree, x => x.type === 'ScrollView')[0].props.refreshControl.props.onRefresh;
    refresh();
    refresh();
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'ContentState')[0]?.props.kind, 'forbidden');
    finishEarlier([row]);
    tree = await h.open();
    assert.equal(find(tree, x => x.type === 'ContentState')[0]?.props.kind, 'forbidden');
    assert.equal(find(tree, x => x.type === 'WorkerBookedShiftCard').length, 0);
  });
}

test('worker History treats a malformed first result as unavailable, not as verified empty', async () => {
  const h = shiftsScreenHarness({ role: 'OTHER_STAFF', pathname: '/otherstaff/shifts', section: 'history',
    historyResponses: [{ malformed: [] }, []] });
  let tree = await h.open();
  const state = find(tree, x => x.type === 'ContentState')[0];
  assert.equal(state?.props.kind, 'error');
  assert.equal(state.props.title, 'Could not load shift history');
  assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 0);
  state.props.onAction();
  tree = await h.open();
  assert.equal(find(tree, x => x.type === 'BookedShiftsState').length, 1);
});

test('manager exposes booked-change controls only on confirmed board with the real assignment identity', () => {
  const change = { assignmentId: 31, version: 'v1', offerId: 52, date: '2026-11-08' };
  const h = boardHarness();
  const shifts = [{ ...sample, bookingChanges: [change] }];
  const tree = openCard(h, 'confirmed', { shifts });
  const controls = h.find(tree, x => x.type === 'BookingChanges');
  assert.equal(controls.length, 1);
  assert.equal(controls[0].props.change.assignmentId, 31);
  assert.equal(controls[0].props.change.offerId, 52);
  assert.equal(controls[0].props.side, 'manager');
  const history = boardHarness();
  assert.equal(history.find(openCard(history, 'history', { shifts }), x => x.type === 'BookingChanges').length, 0);
});

const copyLabel = 'Copy to new draft';
const copyable = { ...sample, canCopyForNewPost: true };
const plain = value => JSON.parse(JSON.stringify(value));

test('native copy control is History-only and does not expand a card or alter the original', () => {
  const board = boardHarness(390);
  const copied = [];
  const copyProps = { shifts: [copyable, { ...sample, id: 71, canCopyForNewPost: false }, { ...sample, id: 72 }],
    onCopyShift: row => copied.push(row.id), canCopyShift: row => row.canCopyForNewPost === true };
  const history = board.render(props('history', copyProps));
  assert.equal(buttons(history, copyLabel).length, 1);
  let stopped = false;
  buttons(history, copyLabel)[0].props.onPress({ stopPropagation() { stopped = true; } });
  assert.deepEqual(copied, [copyable.id]);
  assert.equal(stopped, true);
  assert.equal(buttons(board.render(props('confirmed', copyProps)), copyLabel).length, 0);
});

test('authorized manager History entry opens the correct existing copy wizard via IDs and never writes', async () => {
  for (const persona of ['owner', 'organization', 'admin']) {
    const harness = containerHarness('history', { fetchHistoryShifts: async () => [
      copyable, { ...sample, id: 71, canCopyForNewPost: false }, { ...sample, id: 72 },
    ] });
    harness.state.surface = { ...harness.state.surface, persona, scopedPharmacyId: persona === 'admin' ? 7 : null };
    harness.render(); await flush();
    const board = one(harness.render(), 'Board').props;
    const [allowed, denied, unknown] = board.shifts;
    assert.equal(board.canCopyShift(allowed), true);
    assert.equal(board.canCopyShift(denied), false);
    assert.equal(board.canCopyShift(unknown), false);
    board.onCopyShift(denied); board.onCopyShift(unknown);
    board.onCopyShift(allowed); board.onCopyShift(allowed);
    assert.deepEqual(plain(harness.calls.navigation), [{
      pathname: persona === 'admin' ? '/admin/[pharmacyId]/post-shift' : '/' + persona + '/post-shift',
      params: { copyFromShiftId: String(copyable.id), pharmacyId: '7' },
    }]);
    assert.deepEqual(harness.calls.saved, []);
    assert.deepEqual(harness.calls.activation, []);
    harness.unmount();
  }
});

test('held native copy actions cannot bypass missing site rights, blur or renewed session', async () => {
  for (const change of ['rights', 'focus', 'session', 'account', 'site', 'worker']) {
    const h = containerHarness('history', { fetchHistoryShifts: async () => [copyable] });
    h.render(); await flush();
    const original = one(h.render(), 'Board').props;
    assert.ok(original.canCopyShift(copyable));
    if (change === 'rights') h.state.allowed = [];
    if (change === 'focus') h.state.focused = false;
    if (change === 'session') h.state.session++;
    if (change === 'account') h.state.user = { ...h.state.user, id: 99 };
    if (change === 'site') h.state.surface = { ...h.state.surface, scopedPharmacyId: 88 };
    if (change === 'worker') h.state.surface = { ...h.state.surface, persona: 'pharmacist' };
    if (change !== 'session') h.render();
    original.onCopyShift(copyable);
    assert.deepEqual(h.calls.navigation, [], change);
  }
});

test('copy route accepts only its strict canonical IDs and rejects duplicate or mixed form/checkout params', () => {
  const { readHistoryShiftCopyParams } = load('roles/shared/shifts/historyShiftCopyRoute.ts', {});
  assert.equal(readHistoryShiftCopyParams({ pharmacyId: '7' }), null);
  assert.deepEqual(plain(readHistoryShiftCopyParams({ copyFromShiftId: '12', pharmacyId: '7' })), {
    kind: 'history', sourceId: 12, pharmacyId: 7,
  });
  for (const invalid of [
    { copyFromShiftId: ['12', '13'] }, { copyFromShiftId: '../12' }, { copyFromShiftId: '012' },
    { pharmacyId: ['7'] }, { pharmacyId: '9007199254740992' },
    { pharmacy_id: '8' }, { edit: '12' }, { dates: '2026-12-12' }, { embedded: '1' },
    { start: '10:00' }, { employment_type: 'LOCUM' }, { role: 'PHARMACIST' }, { visibility: 'PLATFORM' },
    { dedicated_user: '91' }, { posting_checkout: '1' }, { posting_purchase_id: 'some-purchase-ref' }, { patternId: 'abc' },
  ]) {
    assert.equal(readHistoryShiftCopyParams({ copyFromShiftId: '12', pharmacyId: '7', ...invalid }).kind, 'invalid');
  }
});
