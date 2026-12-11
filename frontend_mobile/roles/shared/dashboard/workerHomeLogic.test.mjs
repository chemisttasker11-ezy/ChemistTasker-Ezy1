import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const result = {};
  vm.runInNewContext(outputText, {
    exports: result,
    require: (name) => {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
  });
  return result;
}

const { remainingWorkStartInstant, formatPharmacyWallMinute } = load('../../../../shared-core/src/domains/shifts/remainingWork.ts');
const {
  workerTab3, tab3Landing, bookedShiftOverview, bookedDayLabel, rosterShifts, canClockIn, isSoon, isRunning, startsIn, workerStep, explorerStep,
  myRequests, requestStatus, addressOf, rosterDateWindow, ownRosterAssignments,
} = load('./workerHomeLogic.ts');
const list = (rows, pick) => Array.from(rows, pick);

const now = new Date(2026, 10, 4, 10, 0); // Wed 4 Nov 2026, 10am

test('tab 3 follows the workspace: internal Roster, platform Invoices', () => {
  assert.equal(workerTab3('internal'), 'roster');
  assert.equal(workerTab3('platform'), 'invoice');
});

test('switching workspace on the tab-3 root lands on the new tab; everywhere else stays put', () => {
  assert.equal(tab3Landing('pharmacist', '/pharmacist/roster', 'internal', 'platform'), '/pharmacist/invoice');
  assert.equal(tab3Landing('pharmacist', '/pharmacist/invoice', 'platform', 'internal'), '/pharmacist/roster');
  assert.equal(tab3Landing('otherstaff', '/otherstaff/invoices', 'platform', 'internal'), '/otherstaff/roster');
  // Other tabs, inner screens (a draft invoice) and no-change renders never move.
  assert.equal(tab3Landing('pharmacist', '/pharmacist/dashboard', 'internal', 'platform'), null);
  assert.equal(tab3Landing('pharmacist', '/pharmacist/invoice/new', 'platform', 'internal'), null);
  assert.equal(tab3Landing('pharmacist', '/pharmacist/roster', 'internal', 'internal'), null);
  // Invoices opened from More while internal is not the tab, so a switch to platform keeps it.
  assert.equal(tab3Landing('pharmacist', '/pharmacist/invoice', 'internal', 'platform'), null);
  // Another persona's path is not this persona's tab.
  assert.equal(tab3Landing('otherstaff', '/pharmacist/roster', 'internal', 'platform'), null);
});

const occurrence = (date, startTime, endTime, displayTimezone = 'Australia/Sydney') =>
  ({ slotId: 2, date, startTime, endTime, displayTimezone, timezone: 'Australia/Brisbane' });
const booked = {
  id: 7,
  pharmacyDetail: { name: 'Harbour Pharmacy', streetAddress: '1 Quay St', suburb: 'Sydney', state: 'NSW', postcode: '2000' },
  roleNeeded: 'PHARMACIST',
  slots: [{ id: 2, date: '2026-11-01', startTime: '01:00', endTime: '04:00' }],
  assignedOccurrences: [
    occurrence('2026-11-03', '09:00', '17:00'), // ended yesterday in Sydney
    occurrence('2026-11-04', '09:00:43', '17:00'),
    occurrence('2026-11-06', '22:00', '06:00'),
  ],
};
const confirmedAt = new Date('2026-11-03T22:30:00Z'); // 9:30am AEDT on 4 Nov

test('the worker home uses exact assigned recurring dates and known pharmacy instants, not the template or device', () => {
  const { rows, timingUnavailable } = bookedShiftOverview([booked], confirmedAt, remainingWorkStartInstant);
  assert.equal(timingUnavailable, false);
  assert.deepEqual(list(rows, (row) => row.key), ['booked-7-2-2026-11-04', 'booked-7-2-2026-11-06']);
  assert.equal(rows[0].address, '1 Quay St, Sydney, NSW, 2000');
  assert.equal(rows[0].start.toISOString(), '2026-11-03T22:00:43.000Z');
  assert.equal(rows[1].end.toISOString(), '2026-11-06T19:00:00.000Z', 'overnight ends the next pharmacy day');
  assert.equal(isRunning(rows[0], confirmedAt), true);
  assert.equal(canClockIn(rows[0], confirmedAt), true);
  assert.match(bookedDayLabel(rows[0].date), /^Wed.*4 Nov/);
});

