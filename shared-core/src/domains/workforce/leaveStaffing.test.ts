import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';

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
});
