import { useEffect, useRef, useState } from 'react';
import {
  getApiConfig, postLifecycle, postLifecycleReasonValid,
  type PostLifecycleChange, type PostLifecycleState,
} from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';

const generation = () => getApiConfig().getSessionGeneration?.();
const denied = (cause: any) => [401, 403, 404].includes(cause?.status);
const deterministic = (cause: any) => cause?.status >= 400 && cause?.status < 500 && ![408, 429].includes(cause.status);

export function usePostLifecycle({ shiftId, active, onChanged }: { shiftId: number; active: boolean; onChanged: () => unknown }) {
  const { user } = useAuth();
  const session = generation(), scope = `${user?.id ?? 'none'}:${user?.role ?? ''}:${session}:${shiftId}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const account = useRef(user); account.current = user;
  const visibleAccount = useRef(user), activeRef = useRef(active); activeRef.current = active;
  const alive = useRef(true), foreground = useRef(true), operation = useRef(0), running = useRef(false);
  const rowRef = useRef<PostLifecycleState | null>(null), lastRevision = useRef<number | null>(null);
  const pendingRef = useRef<PostLifecycleChange | null>(null), reasonRef = useRef('');
  const [row, setRow] = useState<PostLifecycleState | null>(null), [pending, setPending] = useState<PostLifecycleChange | null>(null);
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [visibleScope, setVisibleScope] = useState(scope);
  const renderOperation = operation.current;
  const inScope = () => alive.current && foreground.current && activeRef.current && scopeRef.current === scope
    && account.current === user && session === generation() && Boolean(user?.id);
  const clear = () => {
    rowRef.current = null; pendingRef.current = null; reasonRef.current = ''; lastRevision.current = null;
    setRow(null); setPending(null); setReason('');
  };
  const checked = (value: PostLifecycleState) => {
    if (value?.shift_id !== shiftId || !Number.isSafeInteger(value.revision) || value.revision < 0 || !['OPEN', 'WITHDRAWN'].includes(value.state)) {
      throw Object.assign(new Error('The post state could not be verified. Refresh before continuing.'), { status: 409 });
    }
    return value;
  };
  const adopt = (value: PostLifecycleState) => {
    if (!pendingRef.current && lastRevision.current != null && lastRevision.current !== value.revision) { reasonRef.current = ''; setReason(''); }
    rowRef.current = value; lastRevision.current = value.revision; visibleAccount.current = user;
    setRow(value); setVisibleScope(scope);
  };
  const run = async (action: (current: () => boolean) => Promise<void>, freshRead = false) => {
    if (!inScope() || running.current || (!freshRead && operation.current !== renderOperation)) return;
    const token = ++operation.current; running.current = true; setBusy(true); setError('');
    const current = () => inScope() && operation.current === token;
    try { await action(current); }
    catch (cause: any) {
      if (current()) { if (denied(cause)) clear(); else { rowRef.current = null; setRow(null); } setError(cause?.message || 'The current post could not be loaded. Try again.'); }
    } finally { if (operation.current === token) running.current = false; if (current()) setBusy(false); }
  };
  const load = () => run(async current => {
    rowRef.current = null; setRow(null); setNotice('');
    const value = checked(await postLifecycle.detail(shiftId));
    if (current()) adopt(value);
  }, true);
  const suspend = () => {
    if (scopeRef.current !== scope || account.current !== user) return;
    foreground.current = false; operation.current++; running.current = false; rowRef.current = null; setRow(null); setBusy(false);
  };
  const resume = () => {
    if (!alive.current || scopeRef.current !== scope || account.current !== user) return;
    foreground.current = true; if (activeRef.current) void load();
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; operation.current++; }; }, []);
  useEffect(() => {
    operation.current++; running.current = false; clear(); visibleAccount.current = user;
    setVisibleScope(scope); setBusy(false); setError(''); setNotice('');
  }, [scope, user]);
  useEffect(() => {
    foreground.current = true;
    if (!active) { operation.current++; running.current = false; rowRef.current = null; setRow(null); setBusy(false); return; }
    void load();
    const focus = () => resume(), blur = () => suspend();
    const visibility = () => document.visibilityState === 'visible' ? resume() : suspend();
    window.addEventListener('focus', focus); window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility);
    return () => { operation.current++; running.current = false; window.removeEventListener('focus', focus); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility); };
  }, [scope, user, active]);

  const confirm = () => run(async current => {
    const reviewed = rowRef.current, prior = pendingRef.current;
    if (!prior && (!reviewed || reviewed !== row || !postLifecycleReasonValid(reasonRef.current))) return;
    const body = prior || {
      action: reviewed!.state === 'OPEN' ? 'withdraw' as const : 'reopen' as const,
      expected_revision: reviewed!.revision, request_id: crypto.randomUUID(), reason: reasonRef.current.trim(),
    };
    const fresh = checked(await postLifecycle.detail(shiftId));
    if (!current()) return;
    if (!prior && (fresh.revision !== body.expected_revision || fresh.state !== reviewed!.state)) {
      adopt(fresh); setError('The post changed. Review its current state before making another decision.'); return;
    }
    // An uncertain receipt must use its original UUID/body even if another
    // manager has since reopened it. The server returns current state on replay.
    pendingRef.current = body; setPending(body); setNotice('');
    try {
      const result = checked(await postLifecycle.change(shiftId, body));
      if (!current()) return;
      pendingRef.current = null; setPending(null); reasonRef.current = ''; setReason(''); adopt(result);
      const expectedState = body.action === 'withdraw' ? 'WITHDRAWN' : 'OPEN';
      setNotice(result.state === expectedState && result.revision === body.expected_revision + 1
        ? body.action === 'withdraw' ? 'Post withdrawn. It stays in Active Shifts so you can review or reopen it.' : 'Post reopened. Workers must give fresh consent before any booking.'
        : `The earlier request has been checked. This post is currently ${result.state === 'OPEN' ? 'open' : 'withdrawn'}. Review its current state before another change.`);
      try { await onChanged(); } catch { if (current()) setError('The recorded post state is available, but the list could not refresh. Refresh Active Shifts.'); }
    } catch (cause: any) {
      if (!current()) return;
      if (deterministic(cause)) {
        pendingRef.current = null; setPending(null);
        if (denied(cause)) clear(); else { rowRef.current = null; setRow(null); }
        setError(cause?.message || 'This post cannot change now. Refresh and review it.');
      } else setError('The result is not confirmed. Check the same request before making another change.');
    }
  });
  const visible = visibleScope === scope && visibleAccount.current === user;
  return { scope, row: visible ? row : null, pending: visible ? pending : null, reason: visible ? reason : '',
    busy, error: visible ? error : '', notice: visible ? notice : '', confirm,
    refresh: () => { if (inScope() && operation.current === renderOperation) void load(); },
    editReason: (value: string) => {
      if (!inScope() || operation.current !== renderOperation || running.current || pendingRef.current || rowRef.current !== row || !row) return;
      reasonRef.current = value; setReason(value);
    },
    discard: () => {
      if (!inScope() || operation.current !== renderOperation || running.current) return false;
      if (!pendingRef.current) { reasonRef.current = ''; setReason(''); }
      return true;
    },
  };
}
