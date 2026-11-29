import apiClient from './apiClient';
import { Platform } from 'react-native';
import { browserLoginSession, browserCompleteTwoFactorLogin, browserSendTwoFactorLoginCode, browserCorrectRegistrationEmail, NATIVE_IDENTITY_ROUTES, createNativeIdentityOperations, type CompleteTwoFactorLogin } from '@chemisttasker/shared-core';
import * as SecureStore from 'expo-secure-store';
import { resolveApiBaseUrl } from './apiUrl';

const TRUSTED_DEVICE_KEY = 'TRUSTED_LOGIN_DEVICE';
const nativeOperations = createNativeIdentityOperations(<T>(path: string, payload: object) => apiClient.post<T>(path, payload));

/**
 * Expo-only Axios compatibility boundary. The established interceptor owns
 * native secure credentials, platform labels, Expo-web CSRF, 401 refresh,
 * request timeout and error shapes; shared-core owns auth endpoint paths.
 * Intentionally retains AxiosResponse.data contract for legacy consumers.
 */
export const nativeIdentityTransport = {
  currentUser: () => apiClient.get(NATIVE_IDENTITY_ROUTES.me),
  login: async (email: string, password: string, options: { captcha_token?: string; recovery_code?: string } = {}) => {
    const saved = Platform.OS === 'web' ? null : await SecureStore.getItemAsync(TRUSTED_DEVICE_KEY).catch(() => null);
    let trusted_device_token: string | undefined;
    try { const parsed = saved && JSON.parse(saved); if (parsed?.email === email.trim().toLowerCase()) trusted_device_token = parsed.token; } catch {}
    const payload = { email, password, ...options, ...(trusted_device_token ? { trusted_device_token } : {}) };
    if (Platform.OS === 'web') return { data: await browserLoginSession({ baseUrl: resolveApiBaseUrl() || '' }, payload) };
    return apiClient.post(NATIVE_IDENTITY_ROUTES.login, payload, { withCredentials: true });
  },
  // One trusted-device record per install, bound to the email it was issued for.
  rememberTrustedDevice: (email: string, token: string) =>
    SecureStore.setItemAsync(TRUSTED_DEVICE_KEY, JSON.stringify({ email: email.trim().toLowerCase(), token })).catch(() => {}),
  completeTwoFactor: async (payload: CompleteTwoFactorLogin) => {
    const response = Platform.OS === 'web'
      ? { data: await browserCompleteTwoFactorLogin({ baseUrl: resolveApiBaseUrl() || '' }, payload) }
      : await nativeOperations.completeTwoFactor(payload);
    return response;
  },
  sendTwoFactorCode: (challenge_token: string) => Platform.OS === 'web'
    ? browserSendTwoFactorLoginCode({ baseUrl: resolveApiBaseUrl() || '' }, challenge_token)
    : nativeOperations.sendTwoFactorCode(challenge_token),
  correctRegistrationEmail: (email: string, newEmail: string, token: string) => Platform.OS === 'web'
    ? browserCorrectRegistrationEmail({ baseUrl: resolveApiBaseUrl() || '' }, email, newEmail, token)
    : nativeOperations.correctRegistrationEmail(email, newEmail, token),
  register: (payload: unknown) => apiClient.post(NATIVE_IDENTITY_ROUTES.register, payload),
  verifyEmailOtp: (email: string | undefined, otp: string) =>
    apiClient.post(NATIVE_IDENTITY_ROUTES.verifyEmailOtp, { email, otp }),
  resendEmailOtp: (email: string | undefined) =>
    apiClient.post(NATIVE_IDENTITY_ROUTES.resendEmailOtp, { email }),
};
