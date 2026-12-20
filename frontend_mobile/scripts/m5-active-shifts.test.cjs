// M4-05: executable Shift Centre route/panel tests (no source-text assertions).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');

const { cancellationReviewDependencies } = require('./cancellation-review-harness.cjs');
const cancellationPolicy = { policyVersion: 'agreed-v1', noticeBands: [{ minimumNoticeHours: 72, percent: 3 }],
  beforeStartPercent: 11, atOrAfterStartPercent: 19 };
const cancellationView = (react) => ({
  react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
  'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: x => x } },
  'lucide-react-native': { Square: 'Square', SquareCheck: 'SquareCheck' },
  '@/components/ui': { ScalePressable: 'ScalePressable' },
  '@/constants/tokens': { themed: light => light, colors: {}, font: { outfit: {}, inter: {} }, space: {}, radius: {}, touch: {}, type: { bodySmall: {}, bodyMedium: {}, titleSmall: {} } },
});
const root = path.resolve(__dirname, '..');
const jsx = (type, props, key) => ({ type, props: props || {}, key });
function load(relative, imports, globals = {}) {
  const baseFile = process.env.M5_BASE && path.join(process.env.M5_BASE, relative);
  const source = fs.readFileSync(baseFile && fs.existsSync(baseFile) ? baseFile : path.join(root, relative), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: relative,
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, URL, URLSearchParams, console, ...globals,
    require(name) {
      if (!Object.prototype.hasOwnProperty.call(imports, name)) {
        throw new Error('Unmocked import ' + name + ' in ' + relative);
      }
      const m = imports[name]; return m && typeof m === 'object' && 'default' in m && !m.__esModule ? { __esModule: true, ...m } : m;
    },
  }, { filename: relative });
  return module.exports;
}
const slotDisplay = load('../shared-core/src/utils/slotDisplay.ts', {});
const bookingSelection = load('../shared-core/src/domains/shifts/bookingSelection.ts', {
  '../../utils/slotDisplay': slotDisplay,
});
function collect(node, predicate, output = []) {
  if (Array.isArray(node)) {
    node.forEach(child => collect(child, predicate, output));
  } else if (node && typeof node === 'object') {
    if (predicate(node)) output.push(node);
    if (typeof node.type === 'function') collect(node.type(node.props), predicate, output);
    collect(node.props && node.props.children, predicate, output);
  }
  return output;
}

const bookingReviewText = body => typeof body === 'string' ? body : collect(body, node => node.type === 'Text')
  .map(node => [node.props.children].flat(Infinity).filter(child => typeof child === 'string').join(''))
  .join('\n\n');

function mount() {
  const state = { role: 'EXPLORER', id: 501, pathname: '/explorer/shifts',
    section: 'confirmed', tab: null, awaitingPayment: undefined, workspace: 'platform' };
  const mounted = [];
  const navigated = [];
  const slots = [];
  let hook = 0;
  const react = {
    useMemo(fn, deps) {
      const i = hook++;
      const prior = slots[i];
      if (prior && deps && deps.length === prior.deps.length &&
          deps.every((value, index) => value === prior.deps[index])) return prior.value;
      const value = fn();
      slots[i] = { deps: deps ? [...deps] : [], value };
      return value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
  };
  react.default = react;
  const router = {
    setParams(update) {
      if (Object.prototype.hasOwnProperty.call(update, 'section')) state.section = update.section;
      if (Object.prototype.hasOwnProperty.call(update, 'tab')) state.tab = update.tab;
      if (Object.prototype.hasOwnProperty.call(update, 'awaitingPayment')) state.awaitingPayment = update.awaitingPayment;
    },
    push(url) { navigated.push(url); },
  };
  const expo = { useLocalSearchParams: () => ({ section: state.section, tab: state.tab, awaitingPayment: state.awaitingPayment }),
    useRouter: () => router, usePathname: () => state.pathname };
  const core = load('roles/shared/shifts/shiftSurface.ts', {});
  const logic = load('roles/shared/shifts/shiftsScreenLogic.ts', { './shiftSurface': core });
  const surfaceHook = load('roles/shared/shifts/useShiftSurface.ts', {
    react, 'expo-router': expo,
    '@/context/AuthContext': { useAuth: () => ({ user: { role: state.role, id: state.id },
      hasCapability: () => false }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({
      workspace: state.workspace, canUsePlatform: true,
      selectedPharmacyId: 12, isLoading: false }) },
    '@/context/AdminWorkspaceContext': { useOptionalAdminWorkspace: () => null },
    '@/roles/shared/dashboard/ManagerHome': { orgCapabilities: () => ({ roster: false }) },
    './shiftSurface': core,
  });
  const tokens = { themed: light => light, colors: { pageBg: '', textMuted: '', textSecondary: '', textPrimary: '', border: '', surfaceBg: '' },
    font: { inter: { regular: '', semiBold: '' } }, radius: { nested: 1 },
    space: { sm: 1, md: 2, lg: 3 }, type: { bodySmall: { fontSize: 14, lineHeight: 20 },
      labelLarge: { fontSize: 15, lineHeight: 20 } } };
  const ui = { ContentState: 'ContentState', IconTile: 'IconTile',
    ScalePressable: 'ScalePressable', SegmentTabs: 'SegmentTabs',
    tabPanelProps: () => ({}) };
  const tabs = load('roles/shared/shifts/ShiftSectionTabs.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'expo-router': expo,
    'lucide-react-native': Object.fromEntries(['CalendarCheck', 'CircleCheck', 'Globe', 'History', 'Play', 'Users']
      .map(key => [key, key])),
    '@/components/ui': ui, './shiftSurface': core,
  });
  const panel = name => function Panel(props) { mounted.push(name); return jsx('Panel', { name, ...props }); };
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'expo-router': expo,
    'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: styles => styles } },
    'lucide-react-native': { CalendarCheck: 'CalendarCheck', ChevronRight: 'ChevronRight' },
    '@/components/ui': ui, '@/constants/tokens': tokens,
    './ActiveShiftsPage': { default: panel('manager-active') },
    './CommunityShiftsView': { default: panel('community') },
    './ConfirmedShiftsView': { default: panel('manager-confirmed') },
    './HistoryShiftsView': { default: panel('manager-history') },
    './PublicShiftsView': { default: panel('public') },
    './WorkerConfirmedShiftsView': { default: panel('personal-confirmed-api') },
    './WorkerHistoryShiftsView': { default: panel('personal-history-api') },
    './ShiftSectionTabs': tabs, './shiftSurface': core,
    './shiftsScreenLogic': logic, './useShiftSurface': surfaceHook,
  };
  const screen = load('roles/shared/shifts/ShiftsScreen.tsx', imports);
  const notification = load('utils/notificationNavigation.ts', {
    '@/roles/shared/shifts/shiftSurface': core,
    '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts'),
  });
  function render() {
    mounted.length = 0;
    hook = 0;
    const tree = screen.default();
    const nodes = collect(tree, element => element.type === 'SegmentTabs');
    return { tree, tabs: nodes[0] && Array.from(nodes[0].props.tabs, tab => tab.value),
      nodes, mounted: mounted.slice() };
  }
  return { state, mounted, navigated, render, core, notification };
}

function texts(tree) {
  return collect(tree, node => node.type === 'Text').map(node => {
    const child = node.props.children;
    return typeof child === 'string' ? child : '';
  }).filter(Boolean);
}
test('R shell_title: owner poster gets web Shift Centre title and subtitle above tabs', () => {
  const app = mount();
  app.state.role = 'OWNER';
  app.state.pathname = '/owner/shifts';
  app.state.section = 'active';
  const shown = texts(app.render().tree);
  assert.ok(shown.includes('Shift centre'), 'poster header');
  assert.ok(shown.includes('Fill open shifts, check who is booked and look back at past shifts across your pharmacies.'), 'web owner subtitle');
});
test('R shell_title: organization poster gets its distinct Shift Centre subtitle', () => {
  const app = mount();
  app.state.role = 'ORGANIZATION';
  app.state.pathname = '/organization/shifts';
  app.state.section = 'active';
  const shown = texts(app.render().tree);
  assert.ok(shown.includes('Shift centre'));
  assert.ok(shown.includes("Fill open shifts and check coverage across your organisation's pharmacies."));
});
test('C worker screen retains its existing sections without manager header', () => {
  const app = mount();
  app.state.role = 'PHARMACIST';
  app.state.pathname = '/pharmacist/shifts';
  app.state.section = 'confirmed';
  const shown = texts(app.render().tree);
  assert.equal(shown.includes('Shift centre'), false);
  assert.deepEqual(app.render().mounted, ['personal-confirmed-api']);
});


test('owner pending-payment link opens the filtered Active panel and can return to the full list', () => {
  const app = mount();
  Object.assign(app.state, { role: 'OWNER', pathname: '/owner/shifts', section: 'active', awaitingPayment: '1' });
  const readActive = () => collect(app.render().tree, node => node.type === 'Panel' && node.props.name === 'manager-active')[0]?.props;
  const queue = readActive();
  assert.equal(queue?.paymentQueue, true);
  queue.onClearPaymentQueue();
  assert.equal(readActive()?.paymentQueue, false);
  Object.assign(app.state, { role: 'ORGANIZATION', pathname: '/organization/shifts', awaitingPayment: '1' });
  assert.equal(readActive(), undefined, "an organization without shift authority does not mount the queue");
});

const deadlinePresentation = load('../shared-core/src/domains/shifts/paymentCountdown.ts', {});
const clockStart = Date.parse('2026-11-19T10:00:00Z');

function paymentClockHarness(react) {
  let now = clockStart, state = 'active', nextId = 0;
  const timers = new Map(), listeners = new Set();
  const clock = load('roles/shared/shifts/useBookingPaymentClock.ts', {
    react, 'react-native': { AppState: {
      get currentState() { return state; },
      addEventListener: (_event, handler) => {
        listeners.add(handler);
        return { remove() { listeners.delete(handler); } };
      },
    } },
  }, {
    Date: { now: () => now },
    setInterval(tick, ms) { timers.set(++nextId, { tick, ms }); return nextId; },
    clearInterval(id) { timers.delete(id); },
  });
  return { clock, timers, listeners,
    advance(ms) { now += ms; [...timers.values()].forEach(({ tick }) => tick()); },
    appState(value) { state = value; listeners.forEach(fn => fn(value)); },
  };
}

