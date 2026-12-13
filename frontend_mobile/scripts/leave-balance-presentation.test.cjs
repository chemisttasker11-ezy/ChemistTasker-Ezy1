const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const words = value => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(words).join(' ') : words(value?.props?.children || '');
const text = tree => tree.map(words).join(' ').replace(/\s+/g, ' ');
const core = {
  ...load('../shared-core/src/contracts/workforce.ts', {}),
  ...load('../shared-core/src/transport/errors.ts', {
    '../domains/onboarding/ahpra': load('../shared-core/src/domains/onboarding/ahpra.ts', {}),
  }),
  ...load('../shared-core/src/domains/workforce/leaveBalance.ts', {}),
  ...load('../shared-core/src/domains/shifts/postingWindow.ts', {}),
};
const ui = names('ActionButtons ChoiceChips DataRow EmptyState Field InfoNote MetricGrid ParityPage PharmacyRequired Section');
const mui = names('Alert Box Button Chip CircularProgress Container Dialog DialogActions DialogContent DialogTitle FormControl InputLabel MenuItem Paper Select Stack TextField Typography');
const paper = { ...names('Button Portal Text'),
  Dialog: Object.assign('Dialog', { Title: 'Dialog.Title', ScrollArea: 'Dialog.ScrollArea', Actions: 'Dialog.Actions' }),
  Menu: Object.assign('Menu', { Item: 'Menu.Item' }) };
const at = '2030-01-07T01:00:00Z';
const account = {
  account_id: 13, membership_id: 15, pharmacy_id: 7, pharmacy_name: 'Current pharmacy',
  worker_id: 9, worker_name: 'Current worker', account_code: 'ANNUAL', unit: 'hours', revision: 3,
  status: 'READY', as_of: at, opening_as_of: at, posted: '8.000000',
  approved_commitments: '0.000000', available: '8.000000', history: [],
};
const estimate = { status: 'READY', account, requested_quantity: '2.125000', unit: 'hours', approval_token: 'signed-current' };
const request = { id: 31, worker_name: 'Current worker', pharmacy_name: 'Current pharmacy',
  leave_type: 'ANNUAL', start_at: at, end_at: '2030-01-07T03:07:30Z', status: 'PENDING',
  affected_assignments: [], leave_balance: estimate };

