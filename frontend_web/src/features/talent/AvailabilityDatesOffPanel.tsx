import { formatSlotDate } from '@chemisttasker/shared-core';
import { useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { availabilityDateOffValues, availabilityToday, isSavedDateOff,
  submitOfflineAvailabilityChange, type OfflineAvailabilityChange, type UserAvailability } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export default function AvailabilityDatesOffPanel({
  entries, readStatus, readRevision, writing, beginWrite, onRefresh, onManualRefresh, onAccessDenied,
}: {
  entries: UserAvailability[] | null;
  readStatus: 'reading' | 'ready' | 'failed' | 'denied';
  readRevision: number;
  writing: boolean;
  beginWrite: () => (() => void) | null;
  onRefresh: () => Promise<void>;
  onManualRefresh: () => void;
  onAccessDenied: () => void;
}) {
  const rows = entries?.filter(isSavedDateOff) ?? [];
  const [date, setDate] = useState('');
  const [target, setTarget] = useState<UserAvailability | null>(null);
  const [blockedRevision, setBlockedRevision] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef(false);
  const pending = useRef<OfflineAvailabilityChange | null>(null);
  const session = useRef(getSessionGeneration()).current;
  const current = () => active.current && session === getSessionGeneration();
  const ready = readStatus === 'ready' && blockedRevision !== readRevision;
  const currentRead = useRef({ ready, readRevision });
  currentRead.current = { ready, readRevision };
  const mayWrite = () => current() && currentRead.current.ready && currentRead.current.readRevision === readRevision;
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (readStatus === 'reading') setTarget(null);
    if (readStatus !== 'denied') return;
    pending.current = null;
    setDate('');
    setTarget(null);
    setError('');
    setNotice('');
  }, [readStatus]);
  useLayoutEffect(() => {
    if (readStatus === 'ready' && blockedRevision !== null && blockedRevision !== readRevision) {
      setBlockedRevision(null);
      setError('');
    }
  }, [blockedRevision, readRevision, readStatus]);

  const submit = async (change: OfflineAvailabilityChange) => {
    if (!mayWrite()) return;
    const release = beginWrite();
    if (!release) return;
    pending.current ??= change;
    const saved = pending.current;
    let refresh = false;
    setError(''); setNotice('');
    try {
      const result = await submitOfflineAvailabilityChange(saved);
      if (!current()) return;
      if (result.request_id !== saved.request_id || result.operation !== saved.operation) throw new Error('Unconfirmed change');
      pending.current = null; setDate(''); setTarget(null);
      setNotice(saved.operation === 'delete' ? 'Date off removed.' : 'Date off saved.');
      refresh = true;
    } catch (failure: any) {
      if (!current()) return;
      if ([401, 403].includes(failure?.status)) {
        onAccessDenied();
        return;
      }
      if ([400, 404, 409].includes(failure?.status)) {
        pending.current = null; setBlockedRevision(readRevision); setTarget(null);
        setError('This date off could not be changed. Refresh saved availability before trying again.');
      } else setError('The change was not confirmed. Retry the saved change when connected.');
    } finally {
      release();
      if (refresh && current()) void onRefresh();
    }
  };
  const add = () => {
    if (!mayWrite() || writing || pending.current) return;
    try {
      const values = availabilityDateOffValues(date);
      if (rows.some(row => row.date === date)) { setError('This date is already saved as a day off.'); return; }
      void submit({ request_id: crypto.randomUUID(), observed_at: new Date().toISOString(), operation: 'create', values });
    } catch (failure: any) { setError(failure.message); }
  };
  const remove = () => {
    if (!mayWrite() || !target || writing || pending.current) return;
    const row = rows.find(row => row.id === target.id && row.updatedAt === target.updatedAt);
    if (!row?.updatedAt) { setError('Refresh before removing this date off.'); return; }
    void submit({ request_id: crypto.randomUUID(), observed_at: new Date().toISOString(), operation: 'delete',
      id: row.id, expected_updated_at: row.updatedAt });
  };
  const busy = readStatus === 'reading' || writing;
  return <Paper variant="outlined" sx={{ p: 2, mb: 3 }}><Stack spacing={1.5}>
    <Typography variant="h6">Dates off</Typography>
    <Typography>Add a whole date when you are unavailable. It overrides saved regular hours for matching shifts and alerts. Your regular hours remain saved.</Typography>
    {readStatus !== 'denied' && error && <Alert severity="error">{error}</Alert>}
    {readStatus !== 'denied' && notice && <Alert severity="success">{notice}</Alert>}
    <TextField label="Date off" type="date" value={readStatus === 'denied' ? '' : date} disabled={busy || !ready || Boolean(pending.current)}
      InputLabelProps={{ shrink: true }} inputProps={{ min: availabilityToday() }} onChange={event => setDate(event.target.value)} />
    <Button onClick={add} disabled={busy || !ready || !date || Boolean(pending.current)}>Add date off</Button>
    {readStatus !== 'denied' && pending.current && <Button onClick={() => { if (pending.current) void submit(pending.current); }} disabled={busy || !ready}>Retry saved change</Button>}
    {ready && !rows.length && <Typography>No dates off saved.</Typography>}
    {blockedRevision !== readRevision && rows.map(row => <Stack key={row.id} direction="row" spacing={1} alignItems="center">
      <Typography>{formatSlotDate(row.date)}</Typography>
      <Button aria-label={`Remove date off ${formatSlotDate(row.date)}`} disabled={busy || !ready || !row.updatedAt || Boolean(pending.current)}
        onClick={() => { if (mayWrite() && !writing && !pending.current) setTarget(row); }}>Remove</Button>
    </Stack>)}
    {ready && target && <Stack spacing={1} role="group" aria-label="Confirm removing date off">
      <Typography>Remove {formatSlotDate(target.date)} as a date off? Your saved regular hours will apply again.</Typography>
      <Button onClick={remove} disabled={busy || !ready || Boolean(pending.current)}>Confirm remove date off</Button>
      <Button onClick={() => setTarget(null)} disabled={busy || Boolean(pending.current)}>Keep date off</Button>
    </Stack>}
    {readStatus !== 'failed' && readStatus !== 'denied' && <Button disableFocusRipple onClick={onManualRefresh} disabled={busy}
      sx={{ minHeight: 44, '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 } }}>Refresh saved availability</Button>}
    <Typography variant="caption">Published Talent posts are separate snapshots. Copy saved availability into a Talent draft when you want to update one.</Typography>
  </Stack></Paper>;
}
