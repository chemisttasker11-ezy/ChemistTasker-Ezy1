import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  browserLogoutQueue, browserRefreshSession, browserSessionIsSignedOut, clearLeaveCommandSessions, createLogoutQueue, isSessionRejection,
  logoutSession, markBrowserSessionSignedOut, refreshNativeSession,
} from '@chemisttasker/shared-core';
import { secureGet, secureRemove, secureSet } from './secureStorage';
import { resolveApiBaseUrl } from './apiUrl';
import { createExpiredPostingStore, EXPIRED_POSTING_TTL, validExpiredPostingInputs, validExpiredPostingRoute, type ExpiredPostingEnvelope } from './expiredPostingRecovery';
import { clearConfirmedShiftSnapshot } from '../features/nextShift/offlineConfirmedShifts';
import { clearShiftMarkers } from '../features/nextShift/offlineShiftMarkers';
import { clearPrivateInvitations } from '../features/share/privateInviteStorage';
import { clearOfflineActions } from '../features/nextShift/offlineActions';
import { calendarDeviceId, stopCalendarSession } from '../features/personalCalendar/storage';
import { stopProfileQrSession } from '../features/profileQr/pending';
import { stopLeavePendingSession } from '../features/workforce/leavePending';

type StoredUserSession = {
  access?: string | null;
  refresh?: string | null;
  tokens?: {
    access?: string | null;
    refresh?: string | null;
  };
  user?: unknown;
};

const ACCESS_STORAGE_KEY = 'ACCESS_KEY';
const REFRESH_STORAGE_KEY = 'REFRESH_KEY';
const USER_STORAGE_KEY = 'AUTH_USER';
const LEGACY_SESSION_STORAGE_KEY = 'user';
const nativeLogoutQueue = createLogoutQueue({
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
  removeItem: SecureStore.deleteItemAsync,
}, 'PENDING_LOGOUTS', async (refreshToken: string) => logoutSession({ refreshToken, calendarDeviceId: await calendarDeviceId().catch(() => null) }));

let refreshPromise: Promise<string | null> | null = null;
let nativeRotation: { generation: number; response: ReturnType<typeof refreshNativeSession> } | undefined;
let inMemorySession: StoredUserSession | null = null;
let webAccountDetached = false;
let webAccountChangeListener: (() => void) | undefined;
let legacyMigrationPromise: Promise<StoredUserSession | null> | null = null;
let sessionGeneration = 0;
const sessionGenerationListeners = new Set<() => void>();
let storageWrite: Promise<void> = Promise.resolve();
let expiryListener: ((returnTo?: string) => void) | undefined;
let expiryFormCapture: (() => { scope: string; inputs: unknown; returnTo?: string } | undefined) | undefined;
const EXPIRED_FORM_TTL = EXPIRED_POSTING_TTL;
const expiryDisk = Platform.OS !== 'web' ? createExpiredPostingStore(SecureStore) : null;
let expiredForm: Omit<ExpiredPostingEnvelope, 'version' | 'returnTo'> & { returnTo?: string } | undefined;
let expiryClaimed = false;
let expiryFormTimer: ReturnType<typeof setTimeout> | undefined;

function clearExpiredForm() {
  clearTimeout(expiryFormTimer);
  expiryFormTimer = undefined;
  expiredForm = undefined;
  expiryClaimed = false;
  void expiryDisk?.clear().catch(() => console.warn('Could not clear native saved posting inputs.'));
}

/** Only a successfully authenticated account may claim or navigate to recovery. */
export async function claimExpiredPosting(owner: number | undefined, generation = sessionGeneration): Promise<string | null> {
  if (!Number.isSafeInteger(owner) || owner == null || owner <= 0) return null;
  const environment = resolveApiBaseUrl();
  const current = () => generation === sessionGeneration && (inMemorySession?.user as { id?: number } | undefined)?.id === owner;
  if (!current()) return null;
  if (!expiredForm && expiryDisk) {
    const stored = await expiryDisk.load();
    if (!current()) return null;
    if (stored) {
      expiredForm = stored;
      clearTimeout(expiryFormTimer);
      expiryFormTimer = setTimeout(clearExpiredForm, Math.max(0, stored.expiresAt - Date.now()));
    }
  }
  if (!current()) return null;
  if (expiredForm && (expiredForm.owner !== owner || expiredForm.environment !== environment || expiredForm.expiresAt <= Date.now())) {
    clearExpiredForm();
    await expiryDisk?.settled();
    return null;
  }
  expiryClaimed = Boolean(expiredForm);
  return expiredForm?.returnTo ?? null;
}

