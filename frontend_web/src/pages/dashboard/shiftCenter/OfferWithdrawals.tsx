import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { getApiConfig, offerWithdrawals, withdrawalReasonValid, type WithdrawableOffer } from '@chemisttasker/shared-core';
import { useAuth } from '../../../contexts/AuthContext';

const generation = () => getApiConfig().getSessionGeneration?.();
type Pending = { scope: string; offer: WithdrawableOffer; reason: string };

export function OfferWithdrawals({ shiftId, onChanged }: { shiftId: number; onChanged: () => unknown }) {
  const { user } = useAuth();
  const sessionAtRender = generation();
  const scope = `${user?.id ?? 'none'}:${shiftId}:${sessionAtRender}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const [panel, setPanel] = useState<{ scope: string; rows: WithdrawableOffer[] } | null>(null);
  const [selected, setSelected] = useState<WithdrawableOffer | null>(null), [reason, setReason] = useState('');
  const [storedPending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false);
  const pending = storedPending?.scope === scope ? storedPending : null;
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const operation = useRef(0), running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { operation.current++; running.current = false; setPanel(null); setSelected(null); setPending(null); setReason(''); setBusy(false); setError(''); setNotice(''); }, [scope]);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || !user?.id || !alive.current || scopeRef.current !== scope || sessionAtRender !== generation()) return;
    running.current = true; setBusy(true); setError(''); setNotice('');
    const intent = ++operation.current, session = generation();
    const current = () => alive.current && scopeRef.current === scope && operation.current === intent && session === generation();
    try { await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403, 404].includes(cause?.status)) { setPanel(null); setSelected(null); setPending(null); }
      setError(cause?.message || 'Unable to load pending offers.');
    } }
    finally { if (operation.current === intent) running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    if (pending) { setPanel({ scope, rows: [pending.offer] }); setSelected(pending.offer); return; }
    const rows = await offerWithdrawals.list(shiftId);
    if (current()) { setPanel({ scope, rows }); setSelected(null); setReason(''); }
  });
  const confirm = () => run(async current => {
    const request = pending || (panel?.scope === scope && selected && withdrawalReasonValid(reason) ? { scope, offer: selected, reason: reason.trim() } : null);
    if (!request) return;
    setPending(request);
    try { await offerWithdrawals.withdraw(request.offer.id, request.reason); }
    catch (cause: any) {
      if (!current()) return;
      if (cause?.status >= 400 && cause?.status < 500 && ![408, 429].includes(cause.status)) {
        setPending(null);
        if ([401, 403, 404].includes(cause.status)) { setPanel(null); setSelected(null); }
        setError(cause?.message || 'This offer can no longer be withdrawn. Refresh the list.');
      } else setError('The result is not confirmed. Retry this same withdrawal to check its outcome.');
      return;
    }
    if (!current()) return;
    setPending(null); setSelected(null); setPanel(null); setReason('');
    setNotice('Offer withdrawn. Your reason is included in the worker’s notices according to their preferences.');
    try { await onChanged(); }
    catch { if (current()) setError('The withdrawal is recorded, but the list could not refresh. Reopen it to check the remaining offers.'); }
  });
  const visible = panel?.scope === scope;
  return <Stack spacing={1}>
    <Button disabled={busy} onClick={() => void browse()}>{pending ? 'Review pending withdrawal' : 'Withdraw an offer'}</Button>
    {error && <Alert severity="error">{error}</Alert>}{notice && <Alert severity="success">{notice}</Alert>}
    <Dialog open={visible} onClose={busy ? undefined : () => setPanel(null)} fullWidth maxWidth="sm">
      <DialogTitle>Withdraw an unconfirmed offer</DialogTitle>
      <DialogContent><Stack spacing={2}>
        <Typography>Choose an offer and explain the change to the worker. Confirmed bookings use the cancellation process.</Typography>
        {visible && !selected && !panel.rows.length && <Typography>No unconfirmed offers are available.</Typography>}
        {visible && !selected && panel.rows.map(row => <Button key={row.id} disabled={busy} onClick={() => { setSelected(row); setReason(''); }}>
          Review {row.worker_name} · Offer #{row.id}{row.date ? ` · ${row.date}` : ''}
        </Button>)}
        {visible && selected && <>
          <Typography>{selected.worker_name} · Offer #{selected.id}</Typography>
          <TextField label="Reason for the worker" multiline minRows={3} value={reason} disabled={busy || !!pending}
            inputProps={{ maxLength: 2000 }} onChange={event => setReason(event.target.value)}
            helperText="This reason is included in the worker’s app and email notices, subject to their notification preferences. Keep anonymous pharmacy details private." />
          {pending && <Typography>Retrying sends the same recorded reason.</Typography>}
        </>}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack></DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={() => setPanel(null)}>Close</Button>
        {selected && <Button color="error" disabled={busy || (!pending && !withdrawalReasonValid(reason))} onClick={() => void confirm()}>
          {pending ? 'Retry withdrawal' : 'Withdraw offer'}
        </Button>}
      </DialogActions>
    </Dialog>
  </Stack>;
}
