import type { CurrentUserApi } from '../../contracts/accounts';
/** Domain-owned operations extracted from the established shared API. */
import { API_ENDPOINTS } from '../../constants/endpoints';
import { fetchApi } from '../../transport/application';
import { createApiClient } from '../../transport/client';
import { buildQuery } from '../../utils/serialization';
import type { LoginSession } from './sessionSecurity';
export function login(credentials: unknown) {
    return fetchApi<LoginSession>('/users/login/', { method: 'POST', body: JSON.stringify(credentials), skipAuth: true });
}
export type LogoutSessionOptions = {
    refreshToken?: string | null;
    isBrowser?: boolean;
    csrfToken?: string | null;
    deviceToken?: string | null;
    calendarDeviceId?: string | null;
};
export function logoutSession(
    { refreshToken = null, isBrowser = false, csrfToken = null, deviceToken = null, calendarDeviceId = null }: LogoutSessionOptions = {},
    transport?: { baseUrl: string; fetchImpl?: typeof fetch },
) {
    const headers = {
        'Content-Type': 'application/json',
        'X-Client-Platform': isBrowser ? 'web' : 'mobile',
        ...(isBrowser && csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
    };
    const request = {
        method: 'POST',
        body: JSON.stringify(isBrowser ? {} : { refresh: refreshToken, ...(deviceToken ? { device_token: deviceToken } : {}),
            ...(calendarDeviceId ? { calendar_device_id: calendarDeviceId } : {}) }),
        headers,
        credentials: isBrowser ? 'include' as const : 'omit' as const,
        signal: AbortSignal.timeout?.(15000),
    };
    if (transport) return createApiClient(transport).request('/users/logout/', { ...request, auth: false });
    return fetchApi('/users/logout/', {
        ...request,
        skipAuth: true,
    });
}
export function register(data: unknown) {
    return fetchApi('/users/register/', { method: 'POST', body: JSON.stringify(data) });
}
export function refreshToken(refresh: string) {
    return fetchApi('/users/token/refresh/', { method: 'POST', body: JSON.stringify({ refresh }), skipAuth: true });
}
export function refreshNativeSession(baseUrl: string, refresh: string) {
    return createApiClient({ baseUrl, credentials: 'omit' }).post<{ access: string; refresh?: string }>(
        '/users/token/refresh/', { refresh }, {
            auth: false, headers: { 'X-Client-Platform': 'mobile' }, signal: AbortSignal.timeout?.(20000),
        },
    );
}
export function verifyOtp(data: unknown) {
    return fetchApi('/users/verify-otp/', { method: 'POST', body: JSON.stringify(data) });
}
export function resendOtp(data: unknown) {
    return fetchApi('/users/resend-otp/', { method: 'POST', body: JSON.stringify(data) });
}
export function mobileRequestOtp(data: unknown) {
    return fetchApi('/users/mobile/request-otp/', { method: 'POST', body: JSON.stringify(data) });
}
export function mobileVerifyOtp(data: unknown) {
    return fetchApi('/users/mobile/verify-otp/', { method: 'POST', body: JSON.stringify(data) });
}
/** New to pharmacy (overseas) only: skip the Australian mobile check; a verified photo ID stands in for it. */
export function skipMobileOverseas(data: { first_name: string; last_name: string; username: string }) {
    return fetchApi('/users/mobile/skip-overseas/', { method: 'POST', body: JSON.stringify(data) });
}
export function mobileResendOtp(data: unknown) {
    return fetchApi('/users/mobile/resend-otp/', { method: 'POST', body: JSON.stringify(data) });
}
export type AccountLifecycleState = 'ACTIVE' | 'PAUSED' | 'DELETION_PENDING' | 'DELETED';
export type AccountBookingObligation = {
    assignment_id: number; shift_id: number; pharmacy_id: number;
    kind: 'BOOKING' | 'INTERNAL_ROSTER'; party?: string; end_at?: string;
};
export type AccountLifecycleStatus = {
    state: AccountLifecycleState; can_participate: boolean; waiting_days: number;
    financial_retention_years: number; paused_at: string | null; requested_at: string | null;
    deletion_due_at: string | null; erased_at: string | null; cleanup_pending: boolean;
    booking_obligations: AccountBookingObligation[]; cancellation_path: string; detail: string;
};
function verifiedAccountLifecycle(value: unknown, expected?: readonly AccountLifecycleState[]): AccountLifecycleStatus {
    const row = value as AccountLifecycleStatus | null;
    const states: readonly string[] = ['ACTIVE', 'PAUSED', 'DELETION_PENDING', 'DELETED'];
    const dateFields = ['paused_at', 'requested_at', 'deletion_due_at', 'erased_at'] as const;
    if (!row || typeof row !== 'object' || !states.includes(row.state)
        || (expected && !expected.includes(row.state))
        || typeof row.can_participate !== 'boolean' || typeof row.cleanup_pending !== 'boolean'
        || (row.state !== 'ACTIVE' && row.can_participate)
        || row.waiting_days !== 30 || row.financial_retention_years !== 7
        || typeof row.detail !== 'string' || row.cancellation_path !== '/dashboard/booking-cancellations'
        || dateFields.some(field => row[field] !== null && (typeof row[field] !== 'string' || !Number.isFinite(Date.parse(row[field]!))))
        || (row.state === 'DELETION_PENDING' && (!row.requested_at || !row.deletion_due_at))
        || !Array.isArray(row.booking_obligations)
        || row.booking_obligations.some(booking => !booking || !['BOOKING', 'INTERNAL_ROSTER'].includes(booking.kind)
            || !['assignment_id', 'shift_id', 'pharmacy_id'].every(key => Number.isSafeInteger((booking as unknown as Record<string, unknown>)[key])))) {
        throw new Error('Your account status could not be verified. Check your account and retry.');
    }
    return row;
}
export async function getAccountLifecycle() {
    return verifiedAccountLifecycle(await fetchApi<unknown>(API_ENDPOINTS.deleteAccount));
}
export async function updateAccountLifecycle(action: 'pause' | 'resume' | 'cancel_deletion' | 'retry_cleanup') {
    return verifiedAccountLifecycle(await fetchApi<unknown>(API_ENDPOINTS.deleteAccount, { method: 'POST', body: JSON.stringify({ action }) }),
        action === 'pause' ? ['PAUSED'] : action === 'retry_cleanup' ? ['ACTIVE', 'DELETION_PENDING'] : ['ACTIVE']);
}
export async function deleteAccount(data: { reason: string; pauseOffered: true }) {
    return verifiedAccountLifecycle(await fetchApi<unknown>(API_ENDPOINTS.deleteAccount, {
        method: 'DELETE', body: JSON.stringify({ reason: data.reason, pause_offered: data.pauseOffered }),
    }), ['DELETION_PENDING', 'DELETED']);
}
export function getCurrentUser() {
    return fetchApi<CurrentUserApi>('/users/me/');
}
export function passwordReset(email: string) {
    return fetchApi('/users/password-reset/', { method: 'POST', body: JSON.stringify({ email }), skipAuth: true });
}
export function passwordResetConfirm(data: unknown) {
    return fetchApi('/users/password-reset-confirm/', { method: 'POST', body: JSON.stringify(data), skipAuth: true });
}
export function contactSupport(payload: unknown) {
    return fetchApi(API_ENDPOINTS.contactSupport, { method: 'POST', body: JSON.stringify(payload) });
}
export function inviteOrgUser(data: unknown) {
    return fetchApi('/users/invite-org-user/', { method: 'POST', body: JSON.stringify(data) });
}
export function getOrganizationMemberships(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi(`/users/organization-memberships/${query}`);
}
export function updateOrganizationMembership(id: number | string, data: unknown) {
    return fetchApi(`/users/organization-memberships/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
}
export function deleteOrganizationMembership(id: number | string) {
    return fetchApi(`/users/organization-memberships/${id}/`, { method: 'DELETE' });
}
export function getOrganizationRoleDefinitions() {
    return fetchApi('/users/organization-role-definitions/');
}
export function searchUsers(query: string) {
    return fetchApi(`/users/?search=${encodeURIComponent(query)}`);
}
export function chooseAccountType(
    role: string,
    options: { pharmacy_id?: number | null; staff_role?: string | null } = {},
) {
    return fetchApi<{
        onboarding_url: string;
        role: string;
        staff_role: string;
        pharmacy_id: number;
    }>('/users/me/account-type/', {
        method: 'POST',
        body: JSON.stringify({ role, ...options }),
    });
}
