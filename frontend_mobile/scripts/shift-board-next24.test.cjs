// GM-11-Q09: complete production hooks/screens; platform widgets are inert boundaries.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const widgets = new Proxy({}, { get: (_, key) => String(key) });
const colors = { status: { amber: {}, green: {} } };
const tokens = { colors, font: { inter: {}, outfit: {} }, space: {}, radius: {}, touch: {},
  type: { titleSmall: {}, titleMedium: {}, labelLarge: {}, bodySmall: {}, bodyMedium: {} } };
const defaults = { city: [], roles: [], employmentTypes: [], minRate: 0, search: '', timeOfDay: [],
  dateRange: { start: '', end: '' }, onlyUrgent: false, negotiableOnly: false, flexibleOnly: false,
  travelProvided: false, accommodationProvided: false, bulkShiftsOnly: false };

for (const native of [false, true]) {
  test(`${native ? 'Expo' : 'Vite'} sidebar toggles and clears the rolling filter without setting calendar dates`, async () => {
    const scheduler = createHookScheduler(), changes = [];
    const prefix = native ? 'roles/shared/shifts/ShiftsBoard' : '../frontend_web/src/pages/dashboard/sidebar/ShiftsBoard';
    const hooks = load(prefix + '/hooks/useFilterSort.ts', {
      react: scheduler.react, dayjs: {}, 'date-fns': {}, '@chemisttasker/shared-core': {},
      '../utils/rates': {}, '../utils/shift': { normalizeRoleValue: x => x },
    });
    const Sidebar = load(native ? prefix + '/components/FiltersSidebar.tsx'
      : '../frontend_web/landing_next/shared-ui/shifts/FiltersSidebar.tsx', {
      react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      '@mui/material': widgets, '@mui/icons-material': widgets,
      '../filterParts': { FilterChip: 'FilterChip', FilterChips: 'FilterChips', FilterSection: 'FilterSection', FiltersHeader: 'FiltersHeader', filterColors: {} },
      './model': { FILTER_SECTIONS: {} }, '../constants': { FILTER_SECTIONS: {} },
      'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: x => x } },
      'lucide-react-native': widgets, '@react-native-community/slider': 'Slider',
      '@/components/ui': widgets, '@/constants/tokens': tokens,
    }).default;
    let value, show = true;
    function App() {
      value = hooks.useFilterSort({ shifts: [], filters: defaults, useServerFiltering: true,
        onFiltersChange: config => changes.push(config), activeTab: 'browse', savedShiftIds: new Set(), savedFeatureEnabled: false });
      return jsx(Sidebar, { ...value, showNext24Hours: show });
    }
    const find = nodes => nodes.find(node => native ? node.props.accessibilityLabel === 'Starts within 24 hours'
      : node.type === 'FilterChip' && node.props.children === 'Starts within 24 hours');
    let nodes = await scheduler.settle(App);
    const chip = find(nodes);
    assert.ok(chip);
    (chip.props.onPress || chip.props.onClick)();
    nodes = await scheduler.settle(App);
    assert.equal(value.filterConfig.next24Hours, true);
    assert.equal(value.activeFilterCount, 1);
    assert.equal(changes.at(-1).onlyUrgent, false);
    assert.deepEqual(changes.at(-1).dateRange, defaults.dateRange);
    value.clearAllFilters();
    await scheduler.settle(App);
    assert.equal(changes.at(-1).next24Hours, false);
    show = false;
    assert.equal(find(await scheduler.settle(App)), undefined, 'local-only boards cannot advertise a server filter');
  });
}

