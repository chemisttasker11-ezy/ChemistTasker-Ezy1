import { afterEach, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { fetchPublicShifts, fetchCommunityShifts, getPublicJobBoard } from './api';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['public-shifts', fetchPublicShifts], ['community-shifts', fetchCommunityShifts],
] as const)('%s transports a rolling-window flag and the requested page without calculating browser dates', async (endpoint, load) => {
  const urls: URL[] = [];
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
    fetchImpl: (async (input: RequestInfo | URL) => {
      urls.push(new URL(String(input)));
      return new Response(JSON.stringify({ count: 13, next: null, results: [{ id: 8, slots: [] }] }),
        { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch });
  const result = await load({ next24Hours: true, page: 2, pageSize: 10 });
  expect(result.results.map(row => row.id)).toEqual([8]);
  expect(urls[0].pathname).toBe(`/api/v1/${endpoint}/`);
  expect(Object.fromEntries(urls[0].searchParams)).toEqual({ next_24_hours: 'true', page: '2', page_size: '10' });
  await load({ next24Hours: false, onlyUrgent: true });
  expect(urls[1].searchParams.get('next_24_hours')).toBe('false');
  expect(urls[1].searchParams.get('only_urgent')).toBe('true');
});

it('anonymous job-board transport preserves the same finite window filter independently of urgency', async () => {
  let url = '';
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
    fetchImpl: (async input => {
      url = String(input);
      return new Response(JSON.stringify({ count: 0, results: [], next: null }),
        { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch });
  await getPublicJobBoard({ next_24_hours: true, only_urgent: true, page: 3, page_size: 10 });
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    next_24_hours: 'true', only_urgent: 'true', page: '3', page_size: '10',
  });
});

it('viewer-specific job eligibility opts in to session auth without changing the public route or filters', async () => {
  const requests: { url: string; token: string | null }[] = [];
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic-explorer',
    fetchImpl: (async (input, init) => {
      const token = new Headers(init?.headers).get('authorization');
      requests.push({ url: String(input), token });
      return new Response(JSON.stringify({ count: 1, results: [{ id: 8, can_apply: token ? false : null }], next: null }),
        { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch });
  const filters = { organization: 3, roles: ['PHARMACIST'], page: 2 };
  await getPublicJobBoard(filters);
  const withViewer = await getPublicJobBoard(filters, { viewerEligibility: true });
  expect(requests[0].token).toBeNull();
  expect(requests[1].token).toBe('Bearer synthetic-explorer');
  expect(requests[1].url).toBe(requests[0].url);
  expect(new URL(requests[1].url).pathname).toBe('/api/v1/public-job-board/');
  expect(withViewer).toMatchObject({ results: [{ id: 8, can_apply: false }] });
});
