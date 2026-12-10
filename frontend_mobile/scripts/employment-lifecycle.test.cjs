const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');

const nav = load('utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
  '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
});
for (const kind of ['employment_terms_expiring', 'award_rates_updated']) test(`${kind} has one finite pharmacy destination and cannot fall through to shifts`, () => {
  const input = { payload: { kind }, actionUrl: '/dashboard/workforce/settings?pharmacy_id=42&tab=employment' };
  assert.equal(nav.resolveShiftNotificationRoute({ ...input, userRole: 'OWNER' }), null);
  assert.equal(nav.resolveWorkforceNotificationRoute(input), '/workforce/employment-engagements?pharmacy_id=42');
  for (const actionUrl of [
    'https://evil.example/dashboard/workforce/settings?pharmacy_id=42', '//evil.example',
    '/dashboard/workforce/settings?pharmacy_id=42&pharmacy_id=1',
    '/dashboard/workforce/settings?pharmacy_id=42&next=/admin',
    '/dashboard/workforce/settings?pharmacy_id=0', '/dashboard/workforce/settings?pharmacy_id=4e2',
    '/dashboard/workforce/settings?pharmacy_id=9007199254740992', '/dashboard/workforce/settings?pharmacy_id=42#x',
  ]) assert.equal(nav.resolveWorkforceNotificationRoute({ ...input, actionUrl }), null, actionUrl);
  assert.equal(nav.resolveWorkforceNotificationRoute({ ...input, payload: { ...input.payload, pharmacy_id: 2 } }), null);
});

function harness(screen = 'engagements') {
  const scheduler = createHookScheduler(), calls = [], pushes = [];
  let params = { pharmacy_id: '42' }, user = { id: 1 }, session = 1, next;
  const components = Object.fromEntries(['ActionButtons', 'ChoiceChips', 'DataRow', 'EmptyState', 'Field', 'InfoNote',
    'MetricGrid', 'ParityPage', 'PharmacyRequired', 'ScreenLink', 'Section'].map(name => [name, name]));
  const { WorkforceParityScreen } = load('features/parity/workforce.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View', useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'Card.Content' }), Checkbox: 'Checkbox', Chip: 'Chip', IconButton: 'IconButton', Switch: 'Switch', Text: 'Text' },
    '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput' },
    'expo-router': { useRouter: () => ({ push: path => pushes.push(path), replace: path => pushes.push(path) }), useLocalSearchParams: () => params },
    'expo-file-system': { File: class {}, Paths: {} }, 'expo-sharing': {},
    '@chemisttasker/shared-core': { workforce: { listEmploymentEngagements(id) {
      calls.push(id); return next || Promise.resolve([{ public_id: 'term-42', worker_name: 'Scoped worker', pharmacy_id: id, membership_id: 17 }]);
    } } },
    '@/components/ui': { ContentState: 'ContentState' },
    '@/utils/mobilePersona': { getRoleHome: () => '/owner/dashboard' },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: 9, selectedPharmacyName: 'Other workspace' }) },
    '@/context/AuthContext': { useAuth: () => ({ user, hasCapability: () => true }) },
    '@/utils/authSession': { getSessionGeneration: () => session },
    '@/constants/tokens': { colors: { tone: { violet: {} } }, font: { outfit: {} }, radius: {}, space: {}, touch: { min: 44 } },
    './ParityUI': { ...components, palette: {} }, './utils': load('features/parity/utils.ts', {}),
  });
  const Component = () => jsx(WorkforceParityScreen, { screen });
  return { scheduler, Component, calls, pushes, setParams: value => { params = value; },
    setPending: value => { next = value; }, logout: () => { user = null; session += 1; } };
}

test('actual engagement screen fetches the linked pharmacy and retains it in next navigation', async () => {
  const h = harness();
  const nodes = await h.scheduler.settle(h.Component);
  assert.deepEqual(h.calls, [42]);
  const row = nodes.find(node => node.type === 'DataRow' && node.props.title === 'Scoped worker');
  assert.ok(row);
  row.props.onPress();
  assert.deepEqual(h.pushes, ['/workforce/employment-engagements/term-42?pharmacy_id=42']);
  const next = nodes.find(node => node.type === 'ScreenLink' && node.props.title === 'Work settings');
  assert.ok(next);
});