function cardFixture() {
  const noop = () => {};
  const tokens = { themed: light => light, colors: { status: { red: {} } }, font: {}, radius: {}, space: {}, touch: {} };
  const card = 'Card';
  const PaperCard = Object.assign(function Card(props) { return jsx(card, props); }, { Content: 'Card.Content' });
  const helpers = load('roles/shared/shifts/ActiveShiftsPage/utils/shiftHelpers.ts', {});
  const runtime = load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', {});
  const candidate = load('roles/shared/shifts/ActiveShiftsPage/utils/candidateHelpers.ts', {});
  const audiencePath = path.resolve(root, '../shared-core/src/domains/shifts/audience.ts');
  const audienceSource = fs.readFileSync(audiencePath, 'utf8');
  const audienceModule = { exports: {} };
  vm.runInNewContext(ts.transpileModule(audienceSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
    { module: audienceModule, exports: audienceModule.exports });
  const icons = Object.fromEntries(['Store','Share2','Pencil','Trash2','MapPin','Calendar','Users','Heart','ChevronUp','CreditCard'].map(x => [x,x]));
  const imports = {
    react: { default: { Fragment: 'Fragment' } }, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: x => x } },
    'react-native-paper': { Button: 'Button', Card: PaperCard, Checkbox: 'Checkbox', Divider: 'Divider', Text: 'Text' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    'lucide-react-native': icons, '@/components/ui/Pill': { Pill: 'Pill' }, '@/constants/tokens': tokens,
    '../ShiftTermsSummary': { ShiftTermsSummary: 'ShiftTermsSummary' },
    '@chemisttasker/shared-core': { ...audienceModule.exports, ...deadlinePresentation, ...bookingSelection, ...slotDisplay },
    './ReducedDatesReview': { ReducedDatesReview: 'ReducedDatesReview' },
    '../BookingAgreements': { BookingAgreements: 'BookingAgreements' },
    '@/features/cancellations/CancellationLink': { ShiftNoShowLink: 'ShiftNoShowLink' },
    '@/features/booking-notes/BookingNotes': { BookingNotes: 'BookingNotes' },
    '../OfferWithdrawals': { OfferWithdrawals: 'OfferWithdrawals' },
    '@/features/offers/OfferRequirements': { ManagerOfferRequirements: 'ManagerOfferRequirements' },
    '@/features/shifts/PostLifecycle': { PostLifecycleControl: 'PostLifecycleControl' },
    './components/Escalation/EscalationStepper': { default: 'EscalationStepper' },
    './components/Candidates/PublicLevelView': { default: 'PublicLevelView' },
    './components/Candidates/CommunityLevelView': { default: 'CommunityLevelView' },
    './components/CandidatesSkeleton': { default: 'CandidatesSkeleton' },
    './utils/shiftHelpers': helpers, './utils/candidateHelpers': candidate,
    './utils/displayHelpers': { getCardBorderColor: () => '' }, './utils/activeShiftRuntime': runtime,
    './theme': { customTheme: { colors: {}, spacing: {} } }, './styles': { styles: {} },
  };
  const component = load('roles/shared/shifts/ActiveShiftsPage/ActiveShiftCards.tsx', imports).default;
  const shift = { id: 12, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', isUrgent: true,
    slots: [{ id: 34, date: '2026-11-07' }], paymentOptions: [{ offerId: 81, slotId: 34 }] };
  const state = { expandedShifts: new Set(), selectedLevelByShift: {}, selectedSlotByShift: {}, paymentSlotSelection: {},
    setPaymentSlotSelection: noop, pillPayingShiftId: null, sharingShiftId: null, actionLoading: {},
    slotHasUpdatesByShift: { 12: { 34: true } }, revealingInterestId: null, buzzLoadingOfferId: null, reviewLoadingId: null,
    setDeleteConfirmDialog: x => { state.dialog = x; }, setSelectedLevelByShift: noop };
  const actions = { getTabKey: (id, level) => `${id}:${level}`, resolveSlotId: runtime.resolveSlotIdAny,
    isDedicatedShift: () => false, toggleShiftExpansion: id => state.expandedShifts.has(id) ? state.expandedShifts.delete(id) : state.expandedShifts.add(id),
    handleShare: s => { state.shared = s.id; }, handleEditShift: s => { state.edited = s.id; },
    loadTabDataForShift: async (s, level) => { state.reloadedTab = [s.id, level]; },
    loadShifts: async () => { state.reloadedShifts = true; } };
  const data = { orderedShifts: [shift], tabData: { '12:FULL_PART_TIME': { membersBySlot: { 34: [
    { userId: 1, status: 'interested' }, { userId: 2, status: 'interested' }, { userId: 1, status: 'interested' },
  ] } } }, counterOffersByShift: {}, counterOffersLoadingByShift: {} };
  return { shift, state, actions, data, component, render: () => component({ data, state, actions }) };
}
const findNodes = (tree, predicate) => collect(tree, predicate);
const labels = tree => findNodes(tree, n => n.type === 'Pill').map(n => n.props.label);
const button = (tree, label) => findNodes(tree, n => n.props && (n.props.accessibilityLabel === label || (n.type === 'Button' && n.props.children === label)))[0];
test('booking notes mount for actual confirmed assignments, never an accepted offer awaiting confirmation', () => {
  const f = cardFixture(); button(f.render(), 'Manage candidates').props.onPress();
  assert.equal(new Set(findNodes(f.render(), node => node.type === 'BookingNotes')).size, 0);
  f.shift.slotAssignments = [{ slotId: 34, userId: 21 }];
  const controls = [...new Set(findNodes(f.render(), node => node.type === 'BookingNotes'))];
  assert.equal(controls.length, 1); assert.equal(controls[0].props.shiftId, f.shift.id);
  assert.equal(Boolean(controls[0].props.readOnly), false);
  assert.ok(new Set(findNodes(f.render(), node => node.type === 'BookingAgreements')).size >= 1);
});
test('expanded active post mounts booking requirements for that exact shift beside offer withdrawal', () => {
  const f = cardFixture();
  assert.equal(findNodes(f.render(), node => node.type === 'ManagerOfferRequirements').length, 0);
  button(f.render(), 'Manage candidates').props.onPress();
  // collect follows the mocked PaperCard's children twice; deduplicate the same node identity.
  const controls = [...new Set(findNodes(f.render(), node => node.type === 'ManagerOfferRequirements'))];
  assert.equal(controls.length, 1); assert.equal(controls[0].props.shiftId, f.shift.id);
  assert.equal(new Set(findNodes(f.render(), node => node.type === 'OfferWithdrawals')).size, 1);
});
test('R audience_pill: internal and platform labels and reach hints', () => {
  const f = cardFixture(); let tree = f.render();
  assert.ok(labels(tree).includes('Internal \u00b7 My Pharmacy'));
  assert.ok(findNodes(tree, n => n.props?.accessibilityHint === 'Visible now to your full-time and part-time team. Escalate inside the card to reach more people.').length);
  f.shift.visibility = 'PLATFORM'; tree = f.render();
  assert.ok(labels(tree).includes('Platform \u00b7 ChemistTasker'));
  assert.ok(findNodes(tree, n => n.props?.accessibilityHint === 'Visible now to verified professionals across ChemistTasker.').length);
});
test('R status_pills_collapsed: unique interested, payment and new activity', () => {
  const shown = labels(cardFixture().render());
  for (const label of ['2 waiting for review', 'Awaiting confirmation', 'New activity']) assert.ok(shown.includes(label), label);
});
test('R metrics_and_hints: metric names and accessible explanations', () => {
  const tree = cardFixture().render(); const shown = texts(tree);
  for (const label of ['Slots', 'Candidates', 'Interested']) assert.ok(shown.includes(label), label);
  for (const hint of ['Dates in this shift. Each date is filled separately.', 'Everyone who responded or was invited, across all dates and audiences.', 'Said yes or sent an offer, and are waiting for your review.']) assert.ok(findNodes(tree, n => n.props?.accessibilityHint === hint).length, hint);
});
test('R humanized_pills: role, employment and urgency', () => {
  const shown = labels(cardFixture().render());
  for (const label of ['Pharmacist', 'Locum', 'Urgent']) assert.ok(shown.includes(label), label);
});
test('R manage_candidates_toggle: expanded state and candidate workspace', () => {
  const f = cardFixture(); let tree = f.render();
  assert.equal(button(tree, 'Manage candidates').props.accessibilityState.expanded, false);
  button(tree, 'Manage candidates').props.onPress(); tree = f.render();
  assert.equal(button(tree, 'Hide candidates').props.accessibilityState.expanded, true);
  assert.ok(findNodes(tree, n => n.type === 'EscalationStepper').length);
  button(tree, 'Hide candidates').props.onPress();
  assert.equal(button(f.render(), 'Manage candidates').props.accessibilityState.expanded, false);
});
test('C card body and edit remain available while ordinary-post deletion becomes reviewable withdrawal', async () => {
  const f = cardFixture(); const tree = f.render();
  button(tree, 'Edit shift').props.onPress({ stopPropagation() {} }); assert.equal(f.state.edited, 12);
  assert.equal(button(tree, 'Delete shift'), undefined);
  const controls = [...new Set(findNodes(tree, n => n.type === 'PostLifecycleControl'))];
  assert.equal(controls.length, 1); assert.equal(controls[0].props.shiftId, 12);
  await controls[0].props.onChanged();
  assert.deepEqual(f.state.reloadedTab, [12, 'FULL_PART_TIME']); assert.equal(f.state.reloadedShifts, true);
  findNodes(tree, n => n.type === 'TouchableOpacity' && !n.props.accessibilityLabel)[0].props.onPress();
  assert.equal(f.state.expandedShifts.has(12), true);
});
test('R withdrawn posts stay on the active card with the canonical current state and visible status', () => {
  const f = cardFixture(); f.shift.postingState = { shiftId: 12, revision: 3, state: 'WITHDRAWN', withdrawnAt: '2026-11-30T12:00:00Z' };
  const tree = f.render(), controls = [...new Set(findNodes(tree, n => n.type === 'PostLifecycleControl'))];
  assert.equal(controls[0].props.postingState, f.shift.postingState); assert.ok(labels(tree).includes('Post withdrawn'));
});
test('R share_label: share action retains its handler', () => {
  const f = cardFixture(); const share = button(f.render(), 'Share shift link');
  assert.ok(share); share.props.onPress({ stopPropagation() {} }); assert.equal(f.state.shared, 12);
});

