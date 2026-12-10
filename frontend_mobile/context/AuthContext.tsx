import { AhpraProvider } from './AhpraContext';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  getOnboarding,
  rememberRegistrationCorrection,
  hasAdminCapability,
  LOGOUT_QUEUED_MESSAGE,
  normalizeAdminCapability,
  login as sharedLogin,
  startBrowserLogoutRetry,
  type CompleteTwoFactorLogin,
  type AuthorityMembership,
  type AuthorityAdminAssignment,
} from '@chemisttasker/shared-core';
import { nativeIdentityTransport } from '../utils/nativeIdentityTransport';
import { getSessionReturnRoute } from '../utils/authReturnRoute';
import { resolveApiBaseUrl } from '../utils/apiUrl';
import { registerForPushNotificationsAsync, registerDeviceTokenWithBackend } from '../utils/pushNotifications';
import * as Device from 'expo-device';
import { claimExpiredPosting, clearStoredSession, getSessionGeneration, invalidateSessionGeneration, getValidAccessToken, primeInMemorySession, readStoredSession, retryQueuedLogout, signOutStoredSession, watchSessionExpiry, watchWebAccountChange, writeStoredSession } from '../utils/authSession';
import {
  addNetworkDiagnostic,
  describeRequestError,
  getNetworkDiagnosticsSnapshot,
  networkDiagnosticsEnabled,
} from '../utils/networkDiagnostics';
import { authenticateWithBiometrics, disableBiometricLogin, getBiometricAvailability, getSavedBiometricUser } from '../utils/biometricAuth';

// --- Types ---
export type User = {
  id?: number;
  username: string;
  email?: string;
  role: string;
  mobile_number?: string | null;
  is_mobile_verified?: boolean;
  /** New to pharmacy (overseas) skipped the mobile check; photo ID verifies them instead. */
  mobile_check_skipped?: boolean;
  newcomer_type?: string | null;
  first_name?: string;
  last_name?: string;
  profile_photo?: string;
  profile_photo_url?: string;
  memberships?: AuthorityMembership[];
  admin_assignments?: AuthorityAdminAssignment[];
  billing_active?: boolean;
  in_free_trial?: boolean;
};


interface RegisterData {
  email: string;
  password: string;
  confirm_password: string;
  first_name?: string;
  last_name?: string;
  role: string;
  accepted_terms: boolean;
  legal_versions: Record<string, string>;
  captcha_token?: string | null;
  referral_code?: string;
  referral_shift_id?: number;
  referral_event_id?: number;
}

type AuthenticatedLogin = { user: User; generation: number };

