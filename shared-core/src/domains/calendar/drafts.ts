import { fetchApi } from '../../transport/application';

export interface CalendarDraftFields {
    date: string;
    title: string;
    body: string;
    assignee_ids: number[];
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
