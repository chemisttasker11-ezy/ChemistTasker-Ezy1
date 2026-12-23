const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { resolve } = require('node:path');

function load(file, dependencies, exports) {
  const source = readFileSync(resolve(__dirname, file), 'utf8');
  const js = stripTypeScriptTypes(source, { mode: 'strip' })
    .replace(/^import [\s\S]*? from ['"][^'"]+['"];[ \t]*$/gm, '')
    .replace(/^export \{.*\} from .*;$/gm, '')
    .replace(/\bexport\s+/g, '');
  return Function(...Object.keys(dependencies), `${js}\nreturn {${exports.join(',')}};`)(...Object.values(dependencies));
}

test('biometric settings migrate to secure storage, use passcode-only devices, and clear both stores', async () => {
  const legacy = new Map([['BIOMETRIC_LOGIN_ENABLED', 'true'], ['BIOMETRIC_LOGIN_USER', JSON.stringify({ id: 1, email: 'a@example.test' })]]);
  const secure = new Map();
  const AsyncStorage = {
    getItem: async key => legacy.get(key) ?? null,
    multiRemove: async keys => keys.forEach(key => legacy.delete(key)),
  };
  const SecureStore = {
    getItemAsync: async key => secure.get(key) ?? null,
    setItemAsync: async (key, value) => secure.set(key, value),
    deleteItemAsync: async key => secure.delete(key),
  };
  let prompt;
  const native = { hasHardwareAsync: async () => false, isEnrolledAsync: async () => false,
    supportedAuthenticationTypesAsync: async () => [], getEnrolledLevelAsync: async () => 1,
    authenticateAsync: async options => { prompt = options; return { success: true }; } };
  const bio = load('../utils/biometricAuth.ts', { AsyncStorage, SecureStore, Platform: { OS: 'android' }, requireOptionalNativeModule: () => native },
    ['getBiometricAvailability', 'getSavedBiometricUser', 'authenticateWithBiometrics', 'disableBiometricLogin']);
  assert.deepEqual(await bio.getBiometricAvailability(), { available: true, label: 'device PIN or passcode', kinds: ['screenLock'] });
  assert.equal((await bio.getSavedBiometricUser()).email, 'a@example.test');
  assert.equal(legacy.size, 0);
  assert.equal(secure.size, 2);
  assert.equal(await bio.authenticateWithBiometrics(), true);
  assert.equal(prompt.disableDeviceFallback, false);
  await bio.disableBiometricLogin();
  assert.equal(secure.size, 0);
});

test('native login sends no remember_me (the server keeps the long phone session)', async () => {
  let sent;
  const { API_ENDPOINTS } = load('../../shared-core/src/constants/endpoints.ts', {}, ['API_ENDPOINTS']);
  const { SESSION_SECURITY_ROUTES } = load('../../shared-core/src/domains/auth/sessionSecurity.ts', {}, ['SESSION_SECURITY_ROUTES']);
  const wire = load('../../shared-core/src/domains/auth/nativeWire.ts', { API_ENDPOINTS, SESSION_SECURITY_ROUTES },
    ['NATIVE_IDENTITY_ROUTES', 'createNativeIdentityOperations']);
  const transport = load('../utils/nativeIdentityTransport.ts', {
    ...wire,
    apiClient: { post: async (...args) => { sent = args; } },
    SecureStore: { getItemAsync: async () => null },
    Platform: { OS: 'ios' }, browserLoginSession: async () => { throw new Error('not native'); }, resolveApiBaseUrl: () => '',
  }, ['nativeIdentityTransport']);
  await transport.nativeIdentityTransport.login('a@example.test', 'password');
  assert.equal(sent[0], API_ENDPOINTS.login);
  assert.deepEqual(sent[1], { email: 'a@example.test', password: 'password' });
});

test('Next shared transport forces cookie refresh after a 401', async () => {
  let config;
  const calls = [];
  const api = load('../../frontend_web/landing_next/migrated/config/api.ts', {
    configureApi: value => { config = value; }, configureStorage: () => {},
    getAccessToken: () => 'expired', refreshCookieSession: async force => { calls.push(force); return { access: 'fresh' }; },
    getSessionGeneration: () => 0, window: { location: { origin: 'https://example.test' } },
    expireBrowserSession: () => {}, fetchWithBrowserSession: fetch,
  }, ['initSharedCoreApi']);
  api.initSharedCoreApi();
  assert.equal(await config.refreshToken(), 'fresh');
  assert.deepEqual(calls, [true]);
});

test('web return destinations reject external and logout URLs', () => {
  const session = load('../../frontend_web/landing_next/shared/browser-session.ts', {}, ['safeNext']);
  assert.equal(session.safeNext('/dashboard/owner/shifts?day=1'), '/dashboard/owner/shifts?day=1');
  assert.equal(session.safeNext('//evil.example/path'), null);
  assert.equal(session.safeNext('/dashboard/owner/logout'), null);
  assert.equal(session.safeNext('/\\evil.example'), null);
  assert.equal(session.safeNext('/dashboard/%6cogin'), null);
});