test('a legitimate booking stays discoverable but unverified timing never becomes a Next or Clock-in row', () => {
  const cases = [
    [occurrence('2026-11-04', '09:00', '17:00', null)],
    [{ ...occurrence('2026-11-04', '09:00', '17:00'), displayTimezone: undefined }],
    [occurrence('2026-11-04', '09:00', '17:00', 'Invalid/Site')],
    [occurrence('2027-04-04', '02:30', '06:00')], // Sydney fall-back fold, no frozen offset
    [occurrence('2027-10-03', '02:30', '06:00')], // Sydney spring-forward gap
    undefined, // older response supplies only a template
  ];
  for (const assignedOccurrences of cases) {
    const { rows, timingUnavailable } = bookedShiftOverview([{ ...booked, assignedOccurrences }], confirmedAt, remainingWorkStartInstant);
    assert.equal(rows.length, 0);
    assert.equal(timingUnavailable, true);
  }
  const authoritativeEmpty = bookedShiftOverview([{ ...booked, assignedOccurrences: [] }], confirmedAt, remainingWorkStartInstant);
  assert.equal(authoritativeEmpty.rows.length, 0, 'an empty current projection must not resurrect a template');
  assert.equal(authoritativeEmpty.timingUnavailable, false);

  const mixed = bookedShiftOverview([{ ...booked, assignedOccurrences: [...cases[0], booked.assignedOccurrences[2]] }], confirmedAt, remainingWorkStartInstant);
  assert.equal(mixed.rows.length, 1, 'an unknown date must not hide another verified date');
  assert.equal(mixed.timingUnavailable, true);
});

test('the worker home keeps a direct Confirmed route independent of the pending or time-sensitive hero', () => {
  const source = readFileSync(new URL('./WorkerHome.tsx', import.meta.url), 'utf8');
  assert.match(source, /bookedShiftOverview\(booked\.value, at, remainingWorkStartInstant\)/);
  assert.match(source, /<WorkerNextAction step=\{step\}[^\n]*\/>[\s\S]*?bookedTimingUnavailable[\s\S]*?action="View confirmed shifts"[^\n]*section=confirmed/);
  assert.match(source, /payment: offers\.length > 0/);
});

const rosterNow = new Date('2026-11-04T00:00Z');
const dateAtBrisbane = (time) => new Date(`2026-11-04T${time}:00+10:00`);
const assignment = (id, startsAt, endsAt, timezone = 'Australia/Brisbane', extra = {}) => ({
  id, slotDate: startsAt.slice(0, 10), requestTiming: { startsAt, endsAt, timezone }, ...extra,
});
const overview = (rows, at = rosterNow) => rosterShifts(rows, at, formatPharmacyWallMinute);

test('roster rows skip drafts and ended slots and carry no address', () => {
  const { rows } = overview([
    assignment(1, '2026-11-04T11:00:00+10:00', '2026-11-04T15:00:00+10:00', undefined, { shiftDetail: { id: 9, pharmacyName: 'Corner Chemist' } }),
    { id: 2, isUnpublished: true },
    { id: 4, coverReleasedAt: '2026-11-03T00:00:00Z' },
    assignment(3, '2026-11-03T09:00:00+10:00', '2026-11-03T17:00:00+10:00'),
  ]);
  assert.deepEqual(list(rows, (row) => row.key), ['roster-1']);
  assert.equal(rows[0].address, '');
  assert.equal(rows[0].shiftId, 9);
});

