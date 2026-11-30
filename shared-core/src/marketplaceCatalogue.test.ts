import {describe, expect, it, vi} from 'vitest';
import {createChemistTaskerApi} from './platformApi';

describe('private catalogue proposal transport', () => {
  it('authenticates every read and preserves the exact proposal receipt on a retry', async () => {
    const calls: {url: string; init?: RequestInit}[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({url: String(url), init});
      return new Response('{}', {status: 200, headers: {'content-type': 'application/json'}});
    });
    const api = createChemistTaskerApi({baseUrl: 'https://example.test/api/v1', fetchImpl,
      getAuthToken: async () => 'synthetic-account-token'}).marketplace;
    const body = {client_request_id: '11111111-1111-4111-8111-111111111111', name: 'Cabinet',
      category: 3, seller_context: 'PERSONAL' as const, provenance: 'Own description', rights_attested: true};
    await api.listCatalogueProposals(2);
    await api.proposeCatalogueProduct(body);
    await api.proposeCatalogueProduct(body);
    expect(calls[0].url).toBe('https://example.test/api/v1/marketplace/catalogue/proposals/?page=2');
    expect(calls[1].url).toBe('https://example.test/api/v1/marketplace/catalogue/proposals/');
    expect(calls[1].init?.body).toBe(calls[2].init?.body);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual(body);
    expect(calls.every(call => new Headers(call.init?.headers).get('Authorization') === 'Bearer synthetic-account-token')).toBe(true);
  });
});