for (const surface of ['vite', 'expo', 'anonymous-vite', 'anonymous-next']) {
  test(`${surface} real board handler passes the flag, resets page, preserves it on page/refresh, then clears it`, async () => {
    const native = surface === 'expo', anonymous = surface.startsWith('anonymous');
    const scheduler = createHookScheduler(), requests = [], timers = new Map(), requirementRequests = [];
    let requirementGuards = 0;
    let timer = 0;
    const auth = { activePersona: 'staff', user: anonymous ? null : { id: 17, role: 'PHARMACIST', verified: true } };
    const query = new URLSearchParams();
    const navigated = [];
    const router = { push: arg => navigated.push(arg) }, location = { pathname: '/dashboard/pharmacist/shifts/public', search: '' };
    let delayed = null;
    const response = async params => {
      requests.push(params);
      if (delayed) { const wait = delayed; delayed = null; return wait.promise; }
      return { results: [{ id: 800, slots: [] }], count: 30, next: 'page2' };
    };
    const network = {
      ...load('../shared-core/src/domains/shifts/publicJobRoles.ts', {}),
      fetchPublicShifts: response, getPublicJobBoard: response,
      fetchShiftInterests: async () => [], fetchSavedShifts: async () => [], fetchShiftOffersService: async () => [],
      getOnboardingDetail: async () => ({ verified: true }),
    };
    const navigation = { useSearchParams: () => [query], useLocation: () => location, useNavigate: () => arg => navigated.push(arg), Link: 'Link' };
    const termsLogic = native ? load('roles/shared/shifts/workerShiftDetailLogic.ts', {}) : {};
    const imports = {
      react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      '@chemisttasker/shared-core': network,
      '@mui/material': new Proxy({ useTheme: () => ({ palette: { divider: '#aaa' } }), alpha: color => color },
        { get: (target, key) => target[key] ?? String(key) }),
      'react-router-dom': navigation, '@/public/navigation': navigation,
      'expo-router': { useRouter: () => router },
      'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: x => x },
        Animated: { Value: function () {}, event: () => () => {} } },
      'react-native-paper': widgets, '@/components/ui': widgets, '@/constants/tokens': tokens,
      '@/context/AuthContext': { useAuth: () => auth }, '../../../contexts/AuthContext': { useAuth: () => auth },
      '../contexts/AuthContext': { useAuth: () => auth },
      '../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'platform' }) },
      './useShiftSurface': { useShiftSurface: () => ({ ready: true, scopeKey: 'worker17', persona: 'pharmacist' }) },
      './shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
      './ShiftsBoard/utils/workerBoardSettings': load('../frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/utils/workerBoardSettings.ts', {}),
      './ShiftsBoard': 'ShiftsBoard', './dashboard/sidebar/ShiftsBoard': 'ShiftsBoard',
      './publicApplicationEligibility': load('roles/shared/shifts/publicApplicationEligibility.ts', {}),
      './AwaitingBookingReview': { AwaitingBookingReview: 'AwaitingBookingReview' },
      './ShiftsBoard/components/BoardTabs': { BoardTabs: 'BoardTabs' },
      './ShiftsBoard/components/ShiftEngagementTermsDialog': 'TermsDialog',
      './ShiftsBoard/utils/submitCounterOffer': {}, './workerShiftDetailLogic': termsLogic,
      '../../../components/ui/PageHeader': 'PageHeader',
      '../../../components/ui/SegmentTabs': {
        __esModule: true, default: 'SegmentTabs',
        tabPanelProps: load('../frontend_web/src/components/ui/SegmentTabs.tsx', {
          '@mui/material': { Tab: 'Tab', Tabs: 'Tabs' },
          'react/jsx-runtime': { jsx, jsxs: jsx },
        }).tabPanelProps,
      },
      '../shiftCenter/StaffShiftCentreTabs': { STAFF_SECTION_COPY: {}, StaffShiftCentreTabs: 'StaffShiftCentreTabs' },
      '../components/PublicLogoTopBar': 'PublicLogoTopBar', '../layouts/AuthLayout': 'AuthLayout',
      '../utils/seo': { setCanonical() {}, setPageMeta() {}, setSocialMeta() {} },
    };
    if (surface === 'vite') {
      imports['../../../../landing_next/shared/browser-session'] = {
        getSessionGeneration: () => 1, watchSession: () => () => {},
      };
      imports['./ShiftsBoard/components/DatedWorkerOffers'] = 'DatedWorkerOffers';
      imports['./ShiftsBoard/utils/recurringWorkerOffers'] = load(
        '../frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/utils/recurringWorkerOffers.ts',
        { '@chemisttasker/shared-core': { showPublishedShiftRates: row => row.publishedRatesVisible !== false } },
      );
      const events = { addEventListener() {}, removeEventListener() {} };
      const prefix = '../frontend_web/src/features/offers';
      const requirementApi = load('../shared-core/src/domains/shifts/offerRequirements.ts', {
        '../../transport/application': { fetchApi: async url => { requirementRequests.push(url); return []; } },
      });
      const requirementHook = load(`${prefix}/useOfferRequirements.ts`, {
        react: scheduler.react,
        '@chemisttasker/shared-core': { ...requirementApi, getApiConfig: () => ({ getSessionGeneration: () => 1 }) },
        '../../contexts/AuthContext': { useAuth: () => auth },
      }, { window: events, document: { ...events, visibilityState: 'visible' } });
      imports['../../../features/offers/OfferRequirements'] = load(`${prefix}/OfferRequirements.tsx`, {
        react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
        '@mui/material': widgets, 'react-router-dom': navigation,
        './requirementPresentation': load(`${prefix}/requirementPresentation.ts`, {}),
        './useOfferRequirements': requirementHook,
        '../../hooks/useUnsavedChangesGuard': { useUnsavedChangesGuard: () => {
          requirementGuards++;
          return { markClean() {}, confirmDiscard: async action => { action?.(); return true; } };
        } },
      });
    }
    if (native) {
      const { scope, policy } = require('./cancellation-review-harness.cjs').cancellationReviewDependencies(load, { ...imports, 'lucide-react-native': widgets });
      imports['./useOfferReviewScope'] = scope;
      imports['./cancellation-policy-review'] = policy;
    }
    const file = native ? 'roles/shared/shifts/PublicShiftsView.tsx'
      : surface === 'anonymous-next' ? '../frontend_web/landing_next/migrated/pages/PublicJobBoardPage.tsx'
      : anonymous ? '../frontend_web/src/pages/PublicJobBoardPage.tsx'
      : '../frontend_web/src/pages/dashboard/sidebar/PublicShiftsPage.tsx';
    const Screen = load(file, imports, {
      AbortController,
      setTimeout: fn => { timers.set(++timer, fn); return timer; }, clearTimeout: key => timers.delete(key),
      window: { location: { origin: 'https://example.test' } },
    }).default;
    const settle = async () => {
      await scheduler.settle(Screen);
      for (const [key, fn] of [...timers]) { timers.delete(key); fn(); }
      return (await scheduler.settle(Screen)).find(node => node.type === 'ShiftsBoard').props;
    };
    let board = await settle();
    if (!anonymous) {
      board.emptyBoardSettings.availability();
      board.emptyBoardSettings.notifications();
      assert.deepEqual(navigated, native
        ? ['/pharmacist/availability', '/alert-settings']
        : ['/dashboard/pharmacist/availability', '/dashboard/alerts/settings']);
    } else assert.equal(board.emptyBoardSettings, undefined);
    board.onPageChange(3); board = await settle();
    assert.equal(requests.at(-1).page, 3);
    board.onFiltersChange({ ...board.filters, next24Hours: true }); board = await settle();
    const flag = anonymous ? 'next_24_hours' : 'next24Hours';
    assert.equal(requests.at(-1)[flag], true);
    assert.equal(requests.at(-1).page, 1);
    assert.equal(requests.at(-1)[anonymous ? 'start_date' : 'startDate'], undefined);
    assert.equal(requests.at(-1)[anonymous ? 'end_date' : 'endDate'], undefined);
    assert.equal(requests.at(-1)[anonymous ? 'only_urgent' : 'onlyUrgent'], undefined);
    board.onPageChange(2); board = await settle();
    assert.equal(requests.at(-1).page, 2);
    assert.equal(requests.at(-1)[flag], true);
    await board.onRefresh();
    assert.equal(requests.at(-1)[flag], true);
    board.onFiltersChange({ ...board.filters, next24Hours: false }); await settle();
    assert.equal(requests.at(-1)[flag], undefined);
    assert.equal(requests.at(-1).page, 1);
    board = await settle();
    const old = deferred(); delayed = old;
    const refreshing = board.onRefresh();
    board.onFiltersChange({ ...board.filters, next24Hours: true }); board = await settle();
    assert.equal(requests.at(-1)[flag], true);
    old.resolve({ results: [{ id: 777, slots: [] }], count: 1, next: null });
    await refreshing; board = await settle();
    assert.deepEqual(Array.from(board.shifts, row => row.id), [800], 'late old response cannot replace the newly filtered page');
    if (surface === 'vite') {
      board.onActiveTabChange('accepted');
      const controls = await scheduler.settle(Screen);
      const requirements = controls.find(node => node.type === 'Button' && node.props.children === 'Review requested booking requirements');
      assert.ok(requirements, 'the real sibling requirement control remains available on the offers tab');
      assert.deepEqual(requirementRequests, [], 'a closed requirement dialog performs no private request');
      assert.equal(requirementGuards, 0, 'a closed requirement dialog registers no router blocker');
      requirements.props.onClick();
      await scheduler.settle(Screen);
      assert.deepEqual(requirementRequests, ['/shift-offer-requirements/']);
      assert.ok(requirementGuards > 0, 'only the opened dialog registers its guard');
    }
    scheduler.unmount();
  });
}

