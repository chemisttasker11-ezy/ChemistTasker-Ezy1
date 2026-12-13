const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(text).join(' ') : value?.props ? text(value.props.children) : '';

function fixture(platform) {
  const engine = createHookScheduler();
  const scope = { user: { id: 1001, role: 'OWNER' }, session: 0, allowed: new Set([7]),
    props: { pharmacyId: 7, workerId: 41, pharmacyName: 'North Pharmacy' },
    surface: { persona: 'owner', scopedPharmacyId: null }, activePersona: 'owner', adminPharmacyId: 99 };
  const calls = [], replies = [], server = new Map();
  const fetchApi = async (url, options = {}) => {
    const match = /^\/ratings\/pharmacy-worker-blocks\/(\d+)\/(\d+)\/$/.exec(url);
    assert.ok(match, 'actual shared wrapper must use the canonical private endpoint');
    const pharmacy_id = Number(match[1]), worker_id = Number(match[2]);
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    const request = { url, method, body, account: scope.user?.id };
    calls.push(request);
    if (method === 'PUT') {
      assert.deepEqual(Object.keys(body), ['blocked']);
      assert.equal(typeof body.blocked, 'boolean');
    }
    const key = `${pharmacy_id}:${worker_id}`;
    if (replies.length) return replies.shift()(request, { pharmacy_id, worker_id }, server);
    if (method === 'PUT') server.set(key, body.blocked);
    return { pharmacy_id, worker_id, blocked: server.get(key) ?? false };
  };
  const api = load('../shared-core/src/domains/ratings/api.ts', {
    '../../transport/application': { fetchApi }, '../../utils/serialization': {}, '../shifts/mappers': {},
  });
  const controller = load('../shared-core/src/domains/ratings/privateWorkerBlock.ts', { './api': api });
  const auth = { useAuth: () => ({ user: scope.user, activePersona: scope.activePersona,
    activeAdminPharmacyId: scope.adminPharmacyId,
    hasCapability: (capability, pharmacyId) => capability === 'MANAGE_ROSTER' && scope.allowed.has(pharmacyId) }) };
  const session = { getSessionGeneration: () => scope.session };
  const react = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' } };
  const paper = Object.fromEntries(['Button', 'Text', 'Snackbar', 'TextInput', 'Portal'].map(name => [name, name]));
  paper.Dialog = Object.assign(function Dialog(props) { return props.visible === false ? null : jsx('Dialog', props); },
    { Title: 'DialogTitle', Content: 'DialogContent', Actions: 'DialogActions', ScrollArea: 'DialogScrollArea' });
  const native = { View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
    StyleSheet: { create: value => value }, Alert: {}, Linking: {}, Share: {} };
  const mui = Object.fromEntries(['Alert', 'Button', 'Stack', 'Typography', 'Box', 'Container', 'DialogActions',
    'DialogContent', 'DialogTitle', 'IconButton', 'Rating', 'Skeleton', 'Snackbar', 'TextField', 'CircularProgress'].map(name => [name, name]));
  mui.Dialog = function Dialog(props) { return props.open === false ? null : jsx('Dialog', props); };
  const router = { push() {} };
  const navigation = { useRouter: () => router, usePathname: () => '/owner/shifts/history',
    useFocusEffect: callback => engine.react.useEffect(callback, [callback]) };
  const icons = new Proxy({}, { get: (_, name) => String(name) });
  const tokens = load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } });
  const shared = { ...react, '@chemisttasker/shared-core': { ...api, ...controller },
    'react-native': native, 'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, '@mui/material': mui,
    '@/context/AuthContext': auth, '@/utils/authSession': session,
    '../../contexts/AuthContext': auth, '../../../landing_next/shared/browser-session': session };
  const Component = load(platform === 'native' ? 'features/ratings/PharmacyWorkerBlockControl.tsx'
    : '../frontend_web/src/features/ratings/PharmacyWorkerBlockControl.tsx', shared).default;
  function App() { return jsx(Component, scope.props); }
  let activeComponent = App;
  const render = () => engine.render(activeComponent);
  const settle = () => engine.settle(activeComponent);
  const button = label => {
    const result = render().find(node => node.type === 'Button' && text(node.props.children) === label);
    assert.ok(result, `Missing ${platform} button: ${label}`);
    return result.props[platform === 'native' ? 'onPress' : 'onClick'];
  };
  async function click(label) { button(label)(); await engine.flush(); return settle(); }
  const historyCalls = [], ratingCalls = [];
  const historyReplies = [], profileReplies = [];
  function history() {
    const core = { ...shared['@chemisttasker/shared-core'],
      fetchHistoryShifts: async () => historyReplies.length ? historyReplies.shift()() : [
        { id: 12, pharmacyDetail: { id: 7, name: 'North Pharmacy' } },
        { id: 22, pharmacyDetail: { id: 8, name: 'South Pharmacy' } },
      ],
      viewAssignedShiftProfileService: async args => {
        historyCalls.push(args);
        return profileReplies.length ? profileReplies.shift()(args) : { id: args.userId, firstName: 'Alex' };
      },
      getRepeatWorkPrompt: async () => ({ mode: 'followup', assignment_id: 909, date: '2026-11-28' }),
      submitRepeatWorkResponse: async payload => { ratingCalls.push({ payload, account: scope.user?.id }); return {}; },
    };
    const surface = { useShiftSurface: () => ({ ...scope.surface,
      scopeKey: `${scope.user?.id}:${scope.surface.scopedPharmacyId}` }) };
    let profile, Parent;
    if (platform === 'native') {
      profile = load('roles/shared/shifts/WorkerProfileDialog.tsx', {
        ...shared, '@chemisttasker/shared-core': core, 'expo-router': navigation,
        'lucide-react-native': icons, '@/constants/tokens': tokens,
        '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
        '@/utils/chatRoutes': {}, '../chat/hooks': {}, '../skills/CandidateWorkProfile': { CandidateWorkProfile: 'CandidateWorkProfile' },
        './useShiftSurface': surface,
      });
      const confirmed = load('roles/shared/shifts/ConfirmedShiftsView.tsx', {
        ...shared, '@chemisttasker/shared-core': core, 'expo-router': navigation, './useShiftSurface': surface,
        '@/components/ui': {}, '@/constants/tokens': tokens, './OwnerAssignedShiftBoard': {},
        './confirmedPayroll': {}, './WorkerProfileDialog': profile,
        '@/utils/chatRoutes': {}, '../chat/hooks': {},
      });
      Parent = load('roles/shared/shifts/HistoryShiftsView.tsx', {
        ...shared, '@chemisttasker/shared-core': core, 'lucide-react-native': icons, '@/constants/tokens': tokens,
        'expo-router': navigation, './historyShiftCopyRoute': load('roles/shared/shifts/historyShiftCopyRoute.ts', {}),
        './BookingHistoryOutcomes': { BookingHistorySections: ({ children }) => children },
        '@/components/ui': { ContentState: 'ContentState' }, './useShiftSurface': surface,
        '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
        './ConfirmedShiftsView': confirmed, './OwnerAssignedShiftBoard': { __esModule: true, default: 'HistoryBoard' },
        './WorkerProfileDialog': profile, '@/features/ratings/PharmacyWorkerBlockControl': { __esModule: true, default: Component },
        './shiftsScreenLogic': load('roles/shared/shifts/shiftsScreenLogic.ts', {
          './shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
        }),
      }).default;
    } else {
      profile = load('../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/components/Dialogs/WorkerProfileDialog.tsx', {
        ...shared, '@chemisttasker/shared-core': core, 'lucide-react': icons,
        'react-router-dom': { useNavigate: () => () => {}, useLocation: () => ({ pathname: '/dashboard/owner/shifts/history' }) },
        './CandidateProfile': { CandidateProfile: 'CandidateProfile' },
      });
      Parent = load('../frontend_web/src/pages/dashboard/sidebar/HistoryShiftsPage.tsx', { '../../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) }, 
        ...shared, '@chemisttasker/shared-core': core, '@mui/utils': { visuallyHidden: {} },
        'react-router-dom': { useNavigate: () => () => {}, useLocation: () => ({ pathname: '/dashboard/owner/shifts/history' }) },
        '@mui/icons-material/Close': { default: 'CloseIcon' }, '../../../contexts/AuthContext': auth,
        '../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'platform', selectedPharmacyId: null }) },
        // This fixture checks private worker profile and rating controls, not the independently mounted outcomes widget.
        '../shiftCenter/BookingOutcomes': {
          __esModule: true, default: 'BookingOutcomes',
          historySiteMatches() { throw Error('No booking-outcomes site selected in the worker profile fixture'); },
        },
        '../../../../landing_next/shared/browser-session': session,
        '../../../components/dashboard/DashboardContentState': { __esModule: true, default: 'DashboardContentState' },
        './OwnerAssignedShiftBoard': { __esModule: true, default: 'HistoryBoard' },
        './ActiveShiftsPage/components/Dialogs/WorkerProfileDialog': profile,
        '../../../features/ratings/PharmacyWorkerBlockControl': { __esModule: true, default: Component },
      }).default;
    }
    activeComponent = Parent;
  }
  return { engine, scope, calls, replies, server, render, settle, button, click, history,
    historyCalls, historyReplies, profileReplies, ratingCalls };
}

