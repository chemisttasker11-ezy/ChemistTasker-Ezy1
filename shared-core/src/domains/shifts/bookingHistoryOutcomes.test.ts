import { expect, it } from 'vitest';
import { fetchBookingHistoryOutcomes } from '../../index';
import { configureApi } from '../../transport/application';

const row = {
  key: 'history:synthetic', outcome: 'cancelled', state: 'confirmed', work_dates: ['2026-12-01', '2026-12-03'],
  pharmacy_name: 'Synthetic pharmacy', worker_name: null, case_id: 'CANCEL-QA',
};
const page = { results: [row], next: null };
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

function serve(value: unknown) {
  const requests: { url: URL; method: string; body: unknown; token: string | null }[] = [];
  configureApi({
    baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic-session',
    fetchImpl: (async (url, options) => {
      requests.push({ url: new URL(String(url)), method: options?.method ?? 'GET', body: options?.body,
        token: new Headers(options?.headers).get('Authorization') });
      return json(value);
    }) as typeof fetch,
  });
  return requests;
}

it('reads a worker page and exposes only the allowlisted compact history fields', async () => {
  const opaque = 'opaque/+?=next&side=pharmacy#typed';
  const requests = serve({ ...page, next: opaque, results: [{ ...row, private_evidence: 'do not display' }] });
  const result = await fetchBookingHistoryOutcomes({ side: 'worker', cursor: opaque });
  expect(result).toEqual({ next: opaque, results: [{
    key: row.key, outcome: row.outcome, state: row.state, workDates: row.work_dates,
    pharmacyName: row.pharmacy_name, workerName: null, caseId: row.case_id,
  }] });
  expect(requests).toHaveLength(1);
  expect(requests[0].url.pathname).toBe('/api/v1/booking-history-outcomes/');
  expect([...requests[0].url.searchParams]).toEqual([['side', 'worker'], ['cursor', opaque]]);
  expect(requests[0]).toMatchObject({ method: 'GET', body: undefined, token: 'Bearer synthetic-session' });
});

it.each([undefined, 12])('serializes pharmacy scope and the opaque cursor without following a URL (%s)', async (pharmacyId) => {
  const requests = serve({ results: [], next: null });
  const cursor = 'https://wrong.example.test/path?fake=1';
  await expect(fetchBookingHistoryOutcomes({ side: 'pharmacy', pharmacyId, cursor }))
    .resolves.toEqual({ results: [], next: null });
  expect(requests).toHaveLength(1);
  expect(requests[0].url.host).toBe('example.test');
  expect(requests[0].url.searchParams.get('side')).toBe('pharmacy');
  expect(requests[0].url.searchParams.get('pharmacy_id')).toBe(pharmacyId == null ? null : String(pharmacyId));
  expect(requests[0].url.searchParams.get('cursor')).toBe(cursor);
});

it('retains distinct outcome kinds and nullable state, identity, and case values', async () => {
  const kinds = ['cancelled', 'offer_expired', 'no_show_reported', 'no_show_confirmed', 'no_show_dismissed', 'no_show_reviewed'];
  serve({ next: null, results: kinds.map(outcome => ({
    key: outcome, outcome, state: null, work_dates: [], pharmacy_name: null, worker_name: null, case_id: null,
  })) });
  const result = await fetchBookingHistoryOutcomes({ side: 'worker' });
  expect(result.results.map(item => item.outcome)).toEqual(kinds);
  expect(result.results.every(item => item.state === null && item.caseId === null
    && item.workerName === null && item.pharmacyName === null && item.workDates.length === 0)).toBe(true);
});

it.each([
  ['no envelope', null],
  ['no results list', { next: null, results: 'not a list' }],
  ['wrong cursor', { ...page, next: 3 }],
  ['unknown outcome', { ...page, results: [{ ...row, outcome: 'confirmed' }] }],
  ['private instead of nullable case ID', { ...page, results: [{ ...row, case_id: { secret: true } }] }],
  ['invalid dates', { ...page, results: [{ ...row, work_dates: [1] }] }],
  ['missing projected field', { ...page, results: [{ ...row, pharmacy_name: undefined }] }],
])('rejects %s rather than implying there is no history', async (_description, data) => {
  serve(data);
  await expect(fetchBookingHistoryOutcomes({ side: 'worker' })).rejects.toThrow('Invalid booking history response.');
});

it('discards a pending history page if the current session changes', async () => {
  let generation = 1;
  let announceRequest!: () => void;
  let respond!: (response: Response) => void;
  const began = new Promise<void>(resolve => { announceRequest = resolve; });
  const response = new Promise<Response>(resolve => { respond = resolve; });
  configureApi({
    baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic-session',
    getSessionGeneration: () => generation,
    fetchImpl: (async () => { announceRequest(); return response; }) as typeof fetch,
  });
  const pending = fetchBookingHistoryOutcomes({ side: 'worker' });
  const rejected = expect(pending).rejects.toThrow(/session changed/i);
  await began;
  generation += 1;
  respond(json(page));
  await rejected;
});
