import { API_ENDPOINTS } from '../../constants/endpoints';
import { SESSION_SECURITY_ROUTES } from './sessionSecurity';
import type { CompleteTwoFactorLogin, EmailCodeSent, LoginSession } from './sessionSecurity';

/** Canonical auth wire routes; Vite and Next use browser CSRF/cookie transport.
 * Expo retains its secure-storage Axios interceptor while migrating React
 * callsites without duplicating literal endpoints or altering auth semantics.
 */
export const NATIVE_IDENTITY_ROUTES = {
  me: '/users/me/',
  login: API_ENDPOINTS.login,
  register: API_ENDPOINTS.register,
  verifyEmailOtp: API_ENDPOINTS.verifyOtp,
  resendEmailOtp: API_ENDPOINTS.resendOtp,
  completeTwoFactor: SESSION_SECURITY_ROUTES.completeTwoFactorLogin,
  sendTwoFactorCode: SESSION_SECURITY_ROUTES.sendTwoFactorLoginCode,
  correctRegistrationEmail: API_ENDPOINTS.correctRegistrationEmail,
} as const;

/** The native Axios adapter supplies its established POST transport, including
 * generation cancellation and public-auth 401 handling. Shared-core owns the
 * paths, payload shapes and response contract. This deliberately does not
 * replace the native interceptor with the browser cookie transport.
 */
export interface NativeIdentityTransport {
  post<T>(path: string, payload: object): Promise<{ data: T }>;
}

export function createNativeIdentityOperations(transport: NativeIdentityTransport) {
  return {
    completeTwoFactor: (payload: CompleteTwoFactorLogin) =>
      transport.post<LoginSession>(NATIVE_IDENTITY_ROUTES.completeTwoFactor, payload),
    sendTwoFactorCode: (challenge_token: string) =>
      transport.post<EmailCodeSent>(NATIVE_IDENTITY_ROUTES.sendTwoFactorCode, { challenge_token }).then(response => response.data),
    correctRegistrationEmail: (email: string, new_email: string, correction_token: string) =>
      transport.post<{ email: string }>(NATIVE_IDENTITY_ROUTES.correctRegistrationEmail, {
        email, new_email, correction_token,
      }).then(response => response.data),
  };
}