export function getExpiredPostingDestination(owner: number | undefined): string | null {
  const form = expiredForm;
  if (!expiryClaimed || !form || form.owner !== owner || form.environment !== resolveApiBaseUrl()
    || form.expiresAt <= Date.now() || (inMemorySession?.user as { id?: number } | undefined)?.id !== owner) return null;
  return form.returnTo ?? null;
}

export function watchExpiredForm(capture: NonNullable<typeof expiryFormCapture>): () => void {
  expiryFormCapture = capture;
  return () => { if (expiryFormCapture === capture) expiryFormCapture = undefined; };
}

export function readExpiredForm<T>(owner: number, scope: string, discard = false): T | undefined {
  if (expiredForm && Date.now() >= expiredForm.expiresAt) clearExpiredForm();
  if (!expiryClaimed || expiredForm?.environment !== resolveApiBaseUrl() || (inMemorySession?.user as { id?: number } | undefined)?.id !== owner
    || expiredForm?.owner !== owner || expiredForm.scope !== scope) return;
  const inputs = expiredForm.inputs as T;
  if (discard) clearExpiredForm();
  return inputs;
}

export function watchSessionExpiry(listener: (returnTo?: string) => void): () => void {
  expiryListener = listener;
  return () => { if (expiryListener === listener) expiryListener = undefined; };
}

export function watchWebAccountChange(listener: () => void): () => void {
  webAccountChangeListener = listener;
  return () => { if (webAccountChangeListener === listener) webAccountChangeListener = undefined; };
}

export function isWebAccountDetached(): boolean {
  return webAccountDetached;
}

export function expireAuthSession(refreshError?: unknown): Promise<void> | undefined {
  if (webAccountDetached || !inMemorySession || (refreshError !== undefined && !isSessionRejection(refreshError))) return;
  const owner = (inMemorySession.user as { id?: number } | undefined)?.id;
  let returnTo: string | undefined;
  try {
    const form = expiryFormCapture?.();
    if (owner != null && form && validExpiredPostingInputs(form.inputs) && validExpiredPostingRoute(form.returnTo)) {
      clearTimeout(expiryFormTimer);
      expiryClaimed = false;
      returnTo = form.returnTo;
      expiredForm = { owner, environment: resolveApiBaseUrl(), scope: form.scope, inputs: form.inputs, returnTo, expiresAt: Date.now() + EXPIRED_FORM_TTL };
      if (expiryDisk) {
        const envelope: ExpiredPostingEnvelope = { ...expiredForm, version: 1, returnTo };
        void expiryDisk.save(envelope).then(saved => { if (!saved) console.warn('Native posting inputs could not be retained across app restart.'); }).catch(() => console.warn('Native posting input storage is unavailable.'));
      }
      expiryFormTimer = setTimeout(clearExpiredForm, EXPIRED_FORM_TTL);
    }
  } catch {
    // A form must never prevent the rejected session from ending.
  }
  if (Platform.OS === 'web') markBrowserSessionSignedOut();
  const clearing = clearStoredSession(owner, true, { preserveOfflineActions: true });
  expiryListener?.(returnTo);
  return clearing;
}

export function retryQueuedLogout(): Promise<unknown> {
  const retry = Platform.OS === 'web' ? browserLogoutQueue.retry() : nativeLogoutQueue.retry();
  return retry.catch(() => undefined);
}

export async function signOutStoredSession(
  baseUrl: string, userId?: number, deviceToken?: string | null | Promise<string | null>,
): Promise<boolean | 'queued'> {
  if (webAccountDetached) return true;
  const refresh = normalizeRefreshToken(inMemorySession?.refresh ?? inMemorySession?.tokens?.refresh);
  if (Platform.OS === 'web' || !refresh) {
    const clearing = clearStoredSession(userId);
    const revoked = Platform.OS === 'web' ? browserLogoutQueue.signOut(baseUrl) : Promise.resolve(true);
    const [result] = await Promise.all([revoked.catch(() => false), clearing]);
    return result;
  }

  const rotation = nativeRotation?.generation === sessionGeneration ? nativeRotation.response : undefined;
  const send = async (refreshToken: string) => logoutSession({
    refreshToken, deviceToken: await deviceToken, calendarDeviceId: await calendarDeviceId().catch(() => null),
  });
  let durablyQueued = false;
  let allowClearing!: () => void;
  const queueAttempt = new Promise<void>(resolve => { allowClearing = resolve; });
  // The original token can revoke the same session even if the app exits during rotation.
  const revoked = nativeLogoutQueue.enqueue(refresh, true, async (token, replaceEntry) => {
    durablyQueued = true;
    allowClearing();
    const rotated = (await rotation?.catch(() => null))?.refresh;
    if (rotated && rotated !== token) await replaceEntry(rotated).catch(() => undefined);
    return send(rotated || token);
  }).catch(() => {
    // Once the entry was queued, only cleanup after a successful send can throw.
    if (durablyQueued) return true;
    const immediate = send(refresh);
    allowClearing();
    return immediate.then(() => true, () => false);
  });
  const [result] = await Promise.all([revoked, clearStoredSession(userId, false, { queueAttempt })]);
  return result ? true : durablyQueued ? 'queued' : false;
}