function harness(platform, manager, options = {}) {
  const engine = createHookScheduler();
  engine.react.useSyncExternalStore = (_subscribe, snapshot) => snapshot();
  const env = { user: { id: 9, memberships: [] }, pharmacy: 7, rows: [request], accounts: [account], search: '', params: {}, generation: 0, identityGeneration: 0, ...options.env };
  const hasCapability = (capability, id) => options.authorize
    ? options.authorize(capability, id) : (env.authorizedIds || [7, 8]).includes(id);
  const calls = { leave: [], balances: [], decisions: [], focus: [] };
  const workforce = {
    listLeave: params => { calls.leave.push(params); return options.list ? options.list(params, env) : Promise.resolve(env.rows); },
    listLeaveBalances: params => { calls.balances.push(params); return options.balances ? options.balances(params, env) : Promise.resolve(env.accounts); },
    decideLeave: (...args) => { calls.decisions.push(args); return options.decide ? options.decide(args, env) : Promise.resolve({}); },
    createLeave: async () => ({}),
  };
  const shared = { ...core, workforce, fetchPharmaciesService: async () => [{ id: 7, name: 'Current pharmacy' }, { id: 8, name: 'Next pharmacy' }] };
  const common = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@chemisttasker/shared-core': shared };
  const balanceView = load(platform === 'web' ? '../frontend_web/src/features/workforce/LeaveBalanceSummary.tsx' : 'features/workforce/LeaveBalanceSummary.tsx', { './leaveLabels': load('../frontend_web/src/features/workforce/leaveLabels.ts', {}), 
    ...common, '@mui/material': mui, 'react-native': { View: 'View' }, 'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
    '@/features/parity/ParityUI': ui, '@/constants/tokens': { touch: { min: 48 } },
  });
  let Component;
  if (platform === 'web') {
    const api = load('../frontend_web/src/features/workforce/api.ts', { '@chemisttasker/shared-core': shared });
    const pageHeader = load('../frontend_web/src/components/ui/PageHeader.tsx', { ...common, '@mui/material': mui });
    const coverActions = load('../frontend_web/src/features/workforce/LeaveCoverActions.tsx', {
      ...common, '@mui/material': mui, 'react-router-dom': { Link: 'Link' },
    });
    Component = load(`../frontend_web/src/features/workforce/${manager ? 'ManagerLeavePage' : 'MyLeavePage'}.tsx`, { '../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) }, './leaveLabels': load('../frontend_web/src/features/workforce/leaveLabels.ts', {}), '../../components/ui/ConfirmDialog': { ConfirmDialog: () => null }, 
      ...common, '@mui/material': mui, './api': api,
      '../../contexts/AuthContext': { useAuth: () => ({ user: env.user, hasCapability }) },
      '../../utils/dashboardPath': load('../frontend_web/src/utils/dashboardPath.ts', {}),
      'react-router-dom': { Link: 'Link', useSearchParams: () => [new URLSearchParams(env.search), next => { env.search = String(typeof next === 'function' ? next(new URLSearchParams(env.search)) : next); }] },
      '../../components/ui/PageHeader': pageHeader,
      './LeaveCoverActions': { __esModule: true, default: 'LeaveCoverActions', formatLeaveWindow: coverActions.formatLeaveWindow },
      './LeavePayTreatment': { __esModule: true, default: 'LeavePayTreatment' },
      './LeaveBalanceSummary': balanceView,
    }, {
      window: { setTimeout, clearTimeout, location: { get search() { return env.search; } } },
      navigator: { onLine: true },
      document: { getElementById: id => ({ focus: () => calls.focus.push(id) }) },
    }).default;
  } else {
    const componentsUi = { Button: 'Button' };
    const WorkerLeaveReadback = load('features/workforce/WorkerLeaveReadback.tsx', {
      ...common, 'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: value => value } },
      '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } }),
      '@/components/ui/Button': componentsUi, '@/features/attendance/displayTime': load('features/attendance/displayTime.ts', {}),
      './LeavePayTreatment': { __esModule: true, default: 'LeavePayTreatment' }, './LeaveBalanceSummary': balanceView,
    });
    Component = load(manager ? 'app/workforce/leave-requests.tsx' : 'app/my-leave.tsx', {
      ...common, 'react-native': { View: 'View', Text: 'Text', ScrollView: 'ScrollView', StyleSheet: { create: value => value } }, 'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
      'lucide-react-native': { CalendarDays: 'CalendarDays' },
      '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } }),
      '@/context/AuthContext': { useAuth: () => ({ user: env.user, hasCapability, identityGeneration: env.identityGeneration }) },
      '@/utils/authSession': { getSessionGeneration: () => env.generation, watchSessionGeneration: () => () => {} },
      '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: env.pharmacy, selectedPharmacyName: 'Current pharmacy' }) },
      'expo-router': { useLocalSearchParams: () => env.params, useRouter: () => ({ setParams: next => { env.params = { ...env.params, ...next }; } }) }, '@/features/parity/ParityUI': ui,
      '@/features/parity/utils': { errorMessage: (error, fallback) => error?.message || fallback, replaceUnderscore: value => value.replaceAll('_', ' ') },
      '@/features/workforce/LeaveCoverActions': { LeaveCoverActions: 'LeaveCoverActions' },
      '@/features/workforce/LeavePayTreatment': { __esModule: true, default: 'LeavePayTreatment' },
      '@/features/workforce/LeaveBalanceSummary': balanceView,
      '@/components/ui/Button': componentsUi, '@/features/workforce/WorkerLeaveReadback': WorkerLeaveReadback,
      '@/roles/shared/forms/useUnsavedChangesGuard': { useUnsavedChangesGuard() {} },
      '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput', GuardedTimePickerModal: 'TimePickerModal' },
    }).default;
  }
  const Page = () => jsx(Component, {});
  const click = node => (node.props.onClick || node.props.onPress)();
  const button = (tree, label, last = false) => {
    const matches = tree.filter(row => row.type === 'Button' && (row.props.label || words(row.props.children)) === label);
    assert.ok(matches.length, `Missing button ${label}`);
    return last ? matches.at(-1) : matches[0];
  };
  const openApproval = tree => click(button(tree, platform === 'web' ? 'Review approval' : 'Approve'));
  const approvalButton = tree => button(tree, platform === 'web' ? 'Approve leave' : 'Approve', true);
  const refresh = tree => click(tree.find(row => row.type === 'Button' && (row.props['aria-label'] || row.props.accessibilityLabel) === 'Refresh leave balances'));
  return { engine, env, calls, Page, click, button, openApproval, approvalButton, refresh };
}

