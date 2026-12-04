import { useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { cancelSubscriptionRenewal, previewSubscriptionCancellation, type SubscriptionCancellationPreview, type SubscriptionCancellationResult, type SubscriptionCancellationScope } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../../../landing_next/shared/browser-session';

type Intent = { requestKey: string; scope: SubscriptionCancellationScope; previewToken: string };
export default function SubscriptionCancellationDialog({ scope, pharmacyId, onClose, onComplete }: {
  scope: SubscriptionCancellationScope; pharmacyId?: number; onClose: () => void; onComplete: (message: string) => void;
}) {
  const [preview, setPreview] = useState<SubscriptionCancellationPreview | null>(null);
  const [result, setResult] = useState<SubscriptionCancellationResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [invalidated, setInvalidated] = useState(false);
  const session = useRef(getSessionGeneration()), alive = useRef(true), running = useRef(false), loadId = useRef(0);
  const intent = useRef<Intent | null>(null);
  const current = () => alive.current && session.current === getSessionGeneration();
  const load = async () => {
    if (!current()) return;
    const id = ++loadId.current;
    setLoading(true); setError(''); setResult(null); setPreview(null); intent.current = null;
    try {
      const data = await previewSubscriptionCancellation(pharmacyId);
      if (!current() || id !== loadId.current) return;
      setPreview(data); intent.current = data.pendingRequest ?? null;
    } catch (failure) {
      if (current() && id === loadId.current) setError(failure instanceof Error ? failure.message : 'Could not load the current renewal dates.');
    } finally { if (current() && id === loadId.current) setLoading(false); }
  };
  useEffect(() => {
    alive.current = true; void load();
    const stop = watchSession(() => { if (session.current !== getSessionGeneration()) setInvalidated(true); });
    return () => { alive.current = false; loadId.current++; stop(); };
  }, []);
  const confirm = async () => {
    if (!current() || running.current || !preview) return;
    intent.current ??= { requestKey: crypto.randomUUID(), scope, previewToken: preview.token };
    running.current = true; setBusy(true); setError('');
    try {
      const response = await cancelSubscriptionRenewal({ ...intent.current, ...(pharmacyId ? { pharmacyId } : {}) });
      if (!current()) return;
      setResult(response);
      if (response.status === 'confirmed') { onComplete(response.message); onClose(); }
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'The result is unknown. Retry to check this request.');
    } finally { running.current = false; if (current()) setBusy(false); }
  };
  if (invalidated || !current()) return null;
  const chosen = intent.current?.scope ?? scope;
  const components = preview?.components.filter(row => chosen === 'subscription' || row.component === 'extra_seats') ?? [];
  const alreadyScheduled = components.length > 0 && components.every(row => row.scheduled || row.ended);
  return <Dialog open maxWidth="sm" fullWidth onClose={() => { if (current() && !busy) onClose(); }} aria-labelledby="cancel-renewal-title">
    <DialogTitle id="cancel-renewal-title">Review cancellation at renewal</DialogTitle>
    <DialogContent>
      {loading ? <CircularProgress aria-label="Loading renewal dates" /> : <>
        <Typography sx={{ mb: 2 }}>{chosen === 'subscription'
          ? 'This stops the base subscription and its extra-seat add-on at their own renewal dates.'
          : 'This stops the extra-seat add-on at its renewal date. The base subscription continues.'}</Typography>
        {components.map(row => <Typography key={row.component} sx={{ mb: 1 }}>
          {row.component === 'base' ? 'Base subscription' : 'Extra seats'}: {row.ended ? 'Already ended' : row.endsAt ? new Date(row.endsAt).toLocaleString() : 'Date unavailable'}{row.scheduled && !row.ended ? ' · cancellation scheduled' : ''}
        </Typography>)}
        <Typography sx={{ mt: 2 }}>Your paid access continues through its paid period. Outstanding invoices and any existing seven-day payment deadline still apply.</Typography>
        {alreadyScheduled && !intent.current && <Alert severity="info" sx={{ mt: 2 }}>Renewal cancellation is already scheduled.</Alert>}
      </>}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {result && <Alert severity={result.status === 'blocked' ? 'warning' : 'info'} sx={{ mt: 2 }}>{result.message}</Alert>}
    </DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={() => { if (current()) onClose(); }}>{intent.current ? 'Close' : 'Keep subscription'}</Button>
      {!loading && (error || result?.status === 'blocked') && <Button disabled={busy} onClick={() => void load()}>Review current dates</Button>}
      <Button variant="contained" color="error" disabled={busy || loading || !preview || result?.status === 'blocked' || (alreadyScheduled && !intent.current)}
        onClick={() => void confirm()}>{busy ? 'Checking…' : intent.current ? 'Retry or check cancellation' : 'Confirm cancellation at renewal'}</Button>
    </DialogActions>
  </Dialog>;
}
