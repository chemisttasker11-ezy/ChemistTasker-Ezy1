import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { workforce } from './api';
import { correctionContextLines } from './correctionRequests';

describe('revision-bound correction request transport', () => {
  it('keeps exact nonce, revision, selected context and manager reply on their private endpoints', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account-token',
      fetchImpl: vi.fn(async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 71 }), { headers: { 'Content-Type': 'application/json' } });
      }) as typeof fetch });
    const body = { request_key: '00000000-0000-4000-8000-000000000001', revision_number: 3,
      context_key: 'a'.repeat(64), event_id: 6, kind: 'GENERAL', body: 'The finish time needs review.' };
    await workforce.getCorrectionRequests(12);
    await workforce.requestTimesheetCorrection(12, body);
    await workforce.decideTimesheetCorrection(12, 71, { status: 'DECLINED', manager_response: 'Reviewed the original evidence.' });
    expect(calls.map(row => [row.url, row.init?.method])).toEqual([
      ['https://example.test/api/v1/workforce/timesheets/12/correction-requests/', 'GET'],
      ['https://example.test/api/v1/workforce/timesheets/12/correction-requests/', 'POST'],
      ['https://example.test/api/v1/workforce/timesheets/12/correction-requests/71/decision/', 'POST'],
    ]);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual(body);
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ status: 'DECLINED', manager_response: 'Reviewed the original evidence.' });
    for (const call of calls) expect(new Headers(call.init?.headers).get('Authorization')).toBe('Bearer current-account-token');
  });

  it('surfaces changed context once for explicit review and preserves legacy unknown context', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: 'Refresh the current timesheet.' }), {
      status: 409, headers: { 'Content-Type': 'application/json' },
    }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'current-account-token', fetchImpl: fetchImpl as typeof fetch });
    await expect(workforce.requestTimesheetCorrection(12, { request_key: '00000000-0000-4000-8000-000000000001',
      revision_number: 3, context_key: 'a'.repeat(64), event_id: null, kind: 'GENERAL', body: 'Review this entry.' }))
      .rejects.toMatchObject({ status: 409 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(correctionContextLines({} as any)).toEqual(['Historical request without captured shift context.']);
  });
});
