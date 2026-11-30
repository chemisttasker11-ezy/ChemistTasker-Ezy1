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

function harness() {
  const scheduler = createHookScheduler(), calls = [], pushes = [];
  let params = { pharmacy_id: '42' }, user = { id: 1 }, session = 1, next;
  const components = Object.fromEntries(['ActionButtons', 'ChoiceChips', 'DataRow', 'EmptyState', 'Field', 'InfoNote',
    'MetricGrid', 'ParityPage', 'PharmacyRequired', 'ScreenLink', 'Section'].map(name => [name, name]));
  const { WorkforceParityScreen } = load('features/parity/workforce.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View' },
    'react-native-paper': { Button: 'Button', Card: 'Card', Checkbox: 'Checkbox', Chip: 'Chip', IconButton: 'IconButton', Switch: 'Switch', Text: 'Text' },
    '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput' },
    'expo-router': { useRouter: () => ({ push: path => pushes.push(path) }), useLocalSearchParams: () => params },
    'expo-file-system': { File: class {}, Paths: {} }, 'expo-sharing': {},
    '@chemisttasker/shared-core': { workforce: { listEmploymentEngagements(id) {
      calls.push(id); return next || Promise.resolve([{ public_id: 'term-42', worker_name: 'Scoped worker', pharmacy_id: id }]);
    } } },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: 9, selectedPharmacyName: 'Other workspace' }) },
    '@/context/AuthContext': { useAuth: () => ({ user, hasCapability: () => true }) },
    '@/utils/authSession': { getSessionGeneration: () => session },
    './ParityUI': { ...components, palette: {} }, './utils': load('features/parity/utils.ts', {}),
  });
  const Component = () => jsx(WorkforceParityScreen, { screen: 'engagements' });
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

test('actual Vite reminder target opens dated terms even with payroll disabled', async () => {
  const scheduler = createHookScheduler();
  const mui = Object.fromEntries(['Alert', 'Box', 'Button', 'Container', 'Dialog', 'DialogActions', 'DialogContent',
    'DialogTitle', 'FormControl', 'InputLabel', 'MenuItem', 'Paper', 'Select', 'Stack', 'Switch', 'FormControlLabel',
    'Tab', 'Tabs', 'TextField', 'Typography'].map(name => [name, name]));
  const Page = load('../frontend_web/src/features/workforce/WorkforceSettingsPage.tsx', {
    react: scheduler.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui,
    '@chemisttasker/shared-core': { STAFF_ROLE_OPTIONS: [], attendance: {}, canManageKioskDevices: () => false,
      fetchPharmaciesService: async () => [{ id: 9, name: 'Other' }, { id: 42, name: 'Linked pharmacy' }] },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 1 }, hasCapability: () => true }) },
    './EmploymentEngagementsPanel': { __esModule: true, default: 'EmploymentEngagementsPanel' },
    './api': { listCoverageRequirements: async () => [], listWorkSettings: async () => [],
      getPayrollConfiguration: async () => ({ use_chemisttasker_payroll: false }) },
  }, { window: { location: { search: '?pharmacy_id=42&tab=employment' } } }).default;
  const nodes = await scheduler.settle(Page);
  assert.equal(nodes.find(node => node.type === 'Tabs').props.value, 2);
  assert.equal(nodes.find(node => node.type === 'EmploymentEngagementsPanel').props.pharmacyId, 42);
});
