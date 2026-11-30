import {describe, expect, it, vi} from 'vitest';
import {createChemistTaskerApi} from './platformApi';

function recorder() {
  const calls: {url: string; init?: RequestInit}[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({url: String(input), init});
    return new Response(JSON.stringify({results: [], next: null, count: 0, previous: null}),
      {status: 200, headers: {'content-type': 'application/json'}});
  });
  return {calls, api: createChemistTaskerApi({baseUrl: 'https://example.test/api/v1',
    getAuthToken: async () => 'synthetic-account-token', fetchImpl}).marketplace};
}

describe('receiving manager transfer transport', () => {
  it('uses an authenticated current-account inbox and server-scoped detail endpoint', async () => {
    const {api, calls} = recorder();
    await api.listInternalTransfers(2); await api.getInternalTransfer(8);
    expect(calls.map(call => call.url)).toEqual([
      'https://example.test/api/v1/marketplace/me/internal-transfers/?page=2',
      'https://example.test/api/v1/marketplace/internal-transfers/8/',
    ]);
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer synthetic-account-token');
  });
  it('carries proposal and receiving decision idempotency without client authority claims', async () => {
    const {api, calls} = recorder();
    const key = '11111111-1111-4111-8111-111111111111';
    await api.createInternalTransfer('listing-id', {destination_pharmacy: 4, transport_terms: {instructions: 'Receiving desk'}}, key);
    await api.actOnInternalTransfer(8, 'decline', 2, key);
    expect(calls[0].url).toBe('https://example.test/api/v1/marketplace/listings/listing-id/internal-transfers/');
    expect(calls[1].url).toBe('https://example.test/api/v1/marketplace/internal-transfers/8/decline/');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({expected_version: 2});
    expect(calls.map(call => new Headers(call.init?.headers).get('Idempotency-Key'))).toEqual([key, key]);
  });
});
