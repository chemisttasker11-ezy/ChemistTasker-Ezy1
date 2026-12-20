type LocalTimeResolver = (local: string, timezone: string) => string | null;
type LocalMinuteFormatter = (instant: string, timezone: string) => string;
type Booking = {
  id: number;
  pharmacyName?: string | null;
  pharmacyDetail?: { name?: string | null } | null;
  assignedOccurrences?: readonly {
    slotId: number; date: string; startTime: string; endTime: string; displayTimezone?: string | null;
  }[] | null;
};
type PublishedRoster = {
  worker_id: number;
  total_shifts: number;
  shifts: readonly {
    assignment_id: number; pharmacy_id: number; pharmacy_name?: string; slot_date: string;
    start_time: string; end_time: string; cover_released_at?: string | null;
    request_timing?: { starts_at?: string; ends_at?: string; timezone?: string } | null;
  }[];
};
export type ScheduleRow = {
  key: string;
  bookingId?: number;
  pharmacy: string;
  date: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  start: number;
  end: number;
};
export type Schedule = { rows: ScheduleRow[]; incomplete: boolean };
const dayMs = 86_400_000;
const validClock = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const validInstant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
const positiveId = (id: number) => Number.isSafeInteger(id) && id > 0;

function dayStamp(day: string) {
  if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day)) return NaN;
  const stamp = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === day ? stamp : NaN;
}

function elapsedTime(instant: string | null | undefined) {
  return instant && validInstant.test(instant) ? Date.parse(instant) : NaN;
}

function normalizeClock(value: string) {
  return typeof value === "string" && validClock.test(value) ? (value.length === 5 ? value + ":00" : value) : null;
}

function finish(rows: ScheduleRow[], seen: Set<string>, row: ScheduleRow) {
  if (seen.has(row.key)) return;
  seen.add(row.key);
  rows.push(row);
}

function ordered(rows: ScheduleRow[]) {
  return rows.sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
}

function bookedTime(date: string, clock: string, zone: string, resolve: LocalTimeResolver) {
  const minute = elapsedTime(resolve(`${date}T${clock.slice(0, 5)}`, zone));
  return minute + Number(clock.slice(6)) * 1000;
}

/** Never turn a template, application or booking with unknown/site-ambiguous timing into a Next shift. */
export function bookedSchedule(bookings: readonly Booking[], resolve: LocalTimeResolver): Schedule {
  const rows: ScheduleRow[] = [];
  const seen = new Set<string>();
  let incomplete = false;
  for (const booking of bookings) {
    if (!positiveId(booking.id) || !Array.isArray(booking.assignedOccurrences) || !booking.assignedOccurrences.length) {
      incomplete = true;
      continue;
    }
    for (const item of booking.assignedOccurrences) {
      const date = item?.date;
      const stamp = dayStamp(date);
      const zone = item?.displayTimezone;
      const startTime = normalizeClock(item?.startTime);
      const endTime = normalizeClock(item?.endTime);
      if (!positiveId(item?.slotId) || !Number.isFinite(stamp) || !zone || !startTime || !endTime || startTime === endTime) {
        incomplete = true;
        continue;
      }
      const endDate = endTime < startTime ? new Date(stamp + dayMs).toISOString().slice(0, 10) : date;
      const start = bookedTime(date, startTime, zone, resolve);
      const end = bookedTime(endDate, endTime, zone, resolve);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
        incomplete = true;
        continue;
      }
      finish(rows, seen, { key: `booking-${booking.id}-${item.slotId}-${date}`, bookingId: booking.id,
        pharmacy: booking.pharmacyDetail?.name || booking.pharmacyName || "Pharmacy",
        date, startTime, endTime, timeZone: zone, start, end });
    }
  }
  return { rows: ordered(rows), incomplete };
}

/** The published-roster read is personal and excludes drafts; still confirm identity/scope before presenting it. */
export function publishedSchedule(result: unknown, workerId: number, pharmacyId: number, formatMinute: LocalMinuteFormatter): Schedule | null {
  if (!positiveId(workerId) || !positiveId(pharmacyId) || !result || typeof result !== "object") return null;
  const { worker_id, shifts, total_shifts } = result as PublishedRoster;
  if (worker_id !== workerId || !Array.isArray(shifts) || total_shifts !== shifts.length) return null;
  const rows: ScheduleRow[] = [];
  const seen = new Set<string>();
  let incomplete = false;
  for (const item of shifts) {
    if (item?.pharmacy_id !== pharmacyId || item.cover_released_at) continue;
    const date = item.slot_date;
    const stamp = dayStamp(date);
    const startTime = normalizeClock(item.start_time);
    const endTime = normalizeClock(item.end_time);
    const zone = item.request_timing?.timezone;
    const start = elapsedTime(item.request_timing?.starts_at);
    const end = elapsedTime(item.request_timing?.ends_at);
    if (!positiveId(item.assignment_id) || !Number.isFinite(stamp) || !zone || !startTime || !endTime ||
      startTime === endTime || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      incomplete = true;
      continue;
    }
    const endDate = endTime < startTime ? new Date(stamp + dayMs).toISOString().slice(0, 10) : date;
    if (formatMinute(new Date(start).toISOString(), zone) !== `${date}T${startTime.slice(0, 5)}` ||
      formatMinute(new Date(end).toISOString(), zone) !== `${endDate}T${endTime.slice(0, 5)}`) {
      incomplete = true;
      continue;
    }
    finish(rows, seen, { key: `roster-${item.assignment_id}`, pharmacy: item.pharmacy_name || "Pharmacy",
      date, startTime, endTime, timeZone: zone, start, end });
  }
  return { rows: ordered(rows), incomplete };
}

/** Broadly bound the published roster read without using the browser's local calendar or assuming a store zone. */
export function rosterDateWindow(now: number) {
  const day = (offset: number) => new Date(now + offset * dayMs).toISOString().slice(0, 10);
  return { start_date: day(-2), end_date: day(15) };
}

export function workerScheduleAt(schedule: Schedule, now: number, formatMinute: LocalMinuteFormatter) {
  const upcoming = schedule.rows.filter(row => row.end > now);
  const days = new Map<string, ScheduleRow[]>();
  const todayByZone = new Map<string, number>();
  for (const row of upcoming) {
    if (!todayByZone.has(row.timeZone)) {
      todayByZone.set(row.timeZone, dayStamp(formatMinute(new Date(now).toISOString(), row.timeZone).slice(0, 10)));
    }
    const daysAway = (dayStamp(row.date) - todayByZone.get(row.timeZone)!) / dayMs;
    if (!(daysAway >= 0 && daysAway < 7) && !(daysAway === -1 && row.start <= now && row.end > now)) continue;
    days.set(row.date, [...(days.get(row.date) ?? []), row]);
  }
  return { next: upcoming[0] ?? null, week: [...days].sort(([a], [b]) => a.localeCompare(b)) };
}

export function scheduleDateLabel(day: string) {
  return new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(dayStamp(day));
}