function mountedActive(overrides = {}) {
  const card = cardFixture();
  const surface = { ready: true, scopeKey: 'owner:7', canManageShifts: true,
    persona: 'owner', scopedPharmacyId: 7, ...overrides.surface };
  const params = { ...overrides.params };
  const user = { id: 91, role: 'OWNER' };
  let session = 1;
  const calls = { posts: [], share: [], checkout: [], previews: [], pillsPreviews: [], buzz: [], pills: [], tabLoads: [], alerts: [], rendered: [], reload: 0 };
  let settledCheckout;
  const waitCheckout = new Promise(resolve => { settledCheckout = resolve; });
  let settledBuzz;
  const waitBuzz = new Promise(resolve => { settledBuzz = resolve; });
  const stateSlots = [], refSlots = [], memoSlots = [], effectSlots = [];
  let stateIndex = 0, refIndex = 0, memoIndex = 0, effectIndex = 0, queued = [], dirty = false, instance = 0;
  // With overrides.effects, memo/callback/effect hooks follow React's dependency rules and a key change remounts.
  const changed = (prev, deps) => !prev || !deps || deps.length !== prev.length || deps.some((v, i) => !Object.is(v, prev[i]));
  const memo = (fn, deps) => {
    const i = memoIndex++;
    if (changed(memoSlots[i]?.deps, deps)) memoSlots[i] = { value: fn(), deps };
    return memoSlots[i].value;
  };
  const react = {
    useState(init) {
      const i = stateIndex++, owner = instance;
      if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init;
      return [stateSlots[i], value => {
        if (owner !== instance) return; // an unmounted instance's setState is a no-op
        const next = typeof value === 'function' ? value(stateSlots[i]) : value;
        if (!Object.is(next, stateSlots[i])) dirty = true;
        stateSlots[i] = next;
      }];
    },
    useRef(init) {
      const i = refIndex++;
      return refSlots[i] ||= { current: init };
    },
    useMemo: overrides.effects ? memo : fn => fn(),
    useCallback: overrides.effects ? (fn, deps) => memo(() => fn, deps) : fn => fn,
    useEffect: overrides.effects ? (fn, deps) => {
      const i = effectIndex++;
      if (changed(effectSlots[i]?.deps, deps)) queued.push([i, fn, deps]);
    } : () => {},
  };
  react.default = react;
  react.useLayoutEffect = react.useEffect;
  const { policy } = cancellationReviewDependencies(load, cancellationView(react), () => session);
  const t = {};
  const runtime = load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', t);
  const shiftHelpers = load('roles/shared/shifts/ActiveShiftsPage/utils/shiftHelpers.ts', t);
  const candidate = load('roles/shared/shifts/ActiveShiftsPage/utils/candidateHelpers.ts', t);
  const offerHelpers = load('roles/shared/shifts/ActiveShiftsPage/utils/offerHelpers.ts', t);
  const displayClock = paymentClockHarness(react);
  const core = {
    ...deadlinePresentation,
    ...bookingSelection, ...slotDisplay,
    payShiftWithPills: overrides.pills ?? (() => new Promise(() => {})),
    getPillsCancellationReview: async (...args) => {
      calls.pillsPreviews.push(args);
      return overrides.pillsPreview ? overrides.pillsPreview(...args) : null;
    },
    previewShiftFulfillment: async (...args) => {
      calls.previews.push(args);
      return overrides.preview ? overrides.preview(...args) : { free: false, currency: 'AUD', amountCents: 6000, confirmationMethod: null };
    },
    chargeShiftFulfillment: async (...args) => {
      calls.checkout.push(args);
      await waitCheckout;
      if (overrides.checkout) return overrides.checkout(...args);
      return {};
    },
    resumeFulfillmentCheckout: async () => ({}),
    expireFulfillmentCheckout: async () => ({}),
    getFulfillmentCheckoutStatus: overrides.checkoutStatus ?? (async () => ({status: 'pending', message: 'Booking is not yet confirmed.'})),
    normalizeShiftWorkProfile: profile => profile,
    buzzShiftOffer: async (...args) => { calls.buzz.push(args); await waitBuzz; return { detail: 'Reminder sent' }; },
  };
  const page = load('roles/shared/shifts/ActiveShiftsPage/index.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Alert: { alert: (...args) => calls.alerts.push(args) }, View: 'View', ScrollView: 'ScrollView',
      Linking: { openURL: async () => {} },
    },
    'lucide-react-native': { Plus: 'Plus' },
    'react-native-paper': { Text: 'Text', Snackbar: 'Snackbar' },
    '@/components/ui': { ScalePressable: 'ScalePressable' },
    '@/constants/tokens': { themed: light => light, colors: {}, space: {} },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': {
      useLocalSearchParams: () => params,
      useRouter: () => ({ push: url => calls.posts.push(url) }),
    },
    '@react-native-async-storage/async-storage': {
      getItem: async () => null, setItem: async () => null,
    },
    '@/utils/pushNotifications': { subscribeShiftSlotActivity: () => ({ remove() {} }) },
    '@/utils/authSession': { getSessionGeneration: () => session },
    '../cancellation-policy-review': policy,
    '@chemisttasker/shared-core': core,
    '@/context/AuthContext': { useAuth: () => ({ user }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ setSelectedPharmacyId: async () => {}, setSelectedPharmacyName: async () => {} }) },
    '../shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
    // overrides.fetchAll mounts the real data hook over mocked shared-core loaders.
    './hooks/useShiftsData': overrides.fetchAll ? load('roles/shared/shifts/ActiveShiftsPage/hooks/useShiftsData.ts', {
      react, '../utils/activeShiftRuntime': runtime,
      '@chemisttasker/shared-core': { fetchAllActiveShifts: overrides.fetchAll, fetchPosterShiftDetailService: overrides.fetchDetail, fetchConfirmedShiftDetailService: overrides.fetchConfirmed },
    }) : {
      useShiftsData: () => ({
        shifts: overrides.shifts ?? [card.shift],
        setShifts: () => {},
        loading: Boolean(overrides.loading),
        error: overrides.error ?? null,
        loadShifts: async () => { calls.reload++; },
      }),
    },
    // overrides.memberStatus mounts the real tab-data hook over mocked shared-core loaders.
    './hooks/useTabData': overrides.memberStatus ? load('roles/shared/shifts/ActiveShiftsPage/hooks/useTabData.ts', {
      react, '../utils/shiftHelpers': shiftHelpers, '../utils/activeShiftRuntime': runtime,
      '@chemisttasker/shared-core': { fetchShiftMemberStatus: overrides.memberStatus, fetchShiftInterests: overrides.interests },
    }) : {
      useTabData: () => overrides.tabs ? {
        tabData: overrides.tabs.data,
        setTabData: update => { overrides.tabs.data = typeof update === 'function' ? update(overrides.tabs.data) : update; },
        loadTabDataForShift: async (s, level) => { calls.tabLoads.push([s.id, level]); },
      } : ({
        tabData: { '12_FULL_PART_TIME': card.data.tabData['12:FULL_PART_TIME'] },
        setTabData: () => {},
        loadTabDataForShift: async (s, level) => { calls.tabLoads.push([s.id, level]); },
      }),
    },
    './hooks/useCounterOffers': {
      useCounterOffers: () => ({
        counterOffersByShift: { 12: [] }, counterOffersLoadingByShift: {},
        counterOffersErrorByShift: {}, loadCounterOffers: async () => {}, loadCounterOffersBatch: async () => {},
        acceptOffer: async () => ({}), rejectOffer: async () => ({}),
        counterActionLoading: {}, updateOfferCache: () => {},
      }),
    },
    './hooks/useRevealInterest': {
      useRevealInterest: () => ({ revealInterest: async () => ({}), revealingInterestId: null }),
    },
    './hooks/useWorkerRatings': {
      useWorkerRatings: () => ({ summary: null, comments: [], page: 1, pageCount: 0,
        loadRatings: async () => {}, reset: () => {} }),
    },
    // overrides.escalate mounts the real action hook over a mocked escalate service.
    './hooks/useShiftActions': overrides.escalate ? load('roles/shared/shifts/ActiveShiftsPage/hooks/useShiftActions.ts', {
      react, '@chemisttasker/shared-core': { escalateShiftService: overrides.escalate },
    }) : {
      useShiftActions: () => ({
        actionLoading: {}, handleEscalate: async () => true,
        handleDelete: async () => true, handleAccept: overrides.handleAccept ?? (async () => ({})),
      }),
    },
    './hooks/useShareShift': {
      useShareShift: () => ({ sharingShiftId: null, handleShare: async s => { calls.share.push(s.id); } }),
    },
    '../useShiftSurface': { useShiftSurface: () => surface },
    '../useBookingPaymentClock': displayClock.clock,
    '@/components/ui/ContentState': { ContentState: 'ContentState' },
    '@/components/ui/ConfirmDialog': { ConfirmDialog: 'ConfirmDialog' },
    './components/Dialogs/CounterOfferDialog': { default: 'CounterOfferDialog' },
    './ActiveShiftCards': { default: props => {
      overrides.captureActions?.(props.actions);
      calls.rendered.push(props.data.orderedShifts.map(s => s.id));
      return card.component(props);
    } },
    './utils/shiftHelpers': shiftHelpers,
    './utils/candidateHelpers': candidate,
    './utils/offerHelpers': offerHelpers,
    './utils/activeShiftRuntime': runtime,
    './styles': { styles: {} },
  }).default;

  const expanded = (node, out = []) => {
    if (Array.isArray(node)) node.forEach(child => expanded(child, out));
    else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') expanded(node.type(node.props), out);
      else {
        out.push(node);
        expanded(node.props?.children, out);
      }
    }
    return out;
  };
  let centreKey;
  function render() {
    for (let pass = 0; pass < 50; pass++) {
      stateIndex = 0; refIndex = 0; memoIndex = 0; effectIndex = 0; queued = []; dirty = false;
      const element = page({ title: 'Active Shifts' });
      if (overrides.effects && centreKey !== undefined && element.key !== centreKey) {
        effectSlots.forEach(slot => slot?.cleanup?.());
        stateSlots.length = refSlots.length = memoSlots.length = effectSlots.length = 0;
        instance++;
      }
      centreKey = element.key;
      const tree = expanded(element);
      for (const [i, fn, deps] of queued) {
        effectSlots[i]?.cleanup?.();
        effectSlots[i] = { deps, cleanup: fn() };
      }
      if (!dirty) return tree;
    }
    throw Error('Active shifts state never settled');
  }
  async function flush() {
    let tree;
    for (let k = 0; k < 10; k++) {
      await new Promise(resolve => setImmediate(resolve));
      tree = render();
    }
    return tree;
  }
  return { displayClock, render, flush, calls, surface, params, rotateSession() { session++; }, finishCheckout: () => settledCheckout(), finishBuzz: () => settledBuzz(), card };
}

test('C mounted ActiveShiftsPage renders the real cards with audience, metrics and review attention', () => {
  const h = mountedActive();
  let tree = h.render();
  assert.ok(tree.some(n => n.type === 'Text' && n.props.children === 'Active Shifts'));
  for (const label of ['Internal · My Pharmacy', '2 waiting for review', 'Awaiting confirmation']) {
    assert.ok(tree.some(n => n.type === 'Pill' && n.props.label === label), label);
  }
  for (const label of ['Slots', 'Candidates', 'Interested']) {
    assert.ok(tree.some(n => n.type === 'Text' && n.props.children === label), label);
  }
  const toggle = tree.find(n => n.type === 'Button' && n.props.children === 'Manage candidates');
  assert.ok(toggle && toggle.props.accessibilityState.expanded === false);
  toggle.props.onPress();
  tree = h.render();
  assert.ok(tree.some(n => n.type === 'EscalationStepper'), 'the actual card opens the candidate workspace');
  assert.ok(tree.some(n => n.type === 'Button' && n.props.children === 'Hide candidates'));
});

test('C mounted ActiveShiftsPage renders correct empty/error/permission states without cards', () => {
  for (const [opts, kind, title] of [
    [{ shifts: [] }, 'empty', 'No active shifts'],
    [{ error: 'Network unavailable' }, 'error', 'Active shifts did not load'],
    [{ surface: { canManageShifts: false } }, 'forbidden', 'No shift management access'],
  ]) {
    const h = mountedActive(opts);
    const tree = h.render();
    const status = tree.find(n => n.type === 'ContentState');
    assert.ok(status, `expected mounted ${kind}`);
    assert.equal(status.props.kind, kind);
    assert.equal(status.props.title, title);
    assert.equal(tree.some(n => n.type === 'Pill'), false);
    if (kind === 'error') {
      status.props.onAction();
      assert.equal(h.calls.reload, 1);
    }
  }
});

// M1: accepted offers can compete for the same occurrence. A manager must
// explicitly choose between overlapping offers; do not restore auto-selection.
function bookingOption(offerId, slotId, date, confirmationMethod = null) {
  return { offerId, slotId, candidateName: `Worker ${offerId}`, confirmationMethod,
    occurrences: [{ occurrenceId: `${slotId}:${date}`, slotId, date, startTime: '09:00', endTime: '17:00' }] };
}
// The pay controls are touchables wrapping a Text label, so match on the label they contain.
const touchableWith = (tree, pattern) => tree.filter(n => n.type === 'TouchableOpacity' &&
  collect(n.props.children, c => c.type === 'Text' && pattern.test([].concat(c.props.children).join(''))).length);
