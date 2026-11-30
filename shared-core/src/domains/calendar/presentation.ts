import type { CalendarDailyOverview, CalendarHistoryEntry } from './operations';

export const calendarFieldLabel = (value: string) => value.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());

/** Plain text only; clients render it as text, never HTML. No authority is inferred here. */
export function calendarRecordedValue(value: unknown): string {
  if (value == null || value === '') return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.map(calendarRecordedValue).join('; ') : 'None';
  if (typeof value === 'object') return Object.entries(value).map(([key, entry]) => `${calendarFieldLabel(key)}: ${calendarRecordedValue(entry)}`).join('; ') || 'None';
  return String(value);
}

export function calendarAuditPresentation(entry: CalendarHistoryEntry) {
  const before = entry.before || {}, after = entry.after || {};
  const title = String(after.title || before.title || `${calendarFieldLabel(entry.entity_type)} ${entry.entity_id}`);
  const action = ({ create: 'Created', update: 'Updated', delete: 'Deleted', mark_done: 'Completed', mark_open: 'Reopened' } as Record<string, string>)[entry.action.toLowerCase()] || calendarFieldLabel(entry.action);
  return {
    heading: `${action}: ${title}`,
    actor: entry.actor_id == null ? 'System' : `Account ${entry.actor_id}`,
    values: [...new Set([...Object.keys(before), ...Object.keys(after)])].map(key => ({
      field: calendarFieldLabel(key), before: calendarRecordedValue(before[key]), after: calendarRecordedValue(after[key]),
    })),
  };
}

export function calendarZonedTime(value: string, timezone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  try { return new Intl.DateTimeFormat('en-AU', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }).format(date); }
  catch { return date.toISOString(); }
}

/** The API supplies availability and staffing counts. This function only labels them. */
export function calendarDailySections(data: CalendarDailyOverview) {
  const range = (start: string, end: string) => `${calendarZonedTime(start, data.timezone)} – ${calendarZonedTime(end, data.timezone)}`;
  return [
    { title: 'Roster and confirmed bookings', rows: data.roster.map(row => ({
      id: String(row.assignment_id), title: `${row.worker_name} · ${calendarFieldLabel(row.role)} · ${calendarFieldLabel(row.kind)}`,
      detail: [range(row.start_at, row.end_at), `Publication: ${calendarFieldLabel(row.publication_status)}`, `Counts toward staffing: ${row.counts_as_staffing ? 'Yes' : 'No'}`,
        `Available intervals: ${row.available_intervals.length ? row.available_intervals.map(slot => range(slot.start_at, slot.end_at)).join('; ') : 'None'}`,
        row.released_for_cover ? 'Released for cover' : '', row.leave_ids.length ? `Related leave: ${row.leave_ids.join(', ')}` : ''].filter(Boolean).join('\n'),
    })) },
    { title: 'Approved leave', rows: data.approved_leave.map(row => ({ id: String(row.id),
      title: `${row.worker_name} · ${calendarFieldLabel(row.leave_type)}`,
      detail: [range(row.start_at, row.end_at), `Staffing decisions: ${calendarRecordedValue(row.staffing_decisions)}`].join('\n'),
    })) },
    { title: 'Cover', rows: data.cover.map(row => ({ id: String(row.id),
      title: `${calendarFieldLabel(row.status)} · ${calendarFieldLabel(row.audience)}`,
      detail: [range(row.start_at, row.end_at), `Shift ${row.shift_id}; original assignment ${row.original_assignment_id}`,
        row.filled_assignment_id ? `Filled assignment: ${row.filled_assignment_id}` : 'No filled assignment', row.leave_id ? `Related leave: ${row.leave_id}` : ''].filter(Boolean).join('\n'),
    })) },
    { title: 'Events', rows: data.events.map(row => ({ id: String(row.id), title: row.title,
      detail: [row.all_day ? 'All day' : [row.start_time, row.end_time].filter(Boolean).join(' – '), row.description].filter(Boolean).join('\n'),
    })) },
    { title: 'Work notes', rows: data.work_notes.map(row => ({ id: String(row.id), title: row.title,
      detail: [calendarFieldLabel(row.status), row.body, row.is_general ? 'General note' : `Assigned: ${row.assignees.map(person => person.user_name).join(', ') || 'None'}`].filter(Boolean).join('\n'),
    })) },
  ];
}
