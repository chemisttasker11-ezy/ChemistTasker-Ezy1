import { useEffect, useRef, useState } from 'react';
import {
  getApiConfig, offerRequirements,
  type OfferRequirementChoice, type OfferRequirementMode, type OfferRequirements,
} from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';

type Change = { request_id: string; expected_version: number; requirements: OfferRequirementChoice[] };
type Pending = { offerId: number; action: 'request'; body: Change }
  | { offerId: number; action: 'review' | 'decline'; version: number };
const sessionGeneration = () => getApiConfig().getSessionGeneration?.();
const choicesFor = (row: OfferRequirements) => row.requirements.map(({ code, mode }) => ({ code, mode })).sort((a, b) => a.code.localeCompare(b.code));
const deterministic = (cause: any) => cause?.status >= 400 && cause?.status < 500 && ![408, 429].includes(cause.status);
const denied = (cause: any) => [401, 403, 404].includes(cause?.status);
type ErrorKind = 'denied' | 'unavailable' | null;

/** Each mutation starts with an account-scoped read. An uncertain write retains its exact receipt and body. */
export function useOfferRequirements({ active, shiftId, offerId, onChanged }: {
  active: boolean; shiftId?: number; offerId?: number; onChanged?: () => unknown;
}) {
  const { user } = useAuth();
  const session = sessionGeneration();
  const scope = `${user?.id ?? 'none'}:${user?.role ?? ''}:${session}:${shiftId ?? ''}:${offerId ?? ''}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const accountRef = useRef(user); accountRef.current = user;
  const visibleAccount = useRef(user);
  const activeRef = useRef(active); activeRef.current = active;
  const alive = useRef(true), foreground = useRef(true), operation = useRef(0), running = useRef(false);
  const target = useRef<number | null>(offerId ?? null);
  const recordRef = useRef<OfferRequirements | null>(null), pendingRef = useRef<Pending | null>(null);
  const draftRef = useRef<{ offerId: number; version: number; choices: OfferRequirementChoice[] } | null>(null);
  const [record, setRecord] = useState<OfferRequirements | null>(null), [rows, setRows] = useState<OfferRequirements[]>([]);
  const [draft, setDraft] = useState<OfferRequirementChoice[]>([]), [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [errorKind, setErrorKind] = useState<ErrorKind>(null);
  const [visibleScope, setVisibleScope] = useState(scope);
  const renderOperation = operation.current;
  const inScope = () => alive.current && activeRef.current && foreground.current
    && scopeRef.current === scope && accountRef.current === user && sessionGeneration() === session && Boolean(user?.id);
  const clearPrivate = () => {
    recordRef.current = null; setRecord(null); setRows([]); setDraft([]); draftRef.current = null;
    pendingRef.current = null; setPending(null);
  };
  const adopt = (row: OfferRequirements, preserveDraft = false) => {
    recordRef.current = row; visibleAccount.current = user; setRecord(row); setVisibleScope(scope);
    const previous = draftRef.current;
    const choices = preserveDraft && previous?.offerId === row.offer_id && previous.version === row.version
      ? previous.choices : choicesFor(row);
    draftRef.current = { offerId: row.offer_id, version: row.version, choices }; setDraft(choices);
  };
  const checked = (row: OfferRequirements, id: number) => {
    if (row.offer_id !== id || (shiftId != null && row.shift_id !== shiftId)) {
      throw Object.assign(new Error('The offer scope changed. Refresh before continuing.'), { status: 409 });
    }
    return row;
  };
  const run = async (action: (current: () => boolean) => Promise<void>, freshRead = false) => {
    if (!inScope() || running.current || (!freshRead && operation.current !== renderOperation)) return;
    const token = ++operation.current;
    running.current = true; setBusy(true); setError(''); setErrorKind(null);
    const current = () => inScope() && operation.current === token;
    try { await action(current); }
    catch (cause: any) {
      if (current()) {
        const blocked = denied(cause);
        if (blocked) clearPrivate();
        setErrorKind(blocked ? 'denied' : (cause?.status >= 500 || [408, 429].includes(cause?.status)) ? 'unavailable' : null);
        setError(cause?.message || 'Booking requirements could not be loaded. Try again.');
      }
    } finally {
      if (operation.current === token) running.current = false;
      if (current()) setBusy(false);
    }
  };
  const load = (id: number | null = target.current) => run(async current => {
    target.current = id; recordRef.current = null; setRecord(null); setRows([]); setNotice('');
    if (id != null) {
      const row = checked(await offerRequirements.detail(id), id);
      if (current()) adopt(row, true);
    } else {
      const result = shiftId != null ? await offerRequirements.list(shiftId) : await offerRequirements.mine();
      if (!current()) return;
      if (shiftId != null && result.some(row => row.shift_id !== shiftId)) throw new Error('The offer list changed pharmacies. Refresh it.');
      visibleAccount.current = user; setRows(result); setVisibleScope(scope);
    }
  }, true);
  const suspend = () => {
    if (scopeRef.current !== scope || accountRef.current !== user) return;
    foreground.current = false; operation.current++; running.current = false;
    recordRef.current = null; setRecord(null); setRows([]); setBusy(false);
  };
  const resume = () => {
    if (!alive.current || scopeRef.current !== scope || accountRef.current !== user) return;
    foreground.current = true;
    if (activeRef.current) void load();
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; operation.current++; }; }, []);
  useEffect(() => {
    operation.current++; running.current = false; clearPrivate(); target.current = offerId ?? null;
    visibleAccount.current = user; setVisibleScope(scope); setBusy(false); setError(''); setErrorKind(null); setNotice('');
  }, [scope, user]);
  // Returning from a private profile or another account must re-read authority;
  // stale closures cannot act on the row that existed before losing focus.
  useEffect(() => {
    foreground.current = true;
    if (active) void load();
    else { operation.current++; running.current = false; recordRef.current = null; setRecord(null); setRows([]); setBusy(false); }
    const focus = () => resume(), blur = () => suspend();
    const visibility = () => document.visibilityState === 'visible' ? resume() : suspend();
    window.addEventListener('focus', focus); window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => { operation.current++; running.current = false; window.removeEventListener('focus', focus); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility); };
  }, [scope, user, active]);

  const choose = (code: string, mode: OfferRequirementMode | null) => {
    const row = recordRef.current;
    if (!inScope() || operation.current !== renderOperation || running.current || pendingRef.current || !row?.can_edit || row !== record) return;
    const option = row.options.find(item => item.code === code);
    if (!option || (mode != null && !option.modes.includes(mode))) return;
    const next = [...(draftRef.current?.choices ?? []).filter(item => item.code !== code), ...(mode ? [{ code, mode }] : [])].sort((a, b) => a.code.localeCompare(b.code));
    draftRef.current = { offerId: row.offer_id, version: row.version, choices: next }; setDraft(next);
  };
  const mutate = (action: 'request' | 'review' | 'decline') => run(async current => {
    const row = recordRef.current, prior = pendingRef.current;
    if ((!row || row !== record) && !prior) return;
    if (prior && prior.action !== action) return;
    let request = prior;
    if (!request) {
      if (!row || (action === 'request' ? !row.can_edit : action === 'review' ? !row.can_review : !row.can_decline)) return;
      request = action === 'request'
        ? { action, offerId: row.offer_id, body: { request_id: crypto.randomUUID(), expected_version: row.version, requirements: (draftRef.current?.choices ?? choicesFor(row)).map(item => ({ ...item })) } }
        : { action, offerId: row.offer_id, version: row.version };
    }
    const fresh = checked(await offerRequirements.detail(request.offerId), request.offerId);
    if (!current()) return;
    const version = request.action === 'request' ? request.body.expected_version : request.version;
    if ((!prior || request.action !== 'request') && fresh.version !== version) {
      pendingRef.current = null; setPending(null); adopt(fresh);
      setError('The pharmacy changed these requirements. Review the latest version before continuing.'); return;
    }
    // A successful worker decision may have lost its response. The current
    // authorized receipt resolves that exact version without another mutation.
    if (prior && ((request.action === 'decline' && fresh.declined_at) || (request.action === 'review' && fresh.reviewed_at))) {
      pendingRef.current = null; setPending(null);
      if (request.action === 'decline') { recordRef.current = null; setRecord(null); setRows([]); setDraft([]); draftRef.current = null; }
      else adopt(fresh);
      setNotice(request.action === 'decline' ? 'Offer declined.' : 'Requirements reviewed. Any missing evidence must be completed before final confirmation.');
      if (onChanged) { try { await onChanged(); } catch { if (current()) setError('Your decision is recorded. Refresh the offer list.'); } }
      return;
    }
    if (request.action === 'request' ? !fresh.can_manage || (!prior && !fresh.can_edit)
      : fresh.can_manage || !(request.action === 'review' ? fresh.can_review : fresh.can_decline)) {
      pendingRef.current = null; setPending(null); adopt(fresh);
      setError(fresh.edit_blocked_reason || 'This action is no longer available. Refresh the offer.'); return;
    }
    pendingRef.current = request; setPending(request); setNotice('');
    try {
      const result = request.action === 'request' ? await offerRequirements.request(request.offerId, request.body)
        : request.action === 'review' ? await offerRequirements.review(request.offerId, request.version)
          : await offerRequirements.decline(request.offerId, request.version);
      if (!current()) return;
      if (request.action !== 'decline') checked(result as OfferRequirements, request.offerId);
      pendingRef.current = null; setPending(null);
      if (request.action === 'decline') { recordRef.current = null; setRecord(null); setRows([]); setDraft([]); draftRef.current = null; }
      else adopt(result as OfferRequirements);
      setNotice(request.action === 'request' ? 'Requirements saved. The worker can review this version.'
        : request.action === 'review' ? 'Requirements reviewed. Any missing evidence must be completed before final confirmation.' : 'Offer declined.');
      if (onChanged) {
        try { await onChanged(); }
        catch { if (current()) setError('Your change is recorded. Refresh the offer list to see its latest status.'); }
      }
    } catch (cause: any) {
      if (!current()) return;
      if (deterministic(cause)) {
        pendingRef.current = null; setPending(null);
        if (denied(cause)) { clearPrivate(); setErrorKind('denied'); } else { recordRef.current = null; setRecord(null); }
        setError(cause?.message || 'The offer changed. Refresh before continuing.');
      } else setError('The result is not confirmed. Retry the same action to check its outcome.');
    }
  });
  const openProfile = (section: string, navigate: () => void) => run(async current => {
    const row = recordRef.current;
    if (!row || row !== record || row.can_manage || pendingRef.current) return;
    const fresh = checked(await offerRequirements.detail(row.offer_id), row.offer_id);
    if (!current()) return;
    adopt(fresh);
    if (fresh.version !== row.version || fresh.can_manage || !fresh.requirements.some(item => item.profile_section === section)) {
      setError('The offer changed. Review its current requirements before updating evidence.'); return;
    }
    navigate();
  });
  const visible = visibleScope === scope && visibleAccount.current === user;
  return {
    scope, userRole: user?.role, rows: visible ? rows : [], record: visible ? record : null,
    draft: visible ? draft : [], baseline: visible && record ? choicesFor(record) : [],
    pending: visible ? pending : null, busy, error: visible ? error : '', errorKind: visible ? errorKind : null, notice: visible ? notice : '',
    discardDraft: () => {
      if (!inScope() || running.current || operation.current !== renderOperation) return false;
      if (!pendingRef.current) { draftRef.current = null; setDraft(recordRef.current ? choicesFor(recordRef.current) : []); }
      return true;
    },
    choose, openProfile, save: () => mutate('request'), review: () => mutate('review'), decline: () => mutate('decline'),
    select: (id: number) => { if (inScope() && operation.current === renderOperation && !pendingRef.current) void load(id); },
    refresh: () => { if (inScope() && operation.current === renderOperation) void load(); },
    back: () => { if (inScope() && operation.current === renderOperation && !pendingRef.current) { draftRef.current = null; void load(null); } },
  };
}
