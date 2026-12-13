const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const words = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(words).join(' ') : words(value?.props?.children || '');
const allWords = tree => tree.map(words).join(' ');
const core = { ...load('../shared-core/src/contracts/workforce.ts', {}), ...load('../shared-core/src/domains/workforce/leavePayTreatment.ts', {}), ...load('../shared-core/src/domains/workforce/leaveBalance.ts', {}), ...load('../shared-core/src/domains/shifts/postingWindow.ts', {}) };
const paid = { version: 1, policy: 'EMPLOYMENT_LEAVE_CLASSIFICATION_V1', classification: 'PAID', timezone: 'Australia/Perth', intervals: [] };
const rows = [{ id: 4, pharmacy_name: 'Historical pharmacy', worker_name: 'Mia', leave_type: 'ANNUAL',
  status: 'APPROVED', timezone: 'Australia/Perth', start_at: '2030-01-07T01:00:00Z', end_at: '2030-01-07T09:00:00Z',
  affected_assignments: [], staffing_decisions: [], pay_treatment: paid },
  { id: 5, pharmacy_name: 'Historical pharmacy', worker_name: 'Mia', leave_type: 'SICK', status: 'APPROVED',
    start_at: '2025-01-07T01:00:00Z', end_at: '2025-01-07T09:00:00Z' }];
const ui = names('ActionButtons ChoiceChips DataRow EmptyState Field InfoNote MetricGrid ParityPage PharmacyRequired ScreenLink Section');
const mui = names('Alert Box Button Checkbox Chip CircularProgress Container Dialog DialogActions DialogContent DialogTitle Divider Drawer FormControl FormControlLabel IconButton InputLabel MenuItem Paper Select Stack Switch TextField Typography');
const paper = { ...names('Button Chip IconButton Portal Switch Text TextInput'),
  Card: Object.assign('Card', { Content: 'Card.Content' }),
  Dialog: Object.assign('Dialog', { Title: 'Dialog.Title', ScrollArea: 'Dialog.ScrollArea', Actions: 'Dialog.Actions' }),
  Menu: Object.assign('Menu', { Item: 'Menu.Item' }) };

function components(engine) {
  const web = load('../frontend_web/src/features/workforce/LeavePayTreatment.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui, '@chemisttasker/shared-core': core,
  });
  const native = load('features/workforce/LeavePayTreatment.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { View: 'View' },
    'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, '@chemisttasker/shared-core': core,
  });
  return { web, native };
}

