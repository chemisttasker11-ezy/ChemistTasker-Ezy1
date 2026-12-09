import { useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { capturePrivatePostingDraft, getApiConfig, postingPurchaseDraftSignature, privatePostingDrafts, type PrivatePostingDraft, type PrivatePostingDraftWrite, type ShiftPostingDraft } from '@chemisttasker/shared-core';

export default function PrivatePostingDrafts({ pharmacyId, draft, onRestore, selectedDraftRef, pendingWriteRef, onPendingWriteChange, disabled, freshDraftId, latestFreshDraft, onFreshDraftSaved, onFreshWriteBlocked, canSaveFresh, automaticWideningHours, dateEditRecovery }: {
  pharmacyId: number; draft: () => ShiftPostingDraft; onRestore: (row: PrivatePostingDraft) => boolean | void; disabled: boolean;
  selectedDraftRef?: { current: PrivatePostingDraft | null };
  pendingWriteRef?: { current: PrivatePostingDraftWrite | null };
  onPendingWriteChange?: () => void;
  freshDraftId?: string;
  latestFreshDraft?: PrivatePostingDraft | null;
  onFreshDraftSaved?: (row: PrivatePostingDraft) => void;
  onFreshWriteBlocked?: (blocked: boolean) => void;
  canSaveFresh?: () => boolean;
  automaticWideningHours?: number;
  dateEditRecovery?: { onReview: () => void; actionLabel: string };
}) {
  const [rows, setRows] = useState<PrivatePostingDraft[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [laterEdits, setLaterEdits] = useState(false);
  const [error, setError] = useState('');
  const [unconfirmedSave, setUnconfirmedSave] = useState(false);
  const [dateEditBlocked, setDateEditBlocked] = useState(false);
  useLayoutEffect(() => { if (!dateEditRecovery) setDateEditBlocked(false); }, [Boolean(dateEditRecovery)]);
  const [freshConflict, setFreshConflict] = useState(false);
  const conflictRef = useRef(false);
  const localSelected = useRef<PrivatePostingDraft | null>(null);
  const selected = selectedDraftRef ?? localSelected;
  const localPending = useRef<PrivatePostingDraftWrite | null>(null);
  const pending = pendingWriteRef ?? localPending;
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const liveAutomaticWidening = useRef(automaticWideningHours);
  liveAutomaticWidening.current = automaticWideningHours;
  const snapshot = () => capturePrivatePostingDraft(currentDraft.current(), liveAutomaticWidening.current);
  const running = useRef(false), alive = useRef(false);
  const config = getApiConfig();
  const origin = config.baseURL, session = config.getSessionGeneration?.();
  const scope = JSON.stringify([pharmacyId, freshDraftId, origin, session]);
  const mountedScope = useRef(scope).current;
  const live = useRef({ scope, disabled, canSaveFresh, latestFreshDraft, dateEditRecovery });
  live.current = { scope, disabled, canSaveFresh, latestFreshDraft, dateEditRecovery };
  const scopeCurrent = () => {
    const active = getApiConfig();
    return alive.current && scope === mountedScope && live.current.scope === scope &&
      active.baseURL === origin && active.getSessionGeneration?.() === session;
  };
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (action: (current: () => boolean) => Promise<void>, saving = false) => {
    if (running.current || live.current.disabled || !scopeCurrent() ||
      (freshDraftId && (conflictRef.current || live.current.canSaveFresh?.() === false))) return;
    running.current = true; setBusy(true); setError(''); setMessage(''); setLaterEdits(false); setUnconfirmedSave(false);
    if (freshDraftId) onFreshWriteBlocked?.(true);
    const current = scopeCurrent;
    try { if (current() && !live.current.disabled) await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403].includes(cause?.status)) { setRows([]); setOpen(false); }
      if (freshDraftId && cause?.status === 409 && cause?.payload?.code === 'DRAFT_CHANGED') {
        // This exact write was rejected. Do not adopt another editor's revision.
        pending.current = null; conflictRef.current = true; setFreshConflict(true);
        setError('This copy changed elsewhere. Your current edits are still visible. Open a fresh copy from Shift History before saving again.');
      } else if (saving && pending.current && (cause?.status == null || cause.status === 0 || cause.status === 408 || cause.status >= 500)) {
        // This exact request could have succeeded even though the receipt is missing.
        setUnconfirmedSave(true);
      } else {
        setError(cause?.payload?.detail || cause?.message || 'Unable to save the draft. Your form has been kept.');
      }
    } }
    finally {
      running.current = false;
      if (current()) {
        setBusy(false);
        if (freshDraftId) onFreshWriteBlocked?.(pending.current !== null || conflictRef.current);
      }
    }
  };
  const browse = () => run(async current => {
    const next = await privatePostingDrafts.list(pharmacyId);
    if (current()) { setRows(next); setOpen(true); }
  });
  const save = (asNew = false) => run(async current => {
    // Resolve an earlier uncertain save before starting any replacement revision.
    if (asNew && pending.current) return;
    if (!pending.current && live.current.dateEditRecovery) {
      setDateEditBlocked(true);
      return;
    }
    const latestFreshDraft = live.current.latestFreshDraft;
    if (!pending.current && freshDraftId && latestFreshDraft?.id === freshDraftId && latestFreshDraft.pharmacy_id === pharmacyId
      && latestFreshDraft.revision > (selected.current?.revision ?? 0)) selected.current = latestFreshDraft;
    pending.current ??= {
      id: (asNew ? undefined : selected.current?.id) ?? freshDraftId ?? crypto.randomUUID(), pharmacy_id: pharmacyId,
      expected_revision: asNew ? 0 : selected.current?.revision ?? 0, payload: snapshot(),
    };
    onPendingWriteChange?.();
    const submitted = pending.current;
    const result = await privatePostingDrafts.save(submitted).catch((cause: any) => {
      if (current() && !freshDraftId && (cause?.status === 404
        || (cause?.status === 409 && cause?.payload?.code === 'DRAFT_CHANGED'))) { pending.current = null; onPendingWriteChange?.(); }
      throw cause;
    });
    if (!current()) return;
    if (result.id !== submitted.id || result.pharmacy_id !== pharmacyId
      || result.revision !== submitted.expected_revision + 1
      || postingPurchaseDraftSignature(result.payload) !== postingPurchaseDraftSignature(submitted.payload)) {
      throw new Error('The new draft could not be verified.');
    }
    selected.current = result; pending.current = null; onPendingWriteChange?.();
    if (freshDraftId) onFreshDraftSaved?.(result);
    const openDateEdit = Boolean(live.current.dateEditRecovery);
    const changed = openDateEdit || JSON.stringify(snapshot()) !== JSON.stringify(submitted.payload);
    setLaterEdits(changed);
    if (openDateEdit) setDateEditBlocked(true);
    setMessage(openDateEdit
      ? 'The earlier draft was saved. Your open date edit is still unsaved.'
      : changed
        ? 'The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.'
        : 'Draft saved privately. It stays available until you delete it.');
  }, true);
  const load = (id: string) => run(async current => {
    if (pending.current) return;
    const row = await privatePostingDrafts.get(id);
    if (!current() || row.pharmacy_id !== pharmacyId) return;
    if (!window.confirm('Load this saved draft? It replaces the form you are currently editing.') || !current() || live.current.disabled) return;
    if (onRestore(row) === false) { setError('The form could not be restored in this workspace.'); return; }
    if (!current()) return;
    selected.current = row; setOpen(false);
    setMessage('Draft loaded. Review dates, rates and audience before posting.');
  });
  const remove = (row: PrivatePostingDraft) => run(async current => {
    if (pending.current?.id === row.id) return;
    if (!window.confirm('Delete this saved draft? This does not delete any posted shift.') || !current() || live.current.disabled) return;
    await privatePostingDrafts.remove(row.id, row.revision);
    if (!current()) return;
    setRows(previous => previous.filter(item => item.id !== row.id));
    if (selected.current?.id === row.id) selected.current = null;
    setMessage('Saved draft deleted.');
  });
  return <>
      <Button sx={freshDraftId ? { minHeight: 44 } : undefined} onClick={() => void save()} disabled={disabled || busy || freshConflict}>Save private draft</Button>
      {!freshDraftId && <>
        <Button onClick={() => void browse()} disabled={disabled || busy}>My saved drafts</Button>
        <Button disabled={disabled || busy || pending.current !== null} onClick={() => void save(true)}>Save as new draft</Button>
      </>}
    {message && <Alert severity={laterEdits ? 'warning' : 'success'}>{message}</Alert>}
    {dateEditBlocked && dateEditRecovery && <Alert severity="warning"
      sx={{
        display: 'grid', alignItems: 'start',
        gridTemplateColumns: { xs: 'auto minmax(0,1fr)', sm: 'auto minmax(0,1fr) auto' },
        '& .MuiAlert-icon': { mr: 1 },
        '& .MuiAlert-action': { pt: 0, mx: 0, gridColumn: { xs: 2, sm: 3 }, justifySelf: 'end' },
      }}
      action={<Button color="inherit" onClick={dateEditRecovery.onReview}>{dateEditRecovery.actionLabel}</Button>}>
      Your date edit is still open. Add the edited date or keep the original before saving this draft.
    </Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    {!busy && pending.current !== null && <Alert severity={unconfirmedSave ? 'warning' : 'info'}>
      {unconfirmedSave && <Typography fontWeight={700}>Draft save not confirmed</Typography>}
      <Typography>Choose Save private draft to retry the earlier save.</Typography>
    </Alert>}
    <Dialog open={open} onClose={busy ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>My saved drafts</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {!rows.length && <Typography>No saved drafts for this pharmacy.</Typography>}
        {rows.map(row => <Stack key={row.id} spacing={0.5}>
          <Typography>{row.payload.roleNeeded || 'Untitled shift'} · {new Date(row.updated_at).toLocaleString()}</Typography>
          <Typography variant="body2">{row.payload.description?.slice(0, 120) || 'No description yet'}</Typography>
          <Stack direction="row" spacing={1}><Button disabled={busy || pending.current !== null} onClick={() => void load(row.id)}>Load draft</Button><Button color="error" disabled={busy || pending.current?.id === row.id} onClick={() => void remove(row)}>Delete draft</Button></Stack>
        </Stack>)}
        {pending.current !== null && <Alert severity="info">Close this list and choose Save private draft to retry the earlier save.</Alert>}
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Close</Button></DialogActions>
    </Dialog>
  </>;
}
