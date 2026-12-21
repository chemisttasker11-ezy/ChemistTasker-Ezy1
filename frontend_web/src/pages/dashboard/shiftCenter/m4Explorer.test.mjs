// M4-05: mount the actual Vite tabs and both Vite hosts; execute the actual main route declaration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props: props ?? {} });
const modulePath = (file) => new URL(file, import.meta.url);
function execute(file, mocks, environment = {}) {
  const source = readFileSync(modulePath(file), 'utf8');
  const compiled = ts.transpileModule(source, { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    exports: module.exports, module, URL, URLSearchParams, AbortController, setTimeout: () => 1, clearTimeout() {},
    console, window: environment.window ?? { location: { pathname: '/dashboard/explorer/shifts/public' } },
    document: { getElementById: () => ({}) },
    require(id) {
      if (!(id in mocks)) throw new Error('Unexpected import from ' + file + ': ' + id);
      return mocks[id];
    },
  }, { filename: file });
  return module.exports;
}
const nodes = (node, predicate, result = []) => {
  if (Array.isArray(node)) node.forEach(child => nodes(child, predicate, result));
  else if (node && typeof node === 'object') {
    if (predicate(node)) result.push(node);
    nodes(node.props?.children, predicate, result);
  }
  return result;
};

function createHost(apiOverrides = {}) {
  const session = { role: 'EXPLORER', pathname: '/dashboard/explorer/shifts/public',
    search: '?ref=notice', generation: 1, reloads: 0 };
  const nav = [];
  let stateIndex = 0;
  const state = [];
  const effects = [];
  const react = {
    useState(initial) {
      const index = stateIndex++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], update => {
        state[index] = typeof update === 'function' ? update(state[index]) : update;
      }];
    },
    useRef(initial) {
      const index = stateIndex++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useMemo(fn) { stateIndex++; return fn(); },
    useCallback(fn) { stateIndex++; return fn; },
    useContext(context) { assert.equal(context, 'WorkerShiftRecoveryContext'); return null; },
    useEffect(fn) { stateIndex++; effects.push(fn); },
  };
  react.default = react;
  const router = {
    useNavigate: () => (target, opts) => nav.push([target, opts]),
    useLocation: () => ({ pathname: session.pathname, search: session.search }),
  };
  const auth = { useAuth: () => ({ user: { id: 57, role: session.role } }) };
  const mui = Object.fromEntries([
    'Typography', 'Snackbar', 'Alert', 'Box', 'Button', 'Chip', 'Paper', 'Stack',
  ].map(name => [name, name]));
  mui.alpha = () => '';
  mui.useTheme = () => ({ palette: { divider: '' } });
  const core = {
    fetchPublicShifts: async () => ({ results: [], count: 0 }),
    fetchCommunityShifts: async () => ({ results: [], count: 0 }),
    fetchSavedShifts: async () => [], fetchShiftInterests: async () => [],
    fetchShiftRejections: async () => [], fetchShiftOffersService: async () => [],
    getOnboardingDetail: async () => ({ verified: true }),
    ...apiOverrides,
  };
  const workerScope = execute('../../../layouts/dashboardShell/useDashboardWorkspaceScope.ts', {
    react, 'react-router-dom': router, '../../contexts/AuthContext': auth,
    '../../contexts/WorkspaceContext': {}, '../dashboardRouteScope': {},
    '@chemisttasker/shared-core': core, './shellModel': {},
    './ownerPharmacyScope': execute('../../../layouts/dashboardShell/ownerPharmacyScope.ts', {}),
    '../../../landing_next/shared/browser-session': {},
  });
  const tabPanelProps = execute('../../../components/ui/SegmentTabs.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': { Tab: 'Tab', Tabs: 'Tabs' },
  }).tabPanelProps;
  const tabs = execute('./StaffShiftCentreTabs.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-router-dom': router,
    '../../../components/ui/SegmentTabs': { __esModule: true, default: 'SegmentTabs', tabPanelProps },
    '../../../contexts/AuthContext': auth,
    '../../../layouts/dashboardShell/useDashboardWorkspaceScope': workerScope,
  });
  const base = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': mui, 'react-router-dom': router,
    '../../../contexts/AuthContext': auth,
    '@chemisttasker/shared-core': core,
    '../../../contexts/WorkspaceContext': { useWorkspace: () => ({
      workspace: 'platform', selectedPharmacyId: null }) },
    './ShiftsBoard': { __esModule: true, default: 'ShiftsBoard' },
    './ShiftsBoard/utils/workerBoardSettings': execute('../sidebar/ShiftsBoard/utils/workerBoardSettings.ts', {}),
    './ShiftsBoard/components/DatedWorkerOffers': { __esModule: true, default: 'DatedWorkerOffers' },
    './ShiftsBoard/utils/recurringWorkerOffers': execute('../sidebar/ShiftsBoard/utils/recurringWorkerOffers.ts', {
      '@chemisttasker/shared-core': core,
    }),
    './AwaitingBookingReview': { AwaitingBookingReview: 'AwaitingBookingReview' },
    '../../../features/offers/OfferRequirements': { WorkerOfferRequirementsInbox: 'WorkerOfferRequirementsInbox' },
    './ShiftsBoard/utils/submitCounterOffer': { submitCounterOfferDirect: async () => {} },
    './ShiftsBoard/components/ShiftEngagementTermsDialog': { __esModule: true, default: 'ShiftEngagementTermsDialog' },
    '../../../components/ui/PageHeader': { __esModule: true, default: 'PageHeader' },
    '../../../components/dashboard/DashboardContentState': { __esModule: true, default: 'DashboardContentState' },
    '../../../layouts/dashboardShell/WorkerShiftRecoveryContext': { WorkerShiftRecoveryContext: 'WorkerShiftRecoveryContext' },
    '../../../components/ui/SegmentTabs': { __esModule: true, default: 'SegmentTabs', tabPanelProps },
    '../shiftCenter/StaffShiftCentreTabs': tabs,
  };
  base['../../../../landing_next/shared/browser-session'] = { getSessionGeneration: () => session.generation, watchSession: () => () => {} };
  const browser = { window: { location: { pathname: session.pathname, reload: () => { session.reloads++; } } } };
  const publicBoard = execute('../sidebar/PublicShiftsPage.tsx', base, browser);
  const communityBoard = execute('../sidebar/CommunityShiftsPage.tsx', base, browser);
  function render(board, reset = false) {
    stateIndex = 0;
    if (reset) state.length = 0;
    return board.default();
  }
  function mount(board) {
    const tree = render(board, true);
    const tabNodes = nodes(tree, n => n.type === tabs.StaffShiftCentreTabs);
    assert.equal(tabNodes.length, 1, 'must mount the real shared tabs from this Vite board');
    const actual = tabs.StaffShiftCentreTabs(tabNodes[0].props);
    assert.equal(actual.type, 'SegmentTabs');
    return actual.props;
  }
  async function settleEffects() {
    effects.splice(0).forEach(fn => fn());
    await new Promise(resolve => setImmediate(resolve));
  }
  return { session, nav, mount, render, settleEffects, publicBoard, communityBoard };
}

