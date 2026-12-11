import type { rosterV2 } from "@chemisttasker/shared-core";

type Period = Awaited<ReturnType<typeof rosterV2.getPeriod>>;
type Dates = { today: string; dates: string[]; weeks: string[] };
const iso = (date: Date) => date.toISOString().slice(0, 10);
function civilDay(value: string, offset: number) {
  const day = new Date(`${value}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + offset);
  return day;
}

/** Day keys are pharmacy civil dates, not browser-local days or elapsed 24-hour intervals. */
export function rosterOutlookDates(now: Date, timezone: string | null): Dates | null {
  if (!timezone) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-AU", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    const get = (name: string) => parts.find((part) => part.type === name)?.value;
    const today = `${get("year")}-${get("month")}-${get("day")}`;
    const dates = Array.from({ length: 7 }, (_, index) => iso(civilDay(today, index)));
    // Include the previous roster day to surface overnight work that crosses midnight.
    const weeks = Array.from(new Set([iso(civilDay(today, -1)), ...dates].map((value) => {
      const day = civilDay(value, 0);
      return iso(civilDay(value, -((day.getUTCDay() + 6) % 7)));
    })));
    return { today, dates, weeks };
  } catch {
    return null;
  }
}

const slotKey = (row: { slot_id: number; date: string }) => `${row.slot_id}:${row.date}`;
const wallTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(value);
const overnight = (row: { start_time: string; end_time: string }) =>
  wallTime(row.start_time) && wallTime(row.end_time) && row.end_time.slice(0, 5) < row.start_time.slice(0, 5);
export function rosterOutlook(pharmacyId: number, dates: Dates, periods: readonly Period[]) {
  const byWeek = new Map(periods.map((period) => [period?.week_start, period]));
  if (byWeek.size !== dates.weeks.length || periods.length !== dates.weeks.length ||
    !dates.weeks.every((week) => {
      const period = byWeek.get(week);
      return period?.pharmacy_id === pharmacyId && period.week_end === iso(civilDay(week, 6)) &&
        ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(period.status) &&
        Array.isArray(period.assignments) && Array.isArray(period.vacant_slots);
    })) return null;

  const previous = iso(civilDay(dates.today, -1));
  const activeDates = new Set([previous, ...dates.dates]);
  const assignmentRows = new Map<number, {
    row: Period["assignments"][number]; publication: Period["status"]; removed: boolean;
  }>();
  const open = new Set<string>();
  for (const period of periods) {
    const removed = new Set((period.removed_member_work ?? []).map((row) => row.assignment_id));
    for (const row of period.assignments) {
      if (row?.is_rostered !== true || row.cover_released_at || !activeDates.has(row.date) ||
          row.date < period.week_start || row.date > period.week_end) continue;
      assignmentRows.set(row.id, { row, publication: period.status, removed: removed.has(row.id) });
    }
    for (const row of period.vacant_slots) {
      // The manager grid also contains marketplace vacancies. A vacancy is an
      // editable internal roster slot only; do not call every open listing a roster gap.
      if (row?.editable === true && dates.dates.includes(row.date) &&
          row.date >= period.week_start && row.date <= period.week_end) open.add(slotKey(row));
    }
  }

  const covered = new Set<string>();
  const todayRows = [];
  for (const { row, publication, removed } of assignmentRows.values()) {
    const published = publication === "PUBLISHED" && !row.is_unpublished;
    if (!removed) covered.add(slotKey(row));
    if (row.date !== dates.today && !(row.date === previous && overnight(row))) continue;
    todayRows.push({
      id: row.id,
      name: row.worker_name || "Staff member",
      role: row.role_needed,
      start: row.start_time,
      end: row.end_time,
      carryOver: row.date === previous,
      status: removed ? "Cover needs review" : published ? "Rostered" :
        publication === "ARCHIVED" ? "Archived roster" : "Not published",
    });
  }
  todayRows.sort((a, b) => Number(b.carryOver) - Number(a.carryOver) || String(a.start).localeCompare(String(b.start)));
  const days = dates.dates.map((date) => ({
    date,
    rostered: [...covered].filter((key) => key.endsWith(`:${date}`)).length,
    open: [...open].filter((key) => key.endsWith(`:${date}`) && !covered.has(key)).length,
  }));
  return { todayRows, days };
}

export function rosterTime(value: string) {
  return wallTime(value) ? value.slice(0, 5) : "Time unavailable";
}
