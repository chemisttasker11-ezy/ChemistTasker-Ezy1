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
    const auth = { user: anonymous ? null : { id: 17, role: 'PHARMACIST', verified: true } };
    const query = new URLSearchParams();
    const router = { push() {} }, location = { pathname: '/dashboard/pharmacist/shifts/public', search: '' };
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
    const navigation = { useSearchParams: () => [query], useLocation: () => location, useNavigate: () => () => {}, Link: 'Link' };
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
      './useShiftSurface': { useShiftSurface: () => ({ ready: true, scopeKey: 'worker17' }) },
      './ShiftsBoard': 'ShiftsBoard', './dashboard/sidebar/ShiftsBoard': 'ShiftsBoard',
      './AwaitingBookingReview': { AwaitingBookingReview: 'AwaitingBookingReview' },
      './ShiftsBoard/components/BoardTabs': { BoardTabs: 'BoardTabs' },
      './ShiftsBoard/components/ShiftEngagementTermsDialog': 'TermsDialog',
      './ShiftsBoard/utils/submitCounterOffer': {}, './workerShiftDetailLogic': termsLogic,
      '../../../components/ui/PageHeader': 'PageHeader', '../../../components/ui/SegmentTabs': 'SegmentTabs',
      '../shiftCenter/StaffShiftCentreTabs': { STAFF_SECTION_COPY: {}, StaffShiftCentreTabs: 'StaffShiftCentreTabs' },
      '../components/PublicLogoTopBar': 'PublicLogoTopBar', '../layouts/AuthLayout': 'AuthLayout',
      '../utils/seo': { setCanonical() {}, setPageMeta() {}, setSocialMeta() {} },
    };
    if (surface === 'vite') {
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
    const file = native ? 'roles/shared/shifts/PublicShiftsView.tsx'
      : surface === 'anonymous-next' ? '../frontend_web/landing_next/migrated/pages/PublicJobBoardPage.tsx'
      : anonymous ? '../frontend_web/src/pages/PublicJobBoardPage.tsx'
      : '../frontend_web/src/pages/dashboard/sidebar/PublicShiftsPage.tsx';
    const Screen = load(file, imports, {
      setTimeout: fn => { timers.set(++timer, fn); return timer; }, clearTimeout: key => timers.delete(key),
      window: { location: { origin: 'https://example.test' } },
    }).default;
    const settle = async () => {
      await scheduler.settle(Screen);
      for (const [key, fn] of [...timers]) { timers.delete(key); fn(); }
      return (await scheduler.settle(Screen)).find(node => node.type === 'ShiftsBoard').props;
    };
    let board = await settle();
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
  const scheduler = createHookScheduler(), pageChanges = [], filterChanges = [];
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
  assert.equal(empty(nodes).description, 'Set your availability and turn on notifications to hear about new shifts.');
  assert.equal(empty(nodes).onAction, undefined);
  assert.equal(button(nodes, 'Next'), undefined);
  assert.equal(button(nodes, 'Previous'), undefined);

  props.filters = { ...defaults, search: 'Unknown suburb' };
  nodes = await scheduler.settle(App);
  assert.equal(empty(nodes).title, 'No shifts match your filters');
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
