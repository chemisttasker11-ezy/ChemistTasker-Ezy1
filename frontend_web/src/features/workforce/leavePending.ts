import { clearLeaveCommandSessions, createLeavePendingStorage } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';
import { API_BASE_URL } from '../../constants/api';

const pending = createLeavePendingStorage({
  getItem: async key => window.sessionStorage.getItem(key),
  setItem: async (key, value) => { window.sessionStorage.setItem(key, value); },
  removeItem: async key => { window.sessionStorage.removeItem(key); },
  digest: async value => {
    const bytes = new TextEncoder().encode(value);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  },
});

if (typeof window !== 'undefined') watchSession(() => {
  clearLeaveCommandSessions();
  void pending.stop().catch(() => undefined);
});

export function bindWebLeavePending(accountId: number, pharmacyId: number, isCurrent: () => boolean) {
  const identity = () => {
    try {
      return { sessionId: window.localStorage.getItem('ct:cookie-session-version'),
        localOwner: window.localStorage.getItem('ct:storage-owner'),
        tabOwner: window.sessionStorage.getItem('ct:storage-owner'),
        signedOut: window.localStorage.getItem('ct:signed-out') === '1' };
    } catch { return null; }
  };
  const captured = identity();
  // Storage events arrive asynchronously in other tabs. Check the captured
  // login identity synchronously as well as the application generation, so an
  // older screen never adopts a newer cookie session before that event arrives.
  const current = () => {
    const value = identity();
    if (!isCurrent() || !Number.isSafeInteger(accountId) || accountId < 1 || !captured?.sessionId
      || captured.sessionId.startsWith('pending') || captured.localOwner !== String(accountId)
      || captured.tabOwner !== String(accountId) || captured.signedOut || !value) return false;
    return value.sessionId === captured.sessionId && value.localOwner === captured.localOwner
      && value.tabOwner === captured.tabOwner && !value.signedOut;
  };
  const storage = pending.bind(pharmacyId, async guard => {
    guard();
    return { environment: API_BASE_URL || `${window.location.origin}/api/v1`, accountId, sessionId: captured!.sessionId! };
  }, current);
  return { ...storage, isCurrent: current };
}

export { getSessionGeneration };