test('R: Vite Explorer tab affordances only permit Public even on a stale Community host', () => {
  const ui = createHost();
  for (const [board, suffix] of [
    [ui.publicBoard, 'public'], [ui.communityBoard, 'community'],
  ]) {
    ui.session.pathname = '/dashboard/explorer/shifts/' + suffix;
    const segment = ui.mount(board);
    assert.deepEqual(Array.from(segment.tabs.map(t => t.value)), ['public']);
    assert.equal(segment.value, 'public');
    const before = ui.nav.length;
    segment.onChange('community'); segment.onChange('confirmed'); segment.onChange('history');
    assert.equal(ui.nav.length, before, 'unavailable tabs must not navigate through a retained callback');
    segment.onChange('public');
    assert.equal(ui.nav.at(-1)[0], '/dashboard/explorer/shifts/public?ref=notice');
  }
});

test('C: both worker roles retain four personal and public/community Vite tabs', () => {
  for (const role of ['PHARMACIST', 'OTHER_STAFF']) {
    const ui = createHost();
    ui.session.role = role;
    const base = '/dashboard/' + (role === 'PHARMACIST' ? 'pharmacist' : 'otherstaff') + '/shifts';
    ui.session.pathname = base + '/public';
    ui.session.search = '?ref=notice&workspace=internal&pharmacy_id=101';
    for (const board of [ui.publicBoard, ui.communityBoard]) {
      const section = ui.mount(board);
      assert.deepEqual(Array.from(section.tabs.map(tab => tab.value)),
        ['public', 'community', 'confirmed', 'history']);
      section.onChange('public');
      assert.equal(ui.nav.at(-1)[0], base + '/public?ref=notice&workspace=platform');
      section.onChange('community');
      assert.equal(ui.nav.at(-1)[0], base + '/community?ref=notice&workspace=internal');
    }
  }
});

