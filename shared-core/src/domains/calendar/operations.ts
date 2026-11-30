import { fetchApi } from '../../transport/application';
import { buildQuery } from '../../utils/serialization';
import type { CalendarEventApi, WorkNoteApi } from '../../contracts/calendar';

export interface CalendarScopeApi {
  id: number; pharmacy_id: number; name: string; timezone: string;
  can_manage: boolean; can_write_notes: boolean; can_daily_overview: boolean;
  /** null means member/manager access; a list restricts outside readers to those working days. */
  working_dates: string[] | null;
}
export interface CalendarHistoryEntry {
  id: number; entity_type: 'event' | 'note' | 'completion'; entity_id: number;
  actor_id: number | null; action: string; created_at: string;
  before: Record<string, unknown>; after: Record<string, unknown>;
}
export interface CalendarHistoryPage { results: CalendarHistoryEntry[]; next_before: number | null }
export interface CalendarDailyOverview {
  pharmacy_id: number; date: string; timezone: string; available_worker_count: number;
  roster: { assignment_id: number; worker_id: number; worker_name: string; role: string;
    kind: 'STAFF_ROSTER' | 'CONFIRMED_BOOKING'; publication_status: string;
    start_at: string; end_at: string; timezone: string; released_for_cover: boolean;
    leave_ids: number[]; available_intervals: { start_at: string; end_at: string }[]; counts_as_staffing: boolean }[];
  approved_leave: { id: number; worker_id: number; worker_name: string; leave_type: string;
    start_at: string; end_at: string; staffing_decisions: Record<string, unknown>[] }[];
  cover: { id: number; status: string; work_date: string; original_assignment_id: number;
    filled_assignment_id: number | null; audience: string; shift_id: number; leave_id: number | null;
    start_at: string; end_at: string }[];
  events: CalendarEventApi[]; work_notes: WorkNoteApi[];
}
export function getCalendarScopes() { return fetchApi<CalendarScopeApi[]>('/calendar-scope/'); }
export function getCalendarDailyOverview(pharmacyId: number, date: string) {
  return fetchApi<CalendarDailyOverview>(`/calendar-daily/${buildQuery({ pharmacy_id: pharmacyId, date })}`);
}
export function getCalendarHistory(pharmacyId: number, before?: number) {
  return fetchApi<CalendarHistoryPage>(`/calendar-history/${buildQuery({ pharmacy_id: pharmacyId, before })}`);
}
