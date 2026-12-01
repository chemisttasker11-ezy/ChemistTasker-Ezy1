import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { clearLeaveCommandSessions, createLeavePendingStorage } from '@chemisttasker/shared-core';
import { readNativePendingScope } from '../../utils/pendingSessionScope';

const pending = createLeavePendingStorage({
  getItem: SecureStore.getItemAsync,
  setItem: (key, value) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
  removeItem: SecureStore.deleteItemAsync,
  digest: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
});

export function bindNativeLeavePending(accountId: number, pharmacyId: number, isCurrent: () => boolean) {
  return pending.bind(pharmacyId, guard => readNativePendingScope(accountId, guard), isCurrent);
}

/** Fences synchronously before serialized erasure; no auth import or cycle. */
export function stopLeavePendingSession(): Promise<void> {
  clearLeaveCommandSessions();
  return pending.stop();
}