test('actual Expo manager leave requires roster permission for a valid linked pharmacy', async () => {
  const queries = [];
  const denied = harness('native', true, {
    env: { params: { pharmacy_id: '8' }, rows: [], accounts: [] },
    authorize: (capability, id) => {
      queries.push([capability, id]);
      return capability === 'MANAGE_ROSTER' && id === 7;
    },
  });
  try {
    const blocked = await denied.engine.settle(denied.Page);
    assert.ok(queries.some(([capability, id]) => capability === 'MANAGE_ROSTER' && id === 8));
    assert.ok(blocked.some(n => n.type === 'PharmacyRequired'));
    assert.match(text(blocked), /This pharmacy link is invalid or unavailable/);
    assert.deepEqual(denied.calls.leave, []);
    assert.deepEqual(denied.calls.balances, []);
    denied.click(denied.button(blocked, 'Use Current pharmacy'));
    await denied.engine.settle(denied.Page);
    assert.equal(denied.env.params.pharmacy_id, '7');
    assert.deepEqual(denied.calls.leave.map(n => n.pharmacy_id), [7]);
    assert.deepEqual(denied.calls.balances.map(n => n.pharmacy_id), [7]);
    assert.deepEqual(denied.calls.decisions, []);
  } finally { denied.engine.unmount(); }
  const permitted = harness('native', true, {
    env: { params: { pharmacy_id: '8' }, rows: [], accounts: [] },
    authorize: (capability, id) => capability === 'MANAGE_ROSTER' && id === 8,
  });
  try {
    const tree = await permitted.engine.settle(permitted.Page);
    assert.equal(tree.some(n => n.type === 'PharmacyRequired'), false);
    assert.deepEqual(permitted.calls.leave.map(n => n.pharmacy_id), [8]);
    assert.deepEqual(permitted.calls.balances.map(n => n.pharmacy_id), [8]);
    assert.deepEqual(permitted.calls.decisions, []);
  } finally { permitted.engine.unmount(); }
});

test('actual Expo worker leave preserves confirmed requests when the balance read fails, and retry is read-only', async () => {
  const retryBalances = deferred();
  let attempt = 0;
  const h = harness('native', false, {
    balances: () => ++attempt === 1 ? Promise.reject(new Error('failed balance read')) : retryBalances.promise,
  });
  let tree = await h.engine.settle(h.Page);
  const page = tree.find(row => row.type === 'ParityPage');
  assert.match(page.props.error, /couldn’t load all/);
  assert.ok(tree.some(row => row.type === 'InfoNote' && row.props.title === 'Couldn’t load leave balances'));
  assert.match(text(tree), /Current pharmacy/);
  assert.equal(tree.find(row => row.type === 'EmptyState'), undefined);
  assert.doesNotMatch(text(tree), /Current pharmacy · ANNUAL/);
  void page.props.onRetry();
  tree = await h.engine.settle(h.Page);
  assert.equal(tree.find(row => row.type === 'ParityPage').props.error, '');
  assert.equal(tree.find(row => row.type === 'ParityPage').props.loading, true);
  retryBalances.resolve([account]);
  tree = await h.engine.settle(h.Page);
  assert.match(text(tree), /Available: 8 hours/);
  assert.equal(tree.find(row => row.type === 'ParityPage').props.error, '');
  assert.equal(h.calls.leave.length, 2);
  assert.equal(h.calls.balances.length, 2);
  assert.deepEqual(h.calls.decisions, []);
  h.engine.unmount();
});