test('personal roster excludes colleagues and unknown owners, matching My roster ID forms', () => {
  const rows = [
    { id: 1, userId: 5 }, { id: 2, user_id: '5' }, { id: 3, user: 5 },
    { id: 4, user: { id: '5' } }, { id: 5, userDetail: { id: 5 } }, { id: 6, user_detail: { id: 5 } },
    { id: 7, userId: 8, user: 5 }, { id: 8 }, { id: 9, user: 8 },
    { id: 10, userId: null, user: 5 }, { id: 11, user: 0 },
  ];
  assert.deepEqual(list(ownRosterAssignments(rows, 5), row => row.id), [1, 2, 3, 4, 5, 6, 10]);
  for (const userId of [null, undefined, 0, -1, NaN, Infinity]) {
    assert.equal(ownRosterAssignments(rows, userId).length, 0);
  }
  const colleagues = rows.map(row => assignment(row.id, '2026-11-04T11:00:00+10:00', '2026-11-04T15:00:00+10:00', undefined, row));
  assert.equal(overview(ownRosterAssignments(colleagues, 99)).rows.length, 0, 'colleagues cannot trigger Clock in');
  assert.equal(overview(ownRosterAssignments(colleagues, 5)).rows.length, 7, 'own shifts stay visible');
});

test('clock in opens two hours before the start and closes at the end; the Now card takes 12 hours', () => {
  const { rows: [row] } = overview([assignment(1, '2026-11-04T11:30:00+10:00', '2026-11-04T15:00:00+10:00')]);
  assert.equal(canClockIn(row, rosterNow), true);
  assert.equal(canClockIn(row, dateAtBrisbane('09:00')), false);
  assert.equal(canClockIn(row, dateAtBrisbane('15:00')), false);
  assert.equal(isSoon(row, new Date('2026-11-03T23:30:00+10:00')), true);
  assert.equal(isSoon(row, new Date('2026-11-03T23:00:00+10:00')), false);
  assert.equal(startsIn(row.start, rosterNow), 'Starts in 2h');
  assert.equal(startsIn(row.start, dateAtBrisbane('11:00')), 'Starts in 30 min');
});

test('Brisbane 9 am is not eligible at 6:30 am, regardless of the phone zone or template', () => {
  const item = assignment(4, '2026-12-12T09:00:00+10:00', '2026-12-12T17:00:00+10:00', undefined,
    { slotDetail: { startTime: '08:00', endTime: '16:00' } });
  const at = new Date('2026-12-11T20:30Z');
  const { rows: [shift] } = overview([item], at);
  assert.equal(shift.start.toISOString(), '2026-12-11T23:00:00.000Z');
  assert.equal(shift.startTime, '09:00:00');
  assert.equal(canClockIn(shift, at), false);
  assert.equal(canClockIn(shift, new Date('2026-12-11T21:00Z')), true);
});

test('last night remains visible after midnight; NSW overnight ends at the server’s DST-adjusted instant', () => {
  for (const [item, at, end] of [
    [assignment(1, '2026-12-13T22:00:00+10:00', '2026-12-14T06:00:00+10:00'), '2026-12-14T00:30:00+10:00', '2026-12-13T20:00:00.000Z'],
    [assignment(2, '2026-10-03T22:00:00+10:00', '2026-10-04T06:00:00+11:00', 'Australia/Sydney'), '2026-10-04T00:30:00+10:00', '2026-10-03T19:00:00.000Z'],
  ]) {
    const { rows: [shift] } = overview([item], new Date(at));
    assert.equal(isRunning(shift, new Date(at)), true);
    assert.equal(shift.end.toISOString(), end);
    assert.equal(overview([item], new Date(end)).rows.length, 0);
  }
});

test('the seven-day range uses each pharmacy’s date, not UTC or the phone date', () => {
  const at = new Date('2026-12-11T13:15Z'); // Already Saturday in NSW, still Friday in Queensland.
  const result = overview([
    assignment(1, '2026-12-18T09:00:00+11:00', '2026-12-18T17:00:00+11:00', 'Australia/Sydney'),
    assignment(2, '2026-12-18T09:00:00+10:00', '2026-12-18T17:00:00+10:00'),
  ], at);
  assert.deepEqual(list(result.rows, shift => shift.key), ['roster-1']);
});