test('C mounted ActiveShiftsPage keeps rapid payment taps single-flight', async () => {
  const shift = { id: 12, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    slots: [{ id: 34, date: '2026-11-20' }, { id: 35, date: '2026-11-21' }],
    paymentOptions: [bookingOption(81, 34, '2026-11-20'), bookingOption(82, 34, '2026-11-20'), bookingOption(83, 35, '2026-11-21')] };
  const h = mountedActive({ shifts: [shift] });
  let tree = h.render();
  assert.ok(tree.find(n => n.type === 'Card'), 'real active card is mounted');
  tree.find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  tree = h.render();
  const [unselected] = touchableWith(tree, /Pay by card/);
  assert.ok(unselected, 'a payable shift must render the card control');
  assert.equal(unselected.props.disabled, true, 'competing offers must not be auto-selected');
  assert.equal(h.calls.checkout.length, 0);
  touchableWith(tree, /Offer #81/)[0].props.onPress();
  touchableWith(h.render(), /Offer #83/)[0].props.onPress();
  const [checkout] = touchableWith(h.render(), /Pay by card/);
  assert.notEqual(checkout.props.disabled, true);
  const first = checkout.props.onPress(), second = checkout.props.onPress();
  assert.equal(h.calls.previews.length, 1, 'rapid taps request one fee preview');
  assert.equal(h.calls.checkout.length, 0, 'review does not start a payment');
  await Promise.all([first, second]);
  const review = h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment');
  assert.match(bookingReviewText(review.props.body), /AUD \$60\.00/);
  review.props.onConfirm(); review.props.onConfirm();
  assert.equal(h.calls.checkout.length, 1, 'rapid confirmation starts one checkout');
  assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81, 83], occurrenceIds: { 81: ['34:2026-11-20'], 83: ['35:2026-11-21'] }, mixed: false, quotedAmountCents: 6000, platform: 'mobile' }],
    'only the explicitly selected occurrence bundles are charged');
  h.finishCheckout();
  await new Promise(resolve => setImmediate(resolve));
  touchableWith(h.render(), /Offer #82/)[0].props.onPress();
  await touchableWith(h.render(), /Pay by card/)[0].props.onPress();
  assert.equal(h.calls.checkout.length, 1, 'a changed selection requires another review');
  h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment').props.onConfirm();
  assert.equal(h.calls.checkout.length, 2, 'a settled checkout releases the lock for the next payment');
  assert.deepEqual(plain(h.calls.checkout[1]), [12, { offerIds: [83, 82], occurrenceIds: { 83: ['35:2026-11-21'], 82: ['34:2026-11-20'] }, mixed: false, quotedAmountCents: 6000, platform: 'mobile' }],
    'the row the poster picked replaces the other offer on the same slot');
});

test('R mounted M5-02 Buzz action does not double-send from same render', async () => {
  let actions;
  const h=mountedActive({captureActions: captured=>{actions=captured;}});
  h.render();
  assert.equal(typeof actions.handleBuzzWorker,'function');
  const first=actions.handleBuzzWorker(901);
  const second=actions.handleBuzzWorker(901);
  assert.equal(h.calls.buzz.length,1,'a second immediate tap must not send a duplicate reminder');
  h.finishBuzz();
  await Promise.all([first,second]);
  await actions.handleBuzzWorker(0);
  assert.equal(h.calls.buzz.length,1,'invalid offers cannot send reminders');
  await actions.handleBuzzWorker(901);
  assert.equal(h.calls.buzz.length,2,'completed reminder permits an explicit later retry');
});

function twoSlotOffer() {
  const shift = { id: 12, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    slots: [{ id: 201, date: '2026-11-20' }, { id: 202, date: '2026-11-21' }], paymentOptions: [] };
  const member = slotId => ({ userId: 87, slotId, status: 'interested', displayName: 'Wren Worker' });
  const tabs = { data: { '12_FULL_PART_TIME': { loading: false, error: null,
    members: [member(201), member(202)], membersBySlot: { 201: [member(201)], 202: [member(202)] } } } };
  let release;
  const accepted = new Promise(resolve => { release = resolve; });
  let actions;
  const h = mountedActive({ shifts: [shift], tabs, handleAccept: async () => { await accepted; return { offerId: 555 }; },
    captureActions: captured => { actions = captured; } });
  h.render();
  const dialog = () => h.render().find(n => n.type === 'CounterOfferDialog');
  return { shift, member, tabs, h, dialog, release: () => release(), actions: () => actions };
}
test('R slot-specific offer: assigning W to slot A leaves W on slot B unpatched', async () => {
  const f = twoSlotOffer();
  await f.actions().handleReviewCandidate(f.shift, f.member(201), null, 201);
  assert.equal(f.dialog().props.slotId, 201);
  const assign = f.dialog().props.onAssign(87, 201);
  f.release(); await assign;
  const data = f.tabs.data['12_FULL_PART_TIME'];
  assert.equal(data.membersBySlot[201][0].pendingOfferId, 555, 'slot A shows its pending offer');
  assert.equal(data.membersBySlot[202][0].pendingConfirmation, undefined, 'slot B must not be marked pending');
  assert.equal(data.members.find(m => m.slotId === 202).pendingConfirmation, undefined, 'flat slot B record stays clean');
  assert.equal(data.members.find(m => m.slotId === 201).pendingConfirmation, true);
  await f.actions().handleReviewCandidate(f.shift, data.membersBySlot[202][0], null, 202);
  assert.equal(f.dialog().props.candidate.pendingConfirmation, false, 'slot B dialog still offers Assign');
});
test('R slot-specific offer: a slot A result must not change an open slot B dialog', async () => {
  const f = twoSlotOffer();
  await f.actions().handleReviewCandidate(f.shift, f.member(201), null, 201);
  const assign = f.dialog().props.onAssign(87, 201);
  await f.actions().handleReviewCandidate(f.shift, f.member(202), null, 202);
  f.release(); await assign;
  assert.equal(f.dialog().props.slotId, 202);
  assert.equal(f.dialog().props.candidate.pendingConfirmation, false);
  assert.equal(f.dialog().props.candidate.pendingOfferId, null);
});
test('C slot-specific offer: the assigned slot dialog shows its pending offer', async () => {
  const f = twoSlotOffer();
  await f.actions().handleReviewCandidate(f.shift, f.member(201), null, 201);
  const assign = f.dialog().props.onAssign(87, 201);
  f.release(); await assign;
  assert.equal(f.dialog().props.candidate.pendingConfirmation, true);
  assert.equal(f.dialog().props.candidate.pendingOfferId, 555);
});

