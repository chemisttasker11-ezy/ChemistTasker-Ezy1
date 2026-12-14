// Pharmacy-local calendar dates and wall times must not shift with the viewer's zone.
const calendar = new Intl.DateTimeFormat('en-AU', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function formatSlotDate(date?: string | null): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '';
  const value = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(value.getTime()) || !value.toISOString().startsWith(date)) return date;
  return calendar.format(value);
}

export function formatSlotClock(time?: string | null): string {
  if (!time) return '';
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(time);
  if (!match) return time;
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

type Slot = { date?: string | null; startTime?: string | null; endTime?: string | null; isAllDay?: boolean | null };

export function formatSlotHours({ startTime, endTime, isAllDay }: Slot): string {
  if (isAllDay) return 'All day';
  if (!startTime || !endTime) return 'Time not set';
  const minutes = (time: string) => {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 60 + minute;
  };
  const overnight = minutes(endTime) < minutes(startTime);
  return `${formatSlotClock(startTime)} – ${formatSlotClock(endTime)}${overnight ? ' (next day)' : ''}`;
}

export function formatSlotLabel(slot: Slot): string {
  return [formatSlotDate(slot.date), formatSlotHours(slot)].filter(Boolean).join(' · ');
}

export function pharmacyZoneLabel(zone: string): string {
  return zone?.replace(/^Australia\//, '').replace(/_/g, ' ') || '';
}
