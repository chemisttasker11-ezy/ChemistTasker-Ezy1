import { describe, expect, it, vi } from 'vitest';
import { workerRequestTimingState } from './workerRequestTiming';
import { configureApi } from '../../transport/application';
import { fetchWorkerShiftRequestsService } from './api';
import type { WorkerRequestTimingApi } from '../../types';

const window: WorkerRequestTimingApi = { state: 'OPEN', can_submit: true, message: '', timezone: 'Australia/Sydney',
  starts_at: '2026-10-04T09:00:00+11:00', ends_at: '2026-10-04T17:00:00+11:00',
  late_at: '2026-10-03T14:00:00+00:00', closes_at: '2026-10-05T06:00:00+00:00' };

describe('server-owned worker request timing', () => {
  it('warns at the pharmacy midnight instant and closes at exactly 24 elapsed hours after the end', () => {
    expect(workerRequestTimingState(window, Date.parse(window.late_at) - 1)).toEqual({ state: 'OPEN', canSubmit: true, message: '' });
    expect(workerRequestTimingState(window, Date.parse(window.late_at))).toMatchObject({ state: 'LATE', canSubmit: true });
    expect(workerRequestTimingState(window, Date.parse(window.closes_at) - 1).canSubmit).toBe(true);
    const closed = workerRequestTimingState(window, Date.parse(window.closes_at));
    expect(closed.canSubmit).toBe(false);
    expect(closed.message).toContain('Contact your pharmacy manager directly');
  });
  it('does not reopen server-closed or late requests when the device clock is behind', () => {
    expect(workerRequestTimingState({ ...window, state: 'CLOSED', can_submit: false }, 0).canSubmit).toBe(false);
    expect(workerRequestTimingState({ ...window, state: 'LATE' }, 0).message).toContain('manager directly');
  });
  it('retains timing metadata through the actual request mapper and pagination transport', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ results: [{ id: 7, request_timing: window }], next: null }),
      { status: 200, headers: { 'content-type': 'application/json' } }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'token', fetchImpl });
    const rows = await fetchWorkerShiftRequestsService({ pharmacyId: 10 });
    expect(rows[0].requestTiming?.closesAt).toBe(window.closes_at);
    expect(workerRequestTimingState(rows[0].requestTiming, Date.parse(window.closes_at)).state).toBe('CLOSED');
  });
  it('refuses malformed timing metadata and leaves older omitted projections to server admission', () => {
    expect(workerRequestTimingState({ ...window, closes_at: 'not-a-date' }).canSubmit).toBe(false);
    expect(workerRequestTimingState(undefined).canSubmit).toBe(true);
  });
});