test('missing or inconsistent timing is reported without inventing times or hiding valid rows', () => {
  const at = new Date('2026-10-03T10:00Z');
  const items = [
    { id: 1, slotDate: '2026-10-04', slotDetail: { startTime: '09:00', endTime: '17:00' } },
    assignment(2, '2026-10-04T02:30:00+10:00', '2026-10-04T06:00:00+11:00', 'Australia/Sydney'),
    assignment(3, '2026-10-04T09:00:00+11:00', '2026-10-04T17:00:00+11:00', 'Australia/Sydney'),
  ];
  const result = overview(items, at);
  assert.equal(result.timingUnavailable, true);
  assert.deepEqual(list(result.rows, shift => shift.key), ['roster-3']);
});

test('worker next step: each trigger beats every later one, and a swap of any neighbours fails', () => {
  const none = { clockFailed: false, shiftsFailed: false, awaitingFailed: false, progressFailed: false, clockedIn: false, soon: false, payment: false, profile: false, upcoming: false, platform: true };
  const order = ['clockedIn', 'soon', 'payment', 'profile', 'upcoming'];
  for (let i = 0; i < order.length; i += 1) {
    const triggers = { ...none };
    for (const key of order.slice(i)) triggers[key] = true;
    assert.equal(workerStep(triggers), order[i], `${order[i]} wins over ${order.slice(i + 1).join(', ')}`);
  }
  assert.equal(workerStep(none), 'publish');
  assert.equal(workerStep({ ...none, platform: false }), 'availability');
});

test('failed sources require retry before any step whose priority depends on them', () => {
  const none = { clockFailed: false, shiftsFailed: false, awaitingFailed: false, progressFailed: false, clockedIn: false, soon: false, payment: false, profile: false, upcoming: false, platform: true };
  const order = ['clockFailed', 'clockedIn', 'shiftsFailed', 'soon', 'awaitingFailed', 'payment', 'progressFailed', 'profile', 'upcoming'];
  for (let i = 0; i < order.length; i += 1) {
    const triggers = { ...none };
    for (const key of order.slice(i)) triggers[key] = true;
    assert.equal(workerStep(triggers), order[i].endsWith('Failed') ? 'retry' : order[i], `${order[i]} takes precedence`);
  }
  for (const platform of [true, false]) {
    for (const failure of ['clockFailed', 'shiftsFailed', 'awaitingFailed', 'progressFailed']) {
      assert.equal(workerStep({ ...none, platform, [failure]: true }), 'retry', `${failure} must not offer availability`);
    }
  }
});

test('explorer next step: profile, then interests, then a first Talent Board post, else browse shifts', () => {
  const loaded = { onboardingFailed: false, postsFailed: false };
  assert.equal(explorerStep({ ...loaded, profile: true, interests: true, noPost: true }), 'profile');
  assert.equal(explorerStep({ ...loaded, profile: false, interests: true, noPost: true }), 'interests');
  assert.equal(explorerStep({ ...loaded, profile: false, interests: false, noPost: true }), 'talent');
  assert.equal(explorerStep({ ...loaded, profile: false, interests: false, noPost: false }), 'shifts');
});

test('explorer retries failed sources before dependent steps and keeps known higher-priority steps', () => {
  const none = { onboardingFailed: false, postsFailed: false, profile: false, interests: false, noPost: false };
  const order = ['onboardingFailed', 'profile', 'interests', 'postsFailed', 'noPost'];
  for (let i = 0; i < order.length; i += 1) {
    const triggers = { ...none };
    for (const key of order.slice(i)) triggers[key] = true;
    const expected = order[i].endsWith('Failed') ? 'retry' : order[i] === 'noPost' ? 'talent' : order[i];
    assert.equal(explorerStep(triggers), expected, `${order[i]} takes precedence`);
  }
  for (const noPost of [true, false]) {
    assert.equal(explorerStep({ ...none, onboardingFailed: true, noPost }), 'retry', 'unknown onboarding blocks Talent Board and Browse shifts');
  }
  assert.equal(explorerStep({ ...none, postsFailed: true }), 'retry', 'unknown posts block Browse shifts');
});

