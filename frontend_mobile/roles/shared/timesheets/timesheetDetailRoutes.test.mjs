import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
test('worker and manager timesheet routes share a native detail implementation but not actions', () => {
  const manager = read('../../../app/workforce-timesheets/[id].tsx');
  const worker = read('../../../app/my-hours/[id].tsx');
  const detail = read('./TimesheetDetailScreen.tsx');
  const managerList = read('../../../app/workforce-timesheets.tsx');
  const workerList = read('../../../app/my-hours.tsx');
  assert.match(manager, /managerMode=\{true\}/);
  assert.match(worker, /managerMode=\{false\}/);
  assert.match(managerList, /\/workforce-timesheets\/\$\{row\.id\}/);
  assert.match(workerList, /\/my-hours\/\$\{row\.id\}/);
  assert.match(detail, /getTimesheet\(timesheetId, managerMode \? undefined : \{ ownOnly: true \}\)/);
  assert.match(detail, /effective_blocking_checks/);
  assert.match(detail, /canApproveTimesheet\(data, periodLocked\)/);
  assert.match(detail, /managerCanChange && !sourceRequired/);
  assert.match(detail, /isSourceCorrectionRequired\(check\)/);
  assert.match(detail, /workforce\.addMissingPunch/);
  assert.match(detail, /session_id: sessionId, event_type: eventType, occurred_at_local: when/);
  assert.match(detail, /workforce\.addTimesheetComment/);
  assert.match(detail, /workerVisible/);
  assert.match(detail, /TimesheetAdjustTimesSheet/);
  assert.match(detail, /managerCanChange && data\.status !== 'APPROVED'/);
  const adjustment = read('./TimesheetAdjustTimesSheet.tsx');
  assert.match(adjustment, /attendance\.getManagerTimeline/);
  assert.match(adjustment, /attendance\.correct/);
  assert.match(adjustment, /workforce\.recalculateTimesheet/);
  assert.match(adjustment, /correctionValidation/);
  assert.match(adjustment, /finally\s*\{/);
  assert.match(adjustment, /Partially saved attendance/);
  assert.match(adjustment, /Recalculation required/);
  assert.match(detail, /hasCapability\('MANAGE_ROSTER'/);
  assert.match(detail, /data\?\.period_status === 'LOCKED'/);
  assert.match(detail, /managerAllowed && !periodLocked/);
  assert.match(detail, /!data\.snapshot/);
});

test('timesheet screen never reuses another signed-in account data or late write results', () => {
  const detail = read('./TimesheetDetailScreen.tsx');
  assert.match(detail, /const accountKey = user \? String\(user\.id \?\? user\.email/);
  assert.match(detail, /currentAccountRef\.current === requestedAccount/);
  assert.match(detail, /writeRequest === writeGeneration\.current/);
  assert.match(detail, /setData\(null\)/);
  assert.match(detail, /setMissingPunchCheck\(null\)/);
  assert.match(detail, /if \(!current\(\)\) return false/);
});