test('Expo board distinguishes open, filtered and stale-page empty states with working recovery', async () => {
  const scheduler = createHookScheduler(), pageChanges = [], filterChanges = [], opened = [];
  const base = 'roles/shared/shifts/ShiftsBoard';
  const emptyIds = new Set();
  const shiftUtils = load(base + '/utils/shift.ts', { 'date-fns': {} });
  const state = load(base + '/hooks/useFilterSort.ts', {
    react: scheduler.react, 'date-fns': {}, '@chemisttasker/shared-core': {},
    '../utils/rates': {}, '../utils/shift': shiftUtils,
  });
  const Board = load(base + '/index.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Text: 'Text', View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: x => x } },
    'lucide-react-native': widgets, '@chemisttasker/shared-core': {}, '@/components/ui': widgets,
    '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } }),
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 17, role: 'TECHNICIAN' } }) },
    '@/roles/shared/dashboard/managerHomeLogic': { plural: (n, word) => `${n} ${word}` },
    '../useShiftSurface': { useShiftSurface: () => ({ scopeKey: 'worker17' }) },
    './components/ShiftList': 'ShiftList', './components/FiltersSidebar': 'FiltersSidebar',
    './components/CounterOfferDialog': 'CounterOfferDialog', './components/ReviewCounterOfferDialog': 'ReviewCounterOfferDialog',
    './hooks/useCounterOffers': { useCounterOffers: () => ({ counterOffers: {}, reviewOfferShiftId: null }) },
    './hooks/useFilterSort': state,
    './hooks/useShiftPersistence': { useShiftPersistence: () => ({
      savedShiftIds: emptyIds, appliedShiftIds: emptyIds, appliedSlotIds: emptyIds,
      rejectedShiftIds: emptyIds, rejectedSlotIds: emptyIds,
    }) },
    './utils/shift': shiftUtils,
  }).default;
  const props = { title: 'Community shifts', shifts: [], useServerFiltering: true, totalCount: 0,
    page: 1, pageSize: 10, filters: defaults, onPageChange: page => pageChanges.push(page),
    onFiltersChange: filters => filterChanges.push(filters) };
  const App = () => jsx(Board, props);
  const empty = nodes => nodes.find(node => node.type === 'ShiftList').props.emptyState;
  const button = (nodes, label) => nodes.find(node => node.type === 'Button' && node.props.label === label);
  let nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).title, 'No open shifts right now');
  assert.equal(empty(nodes).onAction, undefined, 'a generic board has no worker-only actions');
  props.emptyBoardSettings = { availability: () => opened.push('availability'), notifications: () => opened.push('notifications') };
  nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).actionLabel, 'Set availability');
  assert.equal(empty(nodes).secondaryAction.label, 'Notification settings');
  empty(nodes).onAction();
  empty(nodes).secondaryAction.onAction();
  assert.deepEqual(opened, ['availability', 'notifications']);
  props.readOnlyActions = true;
  nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).secondaryAction, undefined);
  props.readOnlyActions = false;
  assert.equal(button(nodes, 'Next'), undefined);
  assert.equal(button(nodes, 'Previous'), undefined);

  props.filters = { ...defaults, search: 'Unknown suburb' };
  nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).title, 'No shifts match your filters');
  assert.equal(empty(nodes).secondaryAction, undefined);
  empty(nodes).onAction();
  assert.equal(filterChanges.at(-1).search, '');

  props.filters = defaults;
  props.totalCount = 1;
  props.shifts = [{ id: 71, slots: [] }];
  nodes = await scheduler.settle(App);
  assert.equal(nodes.find(node => node.type === 'ShiftList').props.processedShifts.length, 1);
  assert.equal(button(nodes, 'Next'), undefined);
  props.totalCount = 21;
  nodes = await scheduler.settle(App);
  button(nodes, 'Next').props.onPress();
  assert.deepEqual(pageChanges, [2]);

  props.page = 2;
  props.totalCount = 1;
  props.shifts = [];
  nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).title, 'No open shifts on this page');
  assert.equal(button(nodes, 'Next'), undefined);
  button(nodes, 'Back to first page').props.onPress();
  assert.deepEqual(pageChanges, [2, 1]);
  scheduler.unmount();
});