function escalationShift() {
  return { id: 12, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    allowedEscalationLevels: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM'], slots: [{ id: 34, date: '2026-11-20' }], paymentOptions: [] };
}
function openWorkspace(h) {
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  return h.render().find(n => n.type === 'EscalationStepper').props;
}
const snackbarText = tree => tree.find(n => n.type === 'Snackbar' && n.props.visible)?.props.children;
test('C escalation: locked level is refused locally, success reloads, server refusal keeps the level', async () => {
  const sent = [];
  let outcome = async () => ({});
  for (const surface of [{}, { persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 }]) {
    const h = mountedActive({ shifts: [escalationShift()], surface, escalate: (...args) => { sent.push(args); return outcome(); } });
    sent.length = 0; outcome = async () => ({});
    let stepper = openWorkspace(h);
    h.calls.tabLoads.length = 0;
    stepper.onSelectLevel('PLATFORM');
    assert.equal(snackbarText(h.render()), 'Escalate to this level to review members status.');
    assert.deepEqual(sent, [], 'a locked level never calls the server');
    assert.deepEqual(h.calls.tabLoads, []);
    await stepper.onEscalate(escalationShift(), 'LOCUM_CASUAL');
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), [[12, { targetVisibility: 'LOCUM_CASUAL' }]], 'one escalate call (Dee too)');
    assert.deepEqual(h.calls.tabLoads, [[12, 'LOCUM_CASUAL']], 'reloads the new level');
    assert.equal(h.calls.reload, 1, 'reloads shifts');
    stepper = h.render().find(n => n.type === 'EscalationStepper').props;
    assert.equal(stepper.selectedLevel, 'LOCUM_CASUAL');
    outcome = async () => { throw Object.assign(new Error('Permission denied.'), { status: 403 }); };
    await stepper.onEscalate(escalationShift(), 'PLATFORM');
    const tree = h.render();
    assert.equal(snackbarText(tree), 'Failed to escalate shift', 'web shows the same failure text');
    assert.equal(tree.find(n => n.type === 'EscalationStepper').props.selectedLevel, 'LOCUM_CASUAL', 'level unchanged');
    assert.equal(h.calls.reload, 1, 'no reload after a refusal');
    assert.equal(h.calls.tabLoads.length, 1);
  }
});
test('C payment box: Pills pays explicit non-overlapping accepted offers once', async () => {
  let finish;
  const shift = { id: 12, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    slots: [{ id: 34, date: '2026-11-20' }, { id: 35, date: '2026-11-21' }],
    paymentOptions: [bookingOption(81, 34, '2026-11-20'), bookingOption(82, 34, '2026-11-20'), bookingOption(83, 35, '2026-11-21')] };
  const h = mountedActive({ shifts: [shift], pills: (...args) => { h.calls.pills.push(args); return new Promise(r => { finish = r; }); } });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  let tree = h.render();
  const choices = tree.filter(n => n.type === 'TouchableOpacity' && n.props.accessibilityRole === 'checkbox');
  assert.equal(choices.length, 3, 'all accepted offers remain available for review');
  assert.ok(choices.every(n => n.props.accessibilityState.checked === false), 'no competing offer is selected');
  assert.equal(touchableWith(tree, /Pay selected with Pills/)[0].props.disabled, true);
  touchableWith(tree, /Offer #83/)[0].props.onPress();
  touchableWith(h.render(), /Offer #82/)[0].props.onPress();
  const [pills] = touchableWith(h.render(), /Pay selected with Pills/);
  assert.ok(pills, 'Pills control rendered');
  pills.props.onPress(); pills.props.onPress();
  assert.equal(h.calls.pills.length, 1, 'single-flight');
  assert.deepEqual(plain(h.calls.pills[0]), [12, [83, 82], { 83: ['35:2026-11-21'], 82: ['34:2026-11-20'] }], 'only the selected frozen occurrences');
  finish({ detail: 'Paid' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(snackbarText(h.render()), 'Paid');
  assert.equal(h.calls.reload, 1);
});
test('C personas: Sam (no shift management) never mounts the candidate workspace', () => {
  const h = mountedActive({ shifts: [escalationShift()], surface: { persona: 'admin', canManageShifts: false, scopeKey: 'admin:7' } });
  const tree = h.render();
  assert.equal(tree.find(n => n.type === 'ContentState')?.props.kind, 'forbidden');
  assert.equal(tree.some(n => n.type === 'EscalationStepper' || n.type === 'Card'), false);
  assert.deepEqual(h.calls.tabLoads, [], 'no member-status loads');
});
function countedDataHooks() {
  const sent = { shifts: 0, members: 0, interests: 0 };
  return { sent, effects: true,
    fetchAll: async () => { sent.shifts++; return [{ ...escalationShift(), pharmacy: 7 }]; },
    memberStatus: async () => { sent.members++; return []; },
    interests: async () => { sent.interests++; return []; } };
}
test('R personas: Sam with both real data hooks requests no active shifts, member status or interests', async () => {
  const hooks = countedDataHooks();
  const h = mountedActive({ ...hooks, surface: { persona: 'admin', canManageShifts: false, scopeKey: 'admin:7', scopedPharmacyId: 7 } });
  const tree = await h.flush();
  assert.equal(tree.find(n => n.type === 'ContentState')?.props.kind, 'forbidden');
  assert.equal(tree.some(n => n.type === 'EscalationStepper' || n.type === 'Card'), false);
  assert.deepEqual(hooks.sent, { shifts: 0, members: 0, interests: 0 }, 'zero fetchAllActiveShifts / fetchShiftMemberStatus / fetchShiftInterests calls');
});
test('C personas: owner and Dee with both real data hooks load shifts and member status', async () => {
  for (const surface of [{}, { persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 }]) {
    const hooks = countedDataHooks();
    const h = mountedActive({ ...hooks, surface });
    const tree = await h.flush();
    assert.ok(tree.some(n => n.type === 'Card'), 'shift card rendered');
    assert.equal(hooks.sent.shifts, 1, 'one fetchAllActiveShifts call');
    assert.ok(hooks.sent.members >= 1, 'member status loaded for the shift slot');
  }
});

const plain = value => JSON.parse(JSON.stringify(value));
function linkedShift(extra = {}) {
  return { id: 12, visibility: 'PLATFORM', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', pharmacy: 7,
    allowedEscalationLevels: ['FULL_PART_TIME', 'PLATFORM'],
    slots: [{ id: 34, date: '2026-11-20' }, { id: 35, date: '2026-11-21' }], paymentOptions: [], ...extra };
}
test('C deep links: shift_id + slot_id expand that shift and select that slot', async () => {
  const h = mountedActive({ effects: true, shifts: [linkedShift()], params: { shift_id: '12', slot_id: '35' } });
  const tree = await h.flush();
  assert.ok(tree.some(n => n.type === 'Button' && n.props.children === 'Hide candidates'), 'linked shift is expanded');
  assert.equal(tree.find(n => n.type === 'PublicLevelView').props.slotId, 35, 'linked slot selected');
});
test('C deep links: a new notification_id reloads exactly once', async () => {
  const fetches = [];
  const h = mountedActive({ effects: true, params: { notification_id: 'n1' },
    fetchAll: async () => { fetches.push(1); return [linkedShift()]; } });
  await h.flush();
  assert.equal(fetches.length, 1);
  await h.flush();
  assert.equal(fetches.length, 1, 'rerender with the same notification does not reload');
  h.params.notification_id = 'n2';
  await h.flush();
  assert.equal(fetches.length, 2, 'a new notification reloads once');
});
test('C deep links: dedicated shifts are listed first under Direct / Private Offers', () => {
  const h = mountedActive({ shifts: [linkedShift(), linkedShift({ id: 14, dedicatedUser: 88 })] });
  const tree = h.render();
  assert.deepEqual(plain(h.calls.rendered.at(-1)), [14, 12]);
  const heading = tree.findIndex(n => n.type === 'Text' && n.props.children === 'Direct / Private Offers');
  assert.ok(heading >= 0, 'private section heading shown');
  assert.equal(tree.filter(n => n.type === 'Text' && n.props.children === 'Direct / Private Offers').length, 1);
  assert.ok(heading < tree.findIndex(n => n.type === 'Card'), 'heading sits above the first (private) card');
});
test('C deep links: a checkout conflict keeps its three choices', async () => {
  const shift = linkedShift({ visibility: 'FULL_PART_TIME', paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  const h = mountedActive({ shifts: [shift], checkout: async () => {
    throw Object.assign(new Error('conflict'), { status: 409, payload: { checkout_id: 'c1' } });
  } });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  await touchableWith(h.render(), /Pay by card/)[0].props.onPress();
  h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment').props.onConfirm();
  h.finishCheckout();
  for (let k = 0; k < 5; k++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.alerts.length, 1);
  assert.equal(h.calls.alerts[0][0], 'Checkout already in progress');
  assert.deepEqual(plain(h.calls.alerts[0][2].map(b => b.text)), ['Cancel', 'Expire unpaid and replace', 'Continue existing']);
});

test('C scope: Dee scoped to A sees only A rows', async () => {
  const h = mountedActive({ effects: true, surface: { persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 },
    fetchAll: async () => [linkedShift(), linkedShift({ id: 13, pharmacy: 8 })] });
  await h.flush();
  assert.deepEqual(plain(h.calls.rendered.at(-1)), [12]);
  assert.equal(h.calls.rendered.some(ids => ids.includes(13)), false, 'B row never rendered');
});
test('R scope: Sam gets the forbidden state and never loads active shifts', async () => {
  const fetches = [];
  const h = mountedActive({ effects: true, surface: { persona: 'admin', canManageShifts: false, scopeKey: 'admin:7', scopedPharmacyId: 7 },
    fetchAll: async () => { fetches.push(1); return [linkedShift()]; } });
  const tree = await h.flush();
  assert.equal(tree.find(n => n.type === 'ContentState')?.props.kind, 'forbidden');
  assert.equal(fetches.length, 0, 'zero fetchAllActiveShifts calls');
});
test('C scope: switching Tom -> Nadia while Tom\'s load is deferred never renders Tom\'s rows', async () => {
  const pending = {};
  const h = mountedActive({ effects: true, surface: { persona: 'owner', scopeKey: 'owner:91', scopedPharmacyId: null },
    fetchAll: () => new Promise(resolve => { pending[h.surface.scopeKey] = resolve; }) });
  await h.flush();
  assert.ok(pending['owner:91'], 'Tom load in flight');
  Object.assign(h.surface, { scopeKey: 'owner:92' });
  await h.flush();
  assert.ok(pending['owner:92'], 'Nadia load in flight');
  pending['owner:91']([linkedShift({ id: 501 })]);
  await h.flush();
  pending['owner:92']([linkedShift({ id: 601 })]);
  await h.flush();
  assert.equal(h.calls.rendered.some(ids => ids.includes(501)), false, 'Tom rows never rendered');
  assert.deepEqual(plain(h.calls.rendered.at(-1)), [601]);
});

test('M1 no-fee booking requires a separate confirmation, cancel is inert, and rapid confirmation is single-flight', async () => {
  const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20', 'trial')] });
  const h = mountedActive({ shifts: [shift], checkout: () => ({ free: true }) });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  const action = () => touchableWith(h.render(), /Confirm accepted dates/)[0];
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Confirm booking');
  action().props.onPress();
  assert.equal(h.calls.checkout.length, 0, 'opening review does not book');
  assert.equal(dialog().props.open, true);
  assert.deepEqual(h.calls.previews, [], 'legacy waived review adds no request');
  dialog().props.onClose();
  assert.equal(dialog().props.open, false);
  assert.equal(h.calls.checkout.length, 0);
  action().props.onPress();
  const confirm = dialog().props.onConfirm;
  confirm(); confirm();
  assert.equal(h.calls.checkout.length, 1);
  assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81], occurrenceIds: { 81: ['34:2026-11-20'] }, confirmationMethod: 'trial', mixed: false, platform: 'mobile' }]);
  h.finishCheckout();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(dialog().props.open, false);
  assert.equal(h.calls.reload, 1);
});

for (const method of ['covered_days', 'posting_purchase', 'internal_recruitment']) {
  test(`approved ${method} uses explicit native confirmation with the exact accepted selection and no card navigation`, async () => {
    const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20', method)] });
    const h = mountedActive({ shifts: [shift], checkout: () => ({ free: true }) });
    h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
    const action = () => touchableWith(h.render(), /Confirm accepted dates/)[0];
    const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Confirm booking');
    action().props.onPress();
    assert.equal(h.calls.checkout.length, 0);
    dialog().props.onClose();
    assert.equal(h.calls.checkout.length, 0, 'cancel is inert');
    action().props.onPress();
    const confirm = dialog().props.onConfirm;
    confirm(); confirm();
    assert.equal(h.calls.checkout.length, 1);
    assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81],
      occurrenceIds: { 81: ['34:2026-11-20'] }, confirmationMethod: method, mixed: false, platform: 'mobile' }]);
    h.finishCheckout();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dialog().props.open, false);
    assert.equal(h.calls.reload, 1);
  });
}

test('M6 a changed server fee opens another review without automatically charging again', async () => {
  const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  let actions, cents = 5000, attempts = 0;
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    preview: async () => ({ free: false, currency: 'AUD', amountCents: cents, confirmationMethod: null }),
    checkout: async () => {
      attempts++;
      if (attempts === 1) { cents = 3000; throw { status: 409, payload: { code: 'booking_fee_changed' } }; }
      return { url: 'https://checkout.stripe.com/reviewed' };
    },
  });
  h.render();
  await actions.handlePayWithStripe(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment');
  assert.match(bookingReviewText(dialog().props.body), /AUD \$50\.00/);
  assert.equal(h.calls.checkout.length, 0);
  h.finishCheckout();
  dialog().props.onConfirm();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.checkout.length, 1);
  assert.equal(h.calls.checkout[0][1].quotedAmountCents, 5000);
  assert.equal(dialog().props.open, true);
  assert.match(bookingReviewText(dialog().props.body), /AUD \$30\.00/);
  dialog().props.onConfirm();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.checkout.length, 2);
  assert.equal(h.calls.checkout[1][1].quotedAmountCents, 3000);
});

test('M1 pending reduced-date consent still permits explicit confirmation of all accepted dates', () => {
  const option = { ...bookingOption(81, 34, '2026-11-20', 'trial'),
    occurrences: [bookingOption(81, 34, '2026-11-20').occurrences[0], bookingOption(81, 35, '2026-11-21').occurrences[0]],
    reducedDateProposal: { version: 'proposal', occurrenceIds: ['34:2026-11-20'], expiresAt: '2026-12-01T10:00:00Z' } };
  const h = mountedActive({ shifts: [linkedShift({ paymentOptions: [option] })], checkout: () => ({ free: true }) });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  const tree = h.render();
  const action = touchableWith(tree, /Book original dates/)[0];
  assert.equal(action.props.disabled, false);
  action.props.onPress();
  assert.equal(h.calls.checkout.length, 0);
  const dialog = h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Confirm booking');
  dialog.props.onConfirm();
  assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81],
    occurrenceIds: { 81: ['34:2026-11-20', '35:2026-11-21'] }, confirmationMethod: 'trial', mixed: false, platform: 'mobile' }]);
});

test('manager countdown uses the earliest of precisely the reviewed offers, without changing payment authority', async () => {
  const paymentOptions = [
    { ...bookingOption(81, 34, '2026-11-20'), payByAt: '2026-11-19T21:30:00+11:00' },
    { ...bookingOption(82, 34, '2026-11-20'), payByAt: '2026-11-19T10:01:00Z' },
    { ...bookingOption(83, 35, '2026-11-21'), payByAt: '2026-11-19T10:05:00Z' },
  ];
  const shift = linkedShift({ slots: [{ id: 34, date: '2026-11-20' }, { id: 35, date: '2026-11-21' }], paymentOptions });
  const h = mountedActive({ shifts: [shift], effects: true });
  const countMatches = (tree, pattern) => tree.some(n => n.type === 'Text' && pattern.test(n.props.children));
  assert.equal(h.displayClock.timers.size, 0);
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  let tree = h.render();
  assert.equal(h.displayClock.timers.size, 1, 'one clock drives the whole manager surface');
  for (const [id, expected] of [[81, 30], [82, 1], [83, 5]]) {
    const [row] = touchableWith(tree, new RegExp(`Offer #${id}`));
    assert.ok(row);
    assert.ok(countMatches(collect(row.props.children, () => true), new RegExp(`^${expected} min left to confirm`)));
  }
  touchableWith(tree, /Offer #81/)[0].props.onPress();
  touchableWith(h.render(), /Offer #83/)[0].props.onPress();
  await touchableWith(h.render(), /Pay by card/)[0].props.onPress();
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment');
  assert.match(bookingReviewText(dialog().props.body), /AUD \$60\.00.*\n\nEarliest selected deadline: 5 min left to confirm\./);
  assert.doesNotMatch(bookingReviewText(dialog().props.body), /1 min left to confirm/);
  assert.equal(h.calls.checkout.length, 0, 'countdown and review are read-only');
  h.displayClock.advance(5 * 60_000);
  assert.match(bookingReviewText(dialog().props.body), /deadline has passed.*Check the booking status/);
  dialog().props.onConfirm();
  assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81, 83], occurrenceIds: {
    81: ['34:2026-11-20'], 83: ['35:2026-11-21'],
  }, mixed: false, quotedAmountCents: 6000, platform: 'mobile' }]);
  h.finishCheckout();
  await h.flush();
});

