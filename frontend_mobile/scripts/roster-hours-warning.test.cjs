const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler } = require('./m4-notification-harness.cjs');
const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const text = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(text).join(' ') : text(value?.props?.children || '');
const warning = { type: 'CONTRACTED_HOURS_DIFFERENCE', warning_key: 'review-current-hours',
  message: 'Mia Worker: rostered 360 min; agreed 450 min (90 min below agreed hours). Review the payroll roster; this warning does not change pay or prevent publication after review.',
  rostered_paid_minutes: 360, agreed_minutes: 450, difference_minutes: -90 };
const validation = { is_valid: true, draft_revision: 3, errors: [], warnings: [warning] };
const commonCore = { getApiConfig: () => ({ baseURL: 'https://synthetic.invalid', getSessionGeneration: () => 1 }), ...load('../shared-core/src/utils/asyncScope.ts', {}), ...load('../shared-core/src/domains/rosterPublication.ts', {}) };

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
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { View: 'View', useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'react-native-paper': { ...names('Button Card Chip IconButton Text'), Checkbox: { Item: 'Checkbox.Item' } },
    '@chemisttasker/shared-core': { ...commonCore, rosterV2: {
      getPeriod: async (pharmacy_id, week_start) => ({ pharmacy_id, week_start, period_id: 7, draft_revision: 3, status: 'DRAFT', assignments: [] }),
      validate: async () => validation, publish: async body => writes.push(body),
    } },
    '@/features/workforce/PlannedBreakEditor': { __esModule: true, default: 'PlannedBreakEditor' },
    '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput' },
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ push() {} }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: 42, selectedPharmacyName: 'Pharmacy' }) },
    '@/context/AuthContext': { useAuth: () => ({user:{id:17,role:'OWNER'}}) },
    '@/utils/mobilePersona': load('utils/mobilePersona.ts', {
      '@react-native-async-storage/async-storage': {},
      '@chemisttasker/shared-core': {},
    }),
    './rosterEntryRecovery': load('features/parity/rosterEntryRecovery.tsx', {
      'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui': { ContentState: 'ContentState' },
      './ParityUI': { ParityPage: 'ParityPage' },
    }),
    './rosterOutsideCoverCommand': load('features/parity/rosterOutsideCoverCommand.ts', {}),
    './RosterOutsideCover': { RosterOutsideCover:'RosterOutsideCover' },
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

const leaveReview = { type: 'APPROVED_LEAVE_RETAINED', warning_key: 'approved-leave',
  message: 'Mia Worker is retained on approved leave, not counted as cover during that time.' };
const newerLeaveReview = { ...leaveReview, warning_key: 'revised-approved-leave', message: 'The approved leave review changed.' };
const reviewConflict = row => ({ status: 409, payload: { code: 'ROSTER_WARNINGS_REQUIRE_ACKNOWLEDGEMENT', warnings: [row] } });

test('Vite single-shift republish explicitly reviews the current leave warning and keeps notification choice', async () => {
  const engine = createHookScheduler(), writes = [];
  const Component = load('../frontend_web/src/components/roster/RosterRepublishReview.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': names('Alert Button CircularProgress FormControl InputLabel MenuItem Select'),
  }).default;
  const Page = () => jsx(Component, { busy: false, onRepublish: async (notify, keys) => {
    writes.push([notify, keys && Array.from(keys)]);
    return commonCore.rosterRepublishWarnings(writes.length === 1 ? reviewConflict(leaveReview)
      : writes.length === 2 ? reviewConflict(newerLeaveReview) : null) ?? undefined;
  } });
  let tree = await engine.settle(Page);
  tree.find(row => row.type === 'Select').props.onChange({ target: { value: 'none' } });
  tree = await engine.settle(Page);
  await tree.find(row => row.type === 'Button' && text(row) === 'Republish shift').props.onClick();
  tree = await engine.settle(Page);
  assert.deepEqual(writes, [['none', undefined]]);
  assert.ok(tree.some(row => row.type === 'Alert' && text(row).includes(leaveReview.message)));
  await tree.find(row => row.type === 'Button' && text(row) === 'Acknowledge and republish').props.onClick();
  tree = await engine.settle(Page);
  assert.ok(tree.some(row => row.type === 'Alert' && text(row).includes(newerLeaveReview.message)));
  assert.equal(writes.length, 2, 'a changed warning is never acknowledged automatically');
  await tree.find(row => row.type === 'Button' && text(row) === 'Acknowledge and republish').props.onClick();
  assert.deepEqual(writes, [['none', undefined], ['none', ['approved-leave']], ['none', ['revised-approved-leave']]]);
  engine.unmount();
});