export function getSessionGeneration(): number {
  return sessionGeneration;
}

export function watchSessionGeneration(listener: () => void): () => void {
  sessionGenerationListeners.add(listener);
  return () => { sessionGenerationListeners.delete(listener); };
}

export function invalidateSessionGeneration({ localOnly = false } = {}): number {
  expiryClaimed = false;
  refreshPromise = null;
  if (localOnly) {
    clearLeaveCommandSessions();
  } else {
    // The store fences synchronously; its ordered cleanup cannot erase a newer request.
    void stopProfileQrSession().catch(() => undefined);
    void stopLeavePendingSession().catch(() => undefined);
  }
  const generation = ++sessionGeneration;
  for (const listener of sessionGenerationListeners) listener();
  return generation;
}

function normalizeToken(value: unknown): string | null {
  return typeof value === 'string' && value && value !== 'cookie-session' ? value : null;
}

function normalizeRefreshToken(value: unknown): string | null {
  return Platform.OS === 'web' ? null : normalizeToken(value);
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(padded);
  }
  const bufferCtor = (globalThis as any).Buffer;
  if (bufferCtor) {
    return bufferCtor.from(padded, 'base64').toString('utf-8');
  }
  throw new Error('Base64 decoder unavailable');
}

function isJwtExpired(token: string): boolean {
  try {
    const [, payload] = token.split('.');
    if (!payload) {
      return true;
    }
    const parsed = JSON.parse(decodeBase64Url(payload));
    const exp = typeof parsed?.exp === 'number' ? parsed.exp : null;
    if (!exp) {
      return false;
    }
    return exp <= Math.floor(Date.now() / 1000) + 30;
  } catch {
    return true;
  }
}

function accessTokenUserId(token: string): string | null {
  try {
    const [, payload] = token.split('.');
    if (!payload) return null;
    const claim = JSON.parse(decodeBase64Url(payload))?.user_id;
    return typeof claim === 'string' || typeof claim === 'number' ? String(claim) : null;
  } catch {
    return null;
  }
}

async function readLegacyAsyncSession(): Promise<StoredUserSession | null> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as StoredUserSession;
  } catch {
    return null;
  }
}

async function readStoredUser(): Promise<unknown | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function persistStoredUser(user: unknown): Promise<void> {
  if (user) {
    await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    await AsyncStorage.removeItem(USER_STORAGE_KEY).catch(() => null);
  }
}

async function removeLegacyAsyncSession(): Promise<void> {
  await AsyncStorage.removeItem(LEGACY_SESSION_STORAGE_KEY).catch(() => null);
}

async function persistSecureTokens(access: string | null, refresh: string | null, generation = sessionGeneration): Promise<void> {
  if (access) {
    await secureSet(ACCESS_STORAGE_KEY, access);
  } else {
    await secureRemove(ACCESS_STORAGE_KEY).catch(() => null);
  }

  if (webAccountDetached && generation !== sessionGeneration) return;
  if (refresh) {
    await secureSet(REFRESH_STORAGE_KEY, refresh);
  } else {
    await secureRemove(REFRESH_STORAGE_KEY).catch(() => null);
  }
}