test('actual Expo worker leave preserves a confirmed balance with unread requests, but a confirmed empty read shows empty', async () => {
  const h = harness('native', false, {
    list: () => { throw new Error('requests unavailable'); },
  });
  let tree = await h.engine.settle(h.Page);
  assert.ok(tree.some(row => row.type === 'InfoNote' && row.props.title === 'Leave requests unavailable'));
  assert.match(text(tree), /Available: 8 hours/);
  assert.equal(tree.find(row => row.type === 'EmptyState'), undefined);
  assert.deepEqual(h.calls.decisions, []);
  h.engine.unmount();

  const empty = harness('native', false, { env: { rows: [], accounts: [] } });
  tree = await empty.engine.settle(empty.Page);
  assert.equal(tree.find(row => row.type === 'EmptyState').props.title, 'No leave requests');
  assert.equal(tree.find(row => row.type === 'ParityPage').props.error, '');
  assert.match(text(tree), /Your leave balance isn't available yet/);
  empty.engine.unmount();
});

test('actual Web worker leave permission loss removes private balances and opens the correct role dashboard', async t => {
  let denied = false;
  const h = harness('web', false, {
    env: { user: { id: 9, role: 'PHARMACIST', memberships: [] } },
    balances: (_params, env) => denied
      ? Promise.reject(new core.ApiError('Fixture private denial', 403, null))
      : Promise.resolve(env.accounts),
  });
  t.after(h.engine.unmount);
  let tree = await h.engine.settle(h.Page);
  assert.match(text(tree), /Available: 8 hours/);
  h.click(h.button(tree, 'Request leave'));
  tree = await h.engine.settle(h.Page);
  assert.equal(tree.find(row => row.type === 'Dialog').props.open, true);
  denied = true;
  h.refresh(tree);
  tree = await h.engine.settle(h.Page);
  assert.match(text(tree), /Leave access is unavailable/);
  assert.doesNotMatch(text(tree), /Available: 8 hours|Current pharmacy|No leave requests yet|Fixture private denial/);
  assert.equal(tree.find(row => row.type === 'Dialog').props.open, false);
  assert.ok(!tree.some(row => row.type === 'Button' && /^(Request leave|Cancel request)$/.test(words(row.props.children))));
  const recovery = h.button(tree, 'Open dashboard');
  assert.equal(recovery.props.component, 'Link');
  assert.equal(recovery.props.to, '/dashboard/pharmacist/overview');
  assert.deepEqual(h.calls.leave, [undefined, undefined]);
  assert.deepEqual(h.calls.balances, [undefined, undefined]);
  assert.deepEqual(h.calls.decisions, []);
});

for (const platform of ['web', 'native']) {
  for (const manager of [false, true]) test(`actual ${platform} ${manager ? 'manager' : 'worker'} shows exact zero, unknown and history before any leave request`, async () => {
    const zero = { ...account, posted: '0.000000', available: '0.000000' };
    const unknown = { ...account, account_id: null, account_code: 'PERSONAL', status: 'UNINITIALIZED', posted: null, approved_commitments: null, available: null, as_of: null };
    const exact = { ...account, account_id: 14, account_code: 'CERTIFIED', posted: '9007199254740993.123456', available: '9007199254740993.123456',
      history: [{ id: 21, kind: 'OPENING', quantity: '9007199254740993.123456', policy_version: 1, source_type: 'CERTIFIED_OPENING', source_key: 'verified-opening', source_version: '1', effective_at: at, recorded_at: at, reverses_id: null, leave_id: null }] };
    const singular = { ...account, account_id: 23, account_code: 'ONE', posted: '1.000000', available: '1.000000' };
    const recordedTime = new Date(at).toLocaleString('en-AU', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
    }).replace(/\s+/g, ' ');
    const h = harness(platform, manager, { env: { rows: [], accounts: [zero, unknown, exact, singular] } });
    let tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('Available: 0 hours'));
    assert.ok(text(tree).includes('Certified opening balance not yet recorded.'));
    assert.ok(text(tree).includes('As of: Not recorded'));
    assert.ok(text(tree).includes(`As of: ${recordedTime}`));
    assert.ok(text(tree).includes('Posted: 1 hour'));
    assert.ok(!text(tree).includes('Posted: 1 hours'));
    assert.ok(text(tree).includes('Available: 9007199254740993.123456 hours'));
    if (manager) assert.ok(text(tree).includes('Current worker'));
    assert.deepEqual(h.calls.balances.map(value => value && { ...value }), [manager ? { pharmacy_id: 7 } : undefined]);
    h.click(h.button(tree, 'Show balance history'));
    tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('Opening · 9007199254740993.123456 hours'));
    assert.ok(text(tree).includes('verified-opening'));
    assert.ok(text(tree).includes(`Effective: ${recordedTime} · Recorded: ${recordedTime}`));
    h.engine.unmount();
  });

  test(`actual ${platform} worker discards both old-account reads after switching account`, async () => {
    const oldRows = deferred(), oldBalances = deferred();
    const h = harness(platform, false, {
      list: (_params, env) => env.user.id === 9 ? oldRows.promise : Promise.resolve([]),
      balances: (_params, env) => env.user.id === 9 ? oldBalances.promise : Promise.resolve([{ ...account, pharmacy_name: 'New account pharmacy' }]),
    });
    await h.engine.settle(h.Page);
    h.env.user = { id: 10, memberships: [] };
    let tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('New account pharmacy'));
    oldRows.resolve([{ ...request, pharmacy_name: 'Old account secret' }]);
    oldBalances.resolve([{ ...account, pharmacy_name: 'Old account secret', available: '999.000000' }]);
    tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('New account pharmacy'));
    assert.ok(!text(tree).includes('Old account secret'));
    assert.ok(!text(tree).includes('999 hours'));
    h.engine.unmount();
  });

  test(`actual ${platform} manager discards both old-pharmacy reads before a new scope is displayed`, async () => {
    const oldRows = deferred(), oldBalances = deferred();
    const h = harness(platform, true, {
      list: params => params.pharmacy_id === 7 ? oldRows.promise : Promise.resolve([]),
      balances: params => params.pharmacy_id === 7 ? oldBalances.promise : Promise.resolve([{ ...account, pharmacy_id: 8, pharmacy_name: 'New scoped pharmacy' }]),
    });
    let tree = await h.engine.settle(h.Page);
    if (platform === 'web') tree.find(row => row.type === 'Select' && row.props.label === 'Pharmacy').props.onChange({ target: { value: 8 } });
    else h.env.pharmacy = 8;
    tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('New scoped pharmacy'));
    oldRows.resolve([{ ...request, worker_name: 'Old pharmacy secret' }]);
    oldBalances.resolve([{ ...account, pharmacy_name: 'Old pharmacy secret' }]);
    tree = await h.engine.settle(h.Page);
    assert.ok(!text(tree).includes('Old pharmacy secret'));
    assert.deepEqual(h.calls.balances.map(value => value.pharmacy_id), [7, 8]);
    h.engine.unmount();
  });

  test(`actual ${platform} manager blocks insufficient, missing evidence and malformed READY without an override`, async () => {
    for (const value of [
      ...['INSUFFICIENT', 'LEAVE_BALANCE_UNINITIALIZED', 'LEAVE_BALANCE_SOURCE_REQUIRED', 'LEAVE_BALANCE_MEMBERSHIP_CHANGED', 'LEAVE_BALANCE_REFRESH_REQUIRED', 'EVIDENCE_REQUIRED'].map(status => ({ ...estimate, status, approval_token: null })),
      ...[null, '', '   '].map(approval_token => ({ ...estimate, approval_token })),
    ]) {
      const h = harness(platform, true, { env: { rows: [{ ...request, leave_balance: value }] } });
      let tree = await h.engine.settle(h.Page);
      h.openApproval(tree);
      tree = await h.engine.settle(h.Page);
      const approve = h.approvalButton(tree);
      assert.equal(approve.props.disabled, true, value.status);
      h.click(approve);
      assert.equal(h.calls.decisions.length, 0, `${value.status} cannot commit even if its handler is invoked`);
      assert.ok(text(tree).includes('Approval is unavailable'));
      assert.ok(text(tree).includes('Requested amount: 2.125 hours'));
      h.engine.unmount();
    }
  });

  test(`actual ${platform} manager sends the signed token once and a conflict requires a fresh review`, async () => {
    const firstSave = deferred();
    const h = harness(platform, true, { decide: (_args, env) => env.tokenRefreshed ? Promise.resolve({}) : firstSave.promise });
    let tree = await h.engine.settle(h.Page);
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    let approve = h.approvalButton(tree);
    assert.equal(approve.props.disabled, false);
    h.click(approve); h.click(approve);
    assert.equal(h.calls.decisions.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.decisions[0])), [31, 'APPROVED', '', [], 'signed-current']);
    firstSave.reject({ status: 409, payload: { error: 'The balance changed. Refresh before approval.' } });
    tree = await h.engine.settle(h.Page);
    approve = h.approvalButton(tree);
    assert.equal(approve.props.disabled, true);
    h.click(approve);
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    assert.equal(h.approvalButton(tree).props.disabled, true, 'Reopening the old row cannot clear a conflict');
    h.click(h.approvalButton(tree));
    assert.equal(h.calls.decisions.length, 1);
    h.env.rows = [{ ...request, leave_balance: { ...estimate, approval_token: 'signed-refreshed' } }];
    h.env.tokenRefreshed = true;
    h.refresh(tree);
    // A saved handler from the old review is fenced immediately, before React rerenders.
    h.click(approve);
    assert.equal(h.calls.decisions.length, 1);
    tree = await h.engine.settle(h.Page);
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    assert.equal(h.approvalButton(tree).props.disabled, false);
    if (platform === 'web') assert.deepEqual(h.calls.focus, ['review-leave-31']);
    h.click(h.approvalButton(tree));
    await h.engine.settle(h.Page);
    assert.equal(h.calls.decisions.length, 2);
    assert.equal(h.calls.decisions[1][4], 'signed-refreshed');
    h.engine.unmount();
  });

  test(`actual ${platform} leave review drops old data on a final authentication or permission denial`, async () => {
    for (const status of [401, 403]) {
      const deny = deferred();
      const h = harness(platform, true, { decide: () => deny.promise });
      let tree = await h.engine.settle(h.Page);
      h.openApproval(tree); tree = await h.engine.settle(h.Page);
      const formerApproval = h.approvalButton(tree);
      assert.ok(text(tree).includes('Available: 8 hours'));
      h.click(formerApproval);
      assert.equal(h.calls.decisions.length, 1);
      deny.reject({ status, payload: { error: 'Synthetic server detail' } });
      tree = await h.engine.settle(h.Page);
      const dialog = tree.find(node => String(node.type) === 'Dialog');
      assert.equal(dialog?.props[platform === 'web' ? 'open' : 'visible'], false);
      assert.ok(!text(tree).includes('Available: 8 hours'));
      const message = status === 401 ? 'Your session expired. Sign in again and review the request.' :
        'You do not have permission to manage leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.';
      if (platform === 'native') assert.equal(tree.find(node => node.type === 'ParityPage').props.error, message);
      else assert.ok(text(tree).includes(message));
      h.click(formerApproval);
      assert.equal(h.calls.decisions.length, 1, 'A stale review cannot repeat the denied mutation');
      h.engine.unmount();
    }
  });

  test(`actual ${platform} manager leaves unconfigured coverage explicit and never sends a token on rejection`, async () => {
    const h = harness(platform, true, { env: { rows: [{ ...request, leave_balance: { status: 'NOT_CONFIGURED', account: null, requested_quantity: null, approval_token: null } }], accounts: [] } });
    let tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('An authoritative leave balance is not available yet.'));
    assert.ok(!text(tree).includes('Available: 0'));
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    assert.equal(h.approvalButton(tree).props.disabled, false, 'Unconfigured categories gain no invented entitlement gate');
    h.click(h.approvalButton(tree)); tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.decisions[0][4], undefined);
    h.click(h.button(tree, 'Reject'));
    tree = await h.engine.settle(h.Page);
    const note = tree.find(row => row.type === (platform === 'web' ? 'TextField' : 'Field') && row.props.label === 'Rejection reason');
    if (platform === 'web') note.props.onChange({ target: { value: 'Please review the dates.' } });
    else note.props.onChangeText('Please review the dates.');
    tree = await h.engine.settle(h.Page);
    h.click(h.button(tree, platform === 'web' ? 'Reject leave' : 'Reject', true));
    await h.engine.settle(h.Page);
    assert.equal(h.calls.decisions[1][1], 'REJECTED');
    assert.equal(h.calls.decisions[1][4], undefined);
    h.engine.unmount();
  });

  test(`actual ${platform} manager does not expose actionable requests when balance loading fails`, async () => {
    for (const broken of [() => Promise.reject(new Error('Balance service unavailable')), () => Promise.resolve({ available: '0' })]) {
      const h = harness(platform, true, { balances: broken });
      const tree = await h.engine.settle(h.Page);
      assert.equal(tree.filter(row => row.type === 'Button' && words(row.props.children) === (platform === 'web' ? 'Review approval' : 'Approve')).length, platform === 'web' ? 0 : 1, 'Only the closed native dialog may retain its inert action');
      if (platform === 'native') h.click(h.approvalButton(tree));
      assert.equal(h.calls.decisions.length, 0);
      assert.ok(!text(tree).includes('Available: 0'));
      assert.ok(!text(tree).includes('Available: 8 hours'));
      h.engine.unmount();
    }
  });

  test(`actual ${platform} saved approval and refresh handlers cannot restart a former pharmacy after unmount`, async () => {
    const h = harness(platform, true);
    let tree = await h.engine.settle(h.Page);
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    const oldApproval = h.approvalButton(tree);
    const oldRefresh = tree.find(row => row.type === 'Button' && (row.props['aria-label'] || row.props.accessibilityLabel) === 'Refresh leave balances');
    if (platform === 'web') tree.find(row => row.type === 'Select' && row.props.label === 'Pharmacy').props.onChange({ target: { value: 8 } });
    else h.env.pharmacy = 8;
    await h.engine.settle(h.Page);
    const before = { leave: h.calls.leave.length, balances: h.calls.balances.length };
    h.click(oldApproval);
    h.click(oldRefresh);
    await h.engine.settle(h.Page);
    h.click(oldApproval);
    await h.engine.settle(h.Page);
    assert.equal(h.calls.decisions.length, 0, 'Unmounted review cannot write to the former pharmacy');
    assert.deepEqual({ leave: h.calls.leave.length, balances: h.calls.balances.length }, before, 'A retained refresh cannot restart the unmounted review');
    h.engine.unmount();
  });

  test(`actual ${platform} worker cannot cancel or refresh a former account from a retained handler`, async () => {
    const h = harness(platform, false);
    const tree = await h.engine.settle(h.Page);
    const oldCancel = h.button(tree, 'Cancel request');
    const oldRefresh = tree.find(row => row.type === 'Button' && (row.props['aria-label'] || row.props.accessibilityLabel) === 'Refresh leave balances');
    h.env.user = { id: 10, memberships: [] };
    await h.engine.settle(h.Page);
    const before = { leave: h.calls.leave.length, balances: h.calls.balances.length };
    h.click(oldCancel); h.click(oldRefresh);
    await h.engine.settle(h.Page);
    assert.equal(h.calls.decisions.length, 0, 'A retained worker handler cannot act on the former account');
    assert.deepEqual({ leave: h.calls.leave.length, balances: h.calls.balances.length }, before);
    h.engine.unmount();
  });

  test(`actual ${platform} explicit invalid or unavailable pharmacy links never default to another scope`, async () => {
    for (const raw of ['', '0', 'invalid', '999', '7.0', '07', '9007199254740992', ['7', '8'], ['7']]) {
      const params = new URLSearchParams();
      for (const value of Array.isArray(raw) ? raw : [raw]) params.append('pharmacy_id', value);
      // The web URL encodes a single value identically whether the producer used
      // a one-item array; native route arrays must still fail closed.
      if (platform === 'web' && Array.isArray(raw) && raw.length === 1) continue;
      const h = harness(platform, true, { env: { search: `?${params}`, params: { pharmacy_id: raw } } });
      const tree = await h.engine.settle(h.Page);
      assert.equal(h.calls.balances.length, 0, JSON.stringify(raw));
      assert.equal(h.calls.leave.length, 0, JSON.stringify(raw));
      assert.ok(text(tree).includes('This pharmacy link is invalid or unavailable.'));
      assert.ok(!text(tree).includes('Available: 8 hours'));
      h.engine.unmount();
    }
  });

  test(`actual ${platform} an explicit pharmacy selection recovers an invalid link and a valid link keeps its scope`, async () => {
    const h = harness(platform, true, { env: { search: '?pharmacy_id=', params: { pharmacy_id: '' } } });
    let tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.balances.length, 0);
    if (platform === 'web') tree.find(row => row.type === 'Select' && row.props.label === 'Pharmacy').props.onChange({ target: { value: 8 } });
    else h.click(h.button(tree, 'Use Current pharmacy'));
    tree = await h.engine.settle(h.Page);
    assert.deepEqual(h.calls.balances.map(value => value.pharmacy_id), [platform === 'web' ? 8 : 7]);
    assert.ok(text(tree).includes('Available: 8 hours'));
    h.engine.unmount();
    const linked = harness(platform, true, { env: { search: '?pharmacy_id=8', params: { pharmacy_id: '8' } } });
    await linked.engine.settle(linked.Page);
    assert.deepEqual(linked.calls.balances.map(value => value.pharmacy_id), [8]);
    linked.engine.unmount();
  });

  test(`actual ${platform} a changed invalid link removes the old review before effects or new network results`, async () => {
    const h = harness(platform, true);
    let tree = await h.engine.settle(h.Page);
    h.openApproval(tree); tree = await h.engine.settle(h.Page);
    const oldApproval = h.approvalButton(tree);
    h.env.search = '?pharmacy_id='; h.env.params = { pharmacy_id: '' };
    tree = h.engine.render(h.Page);
    assert.ok(!text(tree).includes('Available: 8 hours'));
    h.click(oldApproval);
    assert.equal(h.calls.decisions.length, 0);
    await h.engine.settle(h.Page);
    assert.equal(h.calls.balances.length, 1, 'The bad link never falls back to an additional read');
    h.engine.unmount();
  });
}