function leavePage(platform, manager, options = {}) {
  const engine = createHookScheduler(), env = { user: { id: 9, memberships: options.memberships || [] }, pharmacy: 7 };
  engine.react.useSyncExternalStore = (_subscribe, snapshot) => snapshot();
  const calls = [], routes = [], writes = [], view = components(engine);
  const hasCapability = () => true;
  const list = options.list || (async params => { calls.push(params); return !manager || params?.status === 'APPROVED' ? rows : []; });
  const common = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx } };
  let Component;
  if (platform === 'web') {
    const pageHeader = load('../frontend_web/src/components/ui/PageHeader.tsx', { ...common, '@mui/material': mui });
    const { formatLeaveWindow } = load('../frontend_web/src/features/workforce/LeaveCoverActions.tsx', {
      ...common, '@mui/material': mui, 'react-router-dom': { Link: 'Link' }, '@chemisttasker/shared-core': core,
    });
    Component = load(`../frontend_web/src/features/workforce/${manager ? 'ManagerLeavePage' : 'MyLeavePage'}.tsx`, { '../../components/ui/ConfirmDialog': { ConfirmDialog: () => null },  '../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) }, './leaveLabels': load('../frontend_web/src/features/workforce/leaveLabels.ts', {}), 
      ...common, '@mui/material': mui,
      '@chemisttasker/shared-core': { ...core, fetchPharmaciesService: async () => [{ id: env.pharmacy, name: 'Pharmacy' }] },
      '../../contexts/AuthContext': { useAuth: () => ({ user: env.user, hasCapability }) },
      '../../utils/dashboardPath': load('../frontend_web/src/utils/dashboardPath.ts', {}),
      'react-router-dom': { Link: 'Link', useSearchParams: () => [new URLSearchParams(), () => {}] },
      './api': { listWorkforceLeave: list, listWorkforceLeaveBalances: async () => [], createWorkforceLeave: async () => {}, decideWorkforceLeave: async () => {} },
      '../../components/ui/PageHeader': pageHeader,
      './LeaveCoverActions': { __esModule: true, default: 'LeaveCoverActions', formatLeaveWindow }, './LeavePayTreatment': view.web,
      './LeaveBalanceSummary': { LeaveBalanceAccounts: 'LeaveBalanceAccounts', LeaveBalanceEstimate: 'LeaveBalanceEstimate' },
    }, { window: { setTimeout, clearTimeout, location: { search: '' } }, navigator: { onLine: true } }).default;
  } else {
    const tokens = load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } });
    const componentsUi = { Button: 'WorkflowButton' };
    const WorkerLeaveReadback = load('features/workforce/WorkerLeaveReadback.tsx', {
      ...common, 'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: value => value } },
      '@/constants/tokens': tokens, '@/components/ui/Button': componentsUi,
      '@/features/attendance/displayTime': load('features/attendance/displayTime.ts', {}),
      './LeavePayTreatment': view.native, './LeaveBalanceSummary': { LeaveBalanceEstimate: 'LeaveBalanceEstimate' },
    });
    Component = load(manager ? 'app/workforce/leave-requests.tsx' : 'app/my-leave.tsx', {
      ...common, 'react-native': { View: 'View', Text: 'Text', ScrollView: 'ScrollView', StyleSheet: { create: value => value } }, 'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog },
      'lucide-react-native': { CalendarDays: 'CalendarDays' },
      '@/constants/tokens': tokens,
      '@chemisttasker/shared-core': { ...core, workforce: { listLeave: list, listLeaveBalances: async () => [],
        createLeave: async () => {}, decideLeave: async (...values) => { writes.push(values); } } },
      '@/features/workforce/WorkerLeaveReadback': WorkerLeaveReadback, '@/components/ui/Button': componentsUi,
      '@/context/AuthContext': { useAuth: () => ({ user: env.user, hasCapability: () => true, identityGeneration: 0 }) },
      '@/utils/authSession': { getSessionGeneration: () => 0, watchSessionGeneration: () => () => {} },
      '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: env.pharmacy }) },
      'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ push: route => routes.push(route) }) }, '@/features/parity/ParityUI': ui,
      '@/features/parity/utils': { errorMessage: (_error, fallback) => fallback, replaceUnderscore: value => value.replaceAll('_', ' ') },
      '@/features/workforce/LeaveCoverActions': { LeaveCoverActions: 'LeaveCoverActions' }, '@/features/workforce/LeavePayTreatment': view.native,
      '@/features/workforce/LeaveBalanceSummary': { LeaveBalanceAccounts: 'LeaveBalanceAccounts', LeaveBalanceEstimate: 'LeaveBalanceEstimate' },
      '@/roles/shared/forms/useUnsavedChangesGuard': { useUnsavedChangesGuard() {} },
      '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput', GuardedTimePickerModal: 'TimePickerModal' },
    }).default;
  }
  const Page = () => jsx(Component, {});
  return { engine, env, calls, routes, writes, Page };
}