test('requests list only the worker’s own leave, newest first, in plain words', () => {
  const rows = myRequests(
    [{ id: 1, requestedBy: 5, pharmacyName: 'Corner Chemist', slotDate: '2026-11-06', startTime: '09:00', endTime: '13:00', status: 'PENDING', createdAt: '2026-11-02' }],
    [
      { id: 10, user: 5, leaveType: 'ANNUAL', status: 'APPROVED', dateApplied: '2026-11-03', startAt: '2026-11-08T09:00:00Z', pharmacyName: 'Harbour Pharmacy' },
      { id: 11, user: 8, leaveType: 'SICK', status: 'PENDING', dateApplied: '2026-11-04' }, // a teammate's, seen as a manager
      { id: 12, leaveType: 'SICK', status: 'PENDING', dateApplied: '2026-11-04' }, // owner unknown
    ],
    5,
  );
  assert.deepEqual(list(rows, (row) => `${row.title}: ${row.status}`), ['Annual leave: Approved', 'Shift request: Waiting']);
  assert.equal(rows[0].date, '2026-11-08T09:00:00Z');
  assert.equal(rows[0].pharmacyName, 'Harbour Pharmacy');
  assert.equal(rows[0].dateLabel, '');
  assert.equal(myRequests([], [{ id: 1, user: 5, slotDate: '2026-11-07', dateApplied: '2026-11-02' }], 5)[0].date, '2026-11-07');
  assert.equal(myRequests([], [{ id: 1, user: 5, dateApplied: '2026-11-02' }], 5)[0].date, '2026-11-02');
  assert.equal(myRequests([], [{ id: 1, user: 5, dateApplied: '2026-11-02' }], 5)[0].dateLabel, 'Applied ', 'application dates are not leave dates');
  assert.equal(myRequests([], [{ id: 1, user: 5 }], null).length, 0, 'no signed-in user, no rows');
  assert.equal(requestStatus('REJECTED'), 'Declined');
  assert.equal(requestStatus('AUTO_PUBLISHED'), 'Shared with the team');
});

test('address and roster dates', () => {
  assert.equal(addressOf({ suburb: 'Parramatta', state: 'NSW' }), 'Parramatta, NSW');
  assert.equal(addressOf(null), '');
  assert.deepEqual({ ...rosterDateWindow(new Date('2026-01-05T23:55Z')) }, { startDate: '2026-01-03', endDate: '2026-01-12' });
});

test('worker dashboard matches follow the active workspace and exclude Explorer fallback', () => {
  const { workerMatchSurface } = load('./workerHomeLogic.ts');
  const internal = { recommended_shifts: [{ id: 42 }] };
  const platform = { recommended_shifts: [{ id: 74 }] };
  assert.equal(workerMatchSurface('pharmacist', true, internal).title, 'Community matches');
  assert.equal(workerMatchSurface('pharmacist', true, internal).route, '/pharmacist/shifts?section=community');
  assert.deepEqual(workerMatchSurface('pharmacist', true, internal).shifts, internal.recommended_shifts);
  assert.equal(workerMatchSurface('pharmacist', false, platform).route, '/pharmacist/shifts?section=public');
  assert.deepEqual(workerMatchSurface('pharmacist', false, platform).shifts, platform.recommended_shifts);
  assert.equal(workerMatchSurface('otherstaff', true, null).shifts, undefined);
  assert.equal(workerMatchSurface('otherstaff', true, { ...platform, discoveryFallback: true }).shifts, undefined);
  assert.equal(workerMatchSurface('otherstaff', false, { ...platform, discoveryFallback: true }).shifts, undefined);
});