type AuthContextType = {
  access: string | null;
  token: string | null;
  refresh: string | null;
  user: User | null;
  identityGeneration: number | null;
  hasCapability: (capability: string, pharmacyId?: number | string | null) => boolean;
  login: (access: string, refresh: string | null, user: User) => Promise<void>;
  loginWithCredentials: (email: string, password: string, options?: { captcha_token?: string; recovery_code?: string }) => Promise<AuthenticatedLogin>;
  loginWithStoredSession: () => Promise<User>;
  completeTwoFactor: (payload: CompleteTwoFactorLogin, email: string) => Promise<AuthenticatedLogin>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  verifyOTP: (code: string, email?: string) => Promise<void>;
  resendOTP: (email?: string) => Promise<void>;
  markMobileVerified: (updates?: Partial<User>) => Promise<void>;
  markMobileCheckSkipped: (updates?: Partial<User>) => Promise<void>;
  updateUserProfilePhoto: (photoUrl: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  isLoading: boolean;
  expiredSession: { returnTo: string | null } | null;
  clearExpiredSession: () => void;
};

const AuthContext = createContext<AuthContextType>({
  access: null,
  token: null,
  refresh: null,
  user: null,
  identityGeneration: null,
  hasCapability: () => false,
  login: async () => { },
  loginWithCredentials: async () => ({ user: { id: 0, username: '', role: '' }, generation: 0 }),
  completeTwoFactor: async () => ({ user: { id: 0, username: '', role: '' }, generation: 0 }),
  loginWithStoredSession: async () => ({ id: 0, username: '', role: '' }),
  register: async () => { },
  logout: async () => { },
  verifyOTP: async () => { },
  resendOTP: async () => { },
  markMobileVerified: async () => { },
  markMobileCheckSkipped: async () => { },
  updateUserProfilePhoto: async () => { },
  refreshUser: async () => { },
  isLoading: true,
  expiredSession: null,
  clearExpiredSession: () => {},
});

type AuthProviderProps = {
  children: ReactNode;
};

export function AuthProvider({ children }: AuthProviderProps) {
  const [access, setAccess] = useState<string | null>(null);
  const [refresh, setRefresh] = useState<string | null>(null);
  const [user, setUserState] = useState<User | null>(null);
  // Consumers can distinguish the committed identity from an auth transition
  // (including a new sign-in for the same account).
  const committedIdentity = useRef<{ user: User; generation: number } | null>(null);
  const setUser = useCallback((next: User | null) => {
    committedIdentity.current = next ? { user: next, generation: getSessionGeneration() } : null;
    setUserState(next);
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshingProfile, setIsRefreshingProfile] = useState(false);
  const [triedPhotoRefresh, setTriedPhotoRefresh] = useState(false);
  const [registeredPush, setRegisteredPush] = useState(false);
  const [expiredSession, setExpiredSession] = useState<AuthContextType['expiredSession']>(null);
  const clearExpiredSession = useCallback(() => setExpiredSession(null), []);
  const pushTokenRef = useRef<string | null>(null);
  const pushRegistrationRef = useRef<Promise<void> | null>(null);
  // Session generation whose cached identity could not be verified (offline start); null once verified.
  const unverifiedGenerationRef = useRef<number | null>(null);

  const clearLocalAuthState = useCallback(() => {
    setAccess(null);
    setRefresh(null);
    setUser(null);
    setRegisteredPush(false);
    pushTokenRef.current = null;
    setIsLoading(false);
  }, [setUser]);

  // Load user from cookie session at app startup
  useEffect(() => {
    const loadStoredAuth = async (reverify = false) => {
      const bootstrapId = getSessionGeneration();
      if (reverify) {
        // A sign-in or sign-out since the offline start owns the session; claiming the run stops overlaps.
        if (unverifiedGenerationRef.current !== bootstrapId) return;
        unverifiedGenerationRef.current = null;
      }
      try {
        const baseURL = resolveApiBaseUrl();
        const session = await readStoredSession();
        if (getSessionGeneration() !== bootstrapId) return;
        const nextAccess = session?.access || session?.tokens?.access || null;
        const nextRefresh = session?.refresh || session?.tokens?.refresh || null;
        const nextUser = session?.user ? normalizeUser(session.user) : null;
        primeInMemorySession(session);

        if (!reverify && (nextAccess || nextRefresh) && nextUser) {
          const [availability, biometricUser] = await Promise.all([
            getBiometricAvailability(),
            getSavedBiometricUser(),
          ]);
          const savedUserMatches =
            biometricUser &&
            ((biometricUser.id != null && nextUser.id != null && String(biometricUser.id) === String(nextUser.id)) ||
              (biometricUser.email && nextUser.email && biometricUser.email.toLowerCase() === nextUser.email.toLowerCase()));
          if (getSessionGeneration() !== bootstrapId) return;

          if (availability.available && savedUserMatches) {
            const passed = await authenticateWithBiometrics(availability.label);
            if (getSessionGeneration() !== bootstrapId) return;
            if (!passed) {
              primeInMemorySession(null);
              setAccess(null);
              setRefresh(null);
              setUser(null);
              setIsLoading(false);
              return;
            }
          } else if (biometricUser && !savedUserMatches) {
            await disableBiometricLogin();
          }
        }

        // Offline or server down (no response, 5xx, or a refresh that failed without being rejected)
        // keeps the stored session; only a server rejection (401/403, refresh 400/401) signs out.
        let offline = false;
        if (baseURL) {
          const token = await getValidAccessToken(baseURL);
          const refreshGeneration = getSessionGeneration();
          if (refreshGeneration !== bootstrapId) {
            // A rejected refresh clears its own session and advances the generation.
            if (!token) {
              const remainingSession = await readStoredSession();
              if (!remainingSession && getSessionGeneration() === refreshGeneration) {
                primeInMemorySession(null);
                setAccess(null);
                setRefresh(null);
                setUser(null);
                setIsLoading(false);
              }
            }
            return;
          }
          if (token) {
            const meResponse = await nativeIdentityTransport.currentUser().catch((err) => {
              const status = err?.response?.status;
              offline = !status || status >= 500;
              return null;
            });
            if (meResponse?.data) {
              const currentUser = normalizeUser(meResponse.data);
              const refreshedSession = await readStoredSession();
              if (getSessionGeneration() !== bootstrapId) return;
              const saved = await writeStoredSession({
                access: refreshedSession?.access || refreshedSession?.tokens?.access || token,
                refresh: refreshedSession?.refresh || refreshedSession?.tokens?.refresh || nextRefresh,
                user: currentUser,
              }, bootstrapId);
              if (saved) {
                const recoveryDestination = await claimExpiredPosting(currentUser.id, bootstrapId);
                if (getSessionGeneration() !== bootstrapId) return;
                if (recoveryDestination) setExpiredSession({ returnTo: recoveryDestination });
                setAccess(refreshedSession?.access || refreshedSession?.tokens?.access || token);
                setRefresh(refreshedSession?.refresh || refreshedSession?.tokens?.refresh || nextRefresh);
                setUser(currentUser);
                setIsLoading(false);
                return;
              }
            }
          } else {
            offline = !!nextRefresh;
          }
        }
        if (offline && nextUser && getSessionGeneration() === bootstrapId) {
          // B52: the cached role is unverified; check again on the next foreground or reconnect.
          unverifiedGenerationRef.current = bootstrapId;
          if (reverify) return;
          setAccess(nextAccess);
          setRefresh(nextRefresh);
          setUser(nextUser);
          setIsLoading(false);
          return;
        }
      } catch {
        // handled below
      }

      // Secure storage can fail (e.g. Keychain unavailable/locked). Never leave the app on the
      // loading screen: an unreadable or unverified session is treated as signed out (B52);
      // a sign-in that started meanwhile bumped the generation and owns the session.
      const finalGeneration = getSessionGeneration();
      if (finalGeneration !== bootstrapId) {
        const remainingSession = await readStoredSession();
        if (!remainingSession && getSessionGeneration() === finalGeneration) {
          primeInMemorySession(null);
          setAccess(null);
          setRefresh(null);
          setUser(null);
          setIsLoading(false);
        }
        return;
      }
      // Normal signed-out bootstrap must not erase a valid rejected-session recovery.
      const clearPromise = clearStoredSession(undefined, true).catch(() => undefined);
      const clearGeneration = getSessionGeneration();
      await clearPromise;
      if (getSessionGeneration() !== clearGeneration) return;
      primeInMemorySession(null);
      setAccess(null);
      setRefresh(null);
      setUser(null);
      setIsLoading(false);
    };
    const stopWatchingExpiry = watchSessionExpiry(returnTo => {
      setExpiredSession({ returnTo: returnTo ?? getSessionReturnRoute() });
      clearLocalAuthState();
    });
    const stopWatchingAccountChange = Platform.OS === 'web' ? watchWebAccountChange(() => {
      unverifiedGenerationRef.current = null;
      pushRegistrationRef.current = null;
      setIsRefreshingProfile(false);
      setTriedPhotoRefresh(false);
      clearExpiredSession();
      clearLocalAuthState();
    }) : undefined;
    const stopBrowserLogoutRetry = Platform.OS === 'web' ? startBrowserLogoutRetry() : undefined;
    if (!stopBrowserLogoutRetry) void retryQueuedLogout();
    loadStoredAuth();
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void retryQueuedLogout();
        void loadStoredAuth(true);
      }
    });
    const unsubscribeNetInfo = NetInfo.addEventListener((state) => {
      if (state.isConnected) {
        void retryQueuedLogout();
        void loadStoredAuth(true);
      }
    });
    return () => {
      stopWatchingExpiry();
      stopWatchingAccountChange?.();
      stopBrowserLogoutRetry?.();
      appStateSubscription.remove();
      unsubscribeNetInfo();
    };
  }, [clearExpiredSession, clearLocalAuthState]);

  useEffect(() => {
    const generation = getSessionGeneration();
    const setupPush = async () => {
      if (!user || registeredPush) return;
      try {
        const token = await registerForPushNotificationsAsync();
        if (generation !== getSessionGeneration()) return;
        if (token) {
          pushTokenRef.current = token;
          const platform = Device.osName?.toLowerCase().includes('ios') ? 'ios' : 'android';
          await registerDeviceTokenWithBackend(token, platform as 'ios' | 'android');
        }
        if (generation === getSessionGeneration()) setRegisteredPush(true);
      } catch (err) {
        console.error('Push registration failed', err);
      }
    };
    pushRegistrationRef.current = (pushRegistrationRef.current ?? Promise.resolve()).then(setupPush);
  }, [access, user, registeredPush]);

  const normalizeUser = (u: any): User => {
    if (!u) return u;
    const photo = u.profile_photo_url || u.profile_photo || u.profilePhoto;
    const role = typeof u.role === 'string' ? u.role.toUpperCase() : u.role;
    return { ...u, role, profile_photo_url: photo, profile_photo: photo };
  };

  const fetchOnboardingProfile = async (role?: string, existing?: any) => {
    const normalizedRole = (role || '').toLowerCase();
    const safeRole = normalizedRole === 'other_staff' ? 'otherstaff' : normalizedRole || 'pharmacist';
    const data = await getOnboarding(safeRole);
    const merged = { ...(existing ?? {}), ...(data as any) };
    // Do not allow onboarding payloads to change authenticated identity/role.
    if (existing?.role) merged.role = existing.role;
    if (existing?.id != null) merged.id = existing.id;
    if (existing?.email) merged.email = existing.email;
    return normalizeUser(merged);
  };

  const getLoginErrorMessage = (error: any) => {
    const data = error?.response?.data ?? error?.payload ?? error?.data;
    const detail = data?.detail || data?.message;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(data?.non_field_errors) && data.non_field_errors[0]) return data.non_field_errors[0];
    if (Array.isArray(data?.email) && data.email[0]) return data.email[0];
    return error?.message || 'Login failed';
  };

  const login = async (newAccess: string, newRefresh: string | null, userInfo: User) => {
    const generation = invalidateSessionGeneration();
    const baseUser = normalizeUser(userInfo);
    if (!await writeStoredSession({
      access: newAccess || null,
      refresh: newRefresh || null,
      user: baseUser,
    }, generation, { fromSignIn: true }) || generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    const recoveryDestination = await claimExpiredPosting(baseUser.id, generation);
    if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    if (recoveryDestination) setExpiredSession({ returnTo: recoveryDestination });
    setAccess(newAccess || null);
    setRefresh(newRefresh || null);
    setUser(baseUser);
    setIsLoading(false);
    setRegisteredPush(false);

    // A profile request may fail without invalidating a successful sign-in,
    // but a superseded session may never return its old account to a route.
    const hydrated = await fetchOnboardingProfile(baseUser.role, baseUser).catch((error) => {
      console.debug('Onboarding profile fetch skipped:', error?.message || error);
      return null;
    });
    if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    if (hydrated) {
      if (!await writeStoredSession({
        access: newAccess || null,
        refresh: newRefresh || null,
        user: hydrated,
      }, generation) || generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
      setUser(hydrated);
    }
  };

  const loginWithCredentials = async (email: string, password: string, options: { captcha_token?: string; recovery_code?: string } = {}) => {
    const generation = invalidateSessionGeneration();
    try {
      addNetworkDiagnostic('login-attempt', { api: process.env.EXPO_PUBLIC_API_URL });
      const response: any = await nativeIdentityTransport.login(email, password, options);
      if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
      const payload = response?.data ?? response;
      const userData = payload.user || payload.userData || payload.profile;
      const newAccess = payload.access;
      const newRefresh = Platform.OS === 'web' ? null : payload.refresh;
      if (!userData) {
        throw new Error('Unexpected login response');
      }
      if (!newAccess || (Platform.OS !== 'web' && !newRefresh)) {
        throw new Error('Login did not return API tokens.');
      }
      await login(newAccess, newRefresh, userData);
      if (getSessionGeneration() !== generation + 1) throw new Error('Sign-in was cancelled.');
      return { user: normalizeUser(userData), generation: generation + 1 };
    } catch (directError: any) {
      if (generation !== getSessionGeneration()) throw directError;
      addNetworkDiagnostic('login-axios-error', describeRequestError('axios', directError));
      const status = directError?.response?.status ?? directError?.status;
      if ([400, 401, 403, 429].includes(status)) {
        const problem = directError?.response?.data ?? directError?.payload;
        const error = new Error(getLoginErrorMessage(directError));
        Object.assign(error, { payload: problem });
        throw error;
      }
      if (Platform.OS === 'web') {
        // Shared-core's native fallback does not carry the browser cookie/CSRF session.
        throw new Error(getLoginErrorMessage(directError));
      }
      if (options.captcha_token || options.recovery_code) throw new Error(getLoginErrorMessage(directError));
      try {
        // Fallback to shared-core login shape
        const response: any = await sharedLogin({ email, password });
        if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
        const tokens = response.tokens || {};
        const newAccess = tokens.access || response.access;
        const newRefresh = tokens.refresh || response.refresh;
        const userData = response.user || response.userData || response.profile;
        if (!newAccess || !newRefresh || !userData) {
          throw new Error(directError?.message || 'Unexpected login response');
        }
        await login(newAccess, newRefresh, userData);
        if (getSessionGeneration() !== generation + 1) throw new Error('Sign-in was cancelled.');
        return { user: normalizeUser(userData), generation: generation + 1 };
      } catch (error: any) {
        addNetworkDiagnostic('login-shared-core-error', describeRequestError('shared-core', error));
        if (error?.payload) {
          const structured = new Error(error?.payload?.detail || error.message || 'Sign-in failed.');
          Object.assign(structured, { payload: error.payload });
          throw structured;
        }
        if (networkDiagnosticsEnabled) {
          throw new Error([
            error?.message || directError?.message || 'Login failed',
            '',
            getNetworkDiagnosticsSnapshot(),
          ].join('\n'));
        }
        throw new Error(error?.message || directError?.message || 'Login failed');
      }
    }
  };

  const completeTwoFactor = async (payload: CompleteTwoFactorLogin, email: string) => {
    const generation = getSessionGeneration();
    const response = await nativeIdentityTransport.completeTwoFactor(payload);
    if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    const data = response.data;
    if (!data.user || !data.access || (Platform.OS !== 'web' && !data.refresh)) throw new Error('Login did not return API tokens.');
    if (String(data.user.email || '').trim().toLowerCase() !== email.trim().toLowerCase()) throw new Error('Sign-in account changed. Please sign in again.');
    const authenticatedUser = normalizeUser(data.user);
    await login(data.access, Platform.OS === 'web' ? null : (data.refresh ?? null), authenticatedUser);
    if (getSessionGeneration() !== generation + 1) throw new Error('Sign-in was cancelled.');
    if (Platform.OS !== 'web' && data.trusted_device_token) {
      await nativeIdentityTransport.rememberTrustedDevice(email, data.trusted_device_token);
      if (getSessionGeneration() !== generation + 1) throw new Error('Sign-in was cancelled.');
    }
    return { user: authenticatedUser, generation: generation + 1 };
  };

  const loginWithStoredSession = async () => {
    const generation = getSessionGeneration();
    const baseURL = resolveApiBaseUrl();
    if (!baseURL) {
      throw new Error('API URL is not configured.');
    }

    const token = await getValidAccessToken(baseURL);
    if (!token) {
      throw new Error('Your saved session has expired. Please sign in again.');
    }

    const session = await readStoredSession();
    const response = await nativeIdentityTransport.currentUser();
    const userData = normalizeUser(response?.data);
    const refreshedSession = await readStoredSession();
    const nextAccess = refreshedSession?.access || refreshedSession?.tokens?.access || token;
    const nextRefresh =
      refreshedSession?.refresh ||
      refreshedSession?.tokens?.refresh ||
      session?.refresh ||
      session?.tokens?.refresh ||
      null;

    if (!await writeStoredSession({
      access: nextAccess,
      refresh: nextRefresh,
      user: userData,
    }, generation) || generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    const recoveryDestination = await claimExpiredPosting(userData.id, generation);
    if (generation !== getSessionGeneration()) throw new Error('Sign-in was cancelled.');
    if (recoveryDestination) setExpiredSession({ returnTo: recoveryDestination });
    setAccess(nextAccess);
    setRefresh(nextRefresh);
    setUser(userData);
    return userData;
  };

  const register = async (data: RegisterData) => {
    try {
      const response = await nativeIdentityTransport.register(data);
      if (response.data?.correction_token) rememberRegistrationCorrection(data.email, response.data.correction_token);
    } catch (error: any) {
      const duplicateEmailMessage =
        'There is already an account registered with this email. Please log in or reset your password.';
      const responseData = error?.response?.data ?? error?.data;
      const emailMsg = responseData?.email?.[0] || responseData?.email;
      const confirmPasswordMsg =
        responseData?.confirm_password?.[0] || responseData?.confirm_password;
      const passwordMsg = responseData?.password?.[0] || responseData?.password;
      const captchaMsg = responseData?.captcha?.[0] || responseData?.captcha;
      const detailMsg = responseData?.detail;
      const termsMsg = responseData?.accepted_terms?.[0] || responseData?.accepted_terms;
      const emailMsgLower = typeof emailMsg === 'string' ? emailMsg.toLowerCase() : '';
      const errorMessage = typeof error?.message === 'string' ? error.message : '';
      const errorMessageLower = errorMessage.toLowerCase();
      const fallbackFieldMessage =
        responseData && typeof responseData === 'object'
          ? Object.entries(responseData)
            .filter(([key]) => key !== 'email' && key !== 'captcha' && key !== 'accepted_terms')
            .map(([, value]) => (Array.isArray(value) ? value[0] : value))
            .find((value) => typeof value === 'string')
          : undefined;
      const errorMsg =
        (emailMsgLower.includes('unique') ||
          emailMsgLower.includes('already') ||
          emailMsgLower.includes('registered') ||
          errorMessageLower.includes('already') ||
          errorMessageLower.includes('registered')
          ? duplicateEmailMessage
          : confirmPasswordMsg ||
          passwordMsg ||
          captchaMsg ||
          termsMsg ||
          emailMsg ||
          detailMsg ||
          fallbackFieldMessage ||
          errorMessage ||
          'Registration failed');
      throw new Error(errorMsg);
    }
  };

  const verifyOTP = async (code: string, email?: string) => {
    try {
      const targetEmail = email || user?.email;
      const response = await nativeIdentityTransport.verifyEmailOtp(targetEmail, code);
      const payload = response?.data ?? response;
      const userData = payload?.user;
      const newAccess = payload?.access;
      const newRefresh = payload?.refresh;
      if (userData && newAccess && newRefresh) {
        await login(newAccess, newRefresh, userData);
      }
    } catch (error: any) {
      throw new Error(error.response?.data?.detail || 'OTP verification failed');
    }
  };

  const resendOTP = async (email?: string) => {
    try {
      // Backend ResendOTPView looks up user by email from request body (same as web)
      await nativeIdentityTransport.resendEmailOtp(email || user?.email);
    } catch (error: any) {
      throw new Error(error.response?.data?.detail || 'Failed to resend OTP');
    }
  };

  const refreshUser = async () => {
    const generation = getSessionGeneration();
    try {
      const hydrated = await fetchOnboardingProfile(user?.role, user);
      const session = await readStoredSession();
      if (!await writeStoredSession({
        access: session?.access || session?.tokens?.access || access,
        refresh: session?.refresh || session?.tokens?.refresh || refresh,
        user: hydrated,
      }, generation)) return;
      setUser(hydrated as User);
    } catch (error) {
      const msg = (error as any)?.message || error;
      console.debug('Error refreshing user (non-fatal):', msg);
    }
  };

  const markMobileVerified = (updates?: Partial<User>) => persistUser({ ...updates, is_mobile_verified: true });
  const markMobileCheckSkipped = (updates?: Partial<User>) => persistUser({ ...updates, mobile_check_skipped: true });

  const persistUser = async (updates: Partial<User>) => {
    if (!user) return;
    const generation = getSessionGeneration();
    const updated = { ...user, ...updates };
    const session = await readStoredSession();
    if (!await writeStoredSession({
      access: session?.access || session?.tokens?.access || access,
      refresh: session?.refresh || session?.tokens?.refresh || refresh,
      user: updated,
    }, generation)) return;
    setUser(updated);
  };

  const updateUserProfilePhoto = async (photoUrl: string) => {
    if (!photoUrl) return;
    await persistUser({
      profile_photo: photoUrl,
      profile_photo_url: photoUrl,
      profilePhoto: photoUrl,
    } as Partial<User>);
  };

  // If we have a token but missing photo, pull a fresh user without forcing users to clear storage
  useEffect(() => {
    if (!access || isRefreshingProfile || triedPhotoRefresh) return;
    const needsPhoto = user && !user.profile_photo_url && !user.profile_photo;
    if (needsPhoto) {
      setIsRefreshingProfile(true);
      setTriedPhotoRefresh(true);
      refreshUser().finally(() => setIsRefreshingProfile(false));
    }
  }, [access, user, isRefreshingProfile, triedPhotoRefresh]);

  const logout = async () => {
    // A device registration still in flight could land after the sign-out: let it settle (at most 3 s) first.
    const token = pushTokenRef.current;
    const registration = pushRegistrationRef.current;
    const deviceToken = token && registration
      ? Promise.race([registration.catch(() => undefined), new Promise(resolve => setTimeout(resolve, 3000))]).then(() => token)
      : token;
    clearExpiredSession();
    const revocation = signOutStoredSession(resolveApiBaseUrl() || '', user?.id, deviceToken);
    clearLocalAuthState();
    const result = await revocation;
    if (Platform.OS === 'web' && !result) window.alert(LOGOUT_QUEUED_MESSAGE);
    else if (result === 'queued') Alert.alert('Sign out', LOGOUT_QUEUED_MESSAGE);
    else if (!result) Alert.alert('Sign out', 'Signed out on this device. We could not complete sign-out on the server.');
  };

  const hasCapability = useCallback((capability: string, pharmacyId?: number | string | null) => {
    if (!user) return false;
    const sharedCapability = normalizeAdminCapability(capability);
    return sharedCapability != null && hasAdminCapability(user, sharedCapability, {
      pharmacyId,
    });
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        access,
        token: access,
        refresh,
        user,
        identityGeneration: committedIdentity.current?.user === user ? committedIdentity.current.generation : null,
        hasCapability,
        login,
        loginWithCredentials,
        completeTwoFactor,
        loginWithStoredSession,
        register,
        logout,
        verifyOTP,
        resendOTP,
        markMobileVerified,
        markMobileCheckSkipped,
        updateUserProfilePhoto,
        refreshUser,
        isLoading,
        expiredSession,
        clearExpiredSession,
      }}
    >
      <AhpraProvider key={`${user?.id}:${user?.role}`} user={user}>{children}</AhpraProvider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