for (const platform of ['native', 'web']) {
  test(`${platform}: StrictMode effect replay discards the first load and keeps the new controller active`, async () => {
    const h = fixture(platform), first = deferred();
    h.replies.push(() => first.promise);
    await h.settle(); assert.equal(h.calls.length, 1);
    h.engine.replayEffects(); await h.engine.flush(); await h.settle();
    assert.equal(h.calls.length, 2);
    first.resolve({ pharmacy_id: 7, worker_id: 41, blocked: true });
    await h.engine.flush(); await h.settle();
    assert.ok(h.button('Block worker for this pharmacy'));
    await h.click('Block worker for this pharmacy'); await h.click('Confirm block');
    assert.ok(h.button('Unblock worker for this pharmacy'));
    h.engine.unmount();
  });

  test(`${platform}: actual private control confirms, sends one PUT, and supports confirmed unblock`, async () => {
    const h = fixture(platform); await h.settle();
    assert.equal(h.calls.length, 1);
    await h.click('Block worker for this pharmacy');
    assert.equal(h.calls.filter(row => row.method === 'PUT').length, 0);
    await h.click('Keep current setting');
    assert.equal(h.calls.filter(row => row.method === 'PUT').length, 0);
    await h.click('Block worker for this pharmacy');
    const waiting = deferred(); h.replies.push(() => waiting.promise);
    const confirm = h.button('Confirm block'); confirm(); confirm();
    assert.equal(h.calls.filter(row => row.method === 'PUT').length, 1);
    waiting.resolve({ pharmacy_id: 7, worker_id: 41, blocked: true });
    await h.engine.flush(); await h.settle();
    await h.click('Unblock worker for this pharmacy'); await h.click('Confirm unblock');
    assert.deepEqual(h.calls.filter(row => row.method === 'PUT').map(row => row.body), [{ blocked: true }, { blocked: false }]);
    assert.ok(h.button('Block worker for this pharmacy'));
    h.engine.unmount();
  });

  test(`${platform}: unknown PUT result reloads canonical state before another action`, async () => {
    const h = fixture(platform); await h.settle(); await h.click('Block worker for this pharmacy');
    h.replies.push((request, ids, server) => { server.set('7:41', true); throw Error('response lost after commit'); });
    await h.click('Confirm block');
    assert.ok(h.render().some(node => text(node).includes('Retry to reload')));
    assert.ok(!h.render().some(node => node.type === 'Button' && text(node).includes('Confirm')));
    await h.click('Retry private setting');
    assert.ok(h.button('Unblock worker for this pharmacy'));
    assert.equal(h.calls.filter(row => row.method === 'PUT').length, 1);
    h.engine.unmount();
  });

  test(`${platform}: malformed identity and denied access display retry without adopting another private setting`, async () => {
    const h = fixture(platform);
    h.replies.push(() => ({ pharmacy_id: 8, worker_id: 41, blocked: true }));
    await h.settle();
    assert.ok(!h.render().some(node => text(node).includes('Blocked for North')));
    h.replies.push(() => { throw { status: 404 }; });
    await h.click('Retry private setting');
    assert.ok(h.render().some(node => text(node).includes('Access to this pharmacy')));
    await h.click('Retry private setting');
    assert.ok(h.button('Block worker for this pharmacy'));
    h.engine.unmount();
  });

  test(`${platform}: exact pharmacy capability is required before loading private state`, async () => {
    const h = fixture(platform); h.scope.user.role = 'PHARMACIST'; h.scope.allowed = new Set([8]);
    assert.deepEqual(await h.settle(), []); assert.equal(h.calls.length, 0);
    h.scope.allowed.add(7); await h.settle(); assert.equal(h.calls.length, 1);
    h.scope.allowed.delete(7); assert.deepEqual(h.render(), []);
    h.engine.unmount();
  });

  for (const transition of ['account', 'session', 'pharmacy', 'worker', 'revocation', 'unmount']) {
    test(`${platform}: captured confirmation cannot mutate after ${transition}`, async () => {
      const h = fixture(platform); await h.settle(); await h.click('Block worker for this pharmacy');
      const confirm = h.button('Confirm block');
      if (transition === 'account') h.scope.user = { id: 2002, role: 'OWNER' };
      if (transition === 'session') h.scope.session++;
      if (transition === 'pharmacy') { h.scope.props.pharmacyId = 8; h.scope.allowed.add(8); }
      if (transition === 'worker') h.scope.props.workerId = 42;
      if (transition === 'revocation') h.scope.allowed.clear();
      if (transition === 'unmount') h.engine.unmount(); else h.render();
      confirm();
      assert.equal(h.calls.filter(row => row.method === 'PUT').length, 0);
      h.engine.unmount();
    });
  }

  test(`${platform}: actual history profile uses the selected booking pharmacy, not ambient admin context`, async () => {
    const h = fixture(platform); h.history(); await h.settle();
    const board = h.render().find(node => node.type === 'HistoryBoard');
    await board.props.onViewAssigned(12, 34, 41); await h.engine.flush(); await h.settle();
    assert.equal(h.calls[0].url, '/ratings/pharmacy-worker-blocks/7/41/');
    assert.deepEqual(JSON.parse(JSON.stringify(h.historyCalls[0])), { type: 'history', shiftId: 12, slotId: 34, userId: 41 });
    await h.click('Block worker for this pharmacy'); await h.click('Confirm block');
    assert.equal(h.calls.at(-1).url, '/ratings/pharmacy-worker-blocks/7/41/');
    h.engine.unmount();
  });

  test(`${platform}: an old account profile response cannot mount a private control`, async () => {
    const h = fixture(platform); h.history(); await h.settle();
    const waiting = deferred(); h.profileReplies.push(() => waiting.promise);
    const board = h.render().find(node => node.type === 'HistoryBoard');
    const pending = board.props.onViewAssigned(12, 34, 41);
    h.scope.user = { id: 2002, role: 'OWNER' }; h.render();
    waiting.resolve({ id: 41, firstName: 'Old account private profile' });
    await pending; await h.engine.flush(); await h.settle();
    assert.equal(h.calls.length, 0);
    assert.ok(!h.render().some(node => node.type === 'CandidateProfile' || node.type === 'CandidateWorkProfile'));
    h.engine.unmount();
  });

  test(`${platform}: current history feedback saves through the canonical operation`, async () => {
    const h = fixture(platform); h.history(); await h.settle();
    const board = h.render().find(node => node.type === 'HistoryBoard');
    await board.props.onRateAssigned(41); await h.settle(); await h.click('Yes');
    await h.click('Save Rating');
    assert.equal(h.ratingCalls.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.ratingCalls[0])), { account: 1001,
      payload: { target_type: 'worker', target_id: 41, assignment_id: 909, would_work_again: true } });
    h.engine.unmount();
  });

  for (const transition of ['account', 'session', 'workspace']) {
    test(`${platform}: a captured rating submit cannot cross ${transition} before effect cleanup`, async () => {
      const h = fixture(platform); h.history(); await h.settle();
      const board = h.render().find(node => node.type === 'HistoryBoard');
      await board.props.onRateAssigned(41); await h.settle(); await h.click('Yes');
      const save = h.button('Save Rating');
      if (transition === 'account') h.scope.user = { id: 2002, role: 'OWNER' };
      if (transition === 'session') h.scope.session++;
      if (transition === 'workspace') {
        h.scope.surface.scopedPharmacyId = 8;
        h.scope.activePersona = 'admin'; h.scope.adminPharmacyId = 8;
      }
      const rendered = h.render();
      assert.ok(!rendered.some(node => node.type === 'Button' && text(node) === 'Save Rating'),
        'The old account feedback dialog remained visible before effects');
      await save();
      assert.equal(h.ratingCalls.length, 0, 'Captured submit used a different account or pharmacy');
      h.engine.unmount();
    });
  }
}