test('Expo individually unpublished shifts preview a leave warning and acknowledge only the selected slot', async () => {
  const engine = createHookScheduler(), writes = [];
  const ui = names('ActionButtons ChoiceChips DataRow EmptyState Field InfoNote MetricGrid ParityPage PharmacyRequired ScreenLink Section');
  let assignments = [41, 42, 43].map(slot_id => ({ slot_id, shift_id: slot_id === 43 ? 0 : 314,
    assignment_id: 900 + slot_id, worker_name: `Worker ${slot_id}`,
    slot_date: '2026-12-01', start_time: '09:00', end_time: '17:00', role: 'PHARMACIST', is_unpublished: true }));
  const { RosterParityScreen } = load('features/parity/roster.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { View: 'View', useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
    'react-native-paper': { ...names('Button Card Chip IconButton Text'), Checkbox: { Item: 'Checkbox.Item' } },
    '@chemisttasker/shared-core': { ...commonCore, rosterV2: {
      getPeriod: async () => ({ period_id: 7, draft_revision: 3, status: 'PUBLISHED', assignments }),
      republishShift: async (slotId, notify, keys) => {
        writes.push([slotId, notify, keys && Array.from(keys)]);
        if (!keys && slotId === 41) throw reviewConflict(leaveReview);
        assignments = assignments.map(row => row.slot_id === slotId ? { ...row, is_unpublished: false } : row);
        return { slot_id: slotId, is_unpublished: false };
      },
    } },
    '@/features/workforce/PlannedBreakEditor': { __esModule: true, default: 'PlannedBreakEditor' },
    '@/components/security/GuardedModal': { GuardedDatePickerInput: 'DatePickerInput' },
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ push() {} }) },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: 7, selectedPharmacyName: 'Pharmacy' }) },
    '@/context/AuthContext': { useAuth: () => ({user:{id:17,role:'OWNER'}}) },
    '@/utils/mobilePersona': load('utils/mobilePersona.ts', {
      '@react-native-async-storage/async-storage': {},
      '@chemisttasker/shared-core': {},
    }),
    './rosterEntryRecovery': load('features/parity/rosterEntryRecovery.tsx', {
      'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui': { ContentState: 'ContentState' },
      './ParityUI': { ParityPage: 'ParityPage' },
    }),
    './rosterOutsideCoverCommand': load('features/parity/rosterOutsideCoverCommand.ts', {}),
    './RosterOutsideCover': { RosterOutsideCover:'RosterOutsideCover' },
    './ParityUI': { ...ui, palette: {} }, './utils': load('features/parity/utils.ts', {}), '@/components/ui': { BrandLoader: 'BrandLoader' },
    '@/features/workforce/TeamCover': { TeamCover: 'TeamCover' }, '@/features/workforce/MemberWorkReview': { __esModule: true, default: 'MemberWorkReview' },
  });
  const Page = () => jsx(RosterParityScreen, { screen: 'workspace' });
  let tree = await engine.settle(Page);
  tree.find(row => row.type === 'ChoiceChips').props.onChange('team');
  tree = await engine.settle(Page);
  const republishButtons = nodes => nodes.filter(row => row.type === 'Button' && text(row) === 'Republish shift');
  assert.equal(republishButtons(tree).length, 3);
  // The third row lacks a verified shift identity. A slot ID alone is not authority.
  republishButtons(tree).at(-1).props.onPress();
  tree = await engine.settle(Page);
  assert.deepEqual(writes, []);
  assert.equal(tree.find(row => row.type === 'ParityPage').props.error,
    'This shift could not be verified. Refresh the roster before republishing.');
  republishButtons(tree)[0].props.onPress();
  tree = await engine.settle(Page);
  assert.deepEqual(writes, [[41, 'team', undefined]]);
  assert.ok(tree.some(row => row.type === 'InfoNote' && text(row).includes(leaveReview.message)));
  assert.equal(tree.filter(row => row.type === 'Button' && text(row) === 'Acknowledge and republish').length, 1);
  tree.find(row => row.type === 'Button' && text(row) === 'Acknowledge and republish').props.onPress();
  tree = await engine.settle(Page);
  assert.deepEqual(writes, [[41, 'team', undefined], [41, 'team', ['approved-leave']]]);
  assert.equal(republishButtons(tree).length, 2, 'Unrelated shifts stay unpublished after the confirmed readback');
  assert.equal(tree.filter(row => row.type === 'Button' && text(row) === 'Unpublish for editing').length, 1);
  engine.unmount();
});