const core = '../../shared-core/src';
const webSession = '../../frontend_web/landing_next/shared/browser-session.ts';
const queue = load(`${core}/domains/auth/logoutQueue.ts`, {}, ['createLogoutQueue', 'isSessionRejection']);

function browserStorage() {
  return Object.create({
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  });
}

function browserEnvironment({ webLocks = true, indexedDB } = {}) {
  const urls = [];
  const window = Object.assign(new EventTarget(), {
    location: {
      origin: 'https://example.test', pathname: '/dashboard/owner/shifts', search: '?day=1&view=week', hash: '',
      replace: path => urls.push(path), assign: path => urls.push(path),
    },
  });
  let locked = Promise.resolve();
  const locks = { request(_key, work) {
    const result = locked.then(work);
    locked = result.catch(() => {});
    return result;
  } };
  const globals = { window, navigator: { locks: webLocks ? locks : undefined }, indexedDB, localStorage: browserStorage(), sessionStorage: browserStorage() };
  const cookieState = load(`${core}/domains/auth/browserSession.ts`, { ...queue, ...globals },
    ['browserSessionIsSignedOut', 'markBrowserSessionSignedOut', 'createBrowserLogoutQueue', 'withBrowserSessionLock']);
  return { ...globals, ...cookieState, ...queue, urls };
}

test('parallel 401s across both browser transports announce expiry once and keep the route and query', async () => {
  const env = browserEnvironment();
  const session = load(webSession, env, [
    'claimUserBrowserStorage', 'expireBrowserSession', 'getSessionGeneration', 'returnDestination', 'finishDestination',
  ]);
  const { apiUrl, assertAllowedPath } = load(`${core}/transport/urls.ts`, {}, ['apiUrl', 'assertAllowedPath']);
  const { createApiClient } = load(`${core}/transport/client.ts`, {
    apiUrl, assertAllowedPath, responseError: async response => new Error(String(response.status)),
  }, ['createApiClient']);
  const config = {
    baseUrl: 'https://api.example.test/api/v1', getSessionGeneration: session.getSessionGeneration,
    onAuthFailure: session.expireBrowserSession, getAuthToken: () => 'expired',
    refreshAuthToken: () => null, fetchImpl: async () => new Response(null, { status: 401 }),
  };
  session.claimUserBrowserStorage(7);
  let logouts = 0;
  env.window.addEventListener('ct:session-changed', () => logouts++);
  const app = createApiClient(config);
  const facade = createApiClient(config);
  const requests = await Promise.allSettled([app.get('first'), app.get('second'), facade.get('third')]);
  assert.ok(requests.every(request => request.status === 'rejected'));
  assert.equal(logouts, 1);
  assert.equal(env.urls.length, 1);
  const target = '/dashboard/owner/shifts?day=1&view=week';
  assert.equal(new URL(env.urls[0], env.window.location.origin).searchParams.get('sessionEnded'), '1');
  assert.equal(session.returnDestination(), target);
  session.finishDestination(session.returnDestination());
  assert.equal(env.urls[1], target);
  assert.equal(session.returnDestination(), null);
});

test('browser password and code login proceed; email verification preserves pending sign-out', async () => {
  const env = browserEnvironment();
  const sent = [];
  const browser = load(`${core}/domains/auth/browserOperations.ts`, {
    ...env,
    API_ENDPOINTS: { login: '/login/', verifyOtp: '/verify-otp/' },
    SESSION_SECURITY_ROUTES: { completeTwoFactorLogin: '/login/2fa/' },
    createApiClient: () => ({
      get: async () => ({ csrfToken: 'csrf' }),
      post: async (path, body) => { sent.push([path, body.replace_pending_browser_session]); return { access: 'new' }; },
    }),
    logoutSession: async () => { sent.push(['logout']); throw new Error('network unavailable for logout'); },
  }, ['browserLoginSession', 'browserCompleteTwoFactorLogin', 'browserVerifyEmailOtp',
    'browserLogoutQueue', 'startBrowserLogoutRetry']);
  const options = { baseUrl: '/api/v1' };
  env.window.location.pathname = '/login';
  const stop = browser.startBrowserLogoutRetry();
  for (const [signIn, expectedPath] of [
    [() => browser.browserLoginSession(options, { email: 'a@example.test', password: 'password' }), '/login/'],
    [() => browser.browserCompleteTwoFactorLogin(options, { challenge_token: 'challenge', method: 'email', code: '123456' }), '/login/2fa/'],
  ]) {
    sent.length = 0;
    assert.equal(await browser.browserLogoutQueue.signOut(options.baseUrl), false);
    assert.equal(env.browserSessionIsSignedOut(), true);
    env.window.dispatchEvent(new Event('online'));
    await Promise.all([signIn(), browser.browserLogoutQueue.retry()]);
    assert.equal(env.browserSessionIsSignedOut(), false);
    assert.deepEqual(sent, [['logout'], [expectedPath, true]]);
    assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
    sent.length = 0;
    await signIn();
    assert.deepEqual(sent, [[expectedPath, undefined]]);
  }
  sent.length = 0;
  env.window.location.pathname = '/verify-otp';
  await browser.browserLogoutQueue.signOut(options.baseUrl);
  await browser.browserVerifyEmailOtp(options, 'a@example.test', '123456');
  assert.deepEqual(sent, [['logout'], ['/verify-otp/', undefined]]);
  assert.equal(env.browserSessionIsSignedOut(), true);
  assert.ok(env.localStorage.getItem('ct:pending-logout'));
  stop();
});

