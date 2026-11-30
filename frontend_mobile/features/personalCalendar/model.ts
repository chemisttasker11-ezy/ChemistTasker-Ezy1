import type { CalendarBusyInterval, PersonalWorkSnapshot } from '@chemisttasker/shared-core';

export const MANAGED_EVENT_PREFIX = 'ChemistTasker managed work:';
export type CalendarWindow = { start: string; end: string };
export interface DeviceCalendar { id: string; title: string; writable: boolean; timeZone?: string }
export interface DeviceCalendarEvent {
  id: string; calendarId: string; start: string; end: string;
  marker?: string; free?: boolean; cancelled?: boolean; recurring?: boolean;
  allDayDates?: { start: string; end: string; timeZone: string };
}
export interface CalendarState {
  version: 1; accountId: number; deviceId: string; scopeId: string;
  consentId: string | null; enabled: boolean; exportEnabled: boolean; importEnabled: boolean;
  selectedCalendarIds: string[]; outputCalendarId: string | null;
  events: Record<string, string>; recoveryWindow: CalendarWindow | null;
  pendingConsent?: { consentId: string; expectedConsentId: string | null; exportEnabled: boolean; importEnabled: boolean; selectedCalendarIds: string[] };
  pendingDisconnect?: boolean; lastSyncAt?: string; lastError?: string;
}
export interface NativeCalendar {
  permission(): Promise<boolean>;
  requestPermission(): Promise<boolean>;
  calendars(): Promise<DeviceCalendar[]>;
  ensureOutputCalendar(scopeId: string, previousId: string | null): Promise<string>;
  events(calendarIds: string[], window: CalendarWindow): Promise<DeviceCalendarEvent[]>;
  event(id: string): Promise<DeviceCalendarEvent | null>;
  create(calendarId: string, details: { start: string; end: string; timeZone: string; marker: string }): Promise<string>;
  update(id: string, details: { start: string; end: string; timeZone: string; marker: string }): Promise<void>;
  remove(id: string, marker: string): Promise<void>;
}
export function synchronizationWindow(now: number): CalendarWindow {
  return { start: new Date(now - 7 * 86400000).toISOString(), end: new Date(now + 180 * 86400000).toISOString() };
}
export function combineWindow(a: CalendarWindow | null, b: CalendarWindow): CalendarWindow {
  return a ? { start: new Date(Math.min(Date.parse(a.start), Date.parse(b.start))).toISOString(),
    end: new Date(Math.max(Date.parse(a.end), Date.parse(b.end))).toISOString() } : b;
}
export function eventMarker(scopeId: string, key: string): string {
  return `${MANAGED_EVENT_PREFIX}${scopeId}:${key}`;
}
export function managedKey(event: DeviceCalendarEvent, scopeId: string): string | null {
  const prefix = `${MANAGED_EVENT_PREFIX}${scopeId}:`;
  const key = event.marker?.startsWith(prefix) ? event.marker.slice(prefix.length).trim() : '';
  return /^work-\d+-\d+$/.test(key) && !event.recurring ? key : null;
}
function midnight(day: string, zone: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('A calendar all-day date is invalid.');
  const desired = Date.parse(day+'T00:00:00Z');
  if (!Number.isFinite(desired) || new Date(desired).toISOString().slice(0,10) !== day) throw new Error('A calendar all-day date is invalid.');
  const formatter = new Intl.DateTimeFormat('en-AU', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let value = desired;
  for (let index=0; index<4; index++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
    value += desired-Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  if (Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second) !== desired) throw new Error('A calendar date cannot be resolved in its time zone.');
  return value;
}
/** OS recurrence expansion supplies occurrences; only merged UTC busy times leave the phone. */
export function privateBusyIntervals(events: DeviceCalendarEvent[], window: CalendarWindow): CalendarBusyInterval[] {
  const first = Date.parse(window.start), last = Date.parse(window.end);
  const intervals: [number,number][] = [];
  for (const event of events) {
    if (event.free || event.cancelled || event.marker?.startsWith(MANAGED_EVENT_PREFIX)) continue;
    const start = event.allDayDates ? midnight(event.allDayDates.start,event.allDayDates.timeZone) : Date.parse(event.start);
    const end = event.allDayDates ? midnight(event.allDayDates.end,event.allDayDates.timeZone) : Date.parse(event.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('A calendar event has an unreadable time. Your previous busy times were kept.');
    if (start < last && end > first) intervals.push([Math.max(first,start),Math.min(last,end)]);
  }
  intervals.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const merged: [number,number][] = [];
  for (const [start,end] of intervals) {
    if (merged.length && start <= merged[merged.length-1][1]) merged[merged.length-1][1] = Math.max(end,merged[merged.length-1][1]);
    else merged.push([start,end]);
  }
  if (merged.length>3000) throw new Error('Too many calendar intervals. Choose fewer calendars before synchronizing.');
  return merged.map(([start,end])=>({start_at:new Date(start).toISOString(),end_at:new Date(end).toISOString()}));
}
export function verifiedWork(snapshot: PersonalWorkSnapshot, accountId: number, window: CalendarWindow) {
  if (snapshot?.account_id !== accountId || snapshot.complete !== true || !Array.isArray(snapshot.work)
      || Date.parse(snapshot.start)!==Date.parse(window.start) || Date.parse(snapshot.end)!==Date.parse(window.end)) {
    throw new Error('Your work could not be verified for this account. Calendar entries were kept.');
  }
  const keys = new Set<string>();
  for (const row of snapshot.work) {
    if (!/^work-\d+-\d+$/.test(row.key) || keys.has(row.key) || !['BOOKING','ROSTER'].includes(row.kind)
        || !Number.isFinite(Date.parse(row.start_at)) || !Number.isFinite(Date.parse(row.end_at)) || Date.parse(row.end_at)<=Date.parse(row.start_at)
        || Date.parse(row.start_at)>=Date.parse(window.end) || Date.parse(row.end_at)<=Date.parse(window.start)) {
      throw new Error('An assigned work time needs review. Calendar entries were kept.');
    }
    new Intl.DateTimeFormat('en-AU',{timeZone:row.timezone});
    keys.add(row.key);
  }
  return snapshot.work;
}
