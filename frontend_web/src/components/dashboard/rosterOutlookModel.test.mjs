import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("./rosterOutlookModel.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
new Function("exports", output)(exports);
const { rosterOutlookDates, rosterOutlook, rosterTime } = exports;

const clock = new Date("2026-10-04T13:30:00Z");
const dates = rosterOutlookDates(clock, "Australia/Sydney");
const period = (week_start, week_end, assignments = [], vacant_slots = [], extra = {}) => ({
  pharmacy_id: 101, week_start, week_end, status: "PUBLISHED", assignments, vacant_slots, ...extra,
});
const assignment = (id, date, extra = {}) => ({
  id, slot_id: id, date, start_time: "07:30:00", end_time: "17:00:00", worker_name: "Morgan", role_needed: "PHARMACIST",
  is_rostered: true, is_unpublished: false, ...extra,
});
const slot = (slot_id, date, editable = true) => ({ slot_id, date, editable });

test("returns seven pharmacy-local dates through a client/site midnight split", () => {
  assert.equal(dates.today, "2026-10-05");
  assert.deepEqual(dates.weeks, ["2026-09-28", "2026-10-05"]);
  assert.deepEqual(dates.dates, [
    "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11",
  ]);
  assert.equal(rosterOutlookDates(clock, "Australia/Brisbane").today, "2026-10-04");
  assert.equal(rosterOutlookDates(clock, null), null);
  assert.equal(rosterOutlookDates(clock, "Not/AZone"), null);
});

test("shows carry-over, unpublished and removed records without presenting them as live attendance", () => {
  const previous = period("2026-09-28", "2026-10-04",
    [assignment(1, "2026-10-04", { start_time: "23:00:00", end_time: "08:00:00" }), assignment(2, "2026-10-04")]);
  const next = period("2026-10-05", "2026-10-11", [
    assignment(3, "2026-10-05"),
    assignment(4, "2026-10-05", { is_unpublished: true }),
    assignment(5, "2026-10-05", { cover_released_at: "2026-10-03T00:00:00Z" }),
    assignment(6, "2026-10-05"),
    assignment(7, "2026-10-05", { is_rostered: false }),
    assignment(8, "2026-10-06"),
  ], [
    slot(3, "2026-10-05"), slot(5, "2026-10-05"), slot(5, "2026-10-05"),
    slot(9, "2026-10-05", false), slot(11, "2026-10-06"),
    slot(12, "2026-09-01"),
  ], { removed_member_work: [{ assignment_id: 6 }] });
  const result = rosterOutlook(101, dates, [previous, next]);
  assert.deepEqual(result.todayRows.map(({ id, status, carryOver }) => [id, status, carryOver]), [
    [1, "Rostered", true], [3, "Rostered", false], [4, "Not published", false], [6, "Cover needs review", false],
  ]);
  assert.deepEqual(result.days.slice(0, 2), [
    { date: "2026-10-05", rostered: 2, open: 1 }, { date: "2026-10-06", rostered: 1, open: 1 },
  ]);
  assert.equal(rosterTime("02:00:00"), "02:00");
  assert.equal(rosterTime("broken"), "Time unavailable");
});

test("missing, mismatched and malformed periods are unavailable, not zero", () => {
  const previous = period("2026-09-28", "2026-10-04");
  const next = period("2026-10-05", "2026-10-11");
  assert.equal(rosterOutlook(101, dates, [previous]), null);
  assert.equal(rosterOutlook(101, dates, [previous, { ...next, pharmacy_id: 102 }]), null);
  assert.equal(rosterOutlook(101, dates, [previous, { ...next, vacant_slots: null }]), null);
  assert.equal(rosterOutlook(101, dates, [previous, next]).days.every(day => day.rostered === 0 && day.open === 0), true);
});
