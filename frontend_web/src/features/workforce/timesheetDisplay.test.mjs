import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approveButtonLabel, formatHours, timesheetStatus, plural } from './timesheetDisplay.ts';

for (const file of [
  './TimesheetDetailDrawer.tsx',
  '../../../../frontend_mobile/roles/shared/timesheets/TimesheetDetailScreen.tsx',
]) {
  test(`${file}: daily comparison displays clipped work bounds`, () => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(source.includes('day.worked_start'));
    assert.ok(source.includes('day.worked_end'));
    assert.ok(source.includes("day.worked_start === undefined ? 'Punches' : 'Counted time'"));
  });

  test(`${file}: each TFN cover flag keeps its own reason and sends the reviewed revision`, () => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bcoverReason\b/);
    assert.match(source, /coverReasons\[flag\.session_id\]/);
    assert.match(source, /includeCoverInPayroll\(timesheetId, flag\.session_id, [^;]*data\.revision_number/);
  });

  test(`${file}: a carried row exposes scoped period recovery instead of a dead end`, () => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /day\.recovery_timesheet_id === null \?/);
    assert.match(source, /day\.recovery_blocking_periods\.map/);
    assert.match(source, /correctTimesheetPeriod\(periodRecovery\.id, periodReason\.trim\(\)\)/);
    assert.match(source, /openTimesheetPeriod\(data\.pharmacy\.id, recoveryStart, recoveryEnd\)/);
    assert.ok(source.includes('Open roster-date period'));
    assert.ok(source.includes('Message worker'));
    assert.match(source, /removeCoverFromPayroll\(timesheetId, flag\.session_id, [^;]*data\.revision_number/);
  });
}

test('formatHours formats attendance minutes into hours and minutes display', () => {
  assert.equal(formatHours(505), '8 h 25 min');
  assert.equal(formatHours(425), '7 h 05 min');
  assert.equal(formatHours(450), '7 h 30 min');
  assert.equal(formatHours(0), '0 h 00 min');
  assert.equal(formatHours(60), '1 h 00 min');
  assert.equal(formatHours(75), '1 h 15 min');
});

test('formatHours formats negative minutes with leading sign', () => {
  assert.equal(formatHours(-45), '-0 h 45 min');
  assert.equal(formatHours(-75), '-1 h 15 min');
});

test('formatHours handles nullish, non-numeric and non-finite values with em-dash', () => {
  assert.equal(formatHours(null), '—');
  assert.equal(formatHours(undefined), '—');
  assert.equal(formatHours(NaN), '—');
  assert.equal(formatHours(Infinity), '—');
  assert.equal(formatHours(-Infinity), '—');
});

test('approveButtonLabel formats approval label using worked minutes', () => {
  // D4 / A4: reviewed 0 / worked 425 -> "Approve 7 h 05 min"
  assert.equal(approveButtonLabel(425), 'Approve 7 h 05 min');
  assert.equal(approveButtonLabel({ worked_minutes: 425, reviewed_minutes: 0 }), 'Approve 7 h 05 min');
  assert.equal(approveButtonLabel({ worked_minutes: 505, reviewed_minutes: 450 }), 'Approve 8 h 25 min');
  assert.equal(approveButtonLabel(0), 'Approve 0 h 00 min');
  assert.equal(approveButtonLabel({ worked_minutes: 0, reviewed_minutes: 0 }), 'Approve 0 h 00 min');
  assert.equal(approveButtonLabel(null), 'Approve —');
  assert.equal(approveButtonLabel(undefined), 'Approve —');
  assert.equal(approveButtonLabel({ worked_minutes: null }), 'Approve —');
});

test('timesheetStatus resolves known and unknown status displays', () => {
  assert.deepEqual(timesheetStatus('OPEN'), {
    label: 'Open',
    tone: 'neutral',
    hint: 'Still collecting attendance for this period.',
  });
  assert.deepEqual(timesheetStatus('NEEDS_REVIEW'), {
    label: 'Needs review',
    tone: 'amber',
    hint: 'Has checks to resolve before it can be approved.',
  });
  assert.deepEqual(timesheetStatus('APPROVED'), {
    label: 'Approved',
    tone: 'green',
    hint: 'Hours approved for this revision.',
  });
  assert.deepEqual(timesheetStatus('CUSTOM_STATUS'), {
    label: 'custom status',
    tone: 'neutral',
    hint: '',
  });
});

test('plural formats count with correct noun suffix', () => {
  assert.equal(plural(1, 'check'), '1 check');
  assert.equal(plural(2, 'check'), '2 checks');
  assert.equal(plural(0, 'day'), '0 days');
  assert.equal(plural(1, 'box', 'boxes'), '1 box');
  assert.equal(plural(3, 'box', 'boxes'), '3 boxes');
});
