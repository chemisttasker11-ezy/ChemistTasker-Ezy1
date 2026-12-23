/**
 * Explicit browser transport for unauthenticated and cookie-backed identity
 * journeys. Vite and Next supply their own API base; no global user/session
 * state or Next SSR cookies live in this module.
 *
 * Cross-origin public registration intentionally uses same-origin credentials,
 * matching the browser's original axios defaults. Cookie login/OTP is explicit.
 */
import { API_ENDPOINTS } from '../../constants/endpoints';
import { createApiClient, ApiError } from '../../transport/client';
import { fetchApi } from '../../transport/application';
import type { CurrentUserApi } from '../../contracts/accounts';
import type { ExplorerPostApi } from '../../types';
import type { Collection } from '../../contracts/common';
import { SESSION_SECURITY_ROUTES } from './sessionSecurity';
import type { CompleteTwoFactorLogin, EmailCodeSent, LoginCredentials, LoginSession } from './sessionSecurity';
import { logoutSession } from './api';
import { parseRefereeRequestContext, parseRefereeMutationContext, refereePathToken, refereeUsesAccount } from '../onboarding/referees';
import { browserSessionIsSignedOut, createBrowserLogoutQueue, withBrowserSessionLock } from './browserSession';

export type BrowserIdentityTransport = { baseUrl: string; fetchImpl?: typeof fetch };
const client = (options: BrowserIdentityTransport, credentials: RequestCredentials = 'same-origin', bearer?: string | null) =>
  createApiClient({
    baseUrl: options.baseUrl,
    credentials,
    getAuthToken: bearer ? () => bearer : undefined,
    fetchImpl: options.fetchImpl,
  });
const publicRequest = { auth: false, retryAuth: false } as const;
const browserLabel = { 'X-Client-Platform': 'web' };
const withPendingSignOut = <T extends object>(payload: T, replace: boolean) =>
  replace ? { ...payload, replace_pending_browser_session: true } : payload;
export async function browserCsrfToken(options: BrowserIdentityTransport): Promise<string> {
  const result = await client(options, 'include').get<{ csrfToken: string }>(
    '/users/csrf/', undefined, { ...publicRequest, headers: browserLabel, cache: 'no-store', signal: AbortSignal.timeout?.(15000) },
  );
  if (!result?.csrfToken) throw new Error('Browser CSRF bootstrap did not return a token.');
  return result.csrfToken;
}
export async function browserLoginSession(
  options: BrowserIdentityTransport, payload: Omit<LoginCredentials, 'device_name' | 'trusted_device_token'>,
): Promise<LoginSession> {
  return browserLogoutQueue.login(
    () => browserCsrfToken(options),
    (csrf, replace) => client(options, 'include').post<LoginSession>(API_ENDPOINTS.login, withPendingSignOut(payload, replace), {
      ...publicRequest, headers: { ...browserLabel, 'X-CSRFToken': csrf }, signal: AbortSignal.timeout?.(20000),
    }),
  );
}
export async function browserCompleteTwoFactorLogin(
  options: BrowserIdentityTransport, payload: CompleteTwoFactorLogin,
): Promise<LoginSession> {
  return browserLogoutQueue.login(
    () => browserCsrfToken(options),
    (csrf, replace) => client(options, 'include').post<LoginSession>(SESSION_SECURITY_ROUTES.completeTwoFactorLogin, withPendingSignOut(payload, replace), {
      ...publicRequest, headers: { ...browserLabel, 'X-CSRFToken': csrf }, signal: AbortSignal.timeout?.(20000),
    }),
  );
}
export async function browserSendTwoFactorLoginCode(
  options: BrowserIdentityTransport, challenge_token: string,
): Promise<EmailCodeSent> {
  const csrf = await browserCsrfToken(options);
  return client(options, 'include').post<EmailCodeSent>(SESSION_SECURITY_ROUTES.sendTwoFactorLoginCode, { challenge_token }, {
    ...publicRequest,
    headers: { ...browserLabel, 'X-CSRFToken': csrf },
  });
}

export const browserLogoutQueue = createBrowserLogoutQueue(async baseUrl => {
  const options = { baseUrl };
  await logoutSession({ isBrowser: true, csrfToken: await browserCsrfToken(options) }, options);
});

export async function browserRefreshSession(options: BrowserIdentityTransport) {
  return withBrowserSessionLock(async () => {
    if (browserSessionIsSignedOut()) throw new ApiError('You have signed out.', 401, null);
    return client(options, 'include').post<{ access: string; refresh?: string }>('/users/token/refresh/', {}, {
      ...publicRequest, headers: { ...browserLabel, 'X-CSRFToken': await browserCsrfToken(options) },
      cache: 'no-store', signal: AbortSignal.timeout?.(20000),
    });
  });
}

export function startBrowserLogoutRetry(): () => void {
  const retry = () => {
    // Don't start a cookie-clearing request ahead of sign-in on the auth screens.
    const path = window.location?.pathname ?? '';
    if (/\/(?:login|sign-in|verify-otp|otp-verify)\/?$/.test(path)) return;
    void browserLogoutQueue.retry().catch(() => undefined);
  };
  retry();
  window.addEventListener('online', retry);
  return () => window.removeEventListener('online', retry);
}

