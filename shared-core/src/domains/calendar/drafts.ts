import { fetchApi } from '../../transport/application';

export interface CalendarDraftFields {
    date: string;
    title: string;
    body: string;
    assignee_ids: number[];
    checklist?: string[];
    due_time?: string | null;
    recurrence?: { freq: 'DAILY' | 'WEEKLY' | 'MONTHLY'; interval?: number; until_date?: string; byweekday?: number[] } | null;
    notify_on_shift_start?: boolean;
    requires_on_duty_pharmacist?: boolean;
}

export interface CalendarDraft extends CalendarDraftFields {
    id: number;
    revision: number;
    blocker: string | null;
    roster_status?: 'on_duty' | 'off_duty' | 'roster_missing' | null;
    roster_warning?: string | null;
}

const path = (pharmacy: number) => `/calendar-drafts/${pharmacy}/`;

export async function getCalendarDrafts(pharmacy: number, week: string, signal?: AbortSignal) {
    const response = await fetchApi<{ items: CalendarDraft[]; has_more: boolean }>(`${path(pharmacy)}?${new URLSearchParams({ week })}`, { signal });
    if (!Array.isArray(response?.items)) throw new Error('Calendar drafts response unavailable.');
    return response;
}

export function createCalendarDraft(pharmacy: number, fields: CalendarDraftFields) {
    return fetchApi<CalendarDraft>(path(pharmacy), { method: 'POST', body: JSON.stringify(fields) });
}

export function updateCalendarDraft(pharmacy: number, id: number, fields: CalendarDraftFields & { revision: number }) {
    return fetchApi<CalendarDraft>(`${path(pharmacy)}${id}/`, { method: 'PUT', body: JSON.stringify(fields) });
}

export function deleteCalendarDraft(pharmacy: number, id: number, revision: number) {
    return fetchApi<void>(`${path(pharmacy)}${id}/?${new URLSearchParams({ revision: String(revision) })}`, { method: 'DELETE' });
}

export function publishCalendarDrafts(pharmacy: number, week: string, items: (Pick<CalendarDraft, 'id' | 'revision'> & { confirm_roster_warning?: boolean; reviewed_roster_warning?: string })[]) {
    return fetchApi<{ published_note_ids: number[] }>(`${path(pharmacy)}publish/`, {
        method: 'POST', body: JSON.stringify({ week, items }),
    });
}

export async function getCalendarDraftRoster(pharmacy: number, fields: { date: string; due_time?: string | null; requires_on_duty_pharmacist?: boolean }, signal?: AbortSignal) {
    const query = new URLSearchParams({ date: fields.date });
    if (fields.due_time) query.set('due_time', fields.due_time);
    if (fields.requires_on_duty_pharmacist) query.set('requires_on_duty_pharmacist', 'true');
    const response = await fetchApi<{ membership_ids: number[]; roster_published: boolean }>(`${path(pharmacy)}roster/?${query}`, { signal });
    if (!Array.isArray(response?.membership_ids)) throw new Error('Roster suggestions unavailable.');
    return response;
}

export interface CalendarDraftCopyDay {
    source_date: string;
    target_date: string;
}

export function previewCalendarDraftCopy(pharmacy: number, week: string, signal?: AbortSignal, day?: CalendarDraftCopyDay) {
    return fetchApi<{ source_count: number; skips_repeats: boolean; limit: number }>(
        `${path(pharmacy)}copy-last-week/?${new URLSearchParams({ week, ...day })}`, { signal });
}

export function copyLastCalendarWeek(pharmacy: number, week: string, day?: CalendarDraftCopyDay) {
    return fetchApi<{ created_count: number; already_copied_count: number; skips_repeats: boolean }>(
        `${path(pharmacy)}copy-last-week/`, { method: 'POST', body: JSON.stringify({ week, ...day }) });
}

export interface CalendarDraftReadinessDay {
    date: string;
    total: number;
    unassigned: number;
    roster_unconfirmed?: number;
}

export async function getCalendarDraftReadiness(pharmacy: number, month: string, signal?: AbortSignal) {
    const response = await fetchApi<{ month: string; days: CalendarDraftReadinessDay[] }>(
        `${path(pharmacy)}readiness/?${new URLSearchParams({ month })}`, { signal });
    if (!Array.isArray(response?.days)) throw new Error('Calendar readiness response unavailable.');
    return response;
}

export interface CalendarTaskStarter {
    id: number;
    title: string;
    body: string;
}

export async function getCalendarTaskStarters(pharmacy: number, signal?: AbortSignal) {
    const response = await fetchApi<{ items: CalendarTaskStarter[]; has_more: boolean }>(
        `${path(pharmacy)}starters/`, { signal });
    if (!Array.isArray(response?.items)) throw new Error('Task starters response unavailable.');
    return response;
}

export function createCalendarTaskStarter(pharmacy: number, fields: { title: string; body?: string }) {
    return fetchApi<CalendarTaskStarter>(`${path(pharmacy)}starters/`, { method: 'POST', body: JSON.stringify(fields) });
}

export function deleteCalendarTaskStarter(pharmacy: number, id: number) {
    return fetchApi<void>(`${path(pharmacy)}starters/${id}/`, { method: 'DELETE' });
}

export interface CalendarWeekSummary {
    week: string;
    drafts_open: number;
    drafts_unassigned: number;
    notes: number;
    notes_completed: number;
    notes_open: number;
    notes_signed_off: number;
    excludes_recurring: boolean;
}

export async function getCalendarWeekSummary(pharmacy: number, week: string, signal?: AbortSignal) {
    const response = await fetchApi<CalendarWeekSummary>(`${path(pharmacy)}summary/?${new URLSearchParams({ week })}`, { signal });
    if (typeof response?.notes !== 'number') throw new Error('Calendar summary response unavailable.');
    return response;
}

export function signOffCalendarWorkNote(pharmacy: number, noteId: number) {
    return fetchApi<{ note_id: number; signed_off_at: string; signed_off_by: string }>(
        `${path(pharmacy)}sign-off/`, { method: 'POST', body: JSON.stringify({ note_id: noteId }) });
}

export function reassignCalendarWorkNoteOccurrence(
    noteId: number | string,
    fields: { occurrence_date: string; assignee_ids: number[]; confirm_roster_warning?: boolean; reviewed_roster_warning?: string },
    signal?: AbortSignal,
) {
    return fetchApi<import('../../contracts/calendar').WorkNoteApi>(
        `/work-notes/${noteId}/reassign-occurrence/`, { method: 'POST', signal, body: JSON.stringify(fields) },
    );
}

/** Convert an instant to a date-only picker value for the pharmacy, not the device. */
export function pharmacyCalendarToday(timezone: string, now = new Date()): Date {
    if (!timezone) return now;
    try {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
            timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric',
        }).formatToParts(now).map(({ type, value }) => [type, value]));
        return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12);
    } catch {
        return now;
    }
}