async function migrateLegacySessionIfNeeded(): Promise<StoredUserSession | null> {
  if (legacyMigrationPromise) {
    return legacyMigrationPromise;
  }

  const generation = sessionGeneration;
  legacyMigrationPromise = (async () => {
    const [storedAccess, storedRefresh] = await Promise.all([
      secureGet(ACCESS_STORAGE_KEY),
      secureGet(REFRESH_STORAGE_KEY),
    ]);
    const existingAccess = normalizeToken(storedAccess);
    const existingRefresh = normalizeRefreshToken(storedRefresh);
    if (Platform.OS === 'web' && storedRefresh) {
      await secureRemove(REFRESH_STORAGE_KEY).catch(() => null);
    }

    if (existingAccess || existingRefresh) {
      if (Platform.OS === 'web') {
        await removeLegacyAsyncSession();
      }
      const storedUser = await readStoredUser();
      return {
        access: existingAccess,
        refresh: existingRefresh,
        tokens: { access: existingAccess, refresh: existingRefresh },
        user: storedUser,
      };
    }

    const legacySession = await readLegacyAsyncSession();
    const legacyAccess = normalizeToken(legacySession?.access ?? legacySession?.tokens?.access);
    const legacyRefresh = normalizeRefreshToken(legacySession?.refresh ?? legacySession?.tokens?.refresh);

    if (!legacyAccess && !legacyRefresh) {
      await removeLegacyAsyncSession();
      return null;
    }

    storageWrite = storageWrite.catch(() => undefined).then(async () => {
      if (generation !== sessionGeneration) return;
      await persistSecureTokens(legacyAccess, legacyRefresh);
      await persistStoredUser(legacySession?.user ?? null);
      await removeLegacyAsyncSession();
    });
    await storageWrite;
    if (generation !== sessionGeneration) return null;

    return {
      access: legacyAccess,
      refresh: legacyRefresh,
      tokens: { access: legacyAccess, refresh: legacyRefresh },
      user: legacySession?.user ?? null,
    };
  })().finally(() => {
    legacyMigrationPromise = null;
  });

  return legacyMigrationPromise;
}

export async function readStoredSession(): Promise<StoredUserSession | null> {
  const generation = sessionGeneration;
  await storageWrite.catch(() => undefined);
  if (webAccountDetached) return null;
  if (generation !== sessionGeneration) return inMemorySession;
  if (inMemorySession) {
    return inMemorySession;
  }

  const migrated = await migrateLegacySessionIfNeeded();
  if (generation !== sessionGeneration) return inMemorySession;
  if (migrated) {
    inMemorySession = migrated;
    return migrated;
  }

  const [storedAccess, storedRefresh, storedUser] = await Promise.all([
    secureGet(ACCESS_STORAGE_KEY),
    secureGet(REFRESH_STORAGE_KEY),
    readStoredUser(),
  ]);
  if (generation !== sessionGeneration) return inMemorySession;
  const access = normalizeToken(storedAccess);
  const refresh = normalizeRefreshToken(storedRefresh);

  if (!access && !refresh) {
    return null;
  }

  inMemorySession = {
    access,
    refresh,
    tokens: { access, refresh },
    user: storedUser,
  };
  return inMemorySession;
}

export async function writeStoredSession(
  next: StoredUserSession, generation = sessionGeneration, { fromSignIn = false } = {},
): Promise<boolean> {
  const current = (await readStoredSession()) || {};
  if (generation !== sessionGeneration || (webAccountDetached && !fromSignIn)) return false;
  const access = normalizeToken(next.access ?? next.tokens?.access ?? current.access ?? current.tokens?.access);
  const refresh = normalizeRefreshToken(next.refresh ?? next.tokens?.refresh ?? current.refresh ?? current.tokens?.refresh);
  const merged: StoredUserSession = {
    ...current,
    ...next,
    access,
    refresh,
    tokens: { access, refresh },
    user: next.user ?? current.user ?? null,
  };

  const previousUserId = (current.user as { id?: number } | undefined)?.id;
  const nextUserId = (merged.user as { id?: number } | undefined)?.id;
  if (previousUserId != null && previousUserId !== nextUserId) {
    await stopCalendarSession(previousUserId).catch(() => undefined);
    if (generation !== sessionGeneration) return false;
  }
  if (expiredForm && (expiredForm.owner !== nextUserId || expiredForm.environment !== resolveApiBaseUrl())) clearExpiredForm();
  inMemorySession = merged;
  storageWrite = storageWrite.catch(() => undefined).then(async () => {
    if (generation !== sessionGeneration) return;
    await persistSecureTokens(access, refresh, generation);
    if (webAccountDetached && generation !== sessionGeneration) return;
    await persistStoredUser(merged.user ?? null);
    if (webAccountDetached && generation !== sessionGeneration) return;
    await removeLegacyAsyncSession();
    if (fromSignIn && generation === sessionGeneration) webAccountDetached = false;
  });
  await storageWrite;
  return generation === sessionGeneration;
}