function mountExplorerDiscovery(user, request) {
  const scheduler = createHookScheduler(), requests = [], navigation = [], timers = new Map();
  let generation = 1, timer = 0, handoff = async ({ shiftId }) => '/explorer/shifts/' + shiftId;
  const auth = { user, hasCapability: () => false };
  const router = { push: value => navigation.push(value), back() {} };
  const route = load('roles/shared/shifts/publicShiftRoute.ts', {
    '@chemisttasker/shared-core': {}, './shiftSurface': {}, '@/utils/mobilePersona': {},
  });
  const { AnonymousShiftBoardScreen: Screen } = load('roles/shared/shifts/AnonymousShiftBoardScreen.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react-native': widgets,
    'react-native': { FlatList: 'FlatList', Text: 'Text', View: 'View', TextInput: 'TextInput',
      StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 390 }) },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({}) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 1 }) },
    '@chemisttasker/shared-core': { getPublicJobBoard: async (params, options) => { requests.push({ params, options }); return request(params, options); } },
    '@/context/AuthContext': { useAuth: () => auth }, '@/utils/authSession': { getSessionGeneration: () => generation },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ isLoading: false }) },
    '@/components/ui': widgets,
    '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'ios' } } }),
    './ShiftSummary': { ShiftSummary: 'ShiftSummary' },
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'ResponsiveSegmentedButtons' },
    './publicShiftRoute': { ...route, resolvePublicShiftHandoffRoute: options => handoff(options) },
  }, { setTimeout: fn => { timers.set(++timer, fn); return timer; }, clearTimeout: key => timers.delete(key) });
  const settle = () => scheduler.settle(Screen);
  const loadCurrent = async () => {
    await settle();
    for (const [key, fn] of [...timers]) { timers.delete(key); fn(); }
    return settle();
  };
  const list = nodes => nodes.find(n => n.type === 'FlatList').props;
  const card = (nodes, id) => list(nodes).renderItem({ item: list(nodes).data.find(row => row.id === id) }).props.children.props;
  return { auth, requests, navigation, settle, loadCurrent, list, card,
    newSession(user) { generation++; auth.user = user; },
    setHandoff(fn) { handoff = fn; }, unmount: scheduler.unmount };
}

