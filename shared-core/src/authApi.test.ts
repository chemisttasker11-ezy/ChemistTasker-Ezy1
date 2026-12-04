import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi, logoutSession, skipMobileOverseas } from './api';
import { API_ENDPOINTS } from './constants/endpoints';
import { NATIVE_IDENTITY_ROUTES } from './domains/auth/nativeWire';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createLogoutQueue, isSessionRejection } from './domains/auth/logoutQueue';

function mobileSession(os = 'ios') {
  const stored = new Map<string, string>();
  const storage = {
    getItem: async (key: string) => stored.get(key) ?? null,
    setItem: vi.fn(async (key: string, value: string) => { stored.set(key, value); }),
    removeItem: async (key: string) => { stored.delete(key); },
  };
  const fetch = vi.fn();
  const logout = vi.fn(async (_options: any) => ({}));
  const stopCalendar = vi.fn(async (_accountId: number) => undefined);
  const stopProfileQr = vi.fn(async () => undefined);
  const stopLeavePending = vi.fn(async () => undefined);
  const calendarDeviceId = 'fe25e4cf-3a56-4ec2-9b76-fd7781c7a175';
  const secure = new Map<string, string>();
  const refresh = async () => {
    const response = await fetch();
    if (!response.ok) throw Object.assign(new Error('Refresh failed'), { status: response.status });
    return response.json();
  };
  const recoveryExports: any = {};
  const recoverySource = readFileSync(new URL('../../frontend_mobile/utils/expiredPostingRecovery.ts', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(recoverySource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports: recoveryExports, URLSearchParams,
  });
  const exports: any = {};
  const source = readFileSync(new URL('../../frontend_mobile/utils/authSession.ts', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, fetch, console, atob, setTimeout, clearTimeout,
    require: (name: string) => {
      if (name === '@react-native-async-storage/async-storage') return { default: storage };
      if (name === 'react-native') return { Platform: { OS: os } };
      if (name === 'expo-secure-store') return { getItemAsync: async (key: string) => secure.get(key) ?? null, setItemAsync: async (key: string, value: string) => { secure.set(key, value); }, deleteItemAsync: async (key: string) => { secure.delete(key); } };
      if (name === '@chemisttasker/shared-core') return { createLogoutQueue, isSessionRejection, logoutSession: logout, refreshNativeSession: refresh, browserRefreshSession: refresh, browserSessionIsSignedOut: () => false, markBrowserSessionSignedOut: () => {}, browserLogoutQueue: { retry: async () => {}, signOut: async () => true } };
      if (name === '../features/nextShift/offlineConfirmedShifts') return { clearConfirmedShiftSnapshot: async () => {} };
      if (name === '../features/nextShift/offlineShiftMarkers') return { clearShiftMarkers: async () => {} };
      if (name === '../features/nextShift/offlineActions') return { clearOfflineActions: async () => {} };
      if (name === '../features/share/privateInviteStorage') return { clearPrivateInvitations: async () => {} };
      if (name === '../features/personalCalendar/storage') return {
        calendarDeviceId: async () => calendarDeviceId, stopCalendarSession: stopCalendar,
      };
      if (name === '../features/profileQr/pending') return { stopProfileQrSession: stopProfileQr };
      if (name === '../features/workforce/leavePending') return { stopLeavePendingSession: stopLeavePending };
      if (name === './apiUrl') return { resolveApiBaseUrl: () => 'https://example.test/api/v1' };
      if (name === './expiredPostingRecovery') return recoveryExports;
      if (name === './browserAuth') return { getBrowserCsrfToken: async () => 'csrf' };
      if (name === './secureStorage') return { secureGet: storage.getItem, secureSet: storage.setItem, secureRemove: storage.removeItem };
      throw new Error(name);
    },
  });
  return { session: exports, stored, secure, fetch, storage, logout, stopCalendar, stopProfileQr, stopLeavePending, calendarDeviceId };
}

function mobileProvider(os = 'ios') {
  const env = mobileSession(os);
  const states: any[] = [];
  const refs: any[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effects: (() => void)[] = [];
  const react = {
    createContext: () => ({ Provider: 'AuthProvider' }),
    createElement: (type: unknown, props: any) => ({ type, props }),
    useState: (initial: unknown) => {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (value: unknown) => { states[index] = value; }];
    },
    useRef: (initial: unknown) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }),
    useEffect: (effect: () => void) => { effects.push(effect); },
    useCallback: (callback: unknown) => callback,
  };
  const onboarding = vi.fn(async () => ({}));
  const currentUser = vi.fn();
  const getPushToken = vi.fn(async () => 'expo-current');
  const registerPush = vi.fn(async () => undefined);
  const exports: any = {};
  const mocks: Record<string, any> = {
    react: { ...react, default: react },
    'react-native': { Platform: { OS: os }, Alert: { alert: vi.fn() }, AppState: { addEventListener: () => ({ remove() {} }) } },
    // AuthContext re-verifies an offline start on reconnect (172622e8).
    '@react-native-community/netinfo': { default: { addEventListener: () => () => {} } },
    '@chemisttasker/shared-core': { getOnboarding: onboarding, startBrowserLogoutRetry: () => () => {} },
    '../utils/authSession': env.session,
    '../utils/nativeIdentityTransport': { nativeIdentityTransport: { currentUser } },
    '../utils/apiUrl': { resolveApiBaseUrl: () => 'https://example.test' },
    '../utils/browserAuth': { getBrowserCsrfToken: async () => 'csrf' },
    '../utils/authReturnRoute': { getSessionReturnRoute: () => null },
    '../utils/pushNotifications': { registerForPushNotificationsAsync: getPushToken, registerDeviceTokenWithBackend: registerPush },
    '../utils/biometricAuth': { getBiometricAvailability: async () => ({ available: false }), getSavedBiometricUser: async () => null },
    '../utils/networkDiagnostics': {},
    'expo-device': { osName: 'ios' },
    './AhpraContext': { AhpraProvider: 'AhpraProvider' },
  };
  const source = readFileSync(new URL('../../frontend_mobile/context/AuthContext.tsx', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText, {
    exports, console, setTimeout, process: { env: {} }, require: (name: string) => {
      if (!(name in mocks)) throw new Error(name);
      return mocks[name];
    },
  });
  const render = () => {
    stateIndex = refIndex = 0;
    effects = [];
    return exports.AuthProvider({ children: null }).props.value;
  };
  return { ...env, render, onboarding, currentUser, getPushToken, registerPush, effects: () => effects };
}