test('malformed explicit pharmacy does not silently use the selected workspace', async () => {
  const h = harness();
  h.setParams({ pharmacy_id: '42&pharmacy_id=9' });
  const nodes = await h.scheduler.settle(h.Component);
  assert.deepEqual(h.calls, []);
  assert.ok(nodes.some(node => node.type === 'PharmacyRequired'));
});

test('rate history separates an outage, an exact pharmacy retry and verified empty', async () => {
  const h = harness('history'), first = deferred(), retry = deferred();
  h.setParams({ pharmacy_id: '42', id: 'term-42' });
  h.setPending(first.promise);
  let nodes = await h.scheduler.settle(h.Component);
  const page = () => nodes.find(node => node.type === 'ParityPage').props;
  const empty = () => nodes.some(node => node.type === 'EmptyState' && node.props.title === 'No history');
  assert.equal(page().loading, true);
  assert.equal(empty(), false);
  first.reject({ status: 503 });
  nodes = await h.scheduler.settle(h.Component);
  assert.equal(page().loading, false);
  assert.match(page().error, /Couldn’t check employment history/);
  assert.equal(empty(), false);
  h.setPending(retry.promise);
  page().onRetry();
  nodes = await h.scheduler.settle(h.Component);
  assert.equal(page().loading, true);
  assert.equal(page().error, undefined);
  assert.equal(empty(), false);
  retry.resolve([]);
  nodes = await h.scheduler.settle(h.Component);
  assert.equal(page().loading, false);
  assert.equal(page().error, undefined);
  assert.equal(empty(), true);
  assert.deepEqual(h.calls, [42, 42]);
});

test('rate history discards a late response from a previously selected pharmacy', async () => {
  const h = harness('history'), old = deferred(), active = deferred();
  h.setParams({ pharmacy_id: '42', id: 'term-42' });
  h.setPending(old.promise);
  await h.scheduler.settle(h.Component);
  h.setParams({ pharmacy_id: '9', id: 'term-9' });
  h.setPending(active.promise);
  await h.scheduler.settle(h.Component);
  old.resolve([{ public_id: 'term-42', pharmacy_id: 42, membership_id: 42, award_classification: 'Other pharmacy terms' }]);
  active.resolve([{ public_id: 'term-9', pharmacy_id: 9, membership_id: 9, award_classification: 'Correct pharmacy terms' }]);
  const nodes = await h.scheduler.settle(h.Component);
  assert.ok(nodes.find(node => node.type === 'Text' && node.props.children === 'Correct pharmacy terms'));
  assert.ok(!nodes.find(node => node.type === 'Text' && node.props.children === 'Other pharmacy terms'));
  nodes.find(node => node.type === 'Button' && node.props.children === 'View terms').props.onPress();
  assert.deepEqual(h.pushes, ['/workforce/employment-engagements/term-9?pharmacy_id=9']);
  assert.deepEqual(h.calls, [42, 9]);
});

test('history access and stale links have direct destinations without retry or leaked terms', async () => {
  const cases = [
    [() => Promise.reject({ status: 403 }), 'Open dashboard', '/owner/dashboard'],
    [() => Promise.reject({ status: 401 }), 'Sign in', '/login'],
    [() => Promise.reject({ status: 404 }), 'Open employment list', '/workforce/employment-engagements?pharmacy_id=42'],
    [() => Promise.resolve([{ pharmacy_id: 9, public_id: 'term-42', award_classification: 'Private other terms' }]),
      'Open dashboard', '/owner/dashboard'],
    [() => Promise.resolve([{ pharmacy_id: 42, public_id: 'another-worker', award_classification: 'Private other terms' }]),
      'Open employment list', '/workforce/employment-engagements?pharmacy_id=42'],
  ];
  for (const [fixture, label, path] of cases) {
    const h = harness('history');
    h.setParams({ pharmacy_id: '42', id: 'term-42' });
    const request = deferred();
    h.setPending(request.promise);
    await h.scheduler.settle(h.Component);
    await fixture().then(request.resolve, request.reject);
    const nodes = await h.scheduler.settle(h.Component);
    assert.equal(nodes.some(node => node.type === 'DataRow' || node.type === 'EmptyState'), false);
    assert.equal(nodes.find(node => node.type === 'ParityPage').props.onRetry, undefined);
    assert.ok(!nodes.find(node => node.type === 'Text' && node.props.children === 'Private other terms'));
    nodes.find(node => node.type === 'Button' && node.props.children === label).props.onPress();
    assert.deepEqual(h.pushes, [path]);
    assert.deepEqual(h.calls, [42]);
  }
});