test('R: Vite direct Explorer Community/Confirmed/History routes redirect to Public', () => {
  let registered;
  const react = { lazy: () => 'LazyPage', Suspense: 'Suspense', StrictMode: 'StrictMode' };
  react.default = react;
  const location = { pathname: '/dashboard/explorer/shifts/history', search: '?ref=notice', hash: '#reviewed' };
  const navigation = { location: undefined };
  const router = {
    Outlet: 'Outlet', Navigate: 'Navigate', RouterProvider: 'RouterProvider',
    replace: target => ({ target, replace: true }),
    createBrowserRouter: routes => { registered = routes; return { routes, state: { navigation } }; },
  };
  // Only known application imports and stylesheet imports are stubbed.
  // Unrecognized external dependencies fail module loading.
  const core = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-dom/client': { createRoot: () => ({ render() {} }) },
    'react-router-dom': router,
    '@mui/x-date-pickers/LocalizationProvider': { LocalizationProvider: 'LocalizationProvider' },
    '@mui/x-date-pickers/AdapterDayjs': { AdapterDayjs: 'AdapterDayjs' },
    './config/api': { initSharedCoreApi() {} },
    './components/ui/RouteLoadingState': { __esModule: true, default: 'RouteLoadingState' },
    './contexts/AuthContext': { AuthProvider: 'AuthProvider' },
    './contexts/WorkspaceContext': { WorkspaceProvider: 'WorkspaceProvider' },
    './contexts/ToastContext': { ToastProvider: 'ToastProvider' },
    './theme/sleekTheme': { ColorModeProvider: 'ColorModeProvider' },
  };
  const mainSource = readFileSync(new URL('../../../main.tsx', import.meta.url), 'utf8');
  // Discover the exact static import identifiers, but never assert source tokens:
  // the assertion below runs the production route factory and inspects its elements.
  const parsed = ts.preProcessFile(mainSource, true, true);
  for (const { fileName } of parsed.importedFiles) {
    if (fileName in core) continue;
    if (fileName.startsWith('@fontsource/') || fileName.endsWith('.css')) {
      core[fileName] = {};
    } else if (/^\.\/(pages|layouts|components|features)\//.test(fileName) ||
               fileName === './App') {
      core[fileName] = { __esModule: true, default: 'MockPage' };
    } else {
      throw new Error('Unexpected main.tsx import: ' + fileName);
    }
  }
  execute('../../../main.tsx', core, { window: { location } });
  assert.ok(registered, 'the real createBrowserRouter must be called');
  const root = registered.find(node => node.children?.some(child => child.path === 'dashboard/explorer'));
  assert.ok(root, 'dashboard routes must remain inside the application root');
  assert.equal(root.hydrateFallbackElement?.type, 'RouteLoadingState', 'cold lazy routes retain the public loading status');
  const dashboard = root.children.find(node => node.path === 'dashboard/explorer');
  assert.ok(dashboard);
  assert.ok(dashboard.children.find(node => node.path === 'learning'), 'Explorer learning remains an available route');
  const shifts = dashboard.children.find(node => node.path === 'shifts');
  for (const section of ['community', 'confirmed', 'history']) {
    const target = shifts.children.find(node => node.path === section);
    assert.ok(target, 'direct URL retains explicit safe route for ' + section);
    assert.equal(typeof target.loader, 'function', 'redirect before the workspace shell can mount');
    assert.equal(target.element, undefined, 'do not render a navigating component inside the shell');
    const request = { url: 'https://fixture.invalid/dashboard/explorer/shifts/' + section + '?ref=notice' };
    const redirected = target.loader({ request });
    assert.equal(redirected.replace, true, 'avoid forbidden back-loop');
    assert.equal(redirected.target, '/dashboard/explorer/shifts/public' +
      (section === 'history' ? '?ref=notice#reviewed' : ''));
  }
  navigation.location = { pathname: location.pathname, search: '?ref=next', hash: '#in-app' };
  const retained = shifts.children.find(node => node.path === 'history');
  assert.equal(retained.loader({ request: { url: 'https://fixture.invalid/dashboard/explorer/shifts/history?ref=next' } }).target,
    '/dashboard/explorer/shifts/public?ref=next#in-app', 'the matching in-app fragment survives');
  assert.equal(retained.loader({ request: { url: 'https://fixture.invalid/dashboard/explorer/shifts/history?ref=another' } }).target,
    '/dashboard/explorer/shifts/public?ref=another', 'never borrow a fragment from another location');
});