test('Expo Explorer can see other public roles, with read-only detail on explicit denial and normal eligible handoff', async () => {
  const ui = mountExplorerDiscovery({ id: 42, role: 'EXPLORER' }, async () => ({
    count: 2, next: null, results: [
      { id: 801, role_needed: 'PHARMACIST', can_apply: false, slots: [] },
      { id: 802, role_needed: 'EXPLORER', can_apply: true, slots: [] },
    ],
  }));
  let nodes = await ui.loadCurrent();
  assert.equal(ui.requests[0].options.viewerEligibility, true);
  assert.deepEqual(Array.from(ui.list(nodes).data, row => row.id), [801, 802]);
  const blocked = ui.card(nodes, 801);
  assert.match(JSON.stringify(blocked.footer), /You can apply for shifts marked New to Pharmacy/);
  let resolveOld;
  ui.setHandoff(() => new Promise(resolve => { resolveOld = resolve; }));
  const oldAllowedTap = ui.card(nodes, 802).onPress();
  await blocked.onPress();
  resolveOld('/explorer/shifts/802');
  await oldAllowedTap;
  nodes = await ui.settle();
  const sheet = nodes.find(n => n.type === 'BottomSheet');
  assert.equal(sheet.props.open, true);
  assert.match(JSON.stringify(sheet.props.children), /You can apply for shifts marked New to Pharmacy/);
  assert.deepEqual(ui.navigation, [], 'no route from explicit denial or earlier unresolved tap');
  sheet.props.onClose();
  ui.setHandoff(async ({ shiftId }) => '/explorer/shifts/' + shiftId);
  nodes = await ui.settle();
  await ui.card(nodes, 802).onPress();
  assert.deepEqual(ui.navigation, ['/explorer/shifts/802']);
  ui.unmount();
});