for (const platform of ['web', 'native']) {
  for (const manager of [false, true]) test(`actual ${platform} ${manager ? 'manager' : 'own historical'} leave shows saved paid and historical unknown without claiming payroll amounts`, async () => {
    const { engine, env, calls, Page } = leavePage(platform, manager);
    let tree = await engine.settle(Page);
    if (manager) {
      if (platform === 'web') tree.find(row => row.type === 'Select' && row.props.label === 'Status').props.onChange({ target: { value: 'APPROVED' } });
      else tree.find(row => row.type === 'ChoiceChips' && row.props.value === 'PENDING').props.onChange('APPROVED');
      tree = await engine.settle(Page);
      assert.ok(calls.some(row => row.pharmacy_id === 7 && row.status === 'APPROVED'));
    }
    const text = allWords(tree);
    assert.ok(text.includes('Leave pay classification: Paid.'));
    assert.ok(text.includes('Leave pay classification: Unknown.'));
    assert.ok(text.includes('This historical approval has no saved pay classification.'));
    if (platform === 'web' && !manager) {
      assert.ok(text.includes('9:00 am AWST'));
      assert.ok(text.includes('Start time unavailable'));
    }
    assert.ok(text.includes('does not add leave pay to reviewed hours or payroll exports'));
    if (!manager) {
      env.user = null;
      tree = await engine.settle(Page);
      assert.ok(!allWords(tree).includes('Leave pay classification: Paid.'));
    }
    engine.unmount();
  });

  test(`actual ${platform} own leave ignores an in-flight historical classification after logout`, async () => {
    const pending = deferred();
    const { engine, env, Page } = leavePage(platform, false, { list: () => pending.promise });
    await engine.settle(Page);
    env.user = null;
    await engine.settle(Page);
    pending.resolve(rows);
    const tree = await engine.settle(Page);
    assert.ok(!allWords(tree).includes('Leave pay classification: Paid.'));
    engine.unmount();
  });
}

const detail = {
  id: 31, period_id: 1, worker: { id: 9, name: 'Mia' }, pharmacy: { id: 7, name: 'Historical pharmacy' },
  period_status: 'LOCKED', period_timezone: 'Australia/Perth', status: 'APPROVED', revision_number: 3,
  needs_rebuild: false, worked_minutes: 0, reviewed_minutes: 0, approved_leave_minutes: 480,
  rostered_minutes: 480, contracted_minutes: 480, planned_break_minutes: 0, checks: [], comments: [],
  effective_blocking_checks: 0, effective_warning_checks: 0, blocking_checks: 0, warning_checks: 0,
  snapshot: { period: { start_date: '2030-01-07', end_date: '2030-01-13', timezone: 'Australia/Perth' },
    worker: { name: 'Mia' }, pharmacy: { name: 'Historical pharmacy' }, days: [], employment_engagements: [],
    leave: rows.map(row => ({ ...row, minutes: 480 })), totals: {} },
};