test('manager D02 uses a tender-qualified row and the authoritative selected fee-preview deadline', async () => {
  const option = { ...bookingOption(81, 34, '2026-11-20'), payByAt: '2026-11-19T10:18:00Z', paymentDueAt: '2026-11-19T10:03:00Z' };
  const shift = linkedShift({ slots: [{ id: 34, date: '2026-11-20' }], paymentOptions: [option] });
  const h = mountedActive({ shifts: [shift], effects: true, preview: () => ({
    free: false, currency: 'AUD', amountCents: 3000, confirmationMethod: null, dueAt: '2026-11-19T10:02:00Z',
  }) });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  const pre = h.render();
  const [row] = touchableWith(pre, /Offer #81/);
  const caption = collect(row.props.children, n => n.type === 'Text').map(n => n.props.children);
  assert.ok(caption.includes('3 min left to pay by card or Pills.'));
  assert.ok(!caption.includes('18 min left to confirm.'));
  const [action] = touchableWith(pre, /Pay by card/);
  assert.equal(action.props.disabled, false);
  await action.props.onPress();
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment');
  assert.match(bookingReviewText(dialog().props.body), /AUD \$30\.00/);
  assert.match(bookingReviewText(dialog().props.body), /2 min left to pay\./);
  assert.doesNotMatch(bookingReviewText(dialog().props.body), /left to confirm|pay by card or Pills/);
  assert.deepEqual(plain(h.calls.previews), [[12, { offerIds: [81], occurrenceIds: { 81: ['34:2026-11-20'] } }]]);
  assert.equal(h.calls.checkout.length, 0, 'clock and review alone do not submit a charge');
  h.displayClock.advance(2 * 60_000);
  assert.match(bookingReviewText(dialog().props.body), /payment deadline has passed.*Check the booking options/);
  dialog().props.onConfirm();
  assert.deepEqual(plain(h.calls.checkout[0]), [12, { offerIds: [81], occurrenceIds: { 81: ['34:2026-11-20'] },
    mixed: false, quotedAmountCents: 3000, platform: 'mobile' }]);
  h.finishCheckout();
  await h.flush();
});

test('authoritative explicit-null fee preview suppresses a stale manager countdown and leaves confirmation available', async () => {
  const option = { ...bookingOption(81, 34, '2026-11-20'), payByAt: '2026-11-19T10:18:00Z' };
  const h = mountedActive({
    shifts: [linkedShift({ slots: [{ id: 34, date: '2026-11-20' }], paymentOptions: [option] })],
    effects: true,
    preview: () => ({ free: false, currency: 'AUD', amountCents: 3000, confirmationMethod: null, dueAt: null }),
  });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  await touchableWith(h.render(), /Pay by card/)[0].props.onPress();
  const dialog = h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Continue to payment');
  assert.ok(dialog.props.open);
  assert.doesNotMatch(bookingReviewText(dialog.props.body), /left to confirm|left to pay|deadline has passed/);
  assert.equal(h.calls.checkout.length, 0);
  dialog.props.onConfirm();
  assert.equal(h.calls.checkout.length, 1);
  h.finishCheckout();
  await h.flush();
});

test('manager does not forecast a bundled review deadline if any selected deadline is unknown', async () => {
  const paymentOptions = [
    { ...bookingOption(81, 34, '2026-11-20', 'trial'), payByAt: '2026-11-19T10:08:00Z' },
    { ...bookingOption(83, 35, '2026-11-21', 'trial'), expiresAt: '2026-11-19T10:01:00Z' },
  ];
  const shift = linkedShift({ slots: [{ id: 34, date: '2026-11-20' }, { id: 35, date: '2026-11-21' }], paymentOptions });
  const h = mountedActive({ shifts: [shift], checkout: () => ({ free: true }) });
  h.render().find(n => n.type === 'Button' && n.props.children === 'Manage candidates').props.onPress();
  const tree = h.render();
  assert.ok(tree.some(n => n.type === 'Text' && n.props.children === '8 min left to confirm.'));
  const action = touchableWith(tree, /Confirm accepted dates/)[0];
  assert.equal(action.props.disabled, false);
  action.props.onPress();
  const dialog = h.render().find(n => n.type === 'ConfirmDialog' && n.props.confirmLabel === 'Confirm booking');
  assert.match(bookingReviewText(dialog.props.body), /agreed worker pay/);
  assert.doesNotMatch(bookingReviewText(dialog.props.body), /left to confirm|deadline has passed/);
  assert.equal(h.calls.checkout.length, 0);
  dialog.props.onClose();
  assert.equal(h.calls.checkout.length, 0);
});

test('mounted worker waiting card uses only the fixed deadline, rechecks visual time on resume, and leaves offer actions intact', async () => {
  const { createHookScheduler } = require('./m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const clock = paymentClockHarness(engine.react);
  const calls = [], reloads = [];
  const offer = {
    id: 54, shift: 14, status: 'ACCEPTED_AWAITING_PAYMENT', payByAt: '2026-11-19T10:02:00Z',
    reducedDateProposal: { version: 'v1', expiresAt: '2026-11-19T12:00:00Z',
      occurrences: [{ slotId: 81, date: '2026-11-20', startTime: '09:00', endTime: '12:00' }] },
  };
  let offers = [offer, { id: 55, shift: 15, status: offer.status, expiresAt: '2026-11-19T10:30:00Z' }];
  const { scope, policy } = cancellationReviewDependencies(load, cancellationView(engine.react));
  const { AwaitingBookingReview } = load('roles/shared/shifts/AwaitingBookingReview.tsx', {
    './useOfferReviewScope': scope, './cancellation-policy-review': policy, '@/context/AuthContext': { useAuth: () => ({ user: { id: 17 } }) },
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View' }, 'react-native-paper': {
      Button: 'Button', Text: 'Text', Card: Object.assign(props => jsx('Card', props), { Content: 'Card.Content' }),
    },
    './BookingAgreements': { BookingAgreements: 'BookingAgreements' },
    '@/constants/tokens': { themed: light => light, space: {} },
    '@chemisttasker/shared-core': { ...deadlinePresentation, decideReducedShiftDates: async (...args) => calls.push(args) },
    './ActiveShiftsPage/utils/activeShiftRuntime': load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', {}),
    './useBookingPaymentClock': clock.clock,
  });
  const settle = () => engine.settle(() => jsx(AwaitingBookingReview, { offers, onChanged: async () => reloads.push(true) }));
  const text = nodes => nodes.filter(n => n.type === 'Text').map(n => n.props.children);
  let nodes = await settle();
  assert.equal(clock.timers.size, 1);
  assert.equal(clock.listeners.size, 1);
  assert.ok(text(nodes).includes('2 min left to confirm.'));
  assert.ok(text(nodes).includes('The pharmacy still needs to confirm the booking.'));
  assert.equal(text(nodes).filter(t => typeof t === 'string' && t.endsWith('left to confirm.')).length, 1);
  assert.equal(nodes.filter(n => n.type === 'BookingAgreements').length, 2);
  clock.appState('background');
  assert.equal(clock.timers.size, 0);
  clock.advance(61_000);
  assert.ok(text(await settle()).includes('2 min left to confirm.'), 'no timer runs in background');
  clock.appState('active');
  assert.ok(text(await settle()).includes('Less than 1 min left to confirm.'));
  clock.advance(60_000);
  nodes = await settle();
  assert.ok(text(nodes).some(t => typeof t === 'string' && t.includes('Check the booking status')));
  assert.equal(calls.length, 0, 'timer never writes an offer');
  assert.equal(reloads.length, 0, 'timer never refreshes or expires an offer automatically');
  nodes.find(n => n.type === 'Button' && n.props.children === 'Agree to revised dates').props.onPress();
  await settle();
  assert.deepEqual(calls, [[54, 'v1', 'accept']]);
  assert.deepEqual(reloads, [true]);
  offers = [{ id: 88, shift: 14, status: offer.status,
    payByAt: '2026-11-19T10:30:00Z', paymentDueAt: '2026-11-19T10:05:00Z' }];
  nodes = await settle();
  assert.equal(clock.timers.size, 0, 'a modern positive date does not start a worker tender clock');
  assert.equal(clock.listeners.size, 0);
  assert.ok(text(nodes).includes('The pharmacy still needs to confirm the booking.'));
  assert.ok(!text(nodes).some(value => typeof value === 'string' && /left to (pay|confirm)|deadline has passed/i.test(value)));
  assert.deepEqual(calls, [[54, 'v1', 'accept']]);
  offers = [];
  await settle();
  assert.equal(clock.timers.size, 0);
  assert.equal(clock.listeners.size, 0);
  engine.unmount();
});

for (const tender of ['card', 'waived', 'pills']) {
  test('Expo manager ' + tender + ' shows exact server policy and sends only checked, exact tender selection', async () => {
    const option = { ...bookingOption(81, 34, '2026-11-20', tender === 'waived' ? 'trial' : undefined), cancellationAgreementReviewRequired: true };
    const shift = linkedShift({ paymentOptions: [option] });
    const agreement = { status: 'ready', token: 'opaque-' + tender, policy: cancellationPolicy };
    let actions;
    const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
      preview: async () => ({ free: tender === 'waived', amountCents: tender === 'waived' ? 0 : 5000, currency: 'AUD',
        confirmationMethod: tender === 'waived' ? 'trial' : null, cancellationAgreement: agreement }),
      pillsPreview: async () => agreement, pills: async (...args) => { h.calls.pills.push(args); return {}; },
      checkout: () => ({ free: tender === 'waived' }),
    });
    h.render();
    await (tender === 'pills' ? actions.handlePayWithPills(shift, [81]) : actions.handlePayWithStripe(shift, [81]));
    const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
    const checkbox = () => collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox')[0];
    const occurrenceIds = { 81: ['34:2026-11-20'] };
    assert.deepEqual(plain(tender === 'pills' ? h.calls.pillsPreviews : h.calls.previews), [
      tender === 'pills' ? [12, [81], occurrenceIds] : [12, { offerIds: [81], occurrenceIds }],
    ]);
    assert.equal(dialog().props.confirmDisabled, true);
    const text = bookingReviewText(dialog().props.body);
    assert.match(text, /Dates this will book/);
    assert.match(text, /20 Nov 2026/);
    if (tender === 'pills') assert.match(text, /Use Pills to pay the platform fee.*Worker pay is separate/);
    if (tender === 'waived') assert.match(text, /agreed worker pay.*no platform fee/);
    dialog().props.onConfirm();
    assert.deepEqual([h.calls.checkout.length, h.calls.pills.length], [0, 0]);
    assert.ok(collect(dialog().props.body, n => n.props?.children === 'At or after start: 19%').length);
    assert.equal(checkbox().props.accessibilityState.checked, false);
    checkbox().props.onPress();
    assert.equal(dialog().props.confirmDisabled, false);
    h.finishCheckout();
    const go = dialog().props.onConfirm;
    go(); go();
    await h.flush();
    if (tender === 'pills') {
      assert.deepEqual(plain(h.calls.pills), [[12, [81], occurrenceIds, { cancellationPolicyAccepted: true, cancellationAgreementToken: 'opaque-pills' }]]);
      assert.deepEqual(h.calls.checkout, []);
    } else {
      assert.equal(h.calls.checkout.length, 1);
      assert.deepEqual(plain(h.calls.checkout[0][1].occurrenceIds), occurrenceIds);
      assert.equal(h.calls.checkout[0][1].cancellationPolicyAccepted, true);
      assert.equal(h.calls.checkout[0][1].cancellationAgreementToken, 'opaque-' + tender);
      assert.equal(h.calls.checkout[0][1].acceptBookingAgreement, undefined);
      assert.equal(h.calls.checkout[0][1].bookingAgreementToken, undefined);
      assert.deepEqual(h.calls.pills, []);
    }
  });
}