test('an already in-flight cookie write finishes before a new sign-in, without a second logout', async () => {
  const env = browserEnvironment();
  const sent = [];
  let releaseLogout;
  let logoutStarted;
  const started = new Promise(resolve => { logoutStarted = resolve; });
  const browser = env.createBrowserLogoutQueue(async () => {
    sent.push('logout');
    await new Promise(resolve => { releaseLogout = resolve; logoutStarted(); });
    throw new Error('logout response failed');
  });
  const signOut = browser.signOut('/api/v1');
  await started;
  const signIn = browser.login(async () => 'csrf', async (_csrf, replace) => {
    sent.push('login');
    assert.equal(replace, true);
  });
  assert.deepEqual(sent, ['logout']);
  releaseLogout();
  await Promise.all([signOut, signIn]);
  assert.deepEqual(sent, ['logout', 'login']);
  assert.equal(env.browserSessionIsSignedOut(), false);
});

test('browser login without a lock clears queued sign-out after success', async () => {
  const env = browserEnvironment({ webLocks: false });
  let requests = 0;
  const browser = env.createBrowserLogoutQueue(async () => { throw new Error('offline'); });
  assert.equal(await browser.signOut('/api/v1'), false);
  assert.ok(env.localStorage.getItem('ct:pending-logout'));
  await browser.login(async () => {}, async () => { requests++; });
  assert.equal(requests, 1);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('queued sign-out cannot revoke the cookie after an unconfirmed sign-in', async () => {
  const env = browserEnvironment();
  let sends = 0;
  const browser = env.createBrowserLogoutQueue(async () => { sends++; throw new Error('offline'); });
  await browser.signOut('/api/v1');
  await assert.rejects(browser.login(async () => {}, async (_value, replace) => {
    assert.equal(replace, true);
    throw new Error('login connection lost');
  }), /login connection lost/);
  await browser.retry();
  assert.equal(sends, 1);
  assert.ok(env.localStorage.getItem('ct:pending-logout'));
  assert.equal(env.browserSessionIsSignedOut(), true);
  await browser.login(async () => {}, async (_value, replace) => assert.equal(replace, false));
  await browser.retry();
  assert.equal(sends, 1);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('browser login drops an expired queued sign-out without sending it', async () => {
  const env = browserEnvironment();
  let sends = 0;
  const browser = env.createBrowserLogoutQueue(async () => { sends++; throw new Error('offline'); });
  env.localStorage.setItem('ct:pending-logout', JSON.stringify([{ baseUrl: '/api/v1', version: null,
    queuedAt: Date.now() - 90 * 24 * 60 * 60 * 1000 - 1000 }]));
  await browser.login(async () => {}, async () => {});
  assert.equal(sends, 0);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('explicit sign-out after an unconfirmed login targets that generation, not a later login', async () => {
  const env = browserEnvironment();
  let offline = false;
  let sends = 0;
  const browser = env.createBrowserLogoutQueue(async () => { sends++; if (offline) throw new Error('offline'); });
  await assert.rejects(browser.login(async () => {}, async () => { throw new Error('login connection lost'); }));
  assert.equal(await browser.signOut('/api/v1'), true);
  assert.equal(sends, 1);

  await assert.rejects(browser.login(async () => {}, async () => { throw new Error('login connection lost'); }));
  offline = true;
  assert.equal(await browser.signOut('/api/v1'), false);
  await browser.login(async () => {}, async (_value, replace) => assert.equal(replace, true));
  offline = false;
  await browser.retry();
  assert.equal(sends, 2);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('a rejected browser login preserves the queued sign-out', async () => {
  const env = browserEnvironment();
  let offline = true;
  let sends = 0;
  const browser = env.createBrowserLogoutQueue(async () => { sends++; if (offline) throw new Error('offline'); });
  await browser.signOut('/api/v1');
  offline = false;
  await assert.rejects(browser.login(async () => {}, async () => { throw Object.assign(new Error('Invalid password'), { status: 401 }); }),
    /Invalid password/);
  assert.equal(env.browserSessionIsSignedOut(), true);
  await browser.retry();
  assert.equal(sends, 2);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('failed login preparation preserves the queued sign-out', async () => {
  const env = browserEnvironment();
  let offline = true;
  let sends = 0;
  const browser = env.createBrowserLogoutQueue(async () => { sends++; if (offline) throw new Error('offline'); });
  await browser.signOut('/api/v1');
  offline = false;
  await assert.rejects(browser.login(async () => { throw new Error('CSRF connection lost'); }, async () => assert.fail('login was sent')),
    /CSRF connection lost/);
  assert.equal(env.browserSessionIsSignedOut(), true);
  await browser.retry();
  assert.equal(sends, 2);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('browser retries with an IndexedDB lock when Web Locks are unavailable', async () => {
  const db = {
    createObjectStore() {},
    transaction() {
      return { objectStore: () => ({ get() {
        const request = {};
        setImmediate(() => request.onsuccess());
        return request;
      } }) };
    },
  };
  const indexedDB = { open() {
    const request = { result: db };
    setImmediate(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
  const env = browserEnvironment({ webLocks: false, indexedDB });
  let offline = true;
  const sent = [];
  const browser = env.createBrowserLogoutQueue(async root => {
    sent.push(root);
    if (offline) throw new Error('offline');
  });
  assert.equal(await browser.signOut('/api/v1'), false);
  offline = false;
  await browser.retry();
  assert.deepEqual(sent, ['/api/v1', '/api/v1']);
  assert.equal(env.localStorage.getItem('ct:pending-logout'), null);
});

test('Expo saves the current path with its query and rejects unsafe return destinations', () => {
  const { sanitizeReturnTo, updateSessionReturnRoute, getSessionReturnRoute } = load('../utils/authReturnRoute.ts', {},
    ['sanitizeReturnTo', 'updateSessionReturnRoute', 'getSessionReturnRoute']);
  updateSessionReturnRoute('/owner/shifts/7', { id: '7', view: 'week', filter: ['a', 'b'] }, ['owner', 'shifts', '[id]']);
  assert.equal(getSessionReturnRoute(), '/owner/shifts/7?view=week&filter=a&filter=b');
  for (const path of ['//evil.test', '/owner/%2fetc', '/owner/../login', '/owner/logout', '/reset-password?token=1']) {
    assert.equal(sanitizeReturnTo(path, 'session'), null);
  }
});

test('Expo ordinary sign-in returns only to finite pharmacy team and editor routes', () => {
  const { sanitizeReturnTo } = load('../utils/authReturnRoute.ts', {}, ['sanitizeReturnTo']);
  for (const role of ['admin', 'owner', 'organization']) {
    for (const category of ['staff', 'locums', 'edit']) {
      const path = `/${role}/pharmacies/12/${category}`;
      assert.equal(sanitizeReturnTo(path), path);
      assert.equal(sanitizeReturnTo(`${path}?token=ignore&source=other&pharmacy=900`), path);
    }
  }
  for (const path of [
    '/manager/pharmacies/12/staff',
    '/owner/pharmacies/0/locums',
    '/owner/pharmacies/01/staff',
    '/owner/pharmacies/9007199254740992/locums',
    '/manager/pharmacies/12/edit',
    '/organization/pharmacies/0/edit',
    '/admin/pharmacies/12/edit/extra',
    '/owner/pharmacies/12/locums/',
    '/owner/pharmacies/12/staff/deeper',
    '//example.invalid/owner/pharmacies/12/staff',
    '/owner/pharmacies/%31%32/staff',
    '/owner/pharmacies/12/staff%2f..',
  ]) assert.equal(sanitizeReturnTo(path), null, path);
});

function expoWebSession() {
  const env = browserEnvironment();
  const accessToken = (id, signature = 'refreshed') =>
    'header.' + Buffer.from(JSON.stringify({ user_id: String(id) })).toString('base64url') + '.' + signature;
  const disk = browserStorage();
  const AsyncStorage = {
    getItem: async key => disk.getItem(key),
    setItem: async (key, value) => disk.setItem(key, value),
    removeItem: async key => disk.removeItem(key),
  };
  const noop = async () => {};
  let cookieUserId = 7;
  let revoked = 0;
  let refreshes = 0;
  const leaveCache = new Map([[7, 'pending leave command']]);
  const browserLogoutQueue = env.createBrowserLogoutQueue(async () => { revoked++; cookieUserId = null; });
  const mobile = load('../utils/authSession.ts', {
    ...env, AsyncStorage, Platform: { OS: 'web' }, SecureStore: {}, EXPIRED_POSTING_TTL: 0,
    secureGet: AsyncStorage.getItem, secureSet: AsyncStorage.setItem, secureRemove: AsyncStorage.removeItem,
    stopCalendarSession: noop, stopProfileQrSession: noop, stopLeavePendingSession: noop,
    clearConfirmedShiftSnapshot: noop, clearShiftMarkers: noop, clearOfflineActions: noop, clearPrivateInvitations: noop,
    clearLeaveCommandSessions: () => leaveCache.clear(),
    browserLogoutQueue,
    browserRefreshSession: async () => {
      refreshes++;
      if (cookieUserId === null) throw Object.assign(new Error('revoked'), { status: 401 });
      return { access: accessToken(cookieUserId) };
    },
  }, ['writeStoredSession', 'refreshAccessToken', 'readStoredSession', 'getValidAccessToken', 'getSessionGeneration',
    'signOutStoredSession', 'watchSessionExpiry', 'watchWebAccountChange', 'watchSessionGeneration']);
  return {
    env, disk, mobile, accessToken, leaveCache, url: 'https://example.test',
    setCookieUser: userId => { cookieUserId = userId; },
    getCookieUser: () => cookieUserId,
    revocations: () => revoked,
    refreshes: () => refreshes,
  };
}

test('Expo web detaches a stale tab without changing the newer shared session', async () => {
  const { env, disk, mobile, url, accessToken, setCookieUser, getCookieUser, revocations, refreshes, leaveCache } = expoWebSession();
  await mobile.writeStoredSession({ access: accessToken(7, 'old'), user: { id: 7 } });
  const generation = mobile.getSessionGeneration();
  let expiries = 0;
  let accountChanges = 0;
  const generations = [];
  const stopWatching = mobile.watchSessionGeneration(() => generations.push(mobile.getSessionGeneration()));
  mobile.watchSessionExpiry(() => expiries++);
  mobile.watchWebAccountChange(() => accountChanges++);
  setCookieUser(9);
  disk.setItem('ACCESS_KEY', accessToken(9, 'newer'));
  disk.setItem('AUTH_USER', JSON.stringify({ id: 9 }));
  disk.setItem('REFRESH_KEY', 'legacy refresh record');
  disk.setItem('user', 'legacy record');
  env.localStorage.setItem('ct:cookie-session-version', 'newer');
  const saved = { ...disk };
  const markers = { ...env.localStorage };

  assert.equal(await mobile.refreshAccessToken(url, true), null);
  assert.equal(mobile.getSessionGeneration(), generation + 1);
  assert.equal(accountChanges, 1);
  assert.deepEqual(generations, [generation + 1]);
  stopWatching();
  assert.equal(expiries, 0);
  assert.equal(leaveCache.size, 0);
  assert.equal(await mobile.readStoredSession(), null);
  assert.equal(await mobile.getValidAccessToken(url), null);
  assert.equal(await mobile.refreshAccessToken(url, true), null);
  assert.equal(await mobile.writeStoredSession({ access: accessToken(7, 'old'), user: { id: 7 } }, generation), false);
  assert.equal(await mobile.writeStoredSession({ access: accessToken(7, 'old'), user: { id: 7 } }), false);
  assert.equal(await mobile.signOutStoredSession(url, 7), true);
  assert.deepEqual({ ...disk }, saved);
  assert.deepEqual({ ...env.localStorage }, markers);
  assert.equal(env.browserSessionIsSignedOut(), false);
  assert.equal(getCookieUser(), 9);
  assert.equal(revocations(), 0);
  assert.equal(refreshes(), 1);

  assert.equal(await mobile.writeStoredSession({ access: accessToken(9), user: { id: 9 } },
    mobile.getSessionGeneration(), { fromSignIn: true }), true);
  assert.equal(await mobile.getValidAccessToken(url), accessToken(9));
});

test('Expo web saves and returns a same-account refresh', async () => {
  const { env, disk, mobile, url, accessToken } = expoWebSession();
  await mobile.writeStoredSession({ access: accessToken(7, 'old'), user: { id: 7 } });
  const generation = mobile.getSessionGeneration();
  assert.equal(await mobile.refreshAccessToken(url, true), accessToken(7));
  assert.equal(disk.getItem('ACCESS_KEY'), accessToken(7));
  assert.equal((await mobile.readStoredSession()).user.id, 7);
  assert.equal(mobile.getSessionGeneration(), generation);
  assert.equal(env.browserSessionIsSignedOut(), false);
});

test('Expo web logout clears credentials and marks the browser signed out', async () => {
  const { env, disk, mobile, url, accessToken, getCookieUser, revocations } = expoWebSession();
  await mobile.writeStoredSession({ access: accessToken(7), user: { id: 7 } });
  assert.equal(await mobile.signOutStoredSession(url, 7), true);
  assert.equal(disk.getItem('ACCESS_KEY'), null);
  assert.equal(disk.getItem('AUTH_USER'), null);
  assert.equal(env.localStorage.getItem('ct:signed-out'), '1');
  assert.equal(getCookieUser(), null);
  assert.equal(revocations(), 1);
});

test('Expo web rejected refresh still expires the session and marks the browser signed out', async () => {
  const { env, disk, mobile, url, accessToken, setCookieUser } = expoWebSession();
  await mobile.writeStoredSession({ access: accessToken(7), user: { id: 7 } });
  let expiries = 0;
  mobile.watchSessionExpiry(() => expiries++);
  setCookieUser(null);
  assert.equal(await mobile.refreshAccessToken(url, true), null);
  assert.equal(expiries, 1);
  assert.equal(await mobile.readStoredSession(), null);
  assert.equal(disk.getItem('ACCESS_KEY'), null);
  assert.equal(disk.getItem('AUTH_USER'), null);
  assert.equal(env.localStorage.getItem('ct:signed-out'), '1');
});

test('Expo clears the offline shift snapshot on logout and expiry, and retries only the old refresh token', async t => {
  const secure = browserStorage();
  const disk = browserStorage();
  const AsyncStorage = {
    getItem: async key => disk.getItem(key),
    setItem: async (key, value) => disk.setItem(key, value),
    removeItem: async key => disk.removeItem(key),
    getAllKeys: async () => Object.keys(disk),
  };
  const { clearConfirmedShiftSnapshot } = load('../features/nextShift/offlineConfirmedShifts.ts', { AsyncStorage },
    ['clearConfirmedShiftSnapshot']);
  const { clearShiftMarkers } = load('../features/nextShift/offlineShiftMarkers.ts', { AsyncStorage }, ['clearShiftMarkers']);
  const SecureStore = { getItemAsync: key => secure.getItem(key), setItemAsync: (key, value) => secure.setItem(key, value),
    deleteItemAsync: async key => secure.removeItem(key) };
  const { randomUUID } = require('node:crypto');
  const synced = [];
  const { clearOfflineActions, offlineActions } = load('../features/nextShift/offlineActions.ts', {
    SecureStore, idempotencyKey: randomUUID,
    submitOfflineAvailabilityChange: async () => { throw Error('unexpected availability sync'); },
    recordWorkerShiftEvidence: async payload => {
      synced.push(payload);
      return { id: 1, request_id: payload.request_id, kind: payload.kind, status: 'recorded' };
    },
  }, ['clearOfflineActions', 'offlineActions']);
  let offline = true;
  const sent = [];
  const { logoutSession } = load(`${core}/domains/auth/api.ts`, {
    fetchApi: async (_path, request) => {
      sent.push({ body: JSON.parse(request.body), credentials: request.credentials, skipAuth: request.skipAuth });
      if (offline) throw new Error('offline');
    },
  }, ['logoutSession']);
  let finishRotation, holdLogoutWrite, failLogoutWrite;
  const calendarStops = [];
  let profileQrStops = 0;
  let leaveStops = 0;
  const expiryStorage = load('../utils/expiredPostingRecovery.ts', {}, ['createExpiredPostingStore', 'EXPIRED_POSTING_TTL', 'validExpiredPostingInputs', 'validExpiredPostingRoute']);
  const mobileDependencies = {
    ...expiryStorage, resolveApiBaseUrl: () => 'https://example.test/api/v1',
    stopProfileQrSession: async () => { profileQrStops++; },
    stopLeavePendingSession: async () => { leaveStops++; },
    stopCalendarSession: async userId => { calendarStops.push(userId); }, calendarDeviceId: async () => null,
    ...queue, AsyncStorage, clearConfirmedShiftSnapshot, clearShiftMarkers, clearOfflineActions, clearPrivateInvitations: async () => {}, Platform: { OS: 'android' },
    SecureStore: {
      ...SecureStore,
      setItemAsync: async (key, value) => {
        if (key === 'PENDING_LOGOUTS' && failLogoutWrite) throw new Error('secure storage write failed');
        if (key === 'PENDING_LOGOUTS' && holdLogoutWrite) await holdLogoutWrite;
        secure.setItem(key, value);
      },
    },
    secureGet: key => secure.getItem(key), secureSet: (key, value) => secure.setItem(key, value),
    secureRemove: async key => secure.removeItem(key),
    logoutSession,
    refreshNativeSession: (_url, token) => token === 'rejected-refresh'
      ? Promise.reject(Object.assign(new Error('revoked'), { status: 401 }))
      : new Promise(resolve => { finishRotation = resolve; }),
  };
  const mobileExports = ['getSessionGeneration', 'primeInMemorySession', 'signOutStoredSession', 'retryQueuedLogout', 'expireAuthSession', 'watchSessionExpiry', 'readStoredSession', 'refreshAccessToken', 'watchExpiredForm', 'readExpiredForm', 'claimExpiredPosting', 'getExpiredPostingDestination', 'clearStoredSession'];
  const mobile = load('../utils/authSession.ts', mobileDependencies, mobileExports);
  await AsyncStorage.setItem('ct.offline.confirmed-shifts.v2.7', 'private old shifts');
  await AsyncStorage.setItem('saved_shift_ids:pharmacist:platform:all:7', '[11]');
  await SecureStore.setItemAsync('ct.offline.safe.v1.7.0.header', 'private pending draft');
  await SecureStore.setItemAsync('ct.offline.safe.v1.7.0.0', 'private note');
  mobile.primeInMemorySession({ refresh: 'old-refresh', user: { id: 7 } });
  assert.equal(await mobile.signOutStoredSession('https://example.test', 7, 'old-push'), 'queued');
  assert.equal(await AsyncStorage.getItem('ct.offline.confirmed-shifts.v2.7'), null);
  assert.deepEqual(calendarStops, [7]);
  assert.equal(profileQrStops, 1, 'logout invalidates saved QR requests synchronously');
  assert.equal(leaveStops, 1, 'logout invalidates saved leave requests synchronously');
  assert.equal(await AsyncStorage.getItem('saved_shift_ids:pharmacist:platform:all:7'), null);
  assert.equal(await SecureStore.getItemAsync('ct.offline.safe.v1.7.0.header'), null);
  assert.equal(await SecureStore.getItemAsync('ct.offline.safe.v1.7.0.0'), null);
  assert.deepEqual(JSON.parse(secure.getItem('PENDING_LOGOUTS')), ['old-refresh']);

  await AsyncStorage.setItem('ct.offline.confirmed-shifts.v2.9', 'private new shifts');
  mobile.primeInMemorySession({ refresh: 'new-refresh', user: { id: 9 } });
  offline = false;
  await mobile.retryQueuedLogout();
  assert.deepEqual(sent, [
    { body: { refresh: 'old-refresh', device_token: 'old-push' }, credentials: 'omit', skipAuth: true },
    { body: { refresh: 'old-refresh' }, credentials: 'omit', skipAuth: true },
  ]);
  assert.equal(secure.getItem('PENDING_LOGOUTS'), null);
  assert.equal((await mobile.readStoredSession()).refresh, 'new-refresh');
  let messages = 0;
  mobile.watchSessionExpiry(() => messages++);
  const inputs = { site: 7, payload: {roleNeeded:'PHARMACIST', employmentType:'LOCUM', description:'Recovered posting', dedicatedUserId:null, slots:[], slotRateRows:[], escalationDates:{}}, step:'skills', plan:{mode:'off',everyHours:24}, timetable:{date:'2030-01-01',start:'09:00',end:'17:00',recurring:false,recurringDays:[],recurringEnd:'',selectedDates:[],selectedDateTimes:{}} };
  const cleanupExpiryForm = mobile.watchExpiredForm(() => ({ scope: 'owner:posting', inputs, returnTo:'/owner/post-shift?edit=51' }));
  await Promise.all([mobile.expireAuthSession(), mobile.expireAuthSession()]);
  assert.equal(await AsyncStorage.getItem('ct.offline.confirmed-shifts.v2.9'), null);
  assert.equal(messages, 1);
  assert.deepEqual(calendarStops, [7, 9]);
  assert.equal(profileQrStops, 2, 'session expiry invalidates saved QR requests');
  assert.equal(leaveStops, 2, 'session expiry invalidates saved leave requests');

  cleanupExpiryForm();
  assert.equal(mobile.readExpiredForm(9, 'owner:posting'), undefined, 'signed-out app cannot read the form');
  mobile.primeInMemorySession({ refresh: 'same-account', user: { id: 9 } });
  assert.equal(await mobile.claimExpiredPosting(9), '/owner/post-shift?edit=51');
  assert.equal(mobile.readExpiredForm(9, 'other:posting'), undefined);
  assert.equal(mobile.readExpiredForm(9, 'owner:posting'), inputs);
  const restarted = load('../utils/authSession.ts', mobileDependencies, mobileExports);
  await restarted.clearStoredSession(undefined, true);
  assert.equal(restarted.readExpiredForm(9, 'owner:posting'), undefined);
  assert.equal(restarted.getExpiredPostingDestination(9), null);
  restarted.primeInMemorySession({refresh:'restored-refresh',user:{id:9}});
  assert.equal(restarted.readExpiredForm(9, 'owner:posting'), undefined);
  assert.equal(await restarted.claimExpiredPosting(9), '/owner/post-shift?edit=51');
  assert.deepEqual(restarted.readExpiredForm(9, 'owner:posting'), inputs);
  assert.equal(restarted.getExpiredPostingDestination(9), '/owner/post-shift?edit=51');
  restarted.readExpiredForm(9, 'owner:posting', true);
  await restarted.clearStoredSession();
  mobile.primeInMemorySession({ refresh: 'unrotated', user: { id: 12 } });
  assert.equal(mobile.readExpiredForm(12, 'owner:posting'), undefined);
  mobile.primeInMemorySession({ refresh: 'same-account', user: { id: 9 } });
  assert.equal(mobile.readExpiredForm(9, 'owner:posting'), undefined, 'switching account erased the form');
  await t.test('rejected refresh keeps an offline draft scoped to the original account', async () => {
    mobile.primeInMemorySession({ refresh: 'rejected-refresh', user: { id: 21 } });
    const generation = mobile.getSessionGeneration();
    const originalScope = offlineActions.scope(21, () => mobile.getSessionGeneration() === generation);
    const payload = {
      kind: 'note', request_id: randomUUID(), assignment_id: 8, shift_id: 2, slot_id: 3,
      work_date: '2026-12-06', expected_start: '2026-12-06T00:00:00Z', expected_end: '2026-12-06T08:00:00Z',
      observed_at: new Date().toISOString(), note: 'Saved offline',
    };
    await offlineActions.enqueue(originalScope, { kind: 'note', payload });
    assert.equal(await mobile.refreshAccessToken('https://example.test', true), null);
    assert.equal(await mobile.readStoredSession(), null);
    await assert.rejects(offlineActions.list(originalScope), /session changed/);

    mobile.primeInMemorySession({ refresh: 'other-account', user: { id: 22 } });
    await offlineActions.sync(offlineActions.scope(22, () => true));
    assert.deepEqual(synced, []);
    mobile.primeInMemorySession({ refresh: 'same-account', user: { id: 21 } });
    await offlineActions.sync(offlineActions.scope(21, () => true));
    assert.deepEqual(synced, [payload]);
  });

  await t.test('native logout durably queues revocation before removing credentials while refresh is pending', async () => {
    mobile.primeInMemorySession({ refresh: 'unrotated', user: { id: 12 } });
    secure.setItem('REFRESH_KEY', 'unrotated');
    const refresh = mobile.refreshAccessToken('https://example.test');
    await new Promise(setImmediate);
    let releaseWrite;
    holdLogoutWrite = new Promise(resolve => { releaseWrite = resolve; });
    offline = true;
    const logout = mobile.signOutStoredSession('https://example.test', 12);
    try {
      await new Promise(setImmediate);
      assert.equal(secure.getItem('REFRESH_KEY'), 'unrotated');
      releaseWrite();
      await new Promise(setImmediate);
      assert.deepEqual(JSON.parse(secure.getItem('PENDING_LOGOUTS')), ['unrotated']);
      assert.equal(secure.getItem('REFRESH_KEY'), null);
      assert.equal(await mobile.readStoredSession(), null);
    } finally {
      holdLogoutWrite = undefined;
      releaseWrite();
      finishRotation({ access: 'rotated-access', refresh: 'rotated-refresh' });
      await Promise.all([refresh, logout]);
    }
    assert.equal(await refresh, null);
    assert.equal(await logout, 'queued');
    assert.deepEqual(JSON.parse(secure.getItem('PENDING_LOGOUTS')), ['rotated-refresh']);
    offline = false;
    await mobile.retryQueuedLogout();
    assert.deepEqual(sent.at(-1).body, { refresh: 'rotated-refresh' });
    assert.equal(secure.getItem('PENDING_LOGOUTS'), null);
  });

  for (const serverRevokes of [true, false]) {
    await t.test(`native logout clears disk when queue write fails and server revocation ${serverRevokes ? 'succeeds' : 'fails'}`, async () => {
      const session = load('../utils/authSession.ts', mobileDependencies, mobileExports);
      secure.setItem('ACCESS_KEY', 'saved-access');
      secure.setItem('REFRESH_KEY', 'saved-refresh');
      disk.setItem('AUTH_USER', JSON.stringify({ id: 23 }));
      disk.setItem('user', JSON.stringify({ refresh: 'legacy-refresh', user: { id: 23 } }));
      disk.setItem('ct.offline.confirmed-shifts.v2.23', 'private shifts');
      secure.setItem('ct.offline.safe.v1.23.0.header', 'private draft header');
      secure.setItem('ct.offline.safe.v1.23.0.0', 'private draft');
      assert.equal((await session.readStoredSession()).refresh, 'saved-refresh');

      failLogoutWrite = true;
      offline = !serverRevokes;
      const previousRequests = sent.length;
      try {
        assert.equal(await session.signOutStoredSession('https://example.test', 23, 'saved-push'), serverRevokes);
      } finally {
        failLogoutWrite = false;
      }

      assert.deepEqual(sent.slice(previousRequests).map(({ body }) => body), [
        { refresh: 'saved-refresh', device_token: 'saved-push' },
      ]);
      for (const key of ['ACCESS_KEY', 'REFRESH_KEY', 'PENDING_LOGOUTS', 'ct.offline.safe.v1.23.0.header', 'ct.offline.safe.v1.23.0.0']) {
        assert.equal(secure.getItem(key), null, key);
      }
      for (const key of ['AUTH_USER', 'user', 'ct.offline.confirmed-shifts.v2.23']) {
        assert.equal(disk.getItem(key), null, key);
      }
      const restarted = load('../utils/authSession.ts', mobileDependencies, mobileExports);
      assert.equal(await restarted.readStoredSession(), null);
    });
  }
});
