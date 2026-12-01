import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { resolveApiBaseUrl } from './apiUrl';

export type NativePendingSessionScope = { environment: string; accountId: number; sessionId: string };
export class NativePendingSessionScopeError extends Error {
  constructor(public readonly reason: 'unavailable' | 'invalid_session') {
    super('A current native account session is required to recover this request.');
  }
}

/** Storage partitioning only; every eventual API call still needs server authorization.
 * The feature owns its epoch/cleanup guard. This module never imports auth or a feature.
 */
export async function readNativePendingScope(accountId: number, assertCurrent: () => void): Promise<NativePendingSessionScope> {
  assertCurrent();
  const environment = resolveApiBaseUrl();
  if (Platform.OS === 'web' || !Number.isSafeInteger(accountId) || accountId < 1 || !environment) {
    throw new NativePendingSessionScopeError('unavailable');
  }
  const refresh = await SecureStore.getItemAsync('REFRESH_KEY');
  assertCurrent();
  try {
    const encoded = refresh?.split('.')[1];
    if (!encoded) throw new Error('Missing session');
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    const buffer = (globalThis as any).Buffer;
    const decoded = typeof globalThis.atob === 'function' ? globalThis.atob(padded) : buffer?.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(decoded);
    if (String(claims.user_id) !== String(accountId) || typeof claims.sid !== 'string'
      || !/^[a-f0-9-]{32,36}$/i.test(claims.sid)) throw new Error('Different session');
    // sid survives refresh rotation and changes on a new login. No credential
    // is returned or copied into a feature's durable request record.
    return { environment, accountId, sessionId: claims.sid };
  } catch {
    throw new NativePendingSessionScopeError('invalid_session');
  }
}
