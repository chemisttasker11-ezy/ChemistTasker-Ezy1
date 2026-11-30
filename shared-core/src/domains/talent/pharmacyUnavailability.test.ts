import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { pharmacyUnavailability } from './pharmacyUnavailability';

describe('own pharmacy unavailable times transport', () => {
  it('keeps pharmacy scope on every page and sends exact local times without a user override', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      const parsed = new URL(String(url));
      const data = options?.method === 'POST' ? { id: 3 } : parsed.searchParams.get('page') === '1'
        ? { count: 2, next: '?page=2', results: [{ id: 1 }] } : { count: 2, next: null, results: [{ id: 2 }] };
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    });
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'own-session', fetchImpl });
    expect(await pharmacyUnavailability.list(18)).toEqual([{ id: 1 }, { id: 2 }]);
    for (const [url] of fetchImpl.mock.calls) expect(new URL(String(url)).searchParams.get('pharmacy')).toBe('18');
    const body = { pharmacy: 18, date: '2027-01-12', start_time: '22:00', end_time: '02:00', is_all_day: false };
    await pharmacyUnavailability.create(body);
    expect(JSON.parse(String(fetchImpl.mock.calls[2][1]?.body))).toEqual(body);
    await pharmacyUnavailability.remove(3);
    expect(String(fetchImpl.mock.calls[3][0])).toMatch(/\/pharmacy-unavailability\/3\/$/);
    expect(fetchImpl.mock.calls[3][1]?.method).toBe('DELETE');
  });
});
