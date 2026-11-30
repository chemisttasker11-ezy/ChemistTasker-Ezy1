import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { capturePrivatePostingDraft, getApiConfig, privatePostingDrafts, type PrivatePostingDraft, type PrivatePostingDraftWrite, type ShiftPostingDraft } from '@chemisttasker/shared-core';

export default function PrivatePostingDrafts({ pharmacyId, draft, onRestore, disabled }: {
  pharmacyId: number; draft: () => ShiftPostingDraft; onRestore: (row: PrivatePostingDraft) => void; disabled: boolean;
}) {
  const [rows, setRows] = useState<PrivatePostingDraft[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [laterEdits, setLaterEdits] = useState(false);
  const [error, setError] = useState('');
  const selected = useRef<PrivatePostingDraft | null>(null);
  const pending = useRef<PrivatePostingDraftWrite | null>(null);
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || disabled) return;
    running.current = true; setBusy(true); setError(''); setMessage(''); setLaterEdits(false);
    const generation = getApiConfig().getSessionGeneration?.();
    const current = () => alive.current && getApiConfig().getSessionGeneration?.() === generation;
    try { await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403].includes(cause?.status)) { setRows([]); setOpen(false); }
      setError(cause?.payload?.detail || cause?.message || 'Unable to save the draft. Your form has been kept.');
    } }
    finally { running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    const next = await privatePostingDrafts.list(pharmacyId);
    if (current()) { setRows(next); setOpen(true); }
  });
  const save = (asNew = false) => run(async current => {
    if (asNew) { selected.current = null; pending.current = null; }
    pending.current ??= {
      id: selected.current?.id ?? crypto.randomUUID(), pharmacy_id: pharmacyId,
      expected_revision: selected.current?.revision ?? 0, payload: capturePrivatePostingDraft(draft()),
    };
    const submitted = pending.current;
    const result = await privatePostingDrafts.save(submitted);
    if (!current()) return;
    selected.current = result; pending.current = null;
    const changed = JSON.stringify(capturePrivatePostingDraft(currentDraft.current())) !== JSON.stringify(submitted.payload);
    setLaterEdits(changed);
    setMessage(changed
      ? 'The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.'
      : 'Draft saved privately. It stays available until you delete it.');
  });
  const load = (id: string) => run(async current => {
    const row = await privatePostingDrafts.get(id);
    if (!current() || row.pharmacy_id !== pharmacyId) return;
    if (!window.confirm('Load this saved draft? It replaces the form you are currently editing.')) return;
    selected.current = row; pending.current = null; onRestore(row); setOpen(false);
    setMessage('Draft loaded. Review dates, rates and audience before posting.');
  });
  const remove = (row: PrivatePostingDraft) => run(async current => {
    if (!window.confirm('Delete this saved draft? This does not delete any posted shift.')) return;
    await privatePostingDrafts.remove(row.id, row.revision);
    if (!current()) return;
    setRows(previous => previous.filter(item => item.id !== row.id));
    if (selected.current?.id === row.id) { selected.current = null; pending.current = null; }
    setMessage('Saved draft deleted.');
  });
  return <Stack spacing={1} sx={{ mb: 2 }}>
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <Button onClick={() => void save()} disabled={disabled || busy}>Save private draft</Button>
      <Button onClick={() => void browse()} disabled={disabled || busy}>My saved drafts</Button>
      <Button disabled={disabled || busy} onClick={() => void save(true)}>Save as new draft</Button>
    </Stack>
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
