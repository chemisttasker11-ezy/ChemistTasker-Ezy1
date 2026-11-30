import { useEffect, useRef, useState } from 'react';
import { bookingNotes, getApiConfig, type BookingNotesPanel, type BookingNoteWrite } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';

type Selection = { assignmentId: number; version: string };
const sessionGeneration = () => getApiConfig().getSessionGeneration?.();
const denied = (cause: any) => [401, 403, 404].includes(cause?.status);
const deterministic = (cause: any) => cause?.status >= 400 && cause?.status < 500 && ![408, 429].includes(cause.status);

/** Drafts and uncertain receipts survive closing the dialog, but never an account or scope change. */
export function useBookingNotes({ active, shiftId, readOnly = false }: {
  active: boolean; shiftId: number; readOnly?: boolean;
}) {
  const { user } = useAuth();
  const session = sessionGeneration();
  const scope = `${user?.id ?? 'none'}:${user?.role ?? ''}:${session}:${shiftId}:${readOnly}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const accountRef = useRef(user); accountRef.current = user;
  const visibleAccount = useRef(user);
  const activeRef = useRef(active); activeRef.current = active;
  const alive = useRef(true), foreground = useRef(true), operation = useRef(0), running = useRef(false);
  const panelRef = useRef<BookingNotesPanel | null>(null), pendingRef = useRef<BookingNoteWrite | null>(null);
  const selectionRef = useRef<Selection | null>(null), bodyRef = useRef('');
  const [panel, setPanel] = useState<BookingNotesPanel | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null), [body, setBody] = useState('');
  const [pending, setPending] = useState<BookingNoteWrite | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [visibleScope, setVisibleScope] = useState(scope);
  const renderOperation = operation.current;
  const inScope = () => alive.current && activeRef.current && foreground.current && scopeRef.current === scope
    && accountRef.current === user && sessionGeneration() === session && Boolean(user?.id)
    && Number.isSafeInteger(shiftId) && shiftId > 0;
  const clearDraft = () => {
    selectionRef.current = null; setSelection(null); bodyRef.current = ''; setBody('');
    pendingRef.current = null; setPending(null);
  };
  const clearPrivate = () => { panelRef.current = null; setPanel(null); clearDraft(); };
  const adopt = (next: BookingNotesPanel) => {
    panelRef.current = next; setPanel(next); visibleAccount.current = user; setVisibleScope(scope);
    if (readOnly || !next.can_write) clearDraft();
    else if (!pendingRef.current && selectionRef.current && !next.bookings.some(row =>
      row.assignment_id === selectionRef.current!.assignmentId && row.version === selectionRef.current!.version)) {
      selectionRef.current = null; setSelection(null);
    }
  };
  const run = async (action: (current: () => boolean) => Promise<void>, freshRead = false) => {
    if (!inScope() || running.current || (!freshRead && operation.current !== renderOperation)) return;
    const token = ++operation.current;
    running.current = true; setBusy(true); setError('');
    const current = () => inScope() && operation.current === token;
    try { await action(current); }
    catch (cause: any) {
      if (current()) {
        if (denied(cause)) clearPrivate();
        setError(cause?.message || 'Booking notes could not be loaded. Try again.');
      }
    } finally {
      if (operation.current === token) running.current = false;
      if (current()) setBusy(false);
    }
  };
  const load = () => run(async current => {
    panelRef.current = null; setPanel(null); setNotice('');
    const next = await bookingNotes.list(shiftId);
    if (current()) adopt(next);
  }, true);
  const suspend = () => {
    if (scopeRef.current !== scope || accountRef.current !== user) return;
    foreground.current = false; operation.current++; running.current = false;
    panelRef.current = null; setPanel(null); setBusy(false);
  };
  const resume = () => {
    if (!alive.current || scopeRef.current !== scope || accountRef.current !== user) return;
    foreground.current = true;
    if (activeRef.current) void load();
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; operation.current++; }; }, []);
  useEffect(() => {
    operation.current++; running.current = false; clearPrivate();
    visibleAccount.current = user; setVisibleScope(scope); setBusy(false); setError(''); setNotice('');
  }, [scope, user]);
  useEffect(() => {
    foreground.current = document.visibilityState !== 'hidden';
    if (!active) {
      operation.current++; running.current = false; panelRef.current = null; setPanel(null); setBusy(false);
      return;
    }
    if (foreground.current) void load();
    const focus = () => resume(), blur = () => suspend();
    const visibility = () => document.visibilityState === 'visible' ? resume() : suspend();
    window.addEventListener('focus', focus); window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      suspend(); window.removeEventListener('focus', focus); window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [scope, user, active]);

  const editable = () => inScope() && operation.current === renderOperation && !running.current
    && !readOnly && !pendingRef.current && panelRef.current === panel && panelRef.current?.can_write;
  const choose = (assignmentId: number) => {
    if (!editable()) return;
    const row = panelRef.current!.bookings.find(item => item.assignment_id === assignmentId);
    if (!row) return;
    const next = { assignmentId, version: row.version };
    selectionRef.current = next; setSelection(next); setNotice('');
  };
  const editBody = (value: string) => { if (editable()) { bodyRef.current = value; setBody(value); setNotice(''); } };
  const save = () => run(async current => {
    if (readOnly) return;
    const prior = pendingRef.current, selected = selectionRef.current, content = bodyRef.current.trim();
    if (!prior && (!panelRef.current?.can_write || panelRef.current !== panel || !selected
      || !content || bodyRef.current.length > 2000)) return;
    const fresh = await bookingNotes.list(shiftId);
    if (!current()) return;
    adopt(fresh);
    if (!fresh.can_write) {
      clearDraft(); setError('You can no longer add notes to this booking.'); return;
    }
    // A recorded request can be replayed after a booking changes or disappears.
    // The server checks its immutable receipt before the current booking version.
    if (!prior && !fresh.bookings.some(row => row.assignment_id === selected!.assignmentId && row.version === selected!.version)) {
      selectionRef.current = null; setSelection(null);
      setError('The booking changed. Select and review its current date and hours before adding your note.'); return;
    }
    const request = prior ?? { assignment_id: selected!.assignmentId, expected_booking_version: selected!.version,
      request_id: crypto.randomUUID(), body: content };
    pendingRef.current = request; setPending(request); setNotice('');
    try {
      const result = await bookingNotes.add(shiftId, request);
      if (!current()) return;
      clearDraft(); adopt(result); setNotice('Booking note added.');
    } catch (cause: any) {
      if (!current()) return;
      if (deterministic(cause)) {
        pendingRef.current = null; setPending(null); selectionRef.current = null; setSelection(null);
        if (denied(cause)) clearPrivate(); else { panelRef.current = null; setPanel(null); }
        setError(cause?.message || 'The booking changed. Refresh and review it before adding a note.');
      } else setError('The result is not confirmed. Retry the same note to check its outcome.');
    }
  });
  const visible = active && foreground.current && visibleScope === scope && visibleAccount.current === user
    && sessionGeneration() === session;
  const privateVisible = visible && Boolean(panel);
  return {
    scope, panel: visible ? panel : null, selection: privateVisible ? selection : null,
    body: privateVisible ? body : '', pending: privateVisible ? pending : null,
    busy, error: visible ? error : '', notice: visible ? notice : '',
    canWrite: privateVisible && !readOnly && Boolean(panel?.can_write),
    canSubmit: privateVisible && !readOnly && Boolean(panel?.can_write) && !pending && Boolean(body.trim()) && body.length <= 2000
      && Boolean(selection && panel?.bookings.some(row => row.assignment_id === selection.assignmentId && row.version === selection.version)),
    choose, editBody, save,
    refresh: () => { if (inScope() && operation.current === renderOperation) void load(); },
    discardDraft: () => {
      if (!inScope() || running.current || operation.current !== renderOperation) return false;
      if (!pendingRef.current) clearDraft();
      return true;
    },
  };
}
