import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { mapShift } from './mappers';
import { postLifecycle, postLifecycleReasonValid } from './postLifecycle';
import type { ShiftApi } from '../../types';

afterEach(() => vi.restoreAllMocks());
describe('versioned post lifecycle transport', () => {
  it('reads the current post and preserves the exact revision, optional note and retry UUID', async () => {
    const row = { shift_id: 17, revision: 2, state: 'WITHDRAWN', withdrawn_at: '2026-11-30T12:00:00Z' };
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(row), { headers: { 'Content-Type': 'application/json' } }));
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl: fetch });
    expect(await postLifecycle.detail(17)).toEqual(row);
    const change = { action: 'withdraw' as const, expected_revision: 1,
      request_id: '65359ed5-0c93-447f-bb84-6c0e289581aa', reason: 'Dates changed.\nPlease check again later.' };
    await postLifecycle.change(17, change); await postLifecycle.change(17, change);
    expect(fetch.mock.calls.map(call => String(call[0]))).toEqual(Array(3).fill('https://example.test/api/v1/shifts/17/posting-state/'));
    const first = fetch.mock.calls[1][1] as RequestInit, retry = fetch.mock.calls[2][1] as RequestInit;
    expect(first.method).toBe('POST'); expect(JSON.parse(first.body as string)).toEqual(change); expect(retry.body).toBe(first.body);
  });
  it('maps the readonly nested shift state through the canonical mapper', () => {
    const value = mapShift({ id: 17, role_needed: 'PHARMACIST', visibility: 'PLATFORM',
      posting_state: { shift_id: 17, revision: 2, state: 'WITHDRAWN', withdrawn_at: '2026-11-30T12:00:00Z' },
      role_change_requires_new_post: true,
    } as ShiftApi);
    expect(value.postingState).toEqual({ shiftId: 17, revision: 2, state: 'WITHDRAWN', withdrawnAt: '2026-11-30T12:00:00Z' });
    expect(value.roleChangeRequiresNewPost).toBe(true);
    const withoutAuthority = mapShift({ id: 17, role_needed: 'PHARMACIST', visibility: 'PLATFORM',
      posting_state: { shift_id: 17, revision: 2, state: 'OPEN', withdrawn_at: null },
    } as ShiftApi);
    expect(withoutAuthority.roleChangeRequiresNewPost).toBeUndefined();
  });
  it('permits an omitted note but bounds supplied notes without control characters', () => {
    expect(postLifecycleReasonValid('')).toBe(true); expect(postLifecycleReasonValid('A note\nwith lines.')).toBe(true);
    expect(postLifecycleReasonValid('x'.repeat(1000))).toBe(true); expect(postLifecycleReasonValid('x'.repeat(1001))).toBe(false);
    expect(postLifecycleReasonValid('bad\u0000note')).toBe(false);
  });
});