test('Expo gated malformed and worker-review-needed proposals cannot post, and a held approval is invalid after session rotates', async () => {
  const shift = linkedShift({ paymentOptions: [{ ...bookingOption(81, 34, '2026-11-20'), cancellationAgreementReviewRequired: true }] });
  let actions, agreement = { status: 'ready', token: '', policy: cancellationPolicy };
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    pillsPreview: async () => agreement, pills: async (...args) => { h.calls.pills.push(args); return {}; },
  });
  h.render();
  await actions.handlePayWithPills(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  assert.equal(dialog().props.confirmLabel, 'Review again');
  agreement = { status: 'worker_review_required', policy: cancellationPolicy };
  dialog().props.onConfirm();
  await h.flush();
  assert.equal(dialog().props.confirmLabel, 'Review again');
  assert.ok(collect(dialog().props.body, n => n.props?.accessibilityRole === 'alert').some(n => String(n.props.children).includes('worker needs to agree')));
  assert.equal(h.calls.pills.length, 0);

  agreement = { status: 'ready', token: 'ready-v2', policy: cancellationPolicy };
  dialog().props.onConfirm();
  await h.flush();
  collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox')[0].props.onPress();
  const held = dialog().props.onConfirm;
  h.rotateSession();
  held();
  assert.equal(h.calls.pills.length, 0);
  assert.equal(dialog(), undefined);
});

test('Expo legacy Pills remains direct without preview or extra consent', async () => {
  let actions;
  const slide = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  const h = mountedActive({ shifts: [slide], captureActions: value => { actions = value; }, pills: async (...args) => { h.calls.pills.push(args); return {}; } });
  h.render();
  await actions.handlePayWithPills(slide, [81]);
  assert.equal(h.calls.pills.length, 1);
  assert.equal(h.calls.pills[0].length, 3, 'no opt-in fields for legacy');
  assert.deepEqual(h.calls.pillsPreviews, []);
  assert.deepEqual(h.calls.previews, []);
  assert.equal(h.render().some(node => node.type === 'ConfirmDialog' && node.props.open), false);
});

test('Expo worker reduced dates use their distinct exact revision and explicit consent, never the original offer digest', async () => {
  const engine = require('./m4-notification-harness.cjs').createHookScheduler();
  let session = 1;
  const { scope, policy } = cancellationReviewDependencies(load, cancellationView(engine.react), () => session);
  const calls = [], reloads = [], reads = [];
  const proposal = { version: 'proposal-1', occurrenceIds: ['81:2026-11-20'],
    occurrences: [{ slotId: 81, date: '2026-11-20', startTime: '09:00', endTime: '12:00' }] };
  const offer = { id: 54, shift: 14, status: 'ACCEPTED_AWAITING_PAYMENT', engagementTermsPreview: { termsVersion: 'original' },
    reducedDateProposal: { ...proposal, cancellationPolicyReviewMayBeRequired: true } };
  const offers = [offer];
  let reviewVersion = 'old-target';
  const offerDetail = () => ({ ...offer, reducedDateProposal: { ...proposal, version: reviewVersion,
    termsVersion: 'revised-terms', cancellationPolicyConsentRequired: true, cancellationCompensation: cancellationPolicy } });
  const { AwaitingBookingReview } = load('roles/shared/shifts/AwaitingBookingReview.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View' }, 'react-native-paper': { Button: 'Button', Text: 'Text',
      Card: Object.assign(props => jsx('Card', props), { Content: 'Card.Content' }) },
    './useOfferReviewScope': scope, './cancellation-policy-review': policy, '@/context/AuthContext': { useAuth: () => ({ user: { id: 17 } }) },
    './BookingAgreements': { BookingAgreements: 'BookingAgreements' }, '@/constants/tokens': { themed: light => light, space: {} },
    './useBookingPaymentClock': { useBookingPaymentClock: () => 1 },
    './ActiveShiftsPage/utils/activeShiftRuntime': load('roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime.ts', {}),
    '@chemisttasker/shared-core': { ...deadlinePresentation, decideReducedShiftDates: async (...args) => calls.push(args),
      fetchShiftOffersService: async (target) => { reads.push(target); return [offerDetail()]; } },
  }, { AbortController
  });
  const settle = () => engine.settle(() => jsx(AwaitingBookingReview, { offers, onChanged: async () => { reloads.push(true); return true; } }));
  let nodes = await settle();
  const confirm = () => nodes.find(n => n.type === 'Button' && n.props.children === 'Agree to revised dates');
  const check = () => nodes.find(n => n.props.accessibilityRole === 'checkbox');
  assert.equal(confirm().props.disabled, true);
  confirm().props.onPress();
  assert.deepEqual(calls, []);
  const read = () => nodes.find(n => n.type === 'Button' && n.props.children === 'Review cancellation pay');
  assert.equal(check(), undefined, 'list hint is not worker evidence');
  assert.deepEqual(reads, [], 'opening the board alone does not fetch private terms');
  read().props.onPress();
  nodes = await settle();
  assert.equal(check(), undefined, 'a different proposal is never allowed');
  assert.deepEqual(calls, []);
  reviewVersion = 'proposal-1';
  read().props.onPress();
  nodes = await settle();
  assert.deepEqual(plain(reads.map(({ status, offerIds }) => ({ status, offerIds }))),
    [{ status: 'ACCEPTED_AWAITING_PAYMENT', offerIds: [54] }, { status: 'ACCEPTED_AWAITING_PAYMENT', offerIds: [54] }]);
  assert.ok(reads.every(item => item.signal instanceof AbortSignal));
  check().props.onPress();
  nodes = await settle();
  assert.equal(confirm().props.disabled, false);
  const stale = confirm().props.onPress;
  session++;
  stale();
  assert.deepEqual(calls, []);
  nodes = await settle();
  assert.equal(confirm().props.disabled, true);
  assert.equal(check(), undefined);
  read().props.onPress();
  nodes = await settle();
  check().props.onPress();
  nodes = await settle();
  confirm().props.onPress();
  nodes = await settle();
  assert.deepEqual(plain(calls), [[54, 'proposal-1', 'accept', { cancellationPolicyAccepted: true, termsVersion: 'revised-terms' }]]);
  assert.equal(reloads.length, 1);
  engine.unmount();
});

test('Expo manager stale unflagged Card honours an explicit live cancellation quote without a second read or unsafe checkout', async () => {
  const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  let actions;
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    preview: async () => ({ free: false, currency: 'AUD', amountCents: 5000, confirmationMethod: null,
      cancellationAgreement: { status: 'ready', token: 'live-card', policy: cancellationPolicy } }),
    checkout: () => ({ url: 'https://checkout.stripe.com/reviewed' }),
  });
  h.render();
  await actions.handlePayWithStripe(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  assert.equal(dialog().props.confirmDisabled, true);
  assert.equal(h.calls.previews.length, 1);
  dialog().props.onConfirm();
  assert.deepEqual(h.calls.checkout, []);
  collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox')[0].props.onPress();
  h.finishCheckout();
  dialog().props.onConfirm();
  await h.flush();
  assert.equal(h.calls.checkout.length, 1);
  assert.equal(h.calls.checkout[0][1].cancellationAgreementToken, 'live-card');
  assert.deepEqual(plain(h.calls.checkout[0][1].occurrenceIds), { 81: ['34:2026-11-20'] });
});

for (const tender of ['waived', 'pills']) {
  test('Expo stale unflagged ' + tender + ' recovers only from a definitive policy rejection and requires fresh consent with no replay', async () => {
    const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20', tender === 'waived' ? 'trial' : undefined)] });
    const gate = { status: 'ready', token: 'live-' + tender, policy: cancellationPolicy };
    const deny = { status: 400, payload: { code: 'cancellation_agreement_required' } };
    let actions, first = true;
    const failFirst = () => { if (first) { first = false; throw deny; } return { free: true }; };
    const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
      preview: async () => ({ free: true, amountCents: 0, currency: 'AUD', confirmationMethod: 'trial', cancellationAgreement: gate }),
      pillsPreview: async () => gate,
      pills: async (...args) => { h.calls.pills.push(args); return failFirst(); },
      checkout: async () => failFirst(),
    });
    h.render();
    const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
    if (tender === 'waived') {
      await actions.handlePayWithStripe(shift, [81]);
      assert.equal(h.calls.previews.length, 0);
      h.finishCheckout();
      dialog().props.onConfirm();
      await h.flush();
    } else {
      await actions.handlePayWithPills(shift, [81]);
    }
    const writes = tender === 'waived' ? h.calls.checkout : h.calls.pills;
    assert.equal(writes.length, 1, 'the definite legacy denial never causes automatic replay');
    assert.equal(tender === 'waived' ? writes[0][1].cancellationAgreementToken : writes[0][3], undefined);
    assert.equal(tender === 'waived' ? h.calls.previews.length : h.calls.pillsPreviews.length, 1);
    assert.equal(dialog().props.confirmDisabled, true);
    dialog().props.onConfirm();
    assert.equal(writes.length, 1);
    collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox')[0].props.onPress();
    dialog().props.onConfirm();
    await h.flush();
    assert.equal(writes.length, 2);
    assert.equal((tender === 'waived' ? writes[1][1] : writes[1][3]).cancellationAgreementToken, 'live-' + tender);
  });
}

test('Expo stale unflagged Pills does not infer cancellation authorization from a timeout mentioning policy', async () => {
  const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  let actions;
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    pills: async (...args) => {
      h.calls.pills.push(args);
      throw { status: 504, payload: { code: 'cancellation_agreement_required' } };
    },
  });
  h.render();
  await actions.handlePayWithPills(shift, [81]);
  assert.equal(h.calls.pills.length, 1);
  assert.deepEqual(h.calls.pillsPreviews, []);
  assert.equal(h.render().some(node => node.type === 'ConfirmDialog' && node.props.open), false);
});

