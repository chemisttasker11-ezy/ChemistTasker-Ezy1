const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');
const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const text = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(text).join(' ') : text(value?.props?.children || '');
const warning = { type: 'CONTRACTED_HOURS_DIFFERENCE', warning_key: 'review-current-hours',
  message: 'Mia Worker: rostered 360 min; agreed 450 min (90 min below agreed hours). Review the payroll roster; this warning does not change pay or prevent publication after review.',
  rostered_paid_minutes: 360, agreed_minutes: 450, difference_minutes: -90 };
const validation = { is_valid: true, draft_revision: 3, errors: [], warnings: [warning] };
const commonCore = { ...load('../shared-core/src/utils/asyncScope.ts', {}), ...load('../shared-core/src/domains/rosterPublication.ts', {}) };

test('actual Vite roster review displays both hour totals and permits publication with the exact reviewed warning', async () => {
  const engine = createHookScheduler(), writes = [];
  const Component = load('../frontend_web/src/features/workforce/RosterPublishReviewDialog.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@chemisttasker/shared-core': commonCore,
    '@mui/material': names('Alert Button Checkbox Dialog DialogActions DialogContent DialogTitle FormControlLabel Stack Typography'),
    './api': { validateRosterRevision: async () => validation, publishRosterRevision: async body => writes.push(body) },
  }, { crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' } }).default;
  const Page = () => jsx(Component, { open: true, workspace: { period_id: 7, draft_revision: 3 }, onClose() {}, onPublished() {} });
  let tree = await engine.settle(Page);
  assert.ok(tree.some(row => text(row).includes(warning.message)));
  assert.equal(tree.find(row => row.type === 'Button' && text(row) === 'Publish reviewed roster').props.disabled, true);
  tree.find(row => row.type === 'FormControlLabel').props.control.props.onChange(null, true);
  tree = await engine.settle(Page);
  const publish = tree.find(row => row.type === 'Button' && text(row) === 'Publish reviewed roster');
  assert.equal(publish.props.disabled, false); await publish.props.onClick();
  assert.equal(writes.length, 1); assert.equal(writes[0].periodId, 7); assert.equal(writes[0].expectedRevision, 3);
  assert.deepEqual(Array.from(writes[0].acknowledgedWarningKeys), [warning.warning_key]); engine.unmount();
});

test('actual Expo publication renders the same comparison and submits only its acknowledged key', async () => {
  const engine = createHookScheduler(), writes = [];
  const ui = names('ActionButtons ChoiceChips DataRow EmptyState Field InfoNote MetricGrid ParityPage PharmacyRequired ScreenLink Section');
  const { RosterParityScreen } = load('features/parity/roster.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { View: 'View' },
    'react-native-paper': { ...names('Button Card Chip IconButton Text'), Checkbox: { Item: 'Checkbox.Item' } },
    '@chemisttasker/shared-core': { ...commonCore, rosterV2: {
      getPeriod: async () => ({ period_id: 7, draft_revision: 3, status: 'DRAFT', assignments: [] }),
      validate: async () => validation, publish: async body => writes.push(body),
    } },
    '@/features/workforce/PlannedBreakEditor': { __esModule: true, default: 'PlannedBreakEditor' },
    '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput' },
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ push() {} }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: 42, selectedPharmacyName: 'Pharmacy' }) },
    './ParityUI': { ...ui, palette: {} }, './utils': load('features/parity/utils.ts', {}), '@/components/ui': { BrandLoader: 'BrandLoader' },
    '@/features/workforce/TeamCover': { TeamCover: 'TeamCover' }, '@/features/workforce/MemberWorkReview': { __esModule: true, default: 'MemberWorkReview' },
  });
  const Page = () => jsx(RosterParityScreen, { screen: 'publish' });
  let tree = await engine.settle(Page);
  tree.find(row => row.type === 'Button' && text(row) === 'Review current revision').props.onPress(); tree = await engine.settle(Page);
  const checkbox = tree.find(row => row.type === 'Checkbox.Item');
  assert.equal(checkbox.props.label, warning.message);
  assert.equal(Boolean(tree.find(row => row.type === 'Button' && text(row) === 'Publish reviewed revision').props.disabled), true);
  checkbox.props.onPress(); tree = await engine.settle(Page);
  const publish = tree.find(row => row.type === 'Button' && text(row) === 'Publish reviewed revision');
  assert.equal(publish.props.disabled, false); publish.props.onPress(); await engine.settle(Page);
  assert.equal(writes.length, 1); assert.equal(writes[0].period_id, 7); assert.equal(writes[0].expected_revision, 3);
  assert.deepEqual(Array.from(writes[0].acknowledged_warning_keys), [warning.warning_key]); engine.unmount();
});