test('late employment read after logout cannot repopulate the new account', async () => {
  const h = harness(), pending = deferred();
  h.setPending(pending.promise);
  h.scheduler.render(h.Component); await h.scheduler.flush();
  h.logout();
  h.scheduler.render(h.Component); await h.scheduler.flush();
  pending.resolve([{ public_id: 'old-secret', worker_name: 'Old account worker' }]);
  const nodes = await h.scheduler.settle(h.Component);
  assert.equal(nodes.some(node => node.type === 'DataRow' && node.props.title === 'Old account worker'), false);
});

test('an exact engagement entry ignores a late read for a previous record at the same pharmacy', async () => {
  const h = harness('engagement-detail'), old = deferred(), current = deferred();
  h.setParams({ pharmacy_id:'42', id:'previous-record' });
  h.setPending(old.promise);
  await h.scheduler.settle(h.Component);
  h.setParams({ pharmacy_id:'42', id:'current-record' });
  h.setPending(current.promise);
  await h.scheduler.settle(h.Component);
  old.resolve([{ public_id:'previous-record', pharmacy_id:42, membership_id:3, award_classification:'Previous record' }]);
  let nodes = await h.scheduler.settle(h.Component);
  assert.equal(nodes.find(node=>node.type==='ParityPage').props.loading,true);
  assert.ok(!nodes.some(node=>node.type==='DataRow'));
  current.resolve([{ public_id:'current-record', pharmacy_id:42, membership_id:4, award_classification:'Current record' }]);
  nodes = await h.scheduler.settle(h.Component);
  assert.ok(!nodes.some(node=>node.type==='DataRow' && node.props.subtitle==='Previous record'));
  assert.ok(nodes.some(node=>node.type==='DataRow' && node.props.subtitle==='Current record'));
  assert.deepEqual(h.calls,[42,42]);
});

test('actual Vite reminder target opens dated terms even with payroll disabled', async () => {
  const scheduler = createHookScheduler();
  const react = { ...scheduler.react, useLayoutEffect: scheduler.react.useEffect };
  const browserSession = { getSessionGeneration: () => 1, watchSession: () => () => {} };
  class ApiError extends Error {}
  const readHook = load('../frontend_web/src/features/workforce/useWorkforceSettingsRead.ts', {
    react, '@chemisttasker/shared-core': { ApiError },
    '../../../landing_next/shared/browser-session': browserSession,
  });
  const mui = Object.fromEntries(['Alert', 'Box', 'Button', 'Container', 'Dialog', 'DialogActions', 'DialogContent',
    'DialogTitle', 'FormControl', 'InputLabel', 'MenuItem', 'Paper', 'Select', 'Stack', 'Switch', 'FormControlLabel',
    'Tab', 'Tabs', 'TextField', 'Typography'].map(name => [name, name]));
  const Page = load('../frontend_web/src/features/workforce/WorkforceSettingsPage.tsx', { '../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) }, 
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    '@chemisttasker/shared-core': { ApiError, STAFF_ROLE_OPTIONS: [], attendance: {}, canManageKioskDevices: () => false,
      fetchPharmaciesService: async () => [{ id: 9, name: 'Other' }, { id: 42, name: 'Linked pharmacy' }] },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 1 }, hasCapability: () => true }) },
    '../../../landing_next/shared/browser-session': browserSession,
    './useWorkforceSettingsRead': readHook,
    './EmploymentEngagementsPanel': { __esModule: true, default: 'EmploymentEngagementsPanel' },
    './api': { listCoverageRequirements: async () => [], listWorkSettings: async () => [],
      getPayrollConfiguration: async pharmacy_id => ({ pharmacy_id, use_chemisttasker_payroll: false }) },
  }, { window: { location: { search: '?pharmacy_id=42&tab=employment' } } }).default;
  const nodes = await scheduler.settle(Page);
  assert.equal(nodes.find(node => node.type === 'Tabs').props.value, 2);
  assert.equal(nodes.find(node => node.type === 'EmploymentEngagementsPanel').props.pharmacyId, 42);
});