test('Expo stale legacy waiver closes without writing when a fresh row already requires review', async () => {
  const option = bookingOption(81, 34, '2026-11-20', 'trial');
  const shift = linkedShift({ paymentOptions: [option] });
  const shifts = [shift];
  let actions;
  const h = mountedActive({ shifts, captureActions: value => { actions = value; },
    preview: async () => ({ free: true, amountCents: 0, currency: 'AUD', confirmationMethod: 'trial',
      cancellationAgreement: { status: 'ready', token: 'live-waiver', policy: cancellationPolicy } }),
  });
  h.render();
  await actions.handlePayWithStripe(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  const held = dialog().props.onConfirm;
  shifts[0] = { ...shift, paymentOptions: [{ ...option, cancellationAgreementReviewRequired: true }] };
  h.render();
  held();
  assert.deepEqual(h.calls.checkout, []);
  assert.equal(dialog(), undefined);
  assert.ok(h.render().some(node => node.type === 'Snackbar' && String(node.props.children).includes('Select the dates again')));
  await actions.handlePayWithStripe(shifts[0], [81]);
  assert.equal(h.calls.previews.length, 1);
  assert.equal(dialog().props.confirmDisabled, true);
});

test('Expo same card confirmation shows both documents with one checkbox, and changed terms need a fresh choice', async () => {
  const shift = linkedShift({ paymentOptions: [bookingOption(81, 34, '2026-11-20')] });
  let actions, version = 1;
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    preview: async () => ({ free: false, currency: 'AUD', amountCents: 5000, confirmationMethod: null,
      bookingAgreement: { token: 'unified-' + version, documents: {
        bookingPayment: { version: 'p' + version, text: 'Synthetic payment version ' + version },
        cancellation: { version: 'c' + version, text: 'Synthetic cancellation version ' + version },
      } },
    }),
    checkout: () => {
      if (version === 1) { version = 2; throw { status: 400, payload: { code: 'booking_agreement_required' } }; }
      return { url: 'https://checkout.stripe.com/reviewed' };
    },
  });
  h.render();
  await actions.handlePayWithStripe(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  const choices = () => collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox');
  assert.equal(dialog().props.confirmLabel, 'Continue to payment');
  assert.equal(dialog().props.confirmDisabled, true);
  assert.equal(choices().length, 1);
  assert.equal(choices()[0].props.accessibilityState.checked, false);
  assert.match(JSON.stringify(dialog().props.body), /Synthetic payment version 1/);
  assert.match(JSON.stringify(dialog().props.body), /Synthetic cancellation version 1/);
  dialog().props.onConfirm(); assert.deepEqual(h.calls.checkout, []);
  choices()[0].props.onPress();
  assert.equal(dialog().props.confirmDisabled, false);
  h.finishCheckout();
  dialog().props.onConfirm();
  await h.flush();
  assert.equal(h.calls.checkout.length, 1);
  assert.equal(h.calls.checkout[0][1].bookingAgreementToken, 'unified-1');
  assert.deepEqual(plain(h.calls.checkout[0][1].occurrenceIds), { 81: ['34:2026-11-20'] });
  assert.equal(choices().length, 1);
  assert.equal(choices()[0].props.accessibilityState.checked, false);
  assert.equal(dialog().props.confirmDisabled, true);
  assert.match(JSON.stringify(dialog().props.body), /Synthetic cancellation version 2/);
  dialog().props.onConfirm(); assert.equal(h.calls.checkout.length, 1);
  choices()[0].props.onPress(); dialog().props.onConfirm();
  await h.flush();
  assert.equal(h.calls.checkout.length, 2);
  assert.equal(h.calls.checkout[1][1].acceptBookingAgreement, true);
  assert.equal(h.calls.checkout[1][1].bookingAgreementToken, 'unified-2');
  assert.equal(h.calls.checkout[1][1].cancellationAgreementToken, undefined);
});

const dualBookingAgreement = (version = 1) => ({ token: 'owner-fee-' + version, documents: {
  bookingPayment: { version: 'fee-' + version, text: 'Reviewed owner fee terms ' + version },
  cancellation: { version: 'cancel-' + version, text: 'Reviewed cancellation document ' + version },
} });

test('Expo original dates stay reviewable during a pending reduction with both proofs and only one checkbox', async () => {
  const original = bookingOption(81, 34, '2026-11-20');
  original.occurrences[0].agreedRate = '97.25';
  const later = { ...bookingOption(81, 35, '2026-11-21').occurrences[0], agreedRate: '105' };
  const option = { ...original, cancellationAgreementReviewRequired: true, occurrences: [...original.occurrences, later],
    reducedDateProposal: { version: 'pending-revision', occurrenceIds: [later.occurrenceId], occurrences: [later] } };
  const notSelected = bookingOption(82, 36, '2026-11-22');
  const shift = linkedShift({ paymentOptions: [option, notSelected] });
  let actions, version = 1;
  const h = mountedActive({ shifts: [shift], captureActions: value => { actions = value; },
    preview: async () => ({ free: false, amountCents: 5000, currency: 'AUD', confirmationMethod: null,
      bookingAgreement: dualBookingAgreement(version),
      cancellationAgreement: { status: 'ready', token: 'policy-' + version, policy: cancellationPolicy } }),
    checkout: () => {
      if (version === 1) { version = 2; throw { status: 400, payload: { code: 'booking_agreement_required' } }; }
      return {};
    },
  });
  h.render();
  await actions.handlePayWithStripe(shift, [81]);
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  const choices = () => collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox');
  const occurrenceIds = { 81: ['34:2026-11-20', '35:2026-11-21'] };
  assert.deepEqual(plain(h.calls.previews), [[12, { offerIds: [81], occurrenceIds }]]);
  const text = bookingReviewText(dialog().props.body);
  const [booked, proposed] = text.split('Pending proposed dates (reduction not applied)');
  assert.match(booked, /Dates this will book/);
  assert.match(booked, /Worker 81 · Original accepted dates/);
  assert.match(booked, /20 Nov 2026.*09:00 - 17:00.*Agreed hourly pay: AUD \$97\.25/);
  assert.match(booked, /21 Nov 2026.*09:00 - 17:00.*Agreed hourly pay: AUD \$105\.00/);
  assert.match(proposed, /^\s*Sat.*21 Nov 2026/);
  assert.match(proposed, /worker still needs to agree.*This confirmation books the original accepted dates/);
  assert.doesNotMatch(text, /Worker 82|22 Nov 2026|owner-fee-1|policy-1/);
  assert.equal(collect(dialog().props.body, n => n.props?.accessibilityRole === 'header'
    && n.props.children === 'Dates this will book').length, 1);
  assert.match(JSON.stringify(dialog().props.body), /Reviewed owner fee terms 1/);
  assert.match(JSON.stringify(dialog().props.body), /Reviewed cancellation document 1/);
  assert.ok(collect(dialog().props.body, n => n.props?.children === 'At or after start: 19%').length);
  assert.equal(choices().length, 1);
  assert.equal(choices()[0].props.accessibilityState.checked, false);
  assert.equal(dialog().props.confirmDisabled, true);
  dialog().props.onConfirm();
  assert.deepEqual(h.calls.checkout, []);

  choices()[0].props.onPress();
  assert.equal(dialog().props.confirmDisabled, false);
  h.finishCheckout();
  const firstTap = dialog().props.onConfirm;
  firstTap(); firstTap();
  await h.flush();
  assert.equal(h.calls.checkout.length, 1);
  let [shiftId, payload] = h.calls.checkout[0];
  assert.equal(shiftId, 12);
  assert.deepEqual(plain(payload.occurrenceIds), occurrenceIds);
  assert.equal(payload.acceptBookingAgreement, true);
  assert.equal(payload.bookingAgreementToken, 'owner-fee-1');
  assert.equal(payload.cancellationPolicyAccepted, true);
  assert.equal(payload.cancellationAgreementToken, 'policy-1');

  assert.equal(choices().length, 1);
  assert.equal(choices()[0].props.accessibilityState.checked, false);
  assert.match(JSON.stringify(dialog().props.body), /Reviewed owner fee terms 2/);
  dialog().props.onConfirm();
  assert.equal(h.calls.checkout.length, 1);
  choices()[0].props.onPress();
  dialog().props.onConfirm();
  await h.flush();
  assert.equal(h.calls.checkout.length, 2);
  [, payload] = h.calls.checkout[1];
  assert.deepEqual(plain(payload.occurrenceIds), occurrenceIds);
  assert.equal(payload.bookingAgreementToken, 'owner-fee-2');
  assert.equal(payload.cancellationAgreementToken, 'policy-2');
});

test('Expo dual consent cannot be submitted for changed dates or held worker proof; fee-free never uses owner fee assent', async () => {
  const opt = { ...bookingOption(81, 34, '2026-11-20'), cancellationAgreementReviewRequired: true };
  opt.occurrences[0].agreedRate = '97.25';
  const shift = linkedShift({ paymentOptions: [opt] });
  const shifts = [shift];
  const fee = dualBookingAgreement();
  let actions, free = false, agreement = { status: 'ready', token: 'valid-policy', policy: cancellationPolicy };
  const h = mountedActive({ shifts, captureActions: value => { actions = value; },
    preview: async () => ({ free, amountCents: free ? 0 : 3000, currency: 'AUD', confirmationMethod: free ? 'trial' : null,
      bookingAgreement: fee, cancellationAgreement: agreement }),
  });
  h.render();
  const dialog = () => h.render().find(n => n.type === 'ConfirmDialog' && n.props.open);
  const choices = () => collect(dialog().props.body, n => n.props?.accessibilityRole === 'checkbox');
  await actions.handlePayWithStripe(shift, [81]);
  choices()[0].props.onPress();
  const held = dialog().props.onConfirm;
  shifts[0] = { ...shift, paymentOptions: [{
    ...opt, occurrences: [{ ...opt.occurrences[0], endTime: '18:00', agreedRate: '110' }],
  }] };
  assert.equal(dialog(), undefined);
  held();
  assert.equal(h.calls.checkout.length, 0);

  agreement = { status: 'worker_review_required', policy: cancellationPolicy };
  await actions.handlePayWithStripe(shifts[0], [81]);
  assert.equal(choices().length, 0);
  assert.doesNotMatch(JSON.stringify(dialog().props.body), /Reviewed owner fee terms/);
  assert.match(JSON.stringify(dialog().props.body), /worker needs to agree/);
  const refreshed = bookingReviewText(dialog().props.body);
  assert.match(refreshed, /20 Nov 2026.*09:00 - 18:00.*Agreed hourly pay: AUD \$110\.00/);
  assert.doesNotMatch(refreshed, /97\.25|17:00|Pending proposed dates/);
  dialog().props.onConfirm(); await h.flush();
  assert.equal(h.calls.checkout.length, 0);

  free = true;
  agreement = { status: 'ready', token: 'waived-policy', policy: cancellationPolicy };
  await actions.handlePayWithStripe(shifts[0], [81]);
  assert.equal(dialog().props.confirmLabel, 'Review again');
  assert.equal(choices().length, 0);
  dialog().props.onConfirm(); await h.flush();
  assert.equal(h.calls.checkout.length, 0);

  // A malformed or duplicate occurrence cannot create a fresh approval scope.
  dialog().props.onClose();
  shifts[0] = { ...shift, paymentOptions: [{
    ...opt, occurrences: [opt.occurrences[0], { ...opt.occurrences[0], occurrenceId: undefined }],
  }] };
  h.render();
  await actions.handlePayWithStripe(shifts[0], [81]);
  assert.equal(dialog(), undefined);
  assert.equal(h.calls.checkout.length, 0);
});
