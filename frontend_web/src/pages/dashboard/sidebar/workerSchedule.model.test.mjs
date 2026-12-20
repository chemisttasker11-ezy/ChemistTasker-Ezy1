import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(file) {
  const exports = {};
  const src = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { exports, Date, Intl });
  return exports;
}
const { bookedSchedule, publishedSchedule, rosterDateWindow, workerScheduleAt } = load("./workerSchedule.model.ts");
const { remainingWorkStartInstant, formatPharmacyWallMinute } = load("../../../../../shared-core/src/domains/shifts/remainingWork.ts");

const booking = (id, date, startTime, endTime, displayTimezone = "Australia/Brisbane") => ({
  id, pharmacyName: "Test Pharmacy", assignedOccurrences: [{ slotId: 90, date, startTime, endTime, displayTimezone }],
});

test("ranks exact booked occurrences across store time zones and deduplicates repeated assignments", () => {
  const later = booking(1, "2027-01-12", "09:00", "17:00", "Australia/Brisbane");
  const earlier = booking(2, "2027-01-12", "09:00", "17:00", "Australia/Sydney");
  const read = bookedSchedule([later, earlier, earlier], remainingWorkStartInstant);
  assert.deepEqual(Array.from(read.rows, row => row.bookingId), [2, 1]);
  assert.equal(read.incomplete, false);
  assert.equal(workerScheduleAt(read, Date.parse("2027-01-11T00:00:00Z"), formatPharmacyWallMinute).next.bookingId, 2);
});

test("does not elevate recurring templates, unknown zones, nonexistent dates or a DST fold", () => {
  const read = bookedSchedule([
    { id: 1, slots: [{ id: 101, date: "2027-01-12", startTime: "09:00", endTime: "17:00" }] },
    booking(2, "2027-01-12", "09:00", "17:00", null),
    booking(3, "2027-02-31", "09:00", "17:00"),
    booking(4, "2027-04-04", "02:30", "05:00", "Australia/Sydney"),
  ], remainingWorkStartInstant);
  assert.equal(read.rows.length, 0);
  assert.equal(read.incomplete, true);
});

test("week uses each pharmacy's civil date and retains an overnight shift already in progress", () => {
  const read = bookedSchedule([
    booking(1, "2027-01-11", "23:00", "06:00"),
    booking(2, "2027-01-18", "09:00", "17:00"),
    booking(3, "2027-01-19", "09:00", "17:00"),
  ], remainingWorkStartInstant);
  const view = workerScheduleAt(read, Date.parse("2027-01-11T16:00:00Z"), formatPharmacyWallMinute);
  assert.equal(view.next.bookingId, 1);
  assert.deepEqual(Array.from(view.week, ([day]) => day), ["2027-01-11", "2027-01-18"]);
});

const rosterRow = {
  assignment_id: 4, pharmacy_id: 101, pharmacy_name: "Green Pharmacy",
  slot_date: "2027-01-12", start_time: "09:00", end_time: "17:00",
  request_timing: { timezone: "Australia/Brisbane", starts_at: "2027-01-12T09:00:00+10:00", ends_at: "2027-01-12T17:00:00+10:00" },
};
test("published roster rejects wrong worker, excludes sibling and released rows, resolves model in the pharmacy zone", () => {
  const result = { worker_id: 9, total_shifts: 3, shifts: [
    rosterRow, { ...rosterRow, assignment_id: 5, pharmacy_id: 102 },
    { ...rosterRow, assignment_id: 6, cover_released_at: "2027-01-10T08:00:00Z" },
  ] };
  assert.equal(publishedSchedule(result, 8, 101, formatPharmacyWallMinute), null);
  assert.equal(publishedSchedule({ ...result, shifts: [] }, 9, 101, formatPharmacyWallMinute), null);
  assert.equal(publishedSchedule({ worker_id: 9, shifts: [] }, 9, 101, formatPharmacyWallMinute), null);
  const read = publishedSchedule(result, 9, 101, formatPharmacyWallMinute);
  assert.deepEqual(Array.from(read.rows, row => row.key), ["roster-4"]);
  assert.equal(read.incomplete, false);
});

test("published roster needs explicit offset timestamps consistent with the scheduled wall times", () => {
  const shifts = [
    { ...rosterRow, request_timing: null },
    { ...rosterRow, request_timing: { ...rosterRow.request_timing, starts_at: "2027-01-12T09:00:00" } },
    { ...rosterRow, request_timing: { ...rosterRow.request_timing, starts_at: "2027-01-12T09:00:00+11:00" } },
  ];
  const read = publishedSchedule({ worker_id: 9, total_shifts: shifts.length, shifts }, 9, 101, formatPharmacyWallMinute);
  assert.equal(read.rows.length, 0);
  assert.equal(read.incomplete, true);
});

test("published roster request bounds are neutral to local machine timezone", () => {
  const range = rosterDateWindow(Date.parse("2027-01-11T23:00:00Z"));
  assert.equal(range.start_date, "2027-01-09");
  assert.equal(range.end_date, "2027-01-26");
});
