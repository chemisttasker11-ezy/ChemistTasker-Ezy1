import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { createHookScheduler, jsx } from '../../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

function load(relative, modules = {}) {
  const file = new URL(relative, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, Date, URLSearchParams,
    require(name) { assert.ok(name in modules, name); return modules[name]; },
  }, { filename: file.pathname });
  return module.exports;
}

const coreRoot = '../../../../../shared-core/src/';
const { mapShift } = load(coreRoot + 'domains/shifts/mappers.ts', {
  '../../utils/serialization': load(coreRoot + 'utils/serialization.ts', { '../transport/application': {} }),
  '../../contracts/bookingCancellationAgreement': load(coreRoot + 'contracts/bookingCancellationAgreement.ts'),
});
const readText = node => Array.isArray(node) ? node.map(readText).join('')
  : typeof node === 'string' || typeof node === 'number' ? String(node)
  : node && typeof node === 'object' ? readText(node.props?.children ?? node.props?.label) : '';
const hasText = (tree, value) => tree.some(node => readText(node) === value);
const occurrence = (slot_id, date, extra = {}) => ({
  slot_id, date, assignment_id: 5, start_time: '09:30:00', end_time: '17:45:00', timezone: 'Australia/Brisbane', ...extra,
});
const change = (date, extra = {}) => ({
  date, occurrence_id: `61:${date}`, assignment_id: 9, offer_id: 12,
  version: 'current', start_time: '10:15:00', end_time: '18:30:00', break_minutes: 30, ...extra,
});
const shift = extra => ({
  id: 4, role_needed: 'PHARMACIST',
  pharmacy_detail: { id: 7, name: 'Example Pharmacy', street_address: '2 Example St', sops: '/fixture/procedure.pdf' },
  slots: [{ id: 61, date: '2026-12-01', start_time: '08:00:00', end_time: '13:00:00', is_recurring: true }],
  ...extra,
});

