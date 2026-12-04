import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi, fetchReceivedRatingsService } from './api';

afterEach(() => vi.unstubAllGlobals());

function configure(value: unknown, status = 200) {
  const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(value), {
    status, headers: { 'content-type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetchImpl);
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic-contract-token' });
  return fetchImpl;
}

describe('received ratings account destination', () => {
  it('uses current account scope by default and maps receipt aggregates', async () => {
    const fetchImpl = configure({
      target_type: 'worker', target_id: 3, count: 1, next: null, previous: null,
      results: [{ id: 7, direction: 'OWNER_TO_WORKER', stars: 4, comment: 'Review',
        rater_user_id: 2, ratee_user_id: 3, created_at: '2026-11-30T00:00:00Z', updated_at: '2026-11-30T00:00:00Z' }],
      summary: { average: 4, count: 1, would_work_again_yes: 2, would_work_again_no: 1 },
    });
    await expect(fetchReceivedRatingsService()).resolves.toMatchObject({
      targetType: 'worker', targetId: 3,
      results: [{ raterUserId: 2, rateeUserId: 3, updatedAt: '2026-11-30T00:00:00Z' }],
      summary: { wouldWorkAgainYes: 2, wouldWorkAgainNo: 1 },
    });
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://example.test/api/v1/ratings/received/');
  });

  it('sends only the managed pharmacy and pagination selectors', async () => {
    const fetchImpl = configure({ target_type: 'pharmacy', target_id: 8, count: 0,
      results: [], next: null, previous: null, summary: { average: 0, count: 0 } });
    await fetchReceivedRatingsService({ pharmacyId: 8, page: 2 });
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/v1/ratings/received/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ pharmacy_id: '8', page: '2' });
  });

  it('preserves revoked-scope failures for clients to clear old receipt data', async () => {
    configure({ detail: 'You cannot view this pharmacy rating inbox.' }, 403);
    await expect(fetchReceivedRatingsService({ pharmacyId: 8 })).rejects.toThrow('You cannot view this pharmacy rating inbox.');
  });
});