test('R: real Next public entry -> Explorer overview -> real opportunity action -> allowed Vite board without personal calls', async () => {
  const redirects = [];
  let status = 'loading', user = null, personalCalls = 0;
  const deferredEffects = [];
  const react = { useEffect: callback => deferredEffects.push(callback),
    useRef: value => ({ current: value }), useState: value => [value, () => {}] };
  react.default = react;
  const session = { useSession: () => ({ status, user, reload: async () => {} }) };
  const display = { window: { location: {
    pathname: '/shifts/public-board', search: '?ref=notice', hash: '#saved',
    replace: target => redirects.push(target),
  } } };
  const browser = { loginHref: target => '/login?next=' + encodeURIComponent(target),
    returnDestination: () => null, finishDestination: target => redirects.push(target),
    rememberDestination: () => null };
  // Render the real Next route and PublicEntry, rather than a fabricated board.
  const entry = execute('../../../../landing_next/public/entry.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/dynamic': { __esModule: true, default: () => 'PublicRuntime' },
    '@/shared/session-provider': session, '@/shared/browser-session': browser,
  }, display);
  const nextPage = execute('../../../../landing_next/app/(public)/shifts/public-board/page.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@/public/entry': { __esModule: true, default: entry.default },
    '@/public/hero': { __esModule: true, default: 'PublicHero' },
  }, display);
  const publicTree = nextPage.default();
  const publicEntries = nodes(publicTree, n => n.type === entry.default);
  assert.equal(publicEntries.length, 1);
  assert.equal(publicEntries[0].props.page, 'PublicJobBoardPage');
  const rendered = entry.default(publicEntries[0].props);
  assert.equal(nodes(rendered, n => n.type === 'PublicRuntime').length, 1);
  assert.equal(redirects.length, 0, 'public browsing must not force premature dashboard navigation');

  // /dashboard is the actual Next handoff; resolveUserHomePath is the production
  // dashboard mapping, not a test-local copy of canAccessRoute.
  const dashboardPath = execute('../../../../landing_next/migrated/utils/dashboardPath.ts', {});
  const gate = execute('../../../../landing_next/app/dashboard/page.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/link': { __esModule: true, default: 'Link' },
    'lucide-react': { LayoutDashboard: 'LayoutDashboard' },
    './dashboard-gate.module.css': { __esModule: true, default: {} },
    '@chemisttasker/shared-core': { authDomain: { accessRequestHref() { throw Error('Explorer must not be sent to access requests'); } } },
    '@/shared/session-provider': session, '@/shared/browser-session': browser,
    '@/migrated/utils/dashboardPath': dashboardPath,
  }, display);
  const loadingTree = gate.default();
  assert.equal(loadingTree.type, 'main');
  deferredEffects.splice(0).forEach(effect => effect());
  assert.deepEqual(redirects, [], 'while auth is hydrating neither sign-in nor redirect may loop');
  status = 'authenticated';
  user = { id: 57, role: 'EXPLORER', is_mobile_verified: true };
  const authenticatedTree = gate.default();
  assert.equal(authenticatedTree.type, 'main');
  deferredEffects.splice(0).forEach(effect => effect());
  assert.deepEqual(redirects, ['/dashboard/explorer/overview']);
  assert.equal(dashboardPath.resolveUserHomePath(user), '/dashboard/explorer/overview');

  // The Next gate actually lands on /dashboard/explorer/overview, not on a
  // public shifts URL. Preserve that real destination throughout the handoff.
  let pending = true;
  const location = { pathname: redirects.at(-1), search: '', hash: '' };
  assert.equal(location.pathname, '/dashboard/explorer/overview');
  const access = execute('../../../components/routeAccess.ts', {});
  assert.equal(access.canAccessRoute({ userRole: user.role, requiredRole: 'EXPLORER' }), true);
  assert.equal(access.canAccessRoute({ userRole: user.role, requiredRole: 'PHARMACIST' }), false);
  const guard = execute('../../../components/ProtectedRoute.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '../contexts/AhpraContext': { useAhpra: () => ({ loading: false, summary: null, refusal: null }) },
    './AhpraStatus': { __esModule: true, default: 'AhpraStatus' },
    '../../landing_next/shared/browser-session': browser,
    'react-router-dom': { Navigate: 'Navigate', Link: 'Link', useLocation: () => location },
    '@mui/material': { Box: 'Box', Button: 'Button', CircularProgress: 'CircularProgress',
      Container: 'Container', Paper: 'Paper', Typography: 'Typography' },
    '../contexts/AuthContext': { useAuth: () => ({
      user, isLoading: pending, isAdminUser: false, hasCapability: () => false,
    }) },
    '@chemisttasker/shared-core': { hasOrganizationAccess: () => false },
    '../utils/dashboardPath': { resolveDashboardPath: dashboardPath.resolveDashboardPath },
    './routeAccess': access,
    './RouteAccessDenied': { __esModule: true, default: 'RouteAccessDenied' },
  }, display);

  // Execute the actual Vite Explorer overview host and its read effect.
  // No synthetic AllowedBoard, direct jump to the board, or test-local
  // permission predicate is involved.
  const overviewEffects = [], overviewState = [], effectDeps = [];
  const overviewNavigations = [];
  let cursor = 0, publicDashboardCalls = 0;
  const same = (a, b) => a && b && a.length === b.length &&
    a.every((value, i) => Object.is(value, b[i]));
  const overviewReact = {
    useState(initial) {
      const at = cursor++;
      if (!(at in overviewState)) overviewState[at] = typeof initial === 'function' ? initial() : initial;
      return [overviewState[at], next => {
        overviewState[at] = typeof next === 'function' ? next(overviewState[at]) : next;
      }];
    },
    useMemo(fn) { cursor++; return fn(); },
    useEffect(fn, deps) {
      const at = cursor++;
      if (!same(effectDeps[at], deps)) {
        effectDeps[at] = deps;
        overviewEffects.push(fn);
      }
    },
  };
  overviewReact.useSyncExternalStore = (_subscribe, read) => read();
  overviewReact.default = overviewReact;
  const overview = execute('../sidebar/OverviewPageStaff.tsx', {
    '../../../components/ui/DestinationSpot': 'DestinationSpot',
    react: overviewReact, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': new Proxy({}, { get: (_obj, symbol) => String(symbol) }),
    '@mui/material': { Alert: 'Alert', Box: 'Box', Grid: 'Grid', Skeleton: 'Skeleton' },
    'react-router-dom': {
      useNavigate: () => target => {
        overviewNavigations.push(target);
        location.pathname = target;
      },
      useSearchParams: () => [new URLSearchParams()],
    },
    '../../../contexts/AuthContext': { useAuth: () => ({ user, activePersona: 'staff' }) },
    '../../../contexts/WorkspaceContext': { useWorkspace: () => ({
      selectedPharmacyId: null, workspace: 'platform',
    }) },
    '@chemisttasker/shared-core': {
      getExplorerDashboard: async () => { publicDashboardCalls++; return { message: 'Public opportunities', shifts: [], recommended_shifts: [] }; },
      getPharmacistDashboard: async () => { personalCalls++; throw Error('forbidden pharmacist dashboard'); },
      getOtherStaffDashboard: async () => { personalCalls++; throw Error('forbidden staff dashboard'); },
      getOnboardingDetail: async () => { personalCalls++; throw Error('forbidden staff onboarding'); },
    },
    '../../../utils/displayName': { dashboardGreetingName: () => 'Explorer' },
    '../../../utils/roleLabels': { dashboardTitleForRole: () => 'Explorer overview' },
    '../../../components/dashboard/DashboardOverviewTemplate': { __esModule: true, default: 'DashboardOverviewTemplate' },
    '../../../components/dashboard/DashboardContentState': { __esModule: true, default: 'DashboardContentState' },
    './WorkerOverviewWorkspace': { __esModule: true, default: 'UnexpectedWorkerOverview' },
    './useWorkerSchedule': { useWorkerSchedule: scope => {
      assert.equal(scope, null, 'Explorer overview never loads a personal work schedule');
      return { read: null };
    } },
    '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => 0, watchSession: () => () => {} },
  }, display);
  const overviewChild = jsx(overview.default);
  const waiting = guard.default({ requiredRole: 'EXPLORER', children: overviewChild });
  assert.equal(waiting.type, 'div');
  assert.match(String(waiting.props.children), /Loading authentication/);
  assert.equal(personalCalls, 0, 'auth hydration must not start a personal request');

  pending = false;
  const admitted = guard.default({ requiredRole: 'EXPLORER', children: overviewChild });
  assert.equal(admitted.type, overview.default);
  const renderOverview = () => { cursor = 0; return overview.default(); };
  assert.equal(renderOverview().type, 'Box', 'overview loads before it exposes public actions');
  overviewEffects.splice(0).forEach(fn => fn());
  await new Promise(resolve => setImmediate(resolve));
  const overviewTree = renderOverview();
  assert.equal(overviewTree.type, 'DashboardOverviewTemplate');
  assert.equal(publicDashboardCalls, 1, 'the actual Explorer overview loads its public dashboard');
  assert.equal(personalCalls, 0, 'overview effect must never request personal staff data');
  assert.equal(overviewTree.props.primaryAction.label, 'Browse opportunities');
  overviewTree.props.primaryAction.onClick();
  assert.deepEqual(overviewNavigations, ['/dashboard/explorer/shifts/public']);
  assert.equal(location.pathname, overviewNavigations[0], 'useNavigate must supply the actual public board path');

  let publicReads = 0;
  const actual = createHost({
    fetchPublicShifts: async () => { publicReads++; return { results: [], count: 0 }; },
    getOnboardingDetail: async role => {
      if (role !== 'explorer') personalCalls++;
      return { verified: true };
    },
    fetchPersonalConfirmedShifts: async () => { personalCalls++; throw Error('personal confirmed forbidden'); },
    fetchPersonalHistoryShifts: async () => { personalCalls++; throw Error('personal history forbidden'); },
  });
  actual.session.pathname = location.pathname;
  const publicChild = jsx(actual.publicBoard.default);
  const publicGate = guard.default({ requiredRole: 'EXPLORER', children: publicChild });
  assert.equal(publicGate.type, actual.publicBoard.default, 'the destination is authorized by real canAccessRoute');
  assert.deepEqual(Array.from(actual.mount(actual.publicBoard).tabs.map(t => t.value)),
    ['public']);
  await actual.settleEffects();
  assert.equal(publicReads, 1, 'mount effects load the public feed');
  assert.equal(personalCalls, 0, 'mount effects do not request worker-only data');
  const publicView = actual.render(actual.publicBoard);
  const boardHost = nodes(publicView, n => n.type === 'ShiftsBoard');
  assert.equal(boardHost.length, 1, 'the real public board mounts at the navigated URL');
  await boardHost[0].props.onRefresh();
  assert.equal(publicReads, 2, 'allowed public feed remains usable after navigation');
  assert.equal(personalCalls, 0, 'no personal confirmed/history/worker API call at either destination');
  assert.deepEqual(redirects, ['/dashboard/explorer/overview'], 'no Next/Vite redirect loop');

});