async function mount(payload, mode = 'confirmed') {
  const hooks = createHookScheduler();
  let reads = 0;
  const core = {
    fetchMyConfirmedShifts: async () => { reads++; return payload.map(mapShift); },
    bookedShiftRateLabel: () => 'Fixed', hasVisibleBookedShiftBonus: () => false,
    fetchRatingsSummaryService: async () => null, fetchRatingsPageService: async () => ({ results: [], count: 0 }),
  };
  const ui = new Proxy({ Dialog: props => props.open ? jsx('Dialog', props) : null },
    { get: (target, name) => target[name] ?? name, has: () => true });
  const mocks = { react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': ui, 'lucide-react': ui, '@chemisttasker/shared-core': core };
  const booked = load('./WorkerBookedShifts.tsx', {
    ...mocks, './BookingChanges': load('./BookingChanges.tsx', mocks), './BookingAgreements': { BookingAgreements: 'BookingAgreements' },
    '../../../features/booking-notes/BookingNotes': { BookingNotes: 'BookingNotes' },
    '../../../components/ui/IconTile': 'IconTile', '../../../components/ui/Pill': { Pill: 'Pill' },
    '../../../components/dashboard/DashboardContentState': 'ContentState', '../../../utils/labels': { humanizeEnum: String },
  });
  const Confirmed = load('../sidebar/MyConfirmedShiftsPage.tsx', {
    ...mocks, 'react-router-dom': {
      Link: 'Link', useSearchParams: () => [new URLSearchParams(), () => {}],
      useLocation: () => ({ pathname: '/dashboard/pharmacist/shifts/confirmed', key: 'confirmed' }),
    },
    '../../../components/dashboard/DashboardContentState': 'ContentState',
    '../../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: 'external', selectedPharmacyId: null }) },
    '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => 1, watchSession: () => () => {} },
    '../../../components/ui/PageHeader': 'PageHeader',
    '../shiftCenter/StaffShiftCentreTabs': { STAFF_SECTION_COPY: { confirmed: 'Confirmed' }, StaffShiftCentreTabs: 'Tabs' },
    '../shiftCenter/WorkerBookedShifts': booked, '../shiftCenter/ShiftCentreParts': { RowAction: 'RowAction' },
    '../../../contexts/AuthContext': { useAuth: () => ({ user: { id: 3 } }) },
    '../../../features/cancellations/CancellationLink': 'CancellationLink',
  }).default;
  const root = mode === 'confirmed' ? Confirmed : () => jsx(booked.WorkerBookedShiftBoard, {
    mode, shifts: payload.map(mapShift), loading: false, actions: () => 'Invoice',
  });
  return { tree: await hooks.settle(root), render: () => hooks.settle(root), reads };
}

test('Confirmed uses frozen civil dates and clocks, joins changes by exact slot and date, and does not use the operational fallback', async () => {
  const mountResult = await mount([shift({
    assigned_occurrences: [
      occurrence(61, '2026-12-08', { display_timezone: 'Australia/Sydney' }),
      occurrence(61, '2026-12-15', { assignment_id: 9, display_timezone: null }),
      occurrence(61, '2026-12-22', { assignment_id: 10 }),
      occurrence(62, '2026-12-22', { assignment_id: 11, start_time: '13:00:00', end_time: '15:00:00', display_timezone: null }),
    ],
    booking_changes: [change('2026-12-15', { notes: 'Matching change' }), change('2026-12-29', { notes: 'Unbooked date' }),
      change('2026-12-22', { occurrence_id: '63:2026-12-22', notes: 'Unbooked slot' })],
  })]);
  const { tree } = mountResult;
  assert.equal(mountResult.reads, 1);
  assert.ok(hasText(tree, 'Confirmed · 3 dates'));
  assert.ok(hasText(tree, '8 Dec 2026'));
  assert.ok(hasText(tree, 'Tue, 15 Dec 2026'));
  assert.ok(hasText(tree, '22 Dec 2026'));
  assert.ok(!hasText(tree, '1 Dec 2026'));
  assert.ok(!hasText(tree, '08:00 – 13:00'));
  assert.equal(tree.filter(row => row.type === 'Typography' && readText(row) === '09:30 – 17:45').length, 2, 'only the exactly matched date uses its booking change');
  assert.ok(hasText(tree, '13:00 – 15:00'));
  assert.ok(hasText(tree, '10:15–18:30 · 30 min break'));
  assert.ok(hasText(tree, 'Matching change'));
  assert.ok(!hasText(tree, 'Unbooked date'));
  assert.ok(!hasText(tree, 'Unbooked slot'));
  assert.ok(hasText(tree, 'Pharmacy time zone: Australia/Sydney'));
  assert.equal(tree.filter(row => row.type === 'Typography' && readText(row) === 'Pharmacy time zone unavailable').length, 2);
  assert.ok(!hasText(tree, 'Pharmacy time zone: Australia/Brisbane'));
  assert.ok(tree.some(row => row.type === 'BookingAgreements' && row.props.shiftId === 4));
  assert.ok(tree.some(row => row.type === 'BookingNotes' && row.props.readOnly));
  tree.find(row => row.type === 'RowAction' && readText(row) === 'Pharmacy details').props.onClick();
  const details = await mountResult.render();
  assert.ok(details.some(row => row.type === 'Button' && row.props.href === '/fixture/procedure.pdf'));
});

test('Confirmed supports an older server but never fills explicit empty occurrences from a recurring template', async () => {
  const legacy = await mount([shift({ booking_changes: [change('2026-12-15')] })]);
  assert.ok(hasText(legacy.tree, 'Confirmed · 1 date'));
  assert.ok(hasText(legacy.tree, '1 Dec 2026'));
  assert.ok(hasText(legacy.tree, '08:00 – 13:00'));
  assert.ok(hasText(legacy.tree, 'Tue, 15 Dec 2026'));
  assert.ok(!hasText(legacy.tree, 'Pharmacy time zone unavailable'));

  const empty = await mount([shift({ assigned_occurrences: [], booking_changes: [change('2026-12-15')] })]);
  assert.ok(hasText(empty.tree, 'Confirmed · 0 dates'));
  assert.ok(!hasText(empty.tree, '1 Dec 2026'));
  assert.ok(!hasText(empty.tree, 'Tue, 15 Dec 2026'));
  assert.ok(hasText(empty.tree, 'Pharmacy details'));
});

test('booked change displays its authoritative zone, including explicit unknown, without repeating the occurrence label', async () => {
  for (const [zone, label] of [
    ['Australia/Sydney', 'Pharmacy time zone: Australia/Sydney'],
    [null, 'Pharmacy time zone unavailable'],
  ]) {
    const { tree } = await mount([shift({
      assigned_occurrences: [occurrence(61, '2026-12-15', { assignment_id: 9, display_timezone: 'Australia/Perth' })],
      booking_changes: [change('2026-12-15', { display_timezone: zone })],
    })]);
    assert.equal(tree.filter(row => row.type === 'Typography' && readText(row) === label).length, 1);
    assert.ok(!hasText(tree, 'Pharmacy time zone: Australia/Perth'));
  }
});

test('terminal History keeps its previous slots and actions, regardless of worker-only Confirmed metadata', async () => {
  const { tree } = await mount([shift({
    assigned_occurrences: [occurrence(61, '2026-12-08', { display_timezone: null })],
    booking_changes: [change('2026-12-15')],
  })], 'history');
  assert.ok(hasText(tree, 'Worked · 1 date'));
  assert.ok(hasText(tree, '1 Dec 2026'));
  assert.ok(hasText(tree, '08:00 – 13:00'));
  assert.ok(hasText(tree, 'Invoice'));
  assert.ok(!hasText(tree, '8 Dec 2026'));
  assert.ok(!hasText(tree, 'Tue, 15 Dec 2026'));
  assert.ok(!hasText(tree, 'Pharmacy time zone unavailable'));
});