function mobileClient() {
  const env = mobileSession();
  let request!: (config: any) => Promise<any>;
  let rejectResponse!: (error: any) => Promise<any>;
  const client = Object.assign(vi.fn(), { interceptors: {
    request: { use: (callback: typeof request) => { request = callback; } },
    response: { use: (_resolve: unknown, callback: typeof rejectResponse) => { rejectResponse = callback; } },
  } });
  const exports: any = {};
  const source = readFileSync(new URL('../../frontend_mobile/utils/apiClient.ts', import.meta.url), 'utf8');
  const mocks: Record<string, any> = {
    axios: { default: { create: () => client, CanceledError: Error } },
    // This VM runs the real mobile API client against the canonical endpoint contract.
    // A partial mock without API_ENDPOINTS crashed at import time, before any session assertion.
    '@chemisttasker/shared-core': {
      reportAhpraError: () => undefined,
      API_ENDPOINTS,
      NATIVE_IDENTITY_ROUTES,
      AHPRA_UNREADABLE_MESSAGE: 'AHPRA registration information could not be read.',
    },
    'react-native': { Platform: { OS: 'ios' } },
    './authSession': env.session,
    './browserAuth': {},
    './apiUrl': { resolveApiBaseUrl: () => 'https://example.test' },
  };
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, console, require: (name: string) => mocks[name],
  });
  return { ...env, request: (config: any) => request(config), rejectResponse: (error: any) => rejectResponse(error) };
}

const jwt = `header.${btoa(JSON.stringify({ exp: 4102444800 }))}.signature`;
const alice = { id: 1, role: 'PHARMACIST', username: 'alice' };
const bob = { id: 2, role: 'OWNER', username: 'bob' };