for (const platform of ['web', 'native']) for (const caseName of ['worker', 'manager', 'foreign-worker']) test(`actual ${platform} ${caseName} timesheet requests the right scope and preserves frozen leave`, async () => {
  const engine = createHookScheduler(), view = components(engine);
  const common = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx } };
  let Component, Page;
  const managerMode = caseName === 'manager', calls = [], replacements = [];
  const response = caseName === 'foreign-worker' ? { ...detail, worker: { id: 10, name: 'Other private worker' } } : detail;
  const getDetail = async (id, options) => { calls.push([id, options?.ownOnly]); return response; };
  if (platform === 'web') {
    const attendance = load('../shared-core/src/utils/attendanceDisplay.ts', {});
    const display = load('../frontend_web/src/features/workforce/timesheetDisplay.ts', { '@chemisttasker/shared-core/dist/utils/attendanceDisplay.js': attendance });
    Component = load('../frontend_web/src/features/workforce/TimesheetDetailDrawer.tsx', {
      ...common, '@mui/material': mui, 'lucide-react': names('CheckCircle2 RefreshCw X'),
      dayjs: value => ({ format: () => String(value) }),
      './api': { fetchTimesheetDetail: getDetail },
      'react-router-dom': { useNavigate: () => () => {} }, '../../utils/dashboardPath': { resolveDashboardPath: path => path },
      '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 9 } }) },
      '../../components/dashboard/DashboardContentState': { __esModule: true, default: 'DashboardContentState' },
      '../../components/ui/Pill': { Pill: 'Pill' }, './timesheetDisplay': display,
      './timesheetCheckPlacement': load('../frontend_web/src/features/workforce/timesheetCheckPlacement.ts', {}),
      './TimesheetAdjustTimesDialog': { __esModule: true, default: 'TimesheetAdjustTimesDialog' },
      './TimesheetRosteredRecoveryDialog': { __esModule: true, default: 'TimesheetRosteredRecoveryDialog' },
      './TimesheetCorrectionRequests': { __esModule: true, default: 'TimesheetCorrectionRequests' },
      './PlannedBreakSummary': { __esModule: true, default: 'PlannedBreakSummary' }, './LeavePayTreatment': view.web,
    }).default;
    Page = () => jsx(Component, { open: true, timesheetId: 31, managerMode, onClose() {} });
  } else {
    Component = load('roles/shared/timesheets/TimesheetDetailScreen.tsx', {
      ...common, 'react-native': { View: 'View', ScrollView: 'ScrollView', Alert: {}, StyleSheet: { create: value => value } },
      'react-native-paper': paper, '@/components/ui/Dialog': { Dialog: paper.Dialog }, 'expo-router': { useLocalSearchParams: () => ({ id: '31' }), useRouter: () => ({ replace: path => replacements.push(path) }), useFocusEffect: engine.useFocusEffect },
      '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
      '@chemisttasker/shared-core': { workforce: { getTimesheet: getDetail }, chatDomain: {} },
      '@/utils/chatRoutes': { getMessageDetailRoute: () => '/messages' },
      '@/constants/tokens': load('constants/tokens.ts', { 'react-native': { Platform: { OS: 'android' } } }),
      '@/components/ui/ContentState': { ContentState: 'ContentState' },
      '@/context/AuthContext': { useAuth: () => ({ user: { id: 9 }, hasCapability: () => managerMode }) },
      './timesheetDetailPolicy': load('roles/shared/timesheets/timesheetDetailPolicy.ts', {}),
      './TimesheetAdjustTimesSheet': { __esModule: true, default: 'TimesheetAdjustTimesSheet' },
      './TimesheetRosteredRecoverySheet': { __esModule: true, default: 'TimesheetRosteredRecoverySheet' },
      './TimesheetCorrectionRequests': { __esModule: true, default: 'TimesheetCorrectionRequests' },
      '@/features/workforce/LeavePayTreatment': view.native,
    }).default;
    Page = () => jsx(Component, { managerMode });
    engine.focus();
  }
  const tree = await engine.settle(Page), text = allWords(tree);
  assert.deepEqual(calls, [[31, managerMode ? undefined : true]]);
  if (caseName === 'foreign-worker') {
    assert.doesNotMatch(text, /Other private worker|Leave pay classification/);
    if (platform === 'native') {
      const unavailable = tree.find(node => node.type === 'ContentState' && node.props.kind === 'forbidden' &&
        node.props.title === 'Timesheet unavailable' && node.props.actionLabel === 'Open My Hours');
      assert.ok(unavailable);
      unavailable.props.onAction();
      assert.deepEqual(replacements, ['/my-hours']);
      assert.deepEqual(calls, [[31, true]]);
    } else {
      assert.ok(tree.some(node => node.type === 'DashboardContentState' &&
        /not available in your own history/.test(node.props.description ?? '')));
    }
    engine.unmount(); return;
  }
  assert.ok(text.includes('Leave pay classification: Paid.'));
  assert.ok(text.includes('Leave pay classification: Unknown.'));
  assert.ok(text.includes('Reviewed'));
  assert.ok(text.includes('0 h 00 min') || text.includes('0h 00m') || text.includes('0 min'));
  assert.ok(text.includes('does not add leave pay to reviewed hours or payroll exports'));
  assert.equal(detail.reviewed_minutes, 0);
  engine.unmount();
});