test('C: Explorer public board failure retains a working refresh; no personal API calls', async () => {
  let calls = 0, personal = 0;
  const ui = createHost({
    fetchPublicShifts: async () => {
      calls++;
      if (calls === 1) throw new Error('public list unavailable');
      return { results: [{ id: 904, slots: [] }], count: 1 };
    },
    fetchPersonalConfirmedShifts: async () => { personal++; throw Error('forbidden'); },
    fetchPersonalHistoryShifts: async () => { personal++; throw Error('forbidden'); },
  });
  const render = () => {
    const tree = ui.render(ui.publicBoard);
    const components = nodes(tree, n => n.type === 'ShiftsBoard');
    assert.equal(components.length, 1, 'real board must expose refresh callback');
    return { tree, props: components[0].props };
  };
  await render().props.onRefresh();
  const failed = render();
  const snack = nodes(failed.tree, n => n.type === 'Snackbar');
  assert.equal(snack.length, 1);
  assert.equal(snack[0].props.open, true, 'failure must remain visible');
  await failed.props.onRefresh();
  const recovered = render();
  assert.equal(calls, 2);
  assert.equal(recovered.props.shifts.length, 1);
  assert.equal(recovered.props.shifts[0].id, 904);
  assert.equal(personal, 0);
});

for (const boardKey of ['publicBoard', 'communityBoard']) {
  test(`GM15-47 ${boardKey} accepts only the fresh own version and never adds assent to an unaffected offer`, async () => {
    let version = 'reviewed-1', unaffectedVersion = 'unaffected', flag = true;
    const shift = { id: 310, slots: [], visibility: boardKey === 'publicBoard' ? 'PLATFORM' : 'OWNER_CHAIN' };
    const details = () => [
      { id: 93, user: 57, status:'PENDING', shiftDetail:shift, engagementTermsPreview: { termsVersion:version,
        cancellationPolicyConsentRequired:flag } },
      { id: 94, user: 57, status:'PENDING', shiftDetail:shift, engagementTermsPreview: { termsVersion:unaffectedVersion } },
    ];
    const exact = [], writes = [];
    const ui = createHost({
      fetchShiftOffersService: async filter => {
        if (filter.offerIds) {
          exact.push(Array.from(filter.offerIds));
          return details();
        }
        if (filter.status === 'ACCEPTED_AWAITING_PAYMENT') return [{id:97, shift:310,
          user:57, status:'ACCEPTED_AWAITING_PAYMENT', shiftDetail:shift, reducedDateProposal:{
            version:'only-list-locator', cancellationPolicyReviewMayBeRequired:true, occurrences:[],
          }}];
        return filter.status === 'PENDING' ? details() : [];
      },
      acceptShiftOfferService: async (id,payload) => { writes.push([id,JSON.parse(JSON.stringify(payload))]); },
      fetchSavedShifts: async () => [],
    });
    ui.session.role = 'PHARMACIST';
    ui.session.pathname = '/dashboard/pharmacist/shifts/' + (boardKey === 'publicBoard' ? 'public' : 'community');
    ui.session.search = '?tab=accepted';
    const host = ui[boardKey], draw = () => ui.render(host);
    draw(); await ui.settleEffects(); draw(); await ui.settleEffects();
    const board = () => nodes(draw(), n => n.type === 'ShiftsBoard' && n.props.title === 'Offers')[0].props;
    const dialog = () => nodes(draw(), n => n.type === 'ShiftEngagementTermsDialog')[0].props;
    const awaiting = nodes(draw(), n => n.type === 'AwaitingBookingReview')[0].props;
    assert.equal(awaiting.offers[0].reducedDateProposal.cancellationPolicyReviewMayBeRequired, true);
    assert.equal(awaiting.offers[0].reducedDateProposal.termsVersion, undefined);
    assert.match(awaiting.scopeKey, /57:.*:accepted$/);
    await board().onApplyAll(board().shifts[0]);
    const first = dialog();
    assert.ok(first.open);
    await first.onConfirm({});
    assert.equal(writes.length, 0);
    version = 'reviewed-2';
    await first.onConfirm({cancellationPolicyAccepted:true});
    assert.equal(writes.length, 0);
    assert.equal(dialog().open, false, 'updated version never inherits acceptance');
    await board().onApplyAll(board().shifts[0]);
    unaffectedVersion = 'updated-unaffected';
    await dialog().onConfirm({cancellationPolicyAccepted:true});
    assert.equal(writes.length, 0, 'generic agreement never follows an unseen update to an unaffected row');
    assert.equal(dialog().open, false);
    await board().onApplyAll(board().shifts[0]);
    await dialog().onConfirm({cancellationPolicyAccepted:true});
    assert.deepEqual(writes, [[93,{termsVersion:'reviewed-2',cancellationPolicyAccepted:true}], [94,{termsVersion:'updated-unaffected'}]]);
    assert.deepEqual(exact, Array.from({length:6}, () => [93,94]));
    flag = false;
    await board().onApplyAll(board().shifts[0]);
    assert.equal(dialog().open, false, 'absence of required flag retains direct path');
    assert.deepEqual(writes.slice(2), [[93,{termsVersion:'reviewed-2'}],[94,{termsVersion:'updated-unaffected'}]]);
    const old = board(); ui.session.generation++;
    await old.onApplyAll(old.shifts[0]);
    assert.equal(writes.length,4);
    assert.equal(exact.length,7,'old callback did not dispatch a fresh read with changed session');
    const reload = nodes(draw(), n => n.type === 'Alert' && n.props.action?.props?.children === 'Reload page')[0];
    assert.ok(reload, 'offer host provides an explicit sign-in recovery rather than adopting stale rows');
    reload.props.action.props.onClick();
    assert.equal(ui.session.reloads,1);
    ui.render(host,true); await ui.settleEffects(); draw(); await ui.settleEffects();
    await board().onApplyAll(board().shifts[0]);
    assert.equal(writes.length,6,'refreshed authorized route may review its own current offers');
  });
}
