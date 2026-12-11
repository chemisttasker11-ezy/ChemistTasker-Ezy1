import { beforeEach, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { copyLastCalendarWeek, getCalendarDraftRoster, previewCalendarDraftCopy, pharmacyCalendarToday, publishCalendarDrafts, reassignCalendarWorkNoteOccurrence } from './drafts';

const transport = vi.fn();
beforeEach(() => {
    transport.mockReset().mockImplementation(async () => new Response(
        JSON.stringify({ membership_ids: [2], roster_published: true }),
        { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => null, fetchImpl: transport });
});

it('scopes roster suggestions by pharmacy and local due time', async () => {
    expect(await getCalendarDraftRoster(7, { date: '2026-12-11', due_time: '09:30', requires_on_duty_pharmacist: true }))
        .toEqual({ membership_ids: [2], roster_published: true });
    const url = new URL(String(transport.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/v1/calendar-drafts/7/roster/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ date: '2026-12-11', due_time: '09:30', requires_on_duty_pharmacist: 'true' });
});

it('previews and copies the same day pair without publishing', async () => {
    const week = '2026-12-07';
    const day = { source_date: '2026-12-06', target_date: '2026-12-11' };
    await previewCalendarDraftCopy(7, week, undefined, day);
    const url = new URL(String(transport.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({ week, ...day });
    await copyLastCalendarWeek(7, week, day);
    expect(JSON.parse(String(transport.mock.calls[1][1].body))).toEqual({ week, ...day });
});

it('publishes reviewed revisions and separately reassigns one occurrence', async () => {
    const week = '2026-12-07';
    const items = [{ id: 2, revision: 4, confirm_roster_warning: true, reviewed_roster_warning: 'Check the published roster.' }, { id: 3, revision: 1 }];
    await publishCalendarDrafts(7, week, items);
    expect(JSON.parse(String(transport.mock.calls[0][1].body))).toEqual({ week, items });
    const fields = { occurrence_date: '2026-12-11', assignee_ids: [4] };
    await reassignCalendarWorkNoteOccurrence(9, fields);
    expect(new URL(String(transport.mock.calls[1][0])).pathname).toBe('/api/v1/work-notes/9/reassign-occurrence/');
    expect(JSON.parse(String(transport.mock.calls[1][1].body))).toEqual(fields);
});

it('anchors planner Today to each pharmacy across the Queensland–NSW midnight boundary', () => {
    const now = new Date('2026-12-10T13:30:00Z');
    expect(pharmacyCalendarToday('Australia/Brisbane', now).getDate()).toBe(10);
    expect(pharmacyCalendarToday('Australia/Sydney', now).getDate()).toBe(11);
});
