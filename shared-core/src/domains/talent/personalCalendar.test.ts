import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { personalCalendar } from './personalCalendar';

const device = '33333333-3333-4333-8333-333333333333';
const consent = '22222222-2222-4222-8222-222222222222';
describe('personal calendar account and consent transport', () => {
  it('uses the canonical authenticated transport with explicit identity on each operation', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ account_id: 7 }), { headers: { 'content-type': 'application/json' } }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account', fetchImpl });
    const choices = { account_id: 7, consent_id: consent, expected_consent_id: null, export_enabled: true, import_enabled: true };
    const snapshot = { account_id: 7, consent_id: consent, sequence: 1, window_start: '2026-12-01T00:00:00Z', window_end: '2026-12-04T00:00:00Z',
      busy: [{ start_at: '2026-12-02T00:00:00Z', end_at: '2026-12-02T01:00:00Z' }] };
    await personalCalendar.status(7, device);
    await personalCalendar.connect(device, choices);
    await personalCalendar.sync(device, snapshot);
    await personalCalendar.work(7, snapshot.window_start, snapshot.window_end);
    await personalCalendar.busy(7, snapshot.window_start, snapshot.window_end);
    await personalCalendar.disconnect(7, device, consent);
    const calls = fetchImpl.mock.calls as unknown as [RequestInfo, RequestInit][];
    expect(calls).toHaveLength(6);
    expect(calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      `/api/v1/personal-calendar/${device}/`, `/api/v1/personal-calendar/${device}/`, `/api/v1/personal-calendar/${device}/sync/`,
      '/api/v1/personal-calendar/work/', '/api/v1/personal-calendar/busy/', `/api/v1/personal-calendar/${device}/`,
    ]);
    for (const index of [0, 3, 4]) expect(new URL(String(calls[index][0])).searchParams.get('account_id')).toBe('7');
    expect(JSON.parse(String(calls[1][1].body))).toEqual(choices);
    expect(JSON.parse(String(calls[2][1].body))).toEqual(snapshot);
    expect(JSON.parse(String(calls[5][1].body))).toEqual({ account_id: 7, consent_id: consent });
    expect(calls[5][1].method).toBe('DELETE');
    for (const [, options] of calls) expect(new Headers(options.headers).get('Authorization')).toBe('Bearer current-account');
  });
  it('rejects route injection before any provider request', () => {
    const fetchImpl = vi.fn();
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account', fetchImpl });
    expect(() => personalCalendar.status(7, '../../users/8')).toThrow('Invalid calendar device');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