test('Expo manager never represents one failed half of the read as zero, and retries only the same authorized pair', async () => {
  for (const half of ['requests', 'balances']) {
    let requestReads=0, balanceReads=0;
    const retryBalances=deferred();
    const h=harness('native',true,{
      list:()=>++requestReads===1&&half==='requests' ? Promise.reject({ status:503 }) : Promise.resolve([request]),
      balances:()=>{
        balanceReads++;
        if(balanceReads===1&&half==='balances')return Promise.reject({ status:503 });
        return balanceReads===1?Promise.resolve([account]):retryBalances.promise;
      },
    });
    let tree=await h.engine.settle(h.Page);
    const page=tree.find(node=>node.type==='ParityPage');
    assert.match(page.props.error,/Could not check current leave requests and balances/);
    assert.equal(tree.some(row=>['MetricGrid','EmptyState','LeaveCoverActions','DataRow'].includes(row.type)),false);
    assert.equal(tree.some(row=>row.type==='ChoiceChips'&&row.props.value==='PENDING'),true);
    page.props.onRetry();page.props.onRetry();
    assert.equal(h.calls.leave.length,2);
    assert.equal(h.calls.balances.length,2);
    tree=await h.engine.settle(h.Page);
    assert.equal(tree.find(node=>node.type==='ParityPage').props.loading,true);
    assert.equal(tree.some(row=>row.type==='MetricGrid'),false);
    retryBalances.resolve([account]);
    tree=await h.engine.settle(h.Page);
    assert.deepEqual(JSON.parse(JSON.stringify(tree.find(row=>row.type==='MetricGrid').props.items)).map(item=>[item.label,item.value]),[['Matching',1],['Pending',1]]);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.leave)),[{pharmacy_id:7,status:'PENDING'},{pharmacy_id:7,status:'PENDING'}]);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.balances)),[{pharmacy_id:7},{pharmacy_id:7}]);
    assert.equal(h.calls.decisions.length,0);
    h.engine.unmount();
  }
});

