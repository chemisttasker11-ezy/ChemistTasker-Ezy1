import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useAuth } from '../../context/AuthContext';
import { getSessionGeneration } from '../../utils/authSession';
import { offlineActions, type OfflineDraft, type QueueScope } from './offlineActions';

export function useOfflineActionScope() {
  const { user, isLoading } = useAuth();
  const userId = user?.id;
  const session = getSessionGeneration();
  const mounted = useRef(true);
  const currentUser = useRef(userId);
  useLayoutEffect(() => { currentUser.current = userId; }, [userId]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrent = useCallback(() => mounted.current && currentUser.current === userId
    && getSessionGeneration() === session, [userId, session]);
  return useMemo(() => userId && !isLoading && Platform.OS !== 'web'
    ? offlineActions.scope(userId, isCurrent) : null, [userId, isLoading, isCurrent]);
}

/** The app shell owns automatic replay; panels share status without starting competing network loops. */
export function useOfflineActions(autoSync = false) {
  const scope = useOfflineActionScope();
  const net = useNetInfo();
  const online = net.isConnected === true && net.isInternetReachable !== false;
  const offline = net.isConnected === false || net.isInternetReachable === false;
  const [snapshot, setSnapshot] = useState<{ scope: QueueScope | null; drafts: OfflineDraft[]; error: string }>({
    scope: null, drafts: [], error: '',
  });
  // Ownership is checked during render, before passive effects can clear the previous account.
  const drafts = snapshot.scope === scope ? snapshot.drafts : [];
  const error = snapshot.scope === scope ? snapshot.error : '';
  const [busyScope, setBusyScope] = useState<QueueScope | null>(null);
  const busy = Boolean(scope && busyScope === scope);
  const reportError = useCallback((message: string) => {
    setSnapshot(previous => ({ scope, drafts: previous.scope === scope ? previous.drafts : [], error: message }));
  }, [scope]);
  const reload = useCallback(async () => {
    if (!scope) {
      await Promise.resolve();
      setSnapshot({ scope, drafts: [], error: '' }); return;
    }
    try {
      const rows = await offlineActions.list(scope);
      if (scope.isCurrent()) setSnapshot({ scope, drafts: rows, error: '' });
    } catch (cause: any) { if (scope.isCurrent()) reportError(cause?.message || 'Saved changes could not be read.'); }
  }, [scope, reportError]);
  const sync = useCallback(async () => {
    if (!scope || !online) return;
    setBusyScope(scope);
    try { await offlineActions.sync(scope); }
    catch (cause: any) { if (scope.isCurrent()) reportError(cause?.message || 'Saved changes could not be synced.'); }
    finally { if (scope.isCurrent()) { setBusyScope(null); void reload(); } }
  }, [scope, online, reload, reportError]);
  useEffect(() => {
    void reload();
    if (autoSync && online) void sync();
    const unsubscribe = offlineActions.subscribe(userId => {
      if (scope?.userId !== userId || !scope.isCurrent()) return;
      void reload();
      if (autoSync && online) void sync();
    });
    const active = AppState.addEventListener('change', state => {
      if (state === 'active') { void reload(); if (autoSync && online) void sync(); }
    });
    return () => { unsubscribe(); active.remove(); };
  }, [scope, autoSync, online, reload, sync]);
  const discard = useCallback(async (draft: OfflineDraft) => {
    if (!scope) return;
    try { await offlineActions.discard(scope, draft); await reload(); }
    catch (cause: any) { if (scope.isCurrent()) reportError(cause?.message || 'This saved draft could not be discarded.'); }
  }, [scope, reload, reportError]);
  return { scope, online, offline, drafts, busy, error, reload, sync, discard };
}
