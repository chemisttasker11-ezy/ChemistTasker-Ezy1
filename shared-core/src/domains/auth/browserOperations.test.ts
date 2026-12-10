import { describe, it, expect, vi } from 'vitest';
import {
  browserLoginSession, browserCompleteTwoFactorLogin, browserSendTwoFactorLoginCode, browserVerifyEmailOtp, browserResendEmailOtp,
  browserRegisterAccount, browserRequestPasswordReset, browserCheckPasswordResetLink, browserCorrectRegistrationEmail,
  rememberRegistrationCorrection, getRegistrationCorrection, clearRegistrationCorrection,
  browserSubmitReferee, browserRejectReferee, browserMagicMembershipInfo,
  browserSessionCurrentUser, browserWebSocketTicket, browserPublicTalentFeed,
} from './browserOperations';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

describe('browser identity and public wire contract parity', () => {
  const make = (reply: (path: string) => unknown = () => ({})) => {
    const seen: { path: string; credentials?: RequestCredentials; method?: string; headers: Headers; body: string | null }[] = [];
    const fetchImpl = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(u)).pathname;
      seen.push({ path, credentials: init?.credentials, method: init?.method ?? 'GET',
        headers: new Headers(init?.headers), body: typeof init?.body === 'string' ? init.body : null });
      return json(reply(path));
    }) as unknown as typeof fetch;
    return { seen, options: { baseUrl: 'https://example.test/api/v1', fetchImpl } };
  };
  it('browser login obtains CSRF and posts web-labelled credentials with cookies', async () => {
    const { seen, options } = make(path => path.endsWith('csrf/') ? { csrfToken: 'csrf-browser' } : { access: 'jwt', user: { id: 7 } });
    expect((await browserLoginSession(options, { email: 'test@example.test', password: 'secret', remember_me: true })).access).toBe('jwt');
    expect(seen.map(s => s.path)).toEqual(['/api/v1/users/csrf/', '/api/v1/users/login/']);
    expect(seen.map(s => s.credentials)).toEqual(['include', 'include']);
    expect(seen[1].headers.get('X-CSRFToken')).toBe('csrf-browser');
    expect(seen[1].headers.get('X-Client-Platform')).toBe('web');
    expect(JSON.parse(seen[1].body!)).toEqual({ email: 'test@example.test', password: 'secret', remember_me: true });
    expect(seen.every(s => !s.headers.has('Authorization'))).toBe(true);
  });
  it('submits the original challenge and trust choice through browser CSRF', async () => {
    const { seen, options } = make(path => path.endsWith('csrf/') ? { csrfToken: 'csrf' } : { access: 'jwt', user: { id: 7 }, resend_after_seconds: 60 });
    await browserSendTwoFactorLoginCode(options, 'challenge');
    await browserCompleteTwoFactorLogin(options, { challenge_token: 'challenge', method: 'backup', code: 'backup-code', remember_device: true });
    expect(seen[1].path).toBe('/api/v1/users/login/2fa/email/');
    expect(JSON.parse(seen[1].body!)).toEqual({ challenge_token: 'challenge' });
    expect(seen[3].path).toBe('/api/v1/users/login/2fa/');
    expect(JSON.parse(seen[3].body!)).toEqual({ challenge_token: 'challenge', method: 'backup', code: 'backup-code', remember_device: true });
    expect(seen[3].headers.get('X-CSRFToken')).toBe('csrf');
  });
  it('email verification has explicit CSRF but resend retains the historical browser-only header', async () => {
    const { seen, options } = make(path => path.endsWith('csrf/') ? { csrfToken: 'csrf' } : {});
    await browserVerifyEmailOtp(options, 'test@example.test', '123456');
    await browserResendEmailOtp(options, 'test@example.test');
    expect(seen[1].headers.get('X-CSRFToken')).toBe('csrf');
    expect(seen[2].headers.get('X-CSRFToken')).toBe(null);
    expect(seen[2].headers.get('X-Client-Platform')).toBe('web');
    expect(seen[2].credentials).toBe('include');
  });
  it('binds a correction token to its current email and sends it with browser CSRF', async () => {
    rememberRegistrationCorrection('Old@Example.test ', 'signed');
    expect(getRegistrationCorrection('old@example.test')).toBe('signed');
    expect(getRegistrationCorrection('other@example.test')).toBeNull();
    const { seen, options } = make(path => path.endsWith('csrf/') ? { csrfToken: 'csrf' } : { email: 'new@example.test' });
    await browserCorrectRegistrationEmail(options, 'old@example.test', 'new@example.test', 'signed');
    expect(JSON.parse(seen[1].body!)).toEqual({ email: 'old@example.test', new_email: 'new@example.test', correction_token: 'signed' });
    expect(seen[1].headers.get('X-CSRFToken')).toBe('csrf');
    rememberRegistrationCorrection('new@example.test', 'signed');
    expect(getRegistrationCorrection('old@example.test')).toBeNull();
    clearRegistrationCorrection();
    expect(getRegistrationCorrection('new@example.test')).toBeNull();
  });
  it('public signup, reset and referee calls never leak bearer or cross-origin cookies', async () => {
    const { seen, options } = make(path => path.includes('/onboarding/') ? {
      state: path.includes('/referee-reject/') ? 'DECLINED' : 'SUBMITTED',
      candidate_name: 'Synthetic Candidate', position_applied_for: 'Pharmacist', referee_name: 'Synthetic Referee',
    } : {});
    await browserRegisterAccount(options, { email: 'e@test.invalid' });
    await browserRequestPasswordReset(options, 'e@test.invalid');
    expect((await browserSubmitReferee(options, 'invite-token', { referee_name: 'John' })).state).toBe('SUBMITTED');
    expect((await browserRejectReferee(options, 'otherstaffonboarding:7:2:signed-token')).state).toBe('DECLINED');
    await browserMagicMembershipInfo(options, 'invite-token');
    expect(seen.map(s => s.path)).toEqual([
      '/api/v1/users/register/', '/api/v1/users/password-reset/',
      '/api/v1/onboarding/submit-reference/invite-token/',
      '/api/v1/onboarding/referee-reject/otherstaffonboarding%3A7%3A2%3Asigned-token/',
      '/api/v1/magic/memberships/invite-token/',
    ]);
    expect(seen.map(s => s.credentials)).toEqual(['same-origin', 'same-origin', 'omit', 'omit', 'same-origin']);
    expect(seen.every(s => !s.headers.has('Authorization'))).toBe(true);
  });
  it('checks the password link without cookies, authentication, caching or referral', async () => {
    const signal = new AbortController().signal;
    const pair = { uid: 'fixture-uid', token: 'fixture-link' };
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => json({ valid: false }));
    const options = { baseUrl: 'https://example.test/api/v1', fetchImpl: fetchMock as typeof fetch };
    expect(await browserCheckPasswordResetLink(options, pair, signal)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/users/password-reset-link-check/');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal });
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    expect(JSON.parse(init?.body as string)).toEqual(pair);
  });
  it.each([429, 503])('treats an unavailable password-link check (%i) as a failure, not an invalid link', async status => {
    const fetchImpl = vi.fn(async () => json({ detail: 'Not available' }, status)) as unknown as typeof fetch;
    const check = browserCheckPasswordResetLink({ baseUrl: 'https://example.test/api/v1', fetchImpl }, { uid: 'fixture', token: 'fixture' });
    await expect(check).rejects.toMatchObject({ status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('fails closed for an unexpected password-link response', async () => {
    const fetchImpl = vi.fn(async () => json({ valid: 'true' })) as unknown as typeof fetch;
    await expect(browserCheckPasswordResetLink({ baseUrl: 'https://example.test/api/v1', fetchImpl }, { uid: 'fixture', token: 'fixture' })).rejects.toThrow();
  });
  it('propagates rejection of a forged decline token without falling back to an unsigned URL', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL) => json({ detail: 'This referee link is invalid or has expired.' }, 403));
    await expect(browserRejectReferee({ baseUrl: 'https://example.test/api/v1', fetchImpl }, 'forged-token'))
      .rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/onboarding/referee-reject/forged-token/');
  });
  it('cookie-only current-user bootstrap does not refresh while bearer reads keep their access header', async () => {
    const { seen, options } = make(() => ({ id: 44, role: 'OWNER' }));
    expect((await browserSessionCurrentUser(options))?.id).toBe(44);
    await browserSessionCurrentUser(options, 'old-bearer');
    expect(seen.every(s => s.credentials === 'include')).toBe(true);
    expect(seen[0].headers.has('Authorization')).toBe(false);
    expect(seen[1].headers.get('Authorization')).toBe('Bearer old-bearer');
  });
  it('a 401 session is treated as anonymous; other errors do not impersonate anonymous', async () => {
    const options = { baseUrl: 'https://example.test/api/v1',
      fetchImpl: vi.fn(async () => json({ detail: 'No session' }, 401)) as unknown as typeof fetch };
    expect(await browserSessionCurrentUser(options)).toBeNull();
    options.fetchImpl = vi.fn(async () => json({ detail: 'Backend unavailable' }, 503)) as unknown as typeof fetch;
    await expect(browserSessionCurrentUser(options)).rejects.toThrow('Your account is temporarily unavailable.');
  });
  it('a stalled current-user check times out instead of hanging', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    try {
      const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
        init?.signal?.throwIfAborted();
        return json({ id: 1 });
      }) as unknown as typeof fetch;
      await expect(browserSessionCurrentUser({ baseUrl: 'https://example.test/api/v1', fetchImpl }))
        .rejects.toThrow('Your account is temporarily unavailable.');
      expect(timeout).toHaveBeenCalledWith(20000);
    } finally {
      timeout.mockRestore();
    }
  });
  it.each([400, 401, 403, 429])('browser login preserves structured %i error payloads', async (status) => {
    const fetchImpl = vi.fn(async (u: RequestInfo | URL) => {
      const path = new URL(String(u)).pathname;
      if (path.endsWith('csrf/')) return json({ csrfToken: 'csrf-token' });
      return json({ detail: `Error ${status}`, code: 'auth_error' }, status);
    }) as unknown as typeof fetch;
    const options = { baseUrl: 'https://example.test/api/v1', fetchImpl };
    await expect(browserLoginSession(options, { email: 'user@example.test', password: 'pw', remember_me: false }))
      .rejects.toMatchObject({ status, payload: { detail: `Error ${status}`, code: 'auth_error' } });
  });
  it.each([500, 503])('browser login strips raw %i server error payloads to protect against HTML/traceback leaks', async (status) => {
    const fetchImpl = vi.fn(async (u: RequestInfo | URL) => {
      const path = new URL(String(u)).pathname;
      if (path.endsWith('csrf/')) return json({ csrfToken: 'csrf-token' });
      return new Response('<html>Traceback leaked</html>', { status, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;
    const options = { baseUrl: 'https://example.test/api/v1', fetchImpl };
    const rejection = await browserLoginSession(options, { email: 'user@example.test', password: 'pw', remember_me: false })
      .catch(e => e);
    expect(rejection.status).toBe(status);
    expect(rejection.payload).toBeNull();
  });
  it('browser login fails safely when CSRF bootstrap returns 500/503 or empty token', async () => {
    const fetchImpl503 = vi.fn(async () => json({ detail: 'CSRF down' }, 503)) as unknown as typeof fetch;
    await expect(browserLoginSession({ baseUrl: 'https://example.test/api/v1', fetchImpl: fetchImpl503 },
      { email: 'user@example.test', password: 'pw', remember_me: false })).rejects.toMatchObject({ status: 503, payload: null });

    const fetchImplEmpty = vi.fn(async () => json({})) as unknown as typeof fetch;
    await expect(browserLoginSession({ baseUrl: 'https://example.test/api/v1', fetchImpl: fetchImplEmpty },
      { email: 'user@example.test', password: 'pw', remember_me: false }))
      .rejects.toThrow('Browser CSRF bootstrap did not return a token.');
  });
  it('websocket ticket uses the explicit bearer and preserves a body-object POST', async () => {
    const { seen, options } = make(() => ({ ticket: 'ws-secret' }));
    expect(await browserWebSocketTicket(options, 'access')).toBe('ws-secret');
    expect(seen[0].headers.get('Authorization')).toBe('Bearer access');
    expect(seen[0].body).toBe('{}');
  });
  it('public talent uses the anonymous paginated route', async () => {
    const { seen, options } = make(() => ({ results: [{ id: 3 }] }));
    await browserPublicTalentFeed(options, 3, 200);
    expect(seen[0].path).toBe('/api/v1/explorer-posts/public-feed/');
    expect(seen[0].headers.has('Authorization')).toBe(false);
  });
});
