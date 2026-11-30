import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, MenuItem, Paper, Select, Stack, Typography } from '@mui/material';
import { confirmAvailabilityReview, getAvailabilityReview, type AvailabilityReviewInput, type AvailabilityReviewState } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export default function AvailabilityReviewPanel({ revision }: { revision: string }) {
  const { user } = useAuth();
  if (!user) return null;
  return <Review key={`${user.id}:${getSessionGeneration()}:${revision}`} accountId={Number(user.id)} />;
}

function Review({ accountId }: { accountId: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<AvailabilityReviewState | null>(null);
  const [days, setDays] = useState<7 | 30 | 60 | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const sequence = useRef(0);
  const flight = useRef(false);
  const pending = useRef<AvailabilityReviewInput | null>(null);
  const session = useRef(getSessionGeneration()).current;
  const current = () => active.current && session === getSessionGeneration();
  const load = useCallback(async () => {
    const request = ++sequence.current;
    if (!active.current || session !== getSessionGeneration()) return;
    setBusy(true); setError(''); setData(null);
    try {
      const result = await getAvailabilityReview();
      if (!active.current || request !== sequence.current || session !== getSessionGeneration()) return;
      if (result.account_id !== accountId) throw new Error('Account mismatch');
      pending.current = null; setData(result);
    } catch { if (active.current && request === sequence.current && session === getSessionGeneration()) setError('Could not load your review. Please refresh.'); }
    finally { if (active.current && request === sequence.current && session === getSessionGeneration()) setBusy(false); }
  }, [accountId, session]);
  useEffect(() => {
    active.current = true;
    if (open) void load();
    const refresh = () => { if (open && !flight.current) void load(); };
    window.addEventListener('focus', refresh);
    return () => { active.current = false; sequence.current++; window.removeEventListener('focus', refresh); };
  }, [open, load]);
  const save = async () => {
    if (!current() || !data || flight.current) return;
    flight.current = true; setBusy(true); setError('');
    const request = ++sequence.current;
    pending.current ??= { version: data.version, fingerprint: data.fingerprint,
      remind_after_days: days, client_request_id: crypto.randomUUID() };
    try {
      const result = await confirmAvailabilityReview(pending.current);
      if (!current() || request !== sequence.current) return;
      if (result.account_id !== accountId) throw new Error('Account mismatch');
      pending.current = null; setData(result);
    } catch (failure: any) {
      if (!current() || request !== sequence.current) return;
      if (failure?.status === 403 || failure?.status === 401) { setData(null); pending.current = null; }
      if (failure?.status === 409) { pending.current = null; setData(null); }
      setError(failure?.status === 409 ? 'Your availability changed. Refresh before confirming.' : 'Review was not confirmed. Retry or refresh; your availability dates are unchanged.');
    } finally { flight.current = false; if (current() && request === sequence.current) setBusy(false); }
  };
  return <Paper variant="outlined" sx={{ p: 2, mb: 3 }}><Stack spacing={1.5}>
    <Button onClick={() => setOpen(value => !value)} disabled={busy} sx={{ alignSelf: 'flex-start' }}>{open ? 'Hide last updated' : 'Last updated and reminders'}</Button>
    {open && <>
      {error && <Alert severity="error">{error}</Alert>}
      {data && <>
        <Typography>Dates last changed: {data.last_changed_at ? new Date(data.last_changed_at).toLocaleString('en-AU') : 'No saved availability'}</Typography>
        <Typography>Last confirmed: {data.confirmed_at ? new Date(data.confirmed_at).toLocaleString('en-AU') : 'Not yet confirmed'}{data.confirmed_at && !data.is_current ? ' · dates changed since then' : ''}</Typography>
        {data.remind_at && <Typography>Reminder requested for {new Date(data.remind_at).toLocaleString('en-AU')}</Typography>}
        <Typography component="label" htmlFor="availability-review-reminder">Remind me after this review</Typography>
        <Select id="availability-review-reminder" value={days ?? 0} disabled={busy || Boolean(pending.current)} onChange={event => setDays((Number(event.target.value) || null) as 7 | 30 | 60 | null)}>
          <MenuItem value={0}>No reminder</MenuItem><MenuItem value={7}>7 days</MenuItem><MenuItem value={30}>30 days</MenuItem><MenuItem value={60}>60 days</MenuItem>
        </Select>
        <Button disabled={busy || !data.count} onClick={() => void save()}>Confirm my availability is current</Button>
      </>}
      <Button disabled={busy} onClick={() => void load()}>Refresh review</Button>
      <Typography variant="caption">This review keeps your saved dates and public Talent post unchanged. Reminders follow your notification preferences.</Typography>
    </>}
  </Stack></Paper>;
}
