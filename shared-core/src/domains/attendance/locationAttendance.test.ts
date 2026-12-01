import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { attendance } from './api';
import type { LocationAttendanceClockPayload } from '../../contracts/attendanceRoster';


describe('location attendance transport', () => {
  it('keeps the selected assignment, challenge and exact retry identity in the canonical authenticated transport', async () => {
    const requests: { url: string; init?: RequestInit }[] = [];
    configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: () => 'synthetic-token',
      fetchImpl: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response(JSON.stringify({ enabled: false, assignments: [] }), { headers: { 'content-type': 'application/json' } });
      },
    });
    const challenge = { assignment_id: 13, action: 'CLOCK_OUT' as const, observed_session_id: 9 };
    const payload: LocationAttendanceClockPayload = { ...challenge, request_id: '33447671-44a7-4726-92d1-d3987ccf8ed8',
      challenge: 'opaque-signed-check', latitude: -27.4, longitude: 153.0, accuracy_m: 10,
      observed_at: '2026-12-01T00:01:00Z', mocked: false, note: 'Closing count' };
    await attendance.getLocationStatus();
    await attendance.getLocationStatus(13);
    await attendance.createLocationChallenge(challenge);
    await attendance.clockByLocation(payload);
    await attendance.clockByLocation(payload);
    expect(requests.map(row => new URL(row.url).pathname)).toEqual([
      '/api/v1/attendance/worker/location-status/', '/api/v1/attendance/worker/location-status/',
      '/api/v1/attendance/worker/location-challenge/', '/api/v1/attendance/worker/location-clock/',
      '/api/v1/attendance/worker/location-clock/',
    ]);
    expect(new URL(requests[0].url).search).toBe('');
    expect(new URL(requests[1].url).searchParams.get('assignment_id')).toBe('13');
    expect(JSON.parse(String(requests[2].init?.body))).toEqual(challenge);
    expect(JSON.parse(String(requests[3].init?.body))).toEqual(payload);
    expect(requests[4].init?.body).toEqual(requests[3].init?.body);
    for (const row of requests) {
      expect(new Headers(row.init?.headers).get('Authorization')).toBe('Bearer synthetic-token');
      expect(row.url).not.toContain('opaque-signed-check');
      expect(row.url).not.toContain('-27.4');
    }
  });
});