export async function browserVerifyEmailOtp(options: BrowserIdentityTransport, email: string, otp: string) {
  // Web registration verifies only the email; the following sign-in issues cookies.
  const csrf = await browserCsrfToken(options);
  return client(options, 'include').post(API_ENDPOINTS.verifyOtp, { email, otp }, {
    ...publicRequest, headers: { ...browserLabel, 'X-CSRFToken': csrf }, signal: AbortSignal.timeout?.(20000),
  });
}
export async function browserResendEmailOtp(options: BrowserIdentityTransport, email: string) {
  // Preserve the original resend request contract: browser cookie and platform
  // label, without injecting an unsolicited CSRF token.
  return client(options, 'include').post(API_ENDPOINTS.resendOtp, { email }, {
    ...publicRequest, headers: browserLabel,
  });
}
export async function browserRegisterAccount(options: BrowserIdentityTransport, payload: unknown) {
  return client(options).post<{ correction_token: string }>(API_ENDPOINTS.register, payload as object, publicRequest);
}
let registrationCorrection: { email: string; token: string } | null = null;
export function rememberRegistrationCorrection(email: string, token: string) {
  registrationCorrection = { email: email.trim().toLowerCase(), token };
}
export function getRegistrationCorrection(email: string) {
  return registrationCorrection?.email === email.trim().toLowerCase() ? registrationCorrection.token : null;
}
export function clearRegistrationCorrection() { registrationCorrection = null; }

export async function browserCorrectRegistrationEmail(
  options: BrowserIdentityTransport, email: string, new_email: string, correction_token: string,
): Promise<{ email: string }> {
  const csrf = await browserCsrfToken(options);
  return client(options, 'include').post(API_ENDPOINTS.correctRegistrationEmail, { email, new_email, correction_token }, {
    ...publicRequest, headers: { ...browserLabel, 'X-CSRFToken': csrf },
  });
}
export async function browserRequestPasswordReset(options: BrowserIdentityTransport, email: string) {
  return client(options).post(API_ENDPOINTS.passwordReset, { email }, publicRequest);
}
export async function browserCheckPasswordResetLink(
  options: BrowserIdentityTransport, pair: { uid: string; token: string }, signal?: AbortSignal,
): Promise<boolean> {
  const result = await client(options, 'omit').post<unknown>(
    API_ENDPOINTS.passwordResetLinkCheck, { uid: pair.uid, token: pair.token },
    { ...publicRequest, cache: 'no-store', referrerPolicy: 'no-referrer', signal },
  );
  if (result && typeof result === 'object' && 'valid' in result && typeof result.valid === 'boolean') {
    return result.valid;
  }
  throw new Error('The password link could not be checked.');
}
export async function browserSubmitReferee(
  options: BrowserIdentityTransport, invitationToken: string, payload: unknown,
) {
  const account = refereeUsesAccount(invitationToken);
  const csrf = account ? await browserCsrfToken(options) : undefined;
  return parseRefereeMutationContext(await client(options, account ? 'include' : 'omit').post(
    API_ENDPOINTS.submitRefereeResponse(refereePathToken(invitationToken)), payload as object,
    { ...publicRequest, ...(csrf ? { headers: { ...browserLabel, 'X-CSRFToken': csrf } } : {}) },
  ));
}
export async function browserGetRefereeRequest(options: BrowserIdentityTransport, invitationToken: string) {
  const account = refereeUsesAccount(invitationToken);
  return parseRefereeRequestContext(await client(options, account ? 'include' : 'omit').get(
    API_ENDPOINTS.submitRefereeResponse(refereePathToken(invitationToken)), undefined,
    { ...publicRequest, cache: 'no-store' },
  ));
}
export async function browserRejectReferee(
  options: BrowserIdentityTransport, invitationToken: string,
) {
  const account = refereeUsesAccount(invitationToken);
  const csrf = account ? await browserCsrfToken(options) : undefined;
  return parseRefereeMutationContext(await client(options, account ? 'include' : 'omit').post(
    API_ENDPOINTS.refereeRejectByToken(refereePathToken(invitationToken)), undefined,
    { ...publicRequest, ...(csrf ? { headers: { ...browserLabel, 'X-CSRFToken': csrf } } : {}) },
  ));
}
export async function browserMagicMembershipInfo<T>(
  options: BrowserIdentityTransport, invitationToken: string,
): Promise<T> {
  return client(options).get<T>(API_ENDPOINTS.magicMembershipInfo(invitationToken), undefined, publicRequest);
}
export async function browserSubmitMagicMembership(
  options: BrowserIdentityTransport, invitationToken: string, payload: Record<string, unknown>, signedIn: boolean,
) {
  const url = API_ENDPOINTS.magicMembershipApply(invitationToken);
  return signedIn
    ? fetchApi(url, { method: 'POST', body: payload })
    : client(options).post(url, payload, publicRequest);
}
export async function browserSessionCurrentUser(
  options: BrowserIdentityTransport, accessToken?: string | null,
): Promise<CurrentUserApi | null> {
  if (browserSessionIsSignedOut()) return null;
  try {
    // A stalled identity check would leave the dashboard hidden: time it out so the Reconnect prompt shows.
    return await client(options, 'include', accessToken).get<CurrentUserApi>('/users/me/', undefined, {
      auth: Boolean(accessToken), retryAuth: false, signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw new Error('Your account is temporarily unavailable.');
  }
}
export async function browserWebSocketTicket(options: BrowserIdentityTransport, accessToken: string): Promise<string | null> {
  const data = await client(options, 'same-origin', accessToken).post<{ ticket?: string }>(
    '/users/ws-ticket/', {}, { auth: true, retryAuth: false },
  );
  return data?.ticket ?? null;
}
export function browserPublicTalentFeed(options: BrowserIdentityTransport, page: number, pageSize = 200,
  filters: Record<string, unknown> = {}, signal?: AbortSignal) {
  return client(options).get<Collection<ExplorerPostApi>>('/explorer-posts/public-feed/', {
    ...filters, page, page_size: pageSize,
  }, { ...publicRequest, signal });
}