test('Expo public discovery drops pending Explorer results on account change and other viewers stay anonymous', async () => {
  const old = deferred();
  const ui = mountExplorerDiscovery({ id: 42, role: 'EXPLORER' }, (_, options) => options.viewerEligibility
    ? old.promise : Promise.resolve({ results: [{ id: 802, can_apply: null, slots: [] }], next: null }));
  await ui.loadCurrent();
  ui.newSession({ id: 99, role: 'PHARMACIST' });
  const after = await ui.loadCurrent();
  assert.equal(ui.requests.at(-1).options.viewerEligibility, false);
  assert.deepEqual(Array.from(ui.list(after).data, row => row.id), [802]);
  old.resolve({ results: [{ id: 801, can_apply: false, slots: [] }], next: null });
  const final = await ui.settle();
  assert.deepEqual(Array.from(ui.list(final).data, row => row.id), [802]);
  assert.doesNotMatch(JSON.stringify(ui.card(final, 802).footer), /New to Pharmacy/);
  ui.unmount();
});


test('Expo Explorer can retry unknown eligibility without using the eligible detail route', async () => {
  let reads = 0;
  const ui = mountExplorerDiscovery({ id: 42, role: 'EXPLORER' }, async () => ({
    results: [{ id: 801, role_needed: 'EXPLORER', can_apply: ++reads === 1 ? null : true, slots: [] }], next: null,
  }));
  let nodes = await ui.loadCurrent();
  await ui.card(nodes, 801).onPress();
  nodes = await ui.settle();
  const sheet = nodes.find(n => n.type === 'BottomSheet');
  assert.equal(sheet.props.open, true);
  assert.match(JSON.stringify(sheet.props.children), /Refresh the board to check if you can apply/);
  assert.deepEqual(ui.navigation, []);
  const refresh = nodes.find(n => n.type === 'Button' && n.props.label === 'Refresh shifts');
  assert.ok(refresh);
  refresh.props.onPress();
  nodes = await ui.settle();
  await ui.card(nodes, 801).onPress();
  assert.deepEqual(ui.navigation, ['/explorer/shifts/801']);
  ui.unmount();
});