describe('mobile session lifecycle', () => {
  it('fences pending profile QR and leave recovery synchronously when the session is invalidated', () => {
    const { session, stopProfileQr, stopLeavePending } = mobileSession();
    const before = session.getSessionGeneration();
    expect(session.invalidateSessionGeneration()).toBe(before + 1);
    expect(stopProfileQr).toHaveBeenCalledOnce();
    expect(stopLeavePending).toHaveBeenCalledOnce();
  });

  it.each([
    NATIVE_IDENTITY_ROUTES.completeTwoFactor,
    NATIVE_IDENTITY_ROUTES.sendTwoFactorCode,
    NATIVE_IDENTITY_ROUTES.correctRegistrationEmail,
  ])('treats signed-out identity operation %s as public auth without bearer refresh', async url => {
    const env = mobileClient();
    await env.session.writeStoredSession({ access: jwt, refresh: 'alice-refresh', user: alice });
    const config = await env.request({ url, headers: { Authorization: 'Bearer stale' } });
    expect(config.headers.Authorization).toBeUndefined();
    const refusal = { config, response: { status: 401, data: { code: 'invalid_two_factor_challenge' } } };
    await expect(env.rejectResponse(refusal)).rejects.toBe(refusal);
    expect(env.fetch).not.toHaveBeenCalled();
    expect((await env.session.readStoredSession()).user.id).toBe(alice.id);
    const authenticated = await env.request({ url: NATIVE_IDENTITY_ROUTES.me, headers: {} });
    expect(authenticated.headers.Authorization).toBe(`Bearer ${jwt}`);
  });
  it('keeps a new account when an old axios refresh finishes or fails', async () => {
    const env = mobileClient();
    await env.session.writeStoredSession({ access: jwt, refresh: 'alice-refresh', user: alice });
    const config = await env.request({ headers: {} });
    expect(config.headers.Authorization).toBe(`Bearer ${jwt}`);
    let finish!: (value: unknown) => void;
    env.fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = env.rejectResponse({ config, response: { status: 401 } }).catch(() => null);
    await vi.waitFor(() => expect(env.fetch).toHaveBeenCalledOnce());
    await env.session.clearStoredSession();
    const newToken = jwt.replace('header.', 'bob.');
    await env.session.writeStoredSession({ access: newToken, refresh: 'bob-refresh', user: bob });
    finish({ status: 401, ok: false });
    await pending;
    expect((await env.session.readStoredSession()).user.id).toBe(2);
    const fresh = await env.request({ headers: {} });
    expect(fresh.headers.Authorization).toBe(`Bearer ${newToken}`);
    await expect(env.request(config)).rejects.toThrow();
  });
  it.each(['ios', 'web'])('keeps the new %s account when old bootstrap or profile hydration completes', async os => {
    for (const kind of ['bootstrap', 'profile']) {
      const env = mobileProvider(os);
      await env.session.writeStoredSession({ access: jwt, refresh: 'alice-refresh', user: alice });
      const auth = env.render();
      let complete!: (value: any) => void;
      let cancelledLogin: Promise<void> | undefined;
      if (kind === 'bootstrap') {
        env.currentUser.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
        env.effects()[0]();
        await vi.waitFor(() => expect(env.currentUser).toHaveBeenCalledOnce());
      } else {
        env.onboarding.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        cancelledLogin = expect(auth.login(jwt, 'alice-refresh', alice)).rejects.toThrow('Sign-in was cancelled.');
        await vi.waitFor(() => expect(env.onboarding).toHaveBeenCalledOnce());
      }
      await auth.logout();
      await auth.login('bob-access', 'bob-refresh', bob);
      complete(kind === 'bootstrap' ? { data: alice } : { profile_photo: 'alice-photo' });
      if (cancelledLogin) await cancelledLogin;
      else await new Promise(resolve => setTimeout(resolve, 0));
      expect(env.render().user.id).toBe(2);
      expect((await env.session.readStoredSession()).user.id).toBe(2);
      expect(env.stored.get('ACCESS_KEY')).toBe('bob-access');
    }
  });

  it('hydrates the current user and waits for device registration before logging out', async () => {
    const env = mobileProvider();
    env.onboarding.mockResolvedValue({ profile_photo: 'alice-photo' });
    await env.render().login(jwt, 'alice-refresh', alice);
    expect(env.render().user.profile_photo).toBe('alice-photo');
    let finish!: () => void;
    env.registerPush.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    env.effects()[1]();
    await vi.waitFor(() => expect(env.registerPush).toHaveBeenCalledOnce());
    const pending = env.render().logout();
    await vi.waitFor(() => expect(JSON.parse(env.secure.get('PENDING_LOGOUTS') ?? '[]')).toEqual(['alice-refresh']));
    expect(env.logout).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(env.logout).toHaveBeenCalledWith(expect.objectContaining({ deviceToken: 'expo-current', refreshToken: 'alice-refresh',
      calendarDeviceId: env.calendarDeviceId }));
    expect(env.stopCalendar).toHaveBeenCalledWith(alice.id);
    expect(env.stopProfileQr).toHaveBeenCalled();
    expect(env.stopLeavePending).toHaveBeenCalled();
    expect(env.render().user).toBeNull();
    expect(await env.session.readStoredSession()).toBeNull();
  });
  it.each(['ios', 'web'])('discards refresh results and failures from a previous %s session', async os => {
    for (const status of [200, 401, 503]) {
      for (const switchAccount of [false, true]) {
        const { session, stored, fetch } = mobileSession(os);
        await session.writeStoredSession({ access: 'old-access', refresh: 'old-refresh', user: { id: 1 } });
        let complete!: (value: unknown) => void;
        fetch.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
        const pending = session.refreshAccessToken('https://example.test');
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
        await session.clearStoredSession();
        if (switchAccount) await session.writeStoredSession({ access: 'new-access', refresh: 'new-refresh', user: { id: 2 } });
        complete({ status, ok: status === 200, json: async () => ({ access: 'stale-access', refresh: 'stale-refresh' }) });
        expect(await pending).toBeNull();
        if (switchAccount) expect((await session.readStoredSession()).user.id).toBe(2);
        else expect(await session.readStoredSession()).toBeNull();
        expect(stored.get('ACCESS_KEY')).toBe(switchAccount ? 'new-access' : undefined);
        expect(stored.get('REFRESH_KEY')).toBe(os === 'web' || !switchAccount ? undefined : 'new-refresh');
      }
    }
  });

  it.each([false, true])('serializes pending storage writes across logout, including failures (%s)', async fail => {
    const { session, stored, storage } = mobileSession();
    await session.writeStoredSession({ access: 'old', refresh: 'old-refresh', user: alice });
    let finish!: () => void;
    storage.setItem.mockImplementationOnce((key, value) => new Promise((resolve, reject) => {
      finish = () => {
        if (fail) reject(new Error('storage unavailable'));
        else { stored.set(key, value); resolve(); }
      };
    }));
    const stale = session.writeStoredSession({ access: 'stale' }).catch(() => false);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const logout = session.clearStoredSession();
    const login = session.writeStoredSession({ access: 'new', refresh: 'new-refresh', user: bob });
    finish();
    await Promise.all([stale, logout, login]);
    expect(stored.get('ACCESS_KEY')).toBe('new');
    expect((await session.readStoredSession()).user.id).toBe(2);
  });

  it('allows a current native session to refresh normally', async () => {
    const { session, stored, fetch } = mobileSession();
    await session.writeStoredSession({ access: 'old', refresh: 'old-refresh', user: { id: 1 } });
    fetch.mockResolvedValue({ status: 200, ok: true, json: async () => ({ access: 'new', refresh: 'rotated' }) });
    expect(await session.refreshAccessToken('https://example.test')).toBe('new');
    expect(stored.get('REFRESH_KEY')).toBe('rotated');
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function configure(fetchImpl: typeof fetch) {
  vi.stubGlobal('fetch', fetchImpl);
  configureApi({
    baseURL: 'https://example.test/api/v1',
    credentials: 'omit',
    getToken: async () => 'should-not-be-used',
  });
}

describe('logoutSession', () => {
  it('includes the current device in native logout without sending it from browsers', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ detail: 'Logged out.' })) as unknown as typeof fetch;
    configure(fetchImpl);
    const calendarDeviceId = 'fe25e4cf-3a56-4ec2-9b76-fd7781c7a175';
    await logoutSession({ refreshToken: 'native-refresh', deviceToken: 'expo-current', calendarDeviceId });
    expect(JSON.parse(String(vi.mocked(fetchImpl).mock.calls[0][1]?.body))).toEqual({
      refresh: 'native-refresh', device_token: 'expo-current', calendar_device_id: calendarDeviceId,
    });
    await logoutSession({ isBrowser: true, deviceToken: 'expo-current', calendarDeviceId });
    expect(vi.mocked(fetchImpl).mock.calls[1][1]?.body).toBe('{}');
  });
  it('uses browser cookies and CSRF without exposing a refresh token', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ detail: 'Logged out.' })) as unknown as typeof fetch;
    configure(fetchImpl);

    await logoutSession({ isBrowser: true, csrfToken: 'csrf-value', refreshToken: 'hidden-refresh' });

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/users/logout/');
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe('{}');
    expect(new Headers(init?.headers).get('X-CSRFToken')).toBe('csrf-value');
    expect(new Headers(init?.headers).get('X-Client-Platform')).toBe('web');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });

  it('uses the explicit native refresh token without cookies', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ detail: 'Logged out.' })) as unknown as typeof fetch;
    configure(fetchImpl);

    await logoutSession({ refreshToken: 'native-refresh' });

    const [, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(String(init?.body))).toEqual({ refresh: 'native-refresh' });
    expect(new Headers(init?.headers).get('X-Client-Platform')).toBe('mobile');
    expect(new Headers(init?.headers).has('X-CSRFToken')).toBe(false);
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });
});

describe('skipMobileOverseas', () => {
  it('uses the canonical authenticated endpoint and legal identity fields', async () => {
    const payload = { first_name: 'Amina', last_name: 'Ali', username: 'amina.ali' };
    const fetchImpl = vi.fn(async () => Response.json({
      detail: 'Mobile check skipped.',
      user: { role: 'EXPLORER', newcomer_type: 'OVERSEAS', mobile_check_skipped: true },
    })) as unknown as typeof fetch;
    configure(fetchImpl);

    const result = await skipMobileOverseas(payload);

    expect(result).toMatchObject({ user: { mobile_check_skipped: true } });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/users/mobile/skip-overseas/');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(payload);
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer should-not-be-used');
  });
});
