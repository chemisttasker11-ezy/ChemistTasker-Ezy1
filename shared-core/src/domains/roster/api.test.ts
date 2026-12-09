import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { fetchRosterWorkerAssignments, fetchWorkerShiftRequestsService, rosterV2, deleteRosterAssignmentService, deleteRosterShiftService, escalateRosterShiftService, fetchOwnerOpenShifts, createShiftAndAssignService, fetchRosterOwnerMembersService } from './api';
import { approveWorkerShiftRequestService, rejectWorkerShiftRequestService, approveLeaveRequestService, rejectLeaveRequestService } from '../shiftRequests/api';

let mockedFetch: ReturnType<typeof vi.fn>;
const success = (value: unknown) => new Response(JSON.stringify(value), {
    status: 200, headers: { 'content-type': 'application/json' },
});
const lastCall = () => mockedFetch.mock.calls.at(-1) as [URL, RequestInit];
const requestBody = () => JSON.parse(String(lastCall()[1].body));

beforeEach(() => {
    mockedFetch = vi.fn(async () => success({ period_id: 101 }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'token', fetchImpl: mockedFetch });
});

describe('roster V2 shared wire parity', () => {
    it('preserves exact report GET scope and optional authoritative zone without another request', async () => {
        const ack = { period_id: 101, week_start: '2027-04-05', status: 'PUBLISHED',
            total_workers: 1, acknowledged_count: 1, pending_count: 0, pharmacy_timezone: 'Australia/Sydney',
            workers: [{ id: 3, name: 'Synthetic worker', role: '', shift_count: 1, is_acknowledged: true,
                acknowledged_at: '2027-04-04T16:30:00Z', notes: '' }] };
        mockedFetch.mockResolvedValueOnce(success(ack));
        expect(await rosterV2.getAcknowledgements(101)).toEqual(ack);
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/acknowledgements/101/');
        expect(lastCall()[1].method).toBe('GET');
        expect(lastCall()[1].body).toBeUndefined();

        const report = { pharmacy_timezone: null, audits: [{ id: 4, action_type: 'PUBLISH',
            performed_by: 'Synthetic manager', target_user: null, shift_assignment_id: null,
            details: {}, created_at: '2027-04-04T15:30:00Z' }] };
        mockedFetch.mockResolvedValueOnce(success(report)).mockResolvedValueOnce(success({ audits: [] }));
        expect(await rosterV2.getAudits(7)).toEqual(report);
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/audits/');
        expect(lastCall()[0].searchParams.get('pharmacy_id')).toBe('7');
        expect(lastCall()[1].method).toBe('GET');
        expect(lastCall()[1].body).toBeUndefined();
        expect(await rosterV2.getAudits(8)).toEqual({ audits: [] });
        expect(lastCall()[0].searchParams.get('pharmacy_id')).toBe('8');
        expect(mockedFetch).toHaveBeenCalledTimes(3);
    });
    it('initializes a draft with the unchanged week anchor', async () => {
        await rosterV2.initializePeriod(7, '2026-10-19');
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/period/');
        expect(lastCall()[1].method).toBe('POST');
        expect(requestBody()).toEqual({ pharmacy_id: 7, week_start: '2026-10-19' });
    });
    it('retains atomic move operations including the explicit unassignment sentinel', async () => {
        await rosterV2.bulkEdit(101, [{ action: 'move_shift', slot_id: 9, target_date: '2026-10-20', target_user_id: 0 }]);
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/bulk-edit/');
        expect(requestBody()).toEqual({ period_id: 101, operations: [
            { action: 'move_shift', slot_id: 9, target_date: '2026-10-20', target_user_id: 0 },
        ] });
    });
    it('retains full-week unpublish body and week-copy flags', async () => {
        await rosterV2.unpublish({ period_id: 101 });
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/unpublish/');
        expect(requestBody()).toEqual({ period_id: 101 });
        await rosterV2.copyWeek({ source_period_id: 101, target_week_start: '2026-10-26', include_assignments: false, overwrite: false });
        expect(requestBody()).toEqual({ source_period_id: 101, target_week_start: '2026-10-26', include_assignments: false, overwrite: false });
    });
    it('keeps scoped template search and apply operations identical', async () => {
        await rosterV2.getTemplates(7);
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/templates/');
        expect(lastCall()[0].searchParams.get('pharmacy_id')).toBe('7');
        await rosterV2.applyTemplate({ template_id: 12, target_week_start: '2026-10-26', include_assignments: true, overwrite: false });
        expect(lastCall()[0].pathname).toBe('/api/v1/attendance/roster/templates/apply/');
        expect(requestBody()).toEqual({ template_id: 12, target_week_start: '2026-10-26', include_assignments: true, overwrite: false });
    });
});

