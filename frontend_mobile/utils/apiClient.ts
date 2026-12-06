import { AHPRA_UNREADABLE_MESSAGE, API_ENDPOINTS, NATIVE_IDENTITY_ROUTES, plainNotFoundMessage, reportAhpraError } from '@chemisttasker/shared-core';
// utils/apiClient.ts
import axios from 'axios';
import { Platform } from 'react-native';
import { clearStoredSession, expireAuthSession, getSessionGeneration, getValidAccessToken, isWebAccountDetached, refreshAccessToken } from './authSession';
import { getBrowserCsrfToken } from './browserAuth';
import { resolveApiBaseUrl } from './apiUrl';

// Prefer an env-driven base URL so the app can talk to the backend from devices/emulators.
// Set EXPO_PUBLIC_API_URL for Expo (e.g. http://192.168.1.10:8000/api).
const API_BASE_URL = resolveApiBaseUrl();
const IS_WEB = Platform.OS === 'web';
const CLIENT_PLATFORM = IS_WEB ? 'web' : 'mobile';

if (!API_BASE_URL) {
    // Fail fast in development so we don't silently point to localhost on devices.
    // Configure EXPO_PUBLIC_API_URL in your env (e.g., .env or project settings).
    throw new Error(
        'EXPO_PUBLIC_API_URL is not set. Please set it to your backend base URL (e.g., http://192.168.x.x:8000/api).'
    );
}

// Create axios instance
const apiClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: 15000,
    withCredentials: IS_WEB,
    headers: {
        'Content-Type': 'application/json',
        'X-Client-Platform': CLIENT_PLATFORM,
    },
});

// Cookie-based auth fallback AND Bearer token injection
apiClient.interceptors.request.use(
    async (config) => {
        const generation = getSessionGeneration();
        const publicAuthRequest = isPublicAuthRequest(config.url);
        if (IS_WEB && isWebAccountDetached() && !publicAuthRequest) throw new axios.CanceledError();
        if ((config as any)._sessionGeneration != null && (config as any)._sessionGeneration !== generation) {
            throw new axios.CanceledError();
        }
        (config as any)._sessionGeneration = generation;
        config.withCredentials = IS_WEB;
        config.headers['X-Client-Platform'] = CLIENT_PLATFORM;
        if (IS_WEB && !['get', 'head', 'options'].includes((config.method || 'get').toLowerCase())) {
            config.headers['X-CSRFToken'] = await getBrowserCsrfToken(API_BASE_URL);
        }
        if (generation !== getSessionGeneration()) throw new axios.CanceledError();
        // Signed-out auth calls need no token. Looking one up can refresh a dead session, and that refresh's
        // clearStoredSession() bumps the generation, which cancelled the sign-in itself ("canceled" on web).
        if (publicAuthRequest) {
            delete config.headers.Authorization;
            return config;
        }
        try {
            const token = await getValidAccessToken(API_BASE_URL);
            if (token) {
                config.headers.Authorization = `Bearer ${token}`;
            } else {
                delete config.headers.Authorization;
            }
        } catch (e) {
            // Ignore storage errors
        }
        if (generation !== getSessionGeneration()) throw new axios.CanceledError();
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Signed-out auth calls: their 401 is the server's answer (e.g. a wrong password), not an expired session.
const PUBLIC_AUTH_PATHS: string[] = [
    API_ENDPOINTS.login,
    NATIVE_IDENTITY_ROUTES.completeTwoFactor,
    NATIVE_IDENTITY_ROUTES.sendTwoFactorCode,
    NATIVE_IDENTITY_ROUTES.correctRegistrationEmail,
    API_ENDPOINTS.register,
    API_ENDPOINTS.verifyOtp,
    API_ENDPOINTS.resendOtp,
    API_ENDPOINTS.passwordReset,
    API_ENDPOINTS.passwordResetConfirm,
];
const isPublicAuthRequest = (url?: string) => PUBLIC_AUTH_PATHS.some((path) => url?.split('?')[0].endsWith(path));

let isRefreshing = false;
let failedQueue: any[] = [];

const processQueue = (error: any, token: string | null = null) => {
    failedQueue.forEach((prom) => {
        if (error) {
            prom.reject(error);
        } else {
            prom.resolve(token);
        }
    });
    failedQueue = [];
};

// Response interceptor for error handling and token refresh
apiClient.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;
        const generation = originalRequest?._sessionGeneration ?? getSessionGeneration();
        if (generation !== getSessionGeneration()) return Promise.reject(error);
        reportAhpraError(error.response?.data);
        if (error.response?.data?.code === 'ahpra_unreadable') {
          error.message = AHPRA_UNREADABLE_MESSAGE;
          error.response.data.detail = AHPRA_UNREADABLE_MESSAGE;
        }
        // Same plain copy as the shared transport for Django's default 404 ("No X matches the given query.").
        if (typeof error.response?.data?.detail === 'string') {
          error.response.data.detail = plainNotFoundMessage(error.response.status, error.response.data.detail);
        }

        // If 401 and we haven't retried yet, try to refresh token
        if (error.response?.status === 401 && !originalRequest._retry && !isPublicAuthRequest(originalRequest.url)) {
            originalRequest._retry = true;
            if (isRefreshing) {
                return new Promise(function (resolve, reject) {
                    failedQueue.push({ resolve, reject });
                })
                    .then(() => {
                        return apiClient(originalRequest);
                    })
                    .catch((err) => {
                        return Promise.reject(err);
                    });
            }

            isRefreshing = true;

            try {
                const nextToken = await refreshAccessToken(API_BASE_URL, true);
                if (generation !== getSessionGeneration()) throw new axios.CanceledError();
                if (!nextToken) {
                    await expireAuthSession();
                    throw error;
                }
                originalRequest.headers = originalRequest.headers || {};
                originalRequest.headers.Authorization = `Bearer ${nextToken}`;
                processQueue(null, null);
                return apiClient(originalRequest);
            } catch (refreshError) {
                processQueue(refreshError, null);
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        if (error.response?.status === 401 && originalRequest?._retry) await expireAuthSession();
        return Promise.reject(error);
    }
);

export const clearLocalAuthData = async () => {
    isRefreshing = false;
    failedQueue = [];
    await clearStoredSession();
};

export async function fetchWsTicket(): Promise<string | null> {
    try {
        const response = await apiClient.post('/users/ws-ticket/');
        return response.data?.ticket ?? null;
    } catch (e) {
        console.warn('Failed to fetch ws ticket', e);
        return null;
    }
}

export default apiClient;
