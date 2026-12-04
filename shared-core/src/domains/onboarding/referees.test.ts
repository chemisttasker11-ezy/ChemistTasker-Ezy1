import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { getRefereeRequest, refereeRejectByToken, submitRefereeResponse } from './api';
import { browserGetRefereeRequest, browserRejectReferee, browserSubmitReferee } from '../auth/browserOperations';

const base = 'https://example.test/api/v1';
const id = '123e4567-e89b-42d3-a456-426614174000';
const signed = `referee-v2:${id}:1vA1b2:signed_capability`;
const context = { state: 'OPEN', candidate_name: 'Candidate Example', position_applied_for: 'Pharmacist', referee_name: 'Referee' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

function native(body: unknown = context, status = 200) {
  const calls: { path: string; init?: RequestInit }[] = [];
  const getToken = vi.fn(() => 'current-session');
  const refreshToken = vi.fn(async () => null);
  configureApi({ baseURL: base, getToken, refreshToken, fetchImpl: (async (url, init) => {
    calls.push({ path: String(url), init }); return json(body, status);
  }) as typeof fetch });
  return { calls, getToken, refreshToken };
}

describe('OD17 referee transport and finite context', () => {
  it('loads an emailed capability without sending a native bearer token', async () => {
    const { calls, getToken } = native();
    expect(await getRefereeRequest(signed)).toEqual(context);
    expect(calls[0].path).toBe(`${base}/onboarding/submit-reference/${encodeURIComponent(signed)}/`);
    expect(new Headers(calls[0].init?.headers).has('Authorization')).toBe(false);
    expect(calls[0].init?.cache).toBe('no-store');
    expect(calls[0].init?.credentials).toBe('omit');
    expect(getToken).not.toHaveBeenCalled();
  });

  it('uses the current account for the UUID from an authenticated app notice', async () => {
    const { calls } = native();
    await getRefereeRequest(id);
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer current-session');
    expect(calls[0].path).toBe(`${base}/onboarding/submit-reference/${id}/`);
    expect(calls[0].init?.credentials).toBe('include');
  });

  it.each(['SUBMITTED', 'DECLINED'])('preserves terminal %s state and returns only approved context fields', async state => {
    native({ ...context, state, recipient_email: 'must-not-enter-client-state@example.test' });
    expect(await getRefereeRequest(id)).toEqual({ ...context, state });
  });

  it.each([null, {}, { ...context, state: 'ACCEPTED' }, { ...context, candidate_name: 4 }])(
    'rejects malformed server context instead of displaying a form as open', async body => {
      native(body);
      await expect(getRefereeRequest(id)).rejects.toMatchObject({ status: 502 });
    },
  );

  it('does not retry a refused emailed capability with an authenticated session', async () => {
    const { calls, getToken, refreshToken } = native({ detail: 'Invalid reference' }, 403);
    await expect(getRefereeRequest(signed)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(1);
    expect(getToken).not.toHaveBeenCalled();
    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('uses the same canonical submission and explicit rejection for public and account requests', async () => {
    const { calls } = native({ ...context, state: 'SUBMITTED' });
    await submitRefereeResponse(signed, { would_rehire: 'with reservations', additional_comments: 'Own response' });
    await refereeRejectByToken(id);
    await refereeRejectByToken(signed);
    await submitRefereeResponse(id, { would_rehire: 'yes' });
    expect(calls.map(row => row.init?.credentials)).toEqual(['omit', 'include', 'omit', 'include']);
    expect(new Headers(calls[2].init?.headers).has('Authorization')).toBe(false);
    expect(new Headers(calls[3].init?.headers).get('Authorization')).toBe('Bearer current-session');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({ would_rehire: 'with reservations', additional_comments: 'Own response' });
    expect(new Headers(calls[0].init?.headers).has('Authorization')).toBe(false);
    expect(calls[1].path).toBe(`${base}/onboarding/referee-reject/${id}/`);
    expect(new Headers(calls[1].init?.headers).get('Authorization')).toBe('Bearer current-session');
  });

  it.each(['../users/me', 'https://foreign.test/request', 'token?next=/private', 'token%2Fsecret', 'a'.repeat(257), '']) (
    'rejects an ambiguous reference path before any HTTP call', async token => {
      const { calls } = native();
      await expect(getRefereeRequest(token)).rejects.toMatchObject({ status: 400 });
      expect(calls).toHaveLength(0);
    },
  );

  it('uses private cookie context and CSRF for UUID browser actions while public links omit cookies', async () => {
    const seen: { path: string; init?: RequestInit }[] = [];
    const options = { baseUrl: base, fetchImpl: (async (url, init) => {
      seen.push({ path: String(url), init });
      return json(String(url).endsWith('/users/csrf/') ? { csrfToken: 'safe-csrf' } : { ...context, state: init?.method === 'POST' ? 'SUBMITTED' : 'OPEN' });
    }) as typeof fetch };
    await browserGetRefereeRequest(options, signed);
    await browserGetRefereeRequest(options, id);
    await browserSubmitReferee(options, id, { would_rehire: 'yes' });
    await browserRejectReferee(options, signed);
    expect(seen.map(row => row.init?.credentials)).toEqual(['omit', 'include', 'include', 'include', 'omit']);
    expect(seen[2].path).toBe(`${base}/users/csrf/`);
    expect(new Headers(seen[3].init?.headers).get('X-CSRFToken')).toBe('safe-csrf');
    expect(seen.every(row => !new Headers(row.init?.headers).has('Authorization'))).toBe(true);
  });
});