test('Expo public search immediately closes the old result scope and ignores its unfinished pagination', async () => {
  const oldPage = deferred();
  let perthError = true;
  const ui = mountExplorerDiscovery(null, ({ page, search }) => {
    if (page === 2 && !search) return oldPage.promise;
    if (search === 'Perth') return perthError ? Promise.reject(Error('Connection interrupted.'))
      : Promise.resolve({ count: 1, next: null, results: [{ id: 41 }] });
    if (search === 'Brisbane') return Promise.resolve({
      count: 2, next: page === 1 ? '?page=2' : null, results: [{ id: page === 1 ? 31 : 32 }],
    });
    return Promise.resolve({ count: 2, next: '?page=2', results: [{ id: 11 }] });
  });
  const find = (value, type) => {
    if (Array.isArray(value)) return value.map(child => find(child, type)).find(Boolean);
    return value && typeof value === 'object'
      ? value.type === type ? value : find(value.props?.children, type)
      : undefined;
  };
  let nodes = await ui.loadCurrent();
  const original = ui.list(nodes);
  assert.deepEqual(Array.from(original.data, row => row.id), [11]);
  original.onEndReached();
  const oldRequest = ui.requests.at(-1);
  assert.equal(oldRequest.params.page, 2);
  nodes = await ui.settle();
  find(ui.list(nodes).ListHeaderComponent, 'TextInput').props.onChangeText('Brisbane');
  nodes = await ui.settle();
  let list = ui.list(nodes);
  assert.equal(list.data.length, 0, 'the old results stop being exposed during the new query debounce');
  assert.match(JSON.stringify(list.ListEmptyComponent), /Searching available shifts/);
  assert.equal(Boolean(list.ListFooterComponent), false);
  oldPage.resolve({ count: 2, next: null, results: [{ id: 12 }] });
  nodes = await ui.settle();
  list = ui.list(nodes);
  list.onEndReached();
  assert.equal(ui.requests.length, 2, 'there is no new-search page 2 before its own page 1');
  assert.equal(ui.list(await ui.settle()).data.length, 0, 'old page result cannot reappear');

  nodes = await ui.loadCurrent();
  assert.deepEqual(Array.from(ui.list(nodes).data, row => row.id), [31]);
  ui.list(nodes).onEndReached();
  nodes = await ui.settle();
  assert.deepEqual(Array.from(ui.list(nodes).data, row => row.id), [31, 32]);
  assert.deepEqual(ui.requests.slice(2).map(row => [row.params.search, row.params.page]), [['Brisbane', 1], ['Brisbane', 2]]);
  find(ui.list(nodes).ListHeaderComponent, 'TextInput').props.onChangeText('Perth');
  nodes = await ui.loadCurrent();
  const failure = ui.list(nodes);
  assert.equal(failure.data.length, 0);
  assert.equal(Boolean(failure.ListFooterComponent), false);
  const retry = find(failure.ListEmptyComponent, 'ContentState');
  assert.equal(retry.props.title, 'Could not load shifts');
  perthError = false;
  retry.props.onAction();
  assert.deepEqual(Array.from(ui.list(await ui.settle()).data, row => row.id), [41]);
  assert.deepEqual(ui.requests.slice(-2).map(row => [row.params.search, row.params.page]), [['Perth', 1], ['Perth', 1]]);
  ui.unmount();
});
