import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { ProfileQrApplicationInput, ProfileQrKind, ProfileQrRequest } from '@chemisttasker/shared-core';
import { resolveApiBaseUrl } from '../../utils/apiUrl';

export type PendingProfileQr = {
  kind: ProfileQrKind;
  request: ProfileQrRequest & { application?: ProfileQrApplicationInput };
};

type Scope = { environment: string; accountId: number; sessionId: string };
type Stored = Scope & { version: 1; pending: PendingProfileQr };
const storageKey = 'ct.profile-qr.pending.v1';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const applicationFields = new Set([
  'first_name', 'last_name', 'username', 'mobile_number', 'date_of_birth',
  'pharmacist_award_level', 'otherstaff_classification_level', 'intern_half', 'student_year',
]);
let epoch = 0;
let writes: Promise<void> = Promise.resolve();
let cleanupFailed = false;

export class ProfileQrStorageError extends Error {}
const storageError = () => new ProfileQrStorageError('Your saved connection request could not be read or secured. Review your memberships and applications before trying again.');
const ended = () => new ProfileQrStorageError('Your session changed. Open Profile QR again to continue.');
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = writes.then(operation);
  writes = result.then(() => undefined, () => undefined);
  return result;
}

function guard(isCurrent: () => boolean, capturedEpoch: number) {
  if (!isCurrent() || capturedEpoch !== epoch) throw ended();
  if (cleanupFailed) throw storageError();
}

/** Local partitioning only: the API still authenticates and authorizes every retry. */
async function sessionScope(accountId: number, isCurrent: () => boolean, capturedEpoch: number): Promise<Scope> {
  guard(isCurrent, capturedEpoch);
  const environment = resolveApiBaseUrl();
  if (Platform.OS === 'web' || !integer(accountId) || !environment) throw storageError();
  const refresh = await SecureStore.getItemAsync('REFRESH_KEY');
  guard(isCurrent, capturedEpoch);
  try {
    const encoded = refresh?.split('.')[1];
    if (!encoded) throw ended();
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    const buffer = (globalThis as any).Buffer;
    const decoded = typeof globalThis.atob === 'function' ? globalThis.atob(padded) : buffer?.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(decoded);
    if (String(claims.user_id) !== String(accountId) || typeof claims.sid !== 'string'
      || !/^[a-f0-9-]{32,36}$/i.test(claims.sid)) throw ended();
    // `sid` survives native refresh rotation, but changes for a new login.
    // No access/refresh credential is copied into the saved request.
    return { environment, accountId, sessionId: claims.sid };
  } catch {
    throw new ProfileQrStorageError('Sign in again to save and recover a connection request securely.');
  }
}

function validPending(value: unknown): value is PendingProfileQr {
  if (!object(value) || !['worker', 'pharmacy'].includes(value.kind)
    || Object.keys(value).some(key => !['kind', 'request'].includes(key))) return false;
  const request = value.request;
  if (!object(request) || typeof request.token !== 'string' || !uuid.test(request.token)
    || typeof request.request_id !== 'string' || !uuid.test(request.request_id) || !integer(request.pharmacy_id)
    || Object.keys(request).some(key => !['token', 'request_id', 'pharmacy_id', 'application'].includes(key))) return false;
  if (request.application !== undefined) {
    if (value.kind !== 'pharmacy' || !object(request.application)) return false;
    if (Object.entries(request.application).some(([key, field]) => !applicationFields.has(key)
      || (field !== null && typeof field !== 'string'))) return false;
  }
  return true;
}

async function read(): Promise<Stored | null> {
  const raw = await SecureStore.getItemAsync(storageKey);
  if (raw === null || raw === 'null') return null;
  try {
    const record = JSON.parse(raw);
    if (!object(record) || record.version !== 1 || !integer(record.accountId)
      || typeof record.environment !== 'string' || typeof record.sessionId !== 'string'
      || !validPending(record.pending)) throw storageError();
    return record as Stored;
  } catch {
    // Preserve unreadable data rather than generate a second request identity.
    throw storageError();
  }
}

function matches(record: Scope, scope: Scope) {
  return record.environment === scope.environment && record.accountId === scope.accountId && record.sessionId === scope.sessionId;
}

export function loadPendingProfileQr(accountId: number, isCurrent: () => boolean): Promise<PendingProfileQr | null> {
  const capturedEpoch = epoch;
  return serialize(async () => {
    const scope = await sessionScope(accountId, isCurrent, capturedEpoch);
    const record = await read();
    guard(isCurrent, capturedEpoch);
    return record && matches(record, scope) ? clone(record.pending) : null;
  });
}

/** Persist and verify before any network call. A different pending request never gets overwritten. */
export function savePendingProfileQr(accountId: number, pending: PendingProfileQr, isCurrent: () => boolean): Promise<PendingProfileQr> {
  const capturedEpoch = epoch;
  if (!validPending(pending)) return Promise.reject(storageError());
  const snapshot = clone(pending);
  return serialize(async () => {
    const scope = await sessionScope(accountId, isCurrent, capturedEpoch);
    const record = await read();
    guard(isCurrent, capturedEpoch);
    if (record && matches(record, scope)) {
      if (JSON.stringify(record.pending) !== JSON.stringify(snapshot)) {
        throw new ProfileQrStorageError('Finish the saved connection request before starting another one.');
      }
      return clone(record.pending);
    }
    const raw = JSON.stringify({ version: 1, ...scope, pending: snapshot });
    await SecureStore.setItemAsync(storageKey, raw, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    guard(isCurrent, capturedEpoch);
    if (await SecureStore.getItemAsync(storageKey) !== raw) throw storageError();
    guard(isCurrent, capturedEpoch);
    return clone(snapshot);
  });
}

/** Only an authoritative response for this exact request can release the pending slot. */
export function finishPendingProfileQr(accountId: number, requestId: string, isCurrent: () => boolean): Promise<void> {
  const capturedEpoch = epoch;
  return serialize(async () => {
    const scope = await sessionScope(accountId, isCurrent, capturedEpoch);
    const record = await read();
    guard(isCurrent, capturedEpoch);
    if (!record || !matches(record, scope)) return;
    if (record.pending.request.request_id !== requestId) throw storageError();
    await SecureStore.deleteItemAsync(storageKey);
    guard(isCurrent, capturedEpoch);
    if (await SecureStore.getItemAsync(storageKey) !== null) throw storageError();
    guard(isCurrent, capturedEpoch);
  });
}

/** No auth import: identity composes this cleanup, avoiding a feature/auth cycle. */
export function stopProfileQrSession(): Promise<void> {
  epoch++;
  return serialize(async () => {
    if (Platform.OS === 'web') return;
    try {
      try { await SecureStore.deleteItemAsync(storageKey); }
      catch { await SecureStore.setItemAsync(storageKey, 'null', { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }); }
      const raw = await SecureStore.getItemAsync(storageKey);
      if (raw !== null && raw !== 'null') throw storageError();
      cleanupFailed = false;
    } catch (error) {
      cleanupFailed = true;
      throw error;
    }
  });
}
