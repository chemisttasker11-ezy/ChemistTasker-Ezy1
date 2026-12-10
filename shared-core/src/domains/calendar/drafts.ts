import { fetchApi } from '../../transport/application';

export interface CalendarDraftFields {
    date: string;
    title: string;
    body: string;
    assignee_ids: number[];
    checklist?: string[];
}

export interface CalendarDraft extends CalendarDraftFields {
    id: number;
    revision: number;
    blocker: string | null;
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

export function publishCalendarDrafts(pharmacy: number, week: string, items: Pick<CalendarDraft, 'id' | 'revision'>[]) {
    return fetchApi<{ published_note_ids: number[] }>(`${path(pharmacy)}publish/`, {
        method: 'POST', body: JSON.stringify({ week, items }),
    });
}

export function previewCalendarDraftCopy(pharmacy: number, week: string, signal?: AbortSignal) {
    return fetchApi<{ source_count: number; skips_repeats: boolean; limit: number }>(
        `${path(pharmacy)}copy-last-week/?${new URLSearchParams({ week })}`, { signal });
}

export function copyLastCalendarWeek(pharmacy: number, week: string) {
    return fetchApi<{ created_count: number; already_copied_count: number; skips_repeats: boolean }>(
        `${path(pharmacy)}copy-last-week/`, { method: 'POST', body: JSON.stringify({ week }) });
}

export interface CalendarDraftReadinessDay {
    date: string;
    total: number;
    unassigned: number;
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
