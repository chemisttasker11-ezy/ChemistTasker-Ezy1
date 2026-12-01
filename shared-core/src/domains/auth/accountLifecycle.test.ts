import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi, deleteAccount, getAccountLifecycle, updateAccountLifecycle } from '../../api';

afterEach(() => vi.unstubAllGlobals());
const active = { state: 'ACTIVE', can_participate: true, waiting_days: 30, financial_retention_years: 7,
  paused_at: null, requested_at: null, deletion_due_at: null, erased_at: null, cleanup_pending: false,
  booking_obligations: [], cancellation_path: '/dashboard/booking-cancellations', detail: 'Own account' };
const pending = { ...active, state: 'DELETION_PENDING', can_participate: false,
  requested_at: '2026-11-30T10:00:00Z', deletion_due_at: '2026-12-30T10:00:00Z' };
function respond(data: unknown, status = 200) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => Response.json(data, { status }));
  vi.stubGlobal('fetch', fetch);
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'current-account-token' });
  return fetch;
}

describe('canonical account lifecycle transport', () => {
  it('reads authenticated own-account status without a caller-controlled identity', async () => {
    const fetch = respond(active);
    await expect(getAccountLifecycle()).resolves.toEqual(active);
    expect(String(fetch.mock.calls[0][0])).toBe('https://example.test/api/v1/account/');
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer current-account-token');
  });
  it('sends explicit pause review and reason on the existing DELETE account endpoint', async () => {
    const fetch = respond(pending, 202);
    await expect(deleteAccount({ reason: 'Leaving', pauseOffered: true })).resolves.toEqual(pending);
    expect(fetch.mock.calls[0][1]?.method).toBe('DELETE');
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ reason: 'Leaving', pause_offered: true });
  });
  it('resumes only through an authenticated explicit state transition', async () => {
    const fetch = respond(active);
    await expect(updateAccountLifecycle('resume')).resolves.toEqual(active);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ action: 'resume' });
  });
  it.each([null, {}, { success: true }, { ...active, booking_obligations: null },
    { ...active, booking_obligations: [{ kind: 'UNKNOWN' }] }, { ...active, can_participate: 'false' },
    { ...pending, deletion_due_at: null }, { ...pending, deletion_due_at: 'invalid' },
    { ...active, waiting_days: 0 }, { ...active, state: 'DELETED', can_participate: true },
    { ...active, cancellation_path: 'https://other.example/' },
  ])('rejects incomplete successful status %# rather than presenting an unverified transition', async data => {
    respond(data); await expect(getAccountLifecycle()).rejects.toThrow('could not be verified');
  });
  it('does not confirm deletion if another device has already cancelled the request', async () => {
    respond(active, 202);
    await expect(deleteAccount({ reason: 'Leaving', pauseOffered: true })).rejects.toThrow('could not be verified');
  });
  it('accepts a verified saved request with pending cleanup without weakening 5xx redaction', async () => {
    respond({ ...pending, cleanup_pending: true }, 202);
    await expect(deleteAccount({ reason: 'Leaving', pauseOffered: true })).resolves.toMatchObject({ state: 'DELETION_PENDING', cleanup_pending: true });
    respond({ private_internal_detail: 'never show this' }, 503);
    await expect(deleteAccount({ reason: 'Leaving', pauseOffered: true })).rejects.toMatchObject({ status: 503, payload: null });
  });
});