test('mixed saved periods render exact timezone and unsupported snapshots never present inferred paid history', () => {
  const mixed = core.leavePayTreatmentLines({ ...paid, classification: 'MIXED', intervals: [
    { start_at: '2030-01-07T14:00:00Z', end_at: '2030-01-07T16:00:00Z', classification: 'PAID' },
    { start_at: '2030-01-07T16:00:00Z', end_at: '2030-01-07T18:00:00Z', classification: 'UNPAID' },
  ] }).join(' ');
  assert.ok(mixed.includes('Australia/Perth'));
  assert.ok(mixed.includes('Paid.'));
  assert.ok(mixed.includes('Unpaid.'));
  assert.ok(core.leavePayTreatmentLines({ ...paid, version: 2 })[0].includes('Unknown'));
});


test('Expo worker leave reads back authority, pharmacy time and overlapping worker shifts; roster handoff is read-only', async t => {
  const pending = { id: 15, leave_type: 'ANNUAL', status: 'PENDING',
    pharmacy_name: 'West River Community Pharmacy and Compounding Centre',
    timezone: 'Australia/Brisbane', start_at: '2030-01-08T14:00:00Z', end_at: '2030-01-09T01:00:00Z',
    affected_assignments: [{ assignment_id: 72, timezone: 'Australia/Brisbane', start_at: '2030-01-08T17:00:00Z', end_at: '2030-01-09T01:00:00Z' }],
    note: 'Family appointment', manager_note: 'Synthetic pharmacy note', pay_treatment: paid,
  };
  const history = [pending, { ...rows[0], status: 'APPROVED', timezone: 'Australia/Perth', affected_assignments: pending.affected_assignments }];
  const h = leavePage('native', false, {
    list: () => Promise.resolve(history), memberships: [{ id: 3, pharmacy_id: 7, status: 'ACCEPTED' }],
  });
  t.after(h.engine.unmount);
  const tree = await h.engine.settle(h.Page), text = allWords(tree);
  assert.match(text, /Waiting for approval/);
  assert.match(text, /pharmacy hasn’t decided yet/);
  assert.match(text, /pharmacy approved this leave/);
  assert.match(text, /Rostered shifts affected/);
  assert.match(text, /West River Community Pharmacy and Compounding Centre/);
  assert.match(text, /From:.*0?9 Jan 2030, 12:00\s*am AEST/);
  assert.match(text, /Overlapping shifts.*Starts:.*0?9 Jan 2030, 0?3:00\s*am AEST/);
  assert.match(text, /Your note.*Family appointment/);
  assert.match(text, /Pharmacy note.*Synthetic pharmacy note/);
  assert.equal(tree.filter(node => node.type === 'WorkflowButton' && node.props.label === 'Cancel request').length, 1);
  assert.equal(tree.filter(node => node.type === 'Text' && words(node).includes('Leave pay classification: Paid.')).length, 1);
  tree.find(node => node.type === 'WorkflowButton' && node.props.label === 'Open my roster').props.onPress();
  assert.deepEqual(h.routes, ['/my-roster']);
  assert.deepEqual(h.writes, []);
  await tree.find(node => node.type === 'WorkflowButton' && node.props.label === 'Cancel request').props.onPress();
  assert.deepEqual(h.writes, [[15, 'CANCELLED', 'Cancelled by worker']]);
});

test('Expo historical leave without a current eligible membership does not offer a roster handoff', async t => {
  const h = leavePage('native', false, { memberships: [{ id: 3, pharmacy_id: 7, is_active: false }] });
  t.after(h.engine.unmount);
  const tree = await h.engine.settle(h.Page);
  assert.match(allWords(tree), /pharmacy approved this leave/);
  assert.ok(!tree.some(node => node.type === 'WorkflowButton' && node.props.label === 'Open my roster'));
  assert.deepEqual(h.writes, []);
});

test('Expo legacy leave without a valid pharmacy timezone is explicitly labelled UTC', async t => {
  const h = leavePage('native', false, { list: () => Promise.resolve([{ ...rows[0], timezone: 'invalid/timezone' }, rows[1]]) });
  t.after(h.engine.unmount);
  const text = allWords(await h.engine.settle(h.Page));
  assert.match(text, /From:.*07 Jan 2030, 01:00\s*am UTC/);
  assert.match(text, /From:.*07 Jan 2025, 01:00\s*am UTC/);
});
