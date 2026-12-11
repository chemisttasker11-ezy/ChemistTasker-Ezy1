import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function compiled(relative, mocks = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, URLSearchParams, require: name => {
    assert.ok(name in mocks, `Unexpected import: ${name}`);
    return mocks[name];
  } });
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

const { workforcePageScope } = compiled('./workforcePageScope.ts');
const { addDashboardScopeParams } = compiled('../../layouts/dashboardRouteScope.ts');
const { placeTimesheetChecks, timesheetDayKey } = compiled('./timesheetCheckPlacement.ts');
const { groupRosterStaff } = compiled('../../components/roster/RosterGridViews.model.ts', {
  '../../constants/brandTheme': { BRAND_COLORS: {} },
});

test('header and roster picker agree on the canonical pharmacy and remove stale aliases', () => {
  const pathname = '/dashboard/owner/manage-pharmacies/roster';
  const href = addDashboardScopeParams(`${pathname}?pharmacy=1&admin_pharmacy_id=1&other=keep`, 7);
  assert.equal(href, `${pathname}?pharmacy=7&other=keep&workspace=internal&pharmacy_id=7`);
  assert.deepEqual(plain(workforcePageScope(href.split('?')[1], false, null, 1)), { pharmacyId: 7, invalid: false });
  assert.deepEqual(plain(workforcePageScope('', false, null, 8)), { pharmacyId: 8, invalid: false });
});

test('timesheets site switching cannot carry the previously open timesheet into a new pharmacy', () => {
  const route = '/dashboard/workforce/timesheets';
  assert.equal(addDashboardScopeParams(`${route}?pharmacy=2&timesheet=55`, 8), `${route}?workspace=internal&pharmacy_id=8`);
  assert.equal(addDashboardScopeParams(`${route}?pharmacy_id=2&timesheet=55`, 2), `${route}?pharmacy_id=2&timesheet=55&workspace=internal`);
});

test('delegated pharmacy wins; missing authority and ambiguous management links fail closed', () => {
  assert.deepEqual(plain(workforcePageScope('?pharmacy_id=99', true, 5, 1)), { pharmacyId: 5, invalid: false });
  assert.deepEqual(plain(workforcePageScope('?pharmacy_id=5', true, null, 1)), { pharmacyId: null, invalid: true });
  for (const search of ['?pharmacy_id=1&pharmacy=2', '?pharmacy_id=5&pharmacy_id=5', '?pharmacy_id=1.2', '?pharmacy=0005', '?pharmacy=9007199254740993']) {
    assert.deepEqual(plain(workforcePageScope(search, false, null, 8)), { pharmacyId: null, invalid: true });
  }
});

test('timesheet checks use exact IDs; ambiguous, unmatched and undated checks never get guessed onto the first row', () => {
  const day1 = { date: '2026-11-18', session_id: 11, assignment_id: 91 };
  const day2 = { date: '2026-11-18', session_id: 12, assignment_id: 92 };
  const linked = { id: 1, work_date: day1.date, details: { session_id: 12, assignment_id: 92 }, decision: { decision: 'WAIVED' } };
  const mismatched = { id: 2, work_date: day1.date, details: { session_id: 11, assignment_id: 92 } };
  const datedOnly = { id: 3, work_date: day1.date, details: {}, decision: { decision: 'REOPENED' } };
  const undated = { id: 4, work_date: null, details: { session_id: 12 }, decision: { decision: 'RESOLVED' } };
  const differentDate = { id: 5, work_date: '2026-11-17', details: { session_id: 12 } };
  const result = placeTimesheetChecks([day1, day2], [linked, mismatched, datedOnly, undated, differentDate]);
  assert.equal(result.rows.has(timesheetDayKey(day1)), false);
  assert.deepEqual(plain(result.rows.get(timesheetDayKey(day2))), [linked]);
  assert.deepEqual(plain(result.dated.get(day1.date)), [mismatched, datedOnly]);
  assert.deepEqual(plain(result.dated.get(differentDate.work_date)), [differentDate]);
  assert.deepEqual(plain(result.undated), [undated]);
  assert.equal(result.cleared, 2);
});

test('weekly roster role groups retain each person by stable worker ID', () => {
  const members = [
    { worker_id: 7, role: 'ASSISTANT', worker_name: 'Alex' },
    { worker_id: 9, role: 'Pharmacist', worker_name: 'Alex' },
    { worker_id: 4, role: 'other', worker_name: 'Ayesha' },
  ];
  assert.deepEqual(plain(groupRosterStaff(members).map(group => [group.label, group.members.map(worker => worker.worker_id)])), [
    ['Pharmacists', [9]], ['Pharmacy assistants', [7]], ['Other team members', [4]],
  ]);
});
