import type { UserAvailability, UserAvailabilityApi, UserAvailabilityPayload } from '../../types';

type SavedAvailability = Partial<UserAvailability & UserAvailabilityApi>;

export const availabilityToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

function calendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export const isSavedDateOff = (entry: SavedAvailability) =>
  (entry.isUnavailable ?? entry.is_unavailable) === true;

export function availabilityDateOffValues(date: string, today = availabilityToday()): UserAvailabilityPayload {
  if (!calendarDate(date) || date < today) throw new Error('Choose today or a future date off.');
  return { date, start_time: '00:00', end_time: '23:59', is_all_day: true, is_unavailable: true,
    is_recurring: false, recurring_days: [], recurring_end_date: null, notify_new_shifts: false, notes: '' };
}

function datesForEntry(entry: SavedAvailability, today: string) {
  const start = entry.date;
  if (!calendarDate(start) || isSavedDateOff(entry)) return [];
  const days = entry.recurringDays ?? entry.recurring_days;
  const end = entry.recurringEndDate ?? entry.recurring_end_date;
  if (!(entry.isRecurring ?? entry.is_recurring) || !Array.isArray(days) || !days.length || !calendarDate(end)) {
    return start >= today ? [start] : [];
  }
  const dates: string[] = [];
  const cursor = new Date(`${start > today ? start : today}T12:00:00Z`);
  for (let count = 0; cursor.toISOString().slice(0, 10) <= end && count < 366; count++) {
    if (days.includes(cursor.getUTCDay())) dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/** Explicit copy into a new/editing Talent draft. Existing published posts never consult this projection. */
export function availabilityPitchSnapshot(entries: readonly SavedAvailability[], {
  today = availabilityToday(), includeNotes = true,
}: { today?: string; includeNotes?: boolean } = {}) {
  const datesOff = new Set(entries.filter(isSavedDateOff).map(entry => entry.date));
  return entries.flatMap(entry => datesForEntry(entry, today).flatMap(date => {
    if (datesOff.has(date)) return [];
    const startTime = entry.startTime || entry.start_time || '09:00';
    const endTime = entry.endTime || entry.end_time || '17:00';
    const isAllDay = Boolean(entry.isAllDay ?? entry.is_all_day);
    if (!isAllDay && endTime <= startTime && !/^00:00(?::00)?$/.test(endTime)) {
      const next = new Date(`${date}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
      if (datesOff.has(next.toISOString().slice(0, 10))) return [];
    }
    return [{ date, startTime, endTime, isAllDay, notes: includeNotes ? entry.notes || '' : '' }];
  }));
}