export async function clearStoredSession(
  userId = (inMemorySession?.user as { id?: number } | undefined)?.id,
  preserveExpiryForm = false,
  { preserveOfflineActions = false, queueAttempt }: { preserveOfflineActions?: boolean; queueAttempt?: Promise<void> } = {},
): Promise<void> {
  if (webAccountDetached) return;
  if (!preserveExpiryForm) clearExpiredForm();
  const calendarCleanup = userId == null ? undefined : stopCalendarSession(userId).catch(() => undefined);
  invalidateSessionGeneration();
  inMemorySession = null;
  storageWrite = storageWrite.catch(() => undefined).then(async () => {
    await expiryDisk?.settled();
    await queueAttempt;
    await Promise.all([
      secureRemove(ACCESS_STORAGE_KEY).catch(() => null),
      secureRemove(REFRESH_STORAGE_KEY).catch(() => null),
      AsyncStorage.removeItem(USER_STORAGE_KEY).catch(() => null),
      removeLegacyAsyncSession(),
      calendarCleanup,
      userId == null ? undefined : clearConfirmedShiftSnapshot(userId).catch(() => undefined),
      userId == null ? undefined : clearShiftMarkers(userId).catch(() => undefined),
      userId == null ? undefined : clearPrivateInvitations(userId).catch(() => undefined),
      userId == null || preserveOfflineActions ? undefined : clearOfflineActions(userId).catch(() => undefined),
    ]);
  });
  await storageWrite;
}

export async function refreshAccessToken(baseURL: string, reportFailure = false): Promise<string | null> {
  if (webAccountDetached) return null;
  if (refreshPromise) return reportFailure ? refreshPromise : refreshPromise.catch(() => null);
  if (Platform.OS === 'web' && browserSessionIsSignedOut()) return null;

  const generation = sessionGeneration;
  refreshPromise = (async () => {
    try {
      const session = await readStoredSession();
      if (generation !== sessionGeneration) return null;
      const refresh = normalizeRefreshToken(session?.refresh ?? session?.tokens?.refresh);
      if (Platform.OS !== 'web' && !refresh) {
        return null;
      }
      const response = refresh ? refreshNativeSession(baseURL, refresh) : browserRefreshSession({ baseUrl: baseURL });
      if (refresh) nativeRotation = { generation, response };
      const data = await response;
      if (generation !== sessionGeneration) return null;
      const nextAccess = normalizeToken(data.access);
      const nextRefresh = normalizeRefreshToken(data.refresh) ?? refresh;
      if (!nextAccess) {
        throw new Error('Refresh response missing access token');
      }

      const userId = (session?.user as { id?: number } | undefined)?.id;
      if (Platform.OS === 'web' && userId != null) {
        const refreshedUserId = accessTokenUserId(nextAccess);
        if (!refreshedUserId) {
          await expireAuthSession();
          return null;
        }
        if (refreshedUserId !== String(userId)) {
          // The cookie now belongs to another sign-in. Discard only this tab's session.
          webAccountDetached = true;
          inMemorySession = null;
          invalidateSessionGeneration({ localOnly: true });
          clearExpiredForm();
          webAccountChangeListener?.();
          return null;
        }
      }

      const saved = await writeStoredSession({
        access: nextAccess,
        refresh: nextRefresh,
      }, generation);

      return saved ? nextAccess : null;
    } catch (error) {
      if (generation !== sessionGeneration) return null;
      if (!isSessionRejection(error)) throw error;
      await expireAuthSession(error);
      return null;
    } finally {
      if (nativeRotation?.generation === generation) nativeRotation = undefined;
      if (generation === sessionGeneration) refreshPromise = null;
    }
  })();

  return reportFailure ? refreshPromise : refreshPromise.catch(() => null);
}

export async function getValidAccessToken(baseURL: string): Promise<string | null> {
  if (webAccountDetached) return null;
  if (Platform.OS === 'web' && browserSessionIsSignedOut()) return null;
  const generation = sessionGeneration;
  const session = inMemorySession || (await readStoredSession());
  if (generation !== sessionGeneration) return null;
  const access = normalizeToken(session?.access ?? session?.tokens?.access);
  if (access && !isJwtExpired(access)) {
    return access;
  }
  return refreshAccessToken(baseURL);
}

export function primeInMemorySession(session: StoredUserSession | null): void {
  if (session && expiredForm && expiredForm.owner !== (session.user as { id?: number } | undefined)?.id) clearExpiredForm();
  if (!session) expiryClaimed = false;
  inMemorySession = session;
}