describe('roster collections', () => {
    it('reads cover requests beyond page one while preserving roster scope', async () => {
        mockedFetch.mockImplementation(async (url: URL) => success(url.searchParams.get('page') === '2'
            ? { results: [{ id: 51 }], next: null }
            : { results: [{ id: 1 }], next: '?page=2' }));
        const rows = await fetchWorkerShiftRequestsService({ pharmacyId: 7, startDate: '2026-10-19', endDate: '2026-10-25' });
        expect(rows.map((item) => item.id)).toEqual([1, 51]);
        expect(mockedFetch).toHaveBeenCalledTimes(2);
        expect(lastCall()[0].searchParams.get('pharmacy')).toBe('7');
        expect(lastCall()[0].searchParams.get('start_date')).toBe('2026-10-19');
        expect(lastCall()[0].searchParams.get('end_date')).toBe('2026-10-25');
    });
    it('retains an unpaginated cover-request response without extra fetches', async () => {
        mockedFetch.mockResolvedValue(success([{ id: 9 }]));
        expect((await fetchWorkerShiftRequestsService()).map((item) => item.id)).toEqual([9]);
        expect(mockedFetch).toHaveBeenCalledTimes(1);
    });
    it('reads every page so a worker on page 2 is not dropped', async () => {
        const row = (id: number) => ({ id, slot_date: '2026-10-26', user: id });
        mockedFetch.mockImplementation(async (url: URL) => success(url.searchParams.get('page') === '2'
            ? { results: [row(51)], next: null }
            : { results: [row(1)], next: 'https://example.test/api/v1/roster-worker/?page=2' }));
        const rows = await fetchRosterWorkerAssignments({ pharmacyId: 7 });
        expect(rows.map((item) => item.id)).toEqual([1, 51]);
        expect(lastCall()[0].searchParams.get('pharmacy')).toBe('7');
    });
});

describe('W4 legacy roster operations preserve their domain-owned endpoints', () => {
    it('only sends explicit assignment or open shift IDs to deletion endpoints', async () => {
        await deleteRosterAssignmentService(71);
        expect(lastCall()[0].pathname).toBe('/api/v1/roster-owner/71/');
        expect(lastCall()[1].method).toBe('DELETE');
        await deleteRosterShiftService(72);
        expect(lastCall()[0].pathname).toBe('/api/v1/roster-shifts/72/');
        expect(lastCall()[1].method).toBe('DELETE');
        await escalateRosterShiftService(73, {target_visibility: 'PLATFORM'});
        expect(lastCall()[0].pathname).toBe('/api/v1/roster-shifts/73/escalate/');
        expect(requestBody()).toEqual({target_visibility: 'PLATFORM'});
    });
    it('preserves pharmacy scope when listing open shifts and keeps request decisions separate', async () => {
        mockedFetch.mockResolvedValueOnce(success([{id: 81, pharmacy: 7, role_needed: 'PHARMACIST'}]));
        const shifts = await fetchOwnerOpenShifts({pharmacyId: 7});
        expect(shifts[0]).toMatchObject({id: 81, pharmacy: 7});
        expect(lastCall()[0].searchParams.get('pharmacy')).toBe('7');
        await approveWorkerShiftRequestService(91);
        expect(lastCall()[1].method).toBe('POST');
        await rejectWorkerShiftRequestService(92);
        expect(lastCall()[1].method).toBe('POST');
        expect(lastCall()[0].pathname).toMatch(/92.*reject/);
    });
});

describe('W4 legacy roster parity: assigned shift and leave operations', () => {
    it('posts the exact pharmacy, member, role and occurrence contract', async () => {
        const payload = {
            pharmacy_id: 7, role_needed: 'PHARMACIST', user_id: 34,
            slot_date: '2026-11-12', start_time: '09:00', end_time: '17:00',
        };
        await createShiftAndAssignService(payload);
        expect(lastCall()[0].pathname).toBe('/api/v1/roster/create-and-assign-shift/');
        expect(lastCall()[1].method).toBe('POST');
        expect(requestBody()).toEqual(payload);
    });
    it('does not expose another pharmacy in scoped roster-member lookup', async () => {
        mockedFetch.mockResolvedValue(success([{id: 1, user: 34, role: 'PHARMACIST'}]));
        const rows = await fetchRosterOwnerMembersService(7, 'PHARMACIST');
        expect(rows.map((row) => row.user)).toEqual([34]);
        expect(lastCall()[0].pathname).toBe('/api/v1/roster-owner/members-for-roster/');
        expect(lastCall()[0].searchParams.get('pharmacy_id')).toBe('7');
        expect(lastCall()[0].searchParams.get('role')).toBe('PHARMACIST');
    });
    it('preserves separate approved/rejected leave mutations', async () => {
        await approveLeaveRequestService(51);
        expect(lastCall()[0].pathname).toBe('/api/v1/leave-requests/51/approve/');
        expect(lastCall()[1].method).toBe('POST');
        await rejectLeaveRequestService(52);
        expect(lastCall()[0].pathname).toBe('/api/v1/leave-requests/52/reject/');
        expect(lastCall()[1].method).toBe('POST');
    });
});
