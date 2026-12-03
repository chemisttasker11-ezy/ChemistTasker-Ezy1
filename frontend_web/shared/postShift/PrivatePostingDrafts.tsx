import { useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { capturePrivatePostingDraft, getApiConfig, postingPurchaseDraftSignature, privatePostingDrafts, type PrivatePostingDraft, type PrivatePostingDraftWrite, type ShiftPostingDraft } from '@chemisttasker/shared-core';

export default function PrivatePostingDrafts({ pharmacyId, draft, onRestore, disabled, freshDraftId, latestFreshDraft, onFreshDraftSaved, onFreshWriteBlocked, canSaveFresh, freshAutomaticWidening }: {
  pharmacyId: number; draft: () => ShiftPostingDraft; onRestore: (row: PrivatePostingDraft) => void; disabled: boolean;
  freshDraftId?: string;
  latestFreshDraft?: PrivatePostingDraft | null;
  onFreshDraftSaved?: (row: PrivatePostingDraft) => void;
  onFreshWriteBlocked?: (blocked: boolean) => void;
  canSaveFresh?: () => boolean;
  freshAutomaticWidening?: boolean;
}) {
  const [rows, setRows] = useState<PrivatePostingDraft[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [laterEdits, setLaterEdits] = useState(false);
  const [error, setError] = useState('');
  const [freshConflict, setFreshConflict] = useState(false);
  const conflictRef = useRef(false);
  const selected = useRef<PrivatePostingDraft | null>(null);
  const pending = useRef<PrivatePostingDraftWrite | null>(null);
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const liveAutomaticWidening = useRef(false);
  liveAutomaticWidening.current = Boolean(freshDraftId && freshAutomaticWidening);
  const cannotSaveNewDraft = () => liveAutomaticWidening.current && !pending.current;
  const running = useRef(false), alive = useRef(false);
  const config = getApiConfig();
  const origin = config.baseURL, session = config.getSessionGeneration?.();
  const scope = JSON.stringify([pharmacyId, freshDraftId, origin, session]);
  const mountedScope = useRef(scope).current;
  const live = useRef({ scope, disabled, canSaveFresh, latestFreshDraft });
  live.current = { scope, disabled, canSaveFresh, latestFreshDraft };
  const scopeCurrent = () => {
    const active = getApiConfig();
    return alive.current && scope === mountedScope && live.current.scope === scope &&
      active.baseURL === origin && active.getSessionGeneration?.() === session;
  };
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || live.current.disabled || !scopeCurrent() ||
      (freshDraftId && (conflictRef.current || live.current.canSaveFresh?.() === false))) return;
    if (live.current.disabled || !scopeCurrent()) return;
    running.current = true; setBusy(true); setError(''); setMessage(''); setLaterEdits(false);
    if (freshDraftId) onFreshWriteBlocked?.(true);
    const current = scopeCurrent;
    try { if (current() && !live.current.disabled) await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403].includes(cause?.status)) { setRows([]); setOpen(false); }
      if (freshDraftId && cause?.status === 409 && cause?.payload?.code === 'DRAFT_CHANGED') {
        // This exact write was rejected. Do not adopt another editor's revision.
        pending.current = null; conflictRef.current = true; setFreshConflict(true);
        setError('This copy changed elsewhere. Your current edits are still visible. Open a fresh copy from Shift History before saving again.');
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
    // Keep an unresolved earlier attempt intact; never convert a new automatic plan to fixed dates.
    if (cannotSaveNewDraft()) return;
    if (asNew) { selected.current = null; pending.current = null; }
    const latestFreshDraft = live.current.latestFreshDraft;
    if (!pending.current && freshDraftId && latestFreshDraft?.id === freshDraftId && latestFreshDraft.pharmacy_id === pharmacyId
      && latestFreshDraft.revision > (selected.current?.revision ?? 0)) selected.current = latestFreshDraft;
    pending.current ??= {
      id: selected.current?.id ?? freshDraftId ?? crypto.randomUUID(), pharmacy_id: pharmacyId,
      expected_revision: selected.current?.revision ?? 0, payload: capturePrivatePostingDraft(currentDraft.current()),
    };
    const submitted = pending.current;
    const result = await privatePostingDrafts.save(submitted);
    if (!current()) return;
    if (freshDraftId && (result.id !== freshDraftId || result.pharmacy_id !== pharmacyId
      || result.revision !== submitted.expected_revision + 1
      || postingPurchaseDraftSignature(result.payload) !== postingPurchaseDraftSignature(submitted.payload))) {
      throw new Error('The new draft could not be verified.');
    }
    selected.current = result; pending.current = null;
    if (freshDraftId) onFreshDraftSaved?.(result);
    const changed = liveAutomaticWidening.current || JSON.stringify(capturePrivatePostingDraft(currentDraft.current())) !== JSON.stringify(submitted.payload);
    setLaterEdits(changed);
    setMessage(liveAutomaticWidening.current ? 'The earlier draft was saved, but your current automatic widening wasn’t saved.' : changed
      ? 'The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.'
      : 'Draft saved privately. It stays available until you delete it.');
  });
  const load = (id: string) => run(async current => {
    const row = await privatePostingDrafts.get(id);
    if (!current() || row.pharmacy_id !== pharmacyId) return;
    if (!window.confirm('Load this saved draft? It replaces the form you are currently editing.') || !current() || live.current.disabled) return;
    selected.current = row; pending.current = null; onRestore(row); setOpen(false);
    setMessage('Draft loaded. Review dates, rates and audience before posting.');
  });
  const remove = (row: PrivatePostingDraft) => run(async current => {
    if (!window.confirm('Delete this saved draft? This does not delete any posted shift.') || !current() || live.current.disabled) return;
    await privatePostingDrafts.remove(row.id, row.revision);
    if (!current()) return;
    setRows(previous => previous.filter(item => item.id !== row.id));
    if (selected.current?.id === row.id) { selected.current = null; pending.current = null; }
    setMessage('Saved draft deleted.');
  });
  return <Stack spacing={1} sx={{ mb: 2 }}>
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <Button onClick={() => { if (!cannotSaveNewDraft()) void save(); }} disabled={disabled || busy || freshConflict || cannotSaveNewDraft()}>Save private draft</Button>
      {!freshDraftId && <>
        <Button onClick={() => void browse()} disabled={disabled || busy}>My saved drafts</Button>
        <Button disabled={disabled || busy} onClick={() => void save(true)}>Save as new draft</Button>
      </>}
    </Stack>
    {cannotSaveNewDraft() && <Alert severity="info" role="status">A private draft can’t keep automatic widening yet. Your edits are still here. You can continue to review without saving.</Alert>}
    {message && <Alert severity={laterEdits ? 'warning' : 'success'}>{message}</Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    <Dialog open={open} onClose={busy ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>My saved drafts</DialogTitle>
      <DialogContent><Stack spacing={2}>
        {!rows.length && <Typography>No saved drafts for this pharmacy.</Typography>}
        {rows.map(row => <Stack key={row.id} spacing={0.5}>
          <Typography>{row.payload.roleNeeded || 'Untitled shift'} · {new Date(row.updated_at).toLocaleString()}</Typography>
          <Typography variant="body2">{row.payload.description?.slice(0, 120) || 'No description yet'}</Typography>
          <Stack direction="row" spacing={1}><Button disabled={busy} onClick={() => void load(row.id)}>Load draft</Button><Button color="error" disabled={busy} onClick={() => void remove(row)}>Delete draft</Button></Stack>
        </Stack>)}
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Close</Button></DialogActions>
    </Dialog>
  </Stack>;
}
