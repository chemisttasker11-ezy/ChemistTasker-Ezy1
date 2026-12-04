import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { listWorkerShiftEvidence, recordWorkerShiftEvidence } from './api';
import { submitOfflineAvailabilityChange } from '../talent/api';

describe('M18 canonical domain requests', () => {
  it('uses authenticated domain endpoints with unchanged request identity and no URL credentials', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: () => 'test-session-token',
      fetchImpl: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 3 }), { headers: { 'content-type': 'application/json' } });
      },
    });
    const identity = '929c150a-56e6-4d24-a6f0-29a52f7802ce';
    const evidence = { request_id: identity, kind: 'note' as const, assignment_id: 31, shift_id: 7, slot_id: 9,
      work_date: '2026-11-29', expected_start: '2026-11-29T00:00:00Z', expected_end: '2026-11-29T08:00:00Z',
      observed_at: '2026-11-29T01:00:00Z', note: 'Personal reminder' };
    await recordWorkerShiftEvidence(evidence);
    const availability = { request_id: identity, operation: 'delete' as const, observed_at: evidence.observed_at,
      id: 8, expected_updated_at: '2026-11-28T03:00:00Z' };
    await submitOfflineAvailabilityChange(availability);
    await listWorkerShiftEvidence();
    expect(requests.map(request => new URL(request.url).pathname)).toEqual([
      '/api/v1/attendance/worker/shift-evidence/', '/api/v1/user-availability/offline-change/',
      '/api/v1/attendance/worker/shift-evidence/',
    ]);
    expect(JSON.parse(String(requests[0].init?.body))).toEqual(evidence);
    expect(JSON.parse(String(requests[1].init?.body))).toEqual(availability);
    expect(requests[2].init?.method).toBe('GET');
    for (const request of requests) {
      expect(request.url).not.toContain('test-session-token');
      expect(new Headers(request.init?.headers).get('Authorization')).toBe('Bearer test-session-token');
    }
  });
});
