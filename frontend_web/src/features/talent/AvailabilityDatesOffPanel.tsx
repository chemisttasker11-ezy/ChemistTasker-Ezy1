import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { availabilityDateOffValues, availabilityToday, fetchUserAvailabilityService, isSavedDateOff,
  submitOfflineAvailabilityChange, type OfflineAvailabilityChange, type UserAvailability } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export default function AvailabilityDatesOffPanel({ onChanged }: { onChanged: () => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return <DatesOff key={`${user.id}:${getSessionGeneration()}`} onChanged={onChanged} />;
}

function DatesOff({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<UserAvailability[]>([]);
  const [date, setDate] = useState('');
  const [target, setTarget] = useState<UserAvailability | null>(null);
  const [ready, setReady] = useState(false);
  const [reading, setReading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef(false), epoch = useRef(0), sequence = useRef(0), flight = useRef(false);
  const pending = useRef<OfflineAvailabilityChange | null>(null);
  const access = useRef(false);
  const changed = useRef(onChanged); changed.current = onChanged;
  const session = useRef(getSessionGeneration()).current;
  const current = () => active.current && session === getSessionGeneration();
  const view = sequence.current;
  const mayWrite = () => current() && access.current && view === sequence.current;
  const load = useCallback(async () => {
    if (!active.current || session !== getSessionGeneration()) return;
    const request = ++sequence.current;
    access.current = false;
    setReady(false); setRows([]); setTarget(null); setReading(true); setError('');
    try {
      const result = await fetchUserAvailabilityService();
      if (!active.current || session !== getSessionGeneration() || request !== sequence.current) return;
      access.current = true; setRows(result.filter(isSavedDateOff)); setReady(true);
    } catch (failure: any) {
      if (!active.current || session !== getSessionGeneration() || request !== sequence.current) return;
      if ([401, 403].includes(failure?.status)) { pending.current = null; setDate(''); }
      setError('Could not load your dates off. Refresh before making changes.');
    } finally {
      if (active.current && session === getSessionGeneration() && request === sequence.current) setReading(false);
    }
  }, [session]);
  useEffect(() => {
    active.current = true; void load();
    const refresh = () => { if (current()) void load(); };
    window.addEventListener('focus', refresh);
    return () => { active.current = false; epoch.current++; sequence.current++; window.removeEventListener('focus', refresh); };
  }, [load]);

  const submit = async (change: OfflineAvailabilityChange) => {
    if (!mayWrite() || flight.current) return;
    pending.current ??= change;
    const saved = pending.current, generation = epoch.current;
    flight.current = true; setWriting(true); setError(''); setNotice('');
    try {
      const result = await submitOfflineAvailabilityChange(saved);
      if (!current() || generation !== epoch.current || view !== sequence.current) return;
      if (result.request_id !== saved.request_id || result.operation !== saved.operation) throw new Error('Unconfirmed change');
      pending.current = null; setDate(''); setTarget(null);
      setNotice(saved.operation === 'delete' ? 'Date off removed.' : 'Date off saved.');
      changed.current(); await load();
    } catch (failure: any) {
      if (!current() || generation !== epoch.current || view !== sequence.current) return;
      if ([400, 401, 403, 404, 409].includes(failure?.status)) {
        pending.current = null; access.current = false; setRows([]); setReady(false); setTarget(null);
      }
      setError([400, 404, 409].includes(failure?.status)
        ? 'This date off could not be changed. Refresh your saved dates before trying again.'
        : 'The change was not confirmed. Retry the saved change when connected.');
    } finally { flight.current = false; if (current()) setWriting(false); }
  };
  const add = () => {
    if (!mayWrite() || flight.current || pending.current) return;
    try {
      const values = availabilityDateOffValues(date);
      if (rows.some(row => row.date === date)) { setError('This date is already saved as a day off.'); return; }
      void submit({ request_id: crypto.randomUUID(), observed_at: new Date().toISOString(), operation: 'create', values });
    } catch (failure: any) { setError(failure.message); }
  };
  const remove = () => {
    if (!mayWrite() || !target || flight.current || pending.current) return;
    const row = rows.find(row => row.id === target.id && row.updatedAt === target.updatedAt);
    if (!row?.updatedAt) { setError('Refresh before removing this date off.'); return; }
    void submit({ request_id: crypto.randomUUID(), observed_at: new Date().toISOString(), operation: 'delete',
      id: row.id, expected_updated_at: row.updatedAt });
  };
  const busy = reading || writing;
  return <Paper variant="outlined" sx={{ p: 2, mb: 3 }}><Stack spacing={1.5}>
    <Typography variant="h6">Dates off</Typography>
    <Typography>Add a whole date when you are unavailable. It overrides saved regular hours for matching shifts and alerts. Your regular hours remain saved.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    <TextField label="Date off" type="date" value={date} disabled={busy || !ready || Boolean(pending.current)}
      InputLabelProps={{ shrink: true }} inputProps={{ min: availabilityToday() }} onChange={event => setDate(event.target.value)} />
    <Button onClick={add} disabled={busy || !ready || !date || Boolean(pending.current)}>Add date off</Button>
    {pending.current && <Button onClick={() => { if (pending.current) void submit(pending.current); }} disabled={busy || !ready}>Retry saved change</Button>}
    {ready && !rows.length && <Typography>No dates off saved.</Typography>}
    {rows.map(row => <Stack key={row.id} direction="row" spacing={1} alignItems="center">
      <Typography>{row.date}</Typography>
      <Button aria-label={`Remove date off ${row.date}`} disabled={busy || !row.updatedAt || Boolean(pending.current)}
        onClick={() => { if (mayWrite() && !flight.current && !pending.current) setTarget(row); }}>Remove</Button>
    </Stack>)}
    {target && <Stack spacing={1} role="group" aria-label="Confirm removing date off">
      <Typography>Remove {target.date} as a date off? Your saved regular hours will apply again.</Typography>
      <Button onClick={remove} disabled={busy || Boolean(pending.current)}>Confirm remove date off</Button>
      <Button onClick={() => setTarget(null)} disabled={busy || Boolean(pending.current)}>Keep date off</Button>
    </Stack>}
    <Button onClick={() => void load()} disabled={busy}>Refresh dates off</Button>
    <Typography variant="caption">Published Talent posts are separate snapshots. Copy saved availability into a Talent draft when you want to update one.</Typography>
  </Stack></Paper>;
}