test('Expo manager terminal denial from either half supersedes a temporary failure and withholds all actions', async () => {
  for (const status of [401,403]) {
    const access=deferred();
    const h=harness('native',true,{list:()=>access.promise,balances:()=>Promise.reject({status:503})});
    let tree=await h.engine.settle(h.Page);
    assert.equal(tree.find(node=>node.type==='ParityPage').props.loading,true);
    access.reject({status,message:'internal transport error'});
    tree=await h.engine.settle(h.Page);
    const page=tree.find(node=>node.type==='ParityPage');
    assert.match(page.props.error,status===401?/session expired/:/do not have permission/);
    assert.equal(page.props.onRetry,undefined);
    assert.equal(page.props.onRefresh,undefined);
    assert.equal(tree.some(row=>['MetricGrid','EmptyState','LeaveCoverActions','DataRow'].includes(row.type)),false);
    assert.equal(h.calls.decisions.length,0);
    h.engine.unmount();
  }
});

test('Expo manager auth epoch rotation hides the former review before the account is recommitted', async () => {
  const h=harness('native',true);
  let tree=await h.engine.settle(h.Page);
  assert.ok(tree.some(row=>row.type==='DataRow'&&row.props.title==='Current worker'));
  h.openApproval(tree);tree=await h.engine.settle(h.Page);
  const oldApproval=h.approvalButton(tree);
  h.env.generation=1;
  h.click(oldApproval);
  tree=await h.engine.settle(h.Page);
  assert.equal(tree.some(row=>row.type==='DataRow'),false);
  assert.equal(h.calls.decisions.length,0);
  assert.equal(h.calls.leave.length,1);
  h.env.rows=[{...request,id:87,worker_name:'New session worker'}];
  h.env.identityGeneration=1;
  tree=await h.engine.settle(h.Page);
  assert.ok(tree.some(row=>row.type==='DataRow'&&row.props.title==='New session worker'));
  assert.equal(h.calls.leave.length,2);
  h.engine.unmount();
});

