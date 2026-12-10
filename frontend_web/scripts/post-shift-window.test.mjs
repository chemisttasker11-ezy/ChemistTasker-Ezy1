import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

function load(file, modules, DateImpl = Date) {
  const module = { exports: {} };
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(output, { module, exports: module.exports, Date: DateImpl,
    require: name => { assert.ok(name in modules, `Unexpected import ${name}`); return modules[name]; } });
  return module.exports;
}

function harness() {
  let clock = '2026-01-31T13:30:00Z', cursor = 0;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
  }
  const state = [];
  const core = load('../../shared-core/src/domains/shifts/postingWindow.ts', {}, Clock);
  const remainingWork = load('../../shared-core/src/domains/shifts/remainingWork.ts', {}, Clock);
  const posting = load('../../shared-core/src/domains/shifts/postingDraft.ts', {
    './draftSlots': {}, './visibility': {}, './mappers': {},
    './commercialRates': load('../../shared-core/src/domains/shifts/commercialRates.ts', {}),
  });
  const react = {
    useState(initial) { const id = cursor++; if (!(id in state)) state[id] = typeof initial === 'function' ? initial() : initial;
      return [state[id], value => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useMemo: fn => fn(), useCallback: fn => fn, useEffect() {},
  };
  const { useShiftTimetable } = load('../shared/postShift/useShiftTimetable.ts', {
    react, dayjs, 'dayjs/plugin/utc': utc, '@chemisttasker/shared-core': { ...core, ...remainingWork,
      isValidShiftPostingTimeRange: posting.isValidShiftPostingTimeRange,
      expandShiftDraftSlots: () => [],
    },
    './helpers': { isValidDate: date => Number.isFinite(date?.getTime()),
      pharmacyHoursForDate: () => ({ startTime: '09:00', endTime: '17:00', closed: false }) },
  }, Clock);
  return {
    clock(value) { clock = value; },
    render(timezone = 'Australia/Perth', editingShiftId = null) { cursor = 0; return useShiftTimetable({
      selectedPharmacy: { id: 7, timezone }, editingShiftId, showSnackbar() {},
    }); },
  };
}

const calendarDay = date => date.toISOString().slice(0, 10);

test('web posting calendar uses the pharmacy day and approved six-month limit', () => {
  const app = harness();
  const perth = app.render();
  assert.equal(calendarDay(perth.minCalendarDate), '2026-01-31');
  assert.equal(calendarDay(perth.maxCalendarDate), '2026-07-31');
  const sydney = app.render('Australia/Sydney');
  assert.equal(calendarDay(sydney.minCalendarDate), '2026-02-01');
  assert.equal(calendarDay(sydney.maxCalendarDate), '2026-08-31');
});

test('recurrence extending into month six is accepted and a later month is refused without losing the draft', () => {
  const app = harness();
  const initial = app.render();
  initial.setSlotDate('2026-02-01'); initial.setIsRecurring(true);
  initial.setRecurringDays([1]); initial.setRecurringEndDate('2026-08-01');
  assert.equal(app.render().handleAddManualSlot(), false);
  assert.match(app.render().timetableError, /six months/);
  assert.equal(app.render().recurringEndDate, '2026-08-01');
  assert.equal(app.render().slots.length, 0);
  assert.equal(app.render('Australia/Sydney').handleAddManualSlot(), true);
  assert.equal(app.render('Australia/Sydney').slots[0].recurringEndDate, '2026-08-01');
});

test('a rerender after pharmacy midnight advances both posting boundaries', () => {
  const app = harness();
  app.clock('2026-01-31T12:59:00Z');
  assert.equal(app.render('Australia/Sydney').todayStart.format('YYYY-MM-DD'), '2026-01-31');
  app.clock('2026-01-31T13:01:00Z');
  const next = app.render('Australia/Sydney');
  assert.equal(next.todayStart.format('YYYY-MM-DD'), '2026-02-01');
  assert.equal(calendarDay(next.maxCalendarDate), '2026-08-31');
  assert.equal(calendarDay(next.safeCalendarDate), '2026-02-01');
});

test('selected-date controls retain negative past and beyond-window checks', () => {
  const app = harness();
  assert.equal(app.render().handleAddSelectedDate('2026-01-30'), false);
  assert.match(app.render().timetableError, /passed/);
  assert.equal(app.render().handleAddSelectedDate('2026-08-01'), false);
  assert.match(app.render().timetableError, /six months/);
  assert.equal(app.render().handleAddSelectedDate('2026-07-31'), true);
  assert.equal(app.render().slots.length, 1);
});

test('editing a date on Update Shift holds it in the protected editor until added or kept', () => {
  const app = harness();
  const slot = date => ({ date, startTime: '09:00', endTime: '17:00', isRecurring: false, recurringDays: [], recurringEndDate: '' });
  app.render('Australia/Perth', '77').setSlots([slot('2026-02-12'), slot('2026-02-13')]);
  app.render('Australia/Perth', '77').handleEditSlot(0);
  const open = app.render('Australia/Perth', '77');
  assert.equal(open.privateDateEdit?.original.date, '2026-02-12'); // Next and Update Shift refuse while this is set.
  assert.equal(open.selectedDates.length, 0); // Not parked in a calendar selection that submit ignores.
  open.keepOriginalDate();
  assert.equal(app.render('Australia/Perth', '77').slots.map(s => s.date).sort().join(), '2026-02-12,2026-02-13');
});
