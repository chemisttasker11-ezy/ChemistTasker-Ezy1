import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';
import { rosterV2 } from '../roster/api';

describe('manager leave approval staffing contract', () => {
  it('transmits explicit choices unchanged, while rejection has no staffing side effects', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({
      baseURL: 'https://example.test/api/v1', getToken: () => 'manager-token',
      fetchImpl: vi.fn(async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 17, status: 'APPROVED' }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });
    const choices = [{ assignment_id: 42, start_at: '2026-12-03T09:00:00+10:00', end_at: '2026-12-03T17:00:00+10:00', action: 'NEEDS_COVER' as const }];
    await workforce.decideLeave(17, 'APPROVED', 'Reviewed shifts', choices);
    await workforce.decideLeave(18, 'REJECTED', 'Discuss dates');
    expect(calls[0].url).toBe('https://example.test/api/v1/workforce/leave/17/decision/');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ decision: 'APPROVED', manager_note: 'Reviewed shifts', staffing_decisions: choices });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ decision: 'REJECTED', manager_note: 'Discuss dates' });
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer manager-token');
  });

  it('opens cover by original assignment and reviewed times without any booking authority', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const vacancy = { id: 5, assignment_id: 42, shift_id: 3, slot_id: 8, work_date: '2026-12-03',
      status: 'OPEN', audience: 'PLATFORM', filled_assignment_id: null, requires_republish: true };
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'manager-token',
      fetchImpl: (async (url, init) => { calls.push({ url: String(url), init });
        return new Response(JSON.stringify(vacancy), { headers: { 'Content-Type': 'application/json' } }); }) as typeof fetch });
    const command = { assignment_id: 42, expected_start_at: '2026-12-03T09:00:00+10:00',
      expected_end_at: '2026-12-03T17:00:00+10:00', visibility: 'PLATFORM', fixed_rate: '72.50' };
    expect(await rosterV2.openCover(command)).toEqual(vacancy);
    expect(calls[0].url).toBe('https://example.test/api/v1/attendance/roster/manager/open-cover/');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(command);
    expect(calls[0].init?.method).toBe('POST');
  });
});