test('Expo manager visibly pauses both stale row actions even after dismissing a conflict dialog', async () => {
  const h=harness('native',true,{decide:()=>Promise.reject({status:409,payload:{error:'Conflict, refresh balance.'}})});
  let tree=await h.engine.settle(h.Page);
  h.openApproval(tree);tree=await h.engine.settle(h.Page);
  h.click(h.approvalButton(tree));tree=await h.engine.settle(h.Page);
  h.click(h.button(tree,'Cancel'));tree=await h.engine.settle(h.Page);
  const dialog=tree.find(node=>String(node.type)==='Dialog');
  assert.equal(dialog.props.visible,false);
  for(const label of ['Approve','Reject']){
    const rowAction=h.button(tree,label);
    assert.equal(rowAction.props.disabled,true);
    h.click(rowAction);
  }
  tree=await h.engine.settle(h.Page);
  assert.equal(tree.find(node=>String(node.type)==='Dialog').props.visible,false);
  assert.equal(h.calls.decisions.length,1);
  h.refresh(tree);tree=await h.engine.settle(h.Page);
  assert.equal(h.calls.leave.length,2);
  assert.equal(h.calls.balances.length,2);
  assert.equal(h.calls.decisions.length,1);
  assert.equal(h.button(tree,'Approve').props.disabled,false);
  assert.equal(h.button(tree,'Reject').props.disabled,false);
  h.engine.unmount();
});
