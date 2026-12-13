import { formatSlotLabel, pharmacyZoneLabel } from '@chemisttasker/shared-core';
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, Paper, Stack, TextField, Typography } from '@mui/material';
import { createAsyncScope, pharmacyUnavailability, type PharmacyUnavailableTeam, type PharmacyUnavailableWindow } from '@chemisttasker/shared-core';

/** Key this panel by account and pharmacy; private preferences never use browser storage. */
export default function PharmacyUnavailability({ pharmacyId }: { pharmacyId: number }) {
  const [expanded, setExpanded] = useState(false);
  const scope = useRef(createAsyncScope()).current;
  const [team, setTeam] = useState<PharmacyUnavailableTeam | null>(null);
  const [rows, setRows] = useState<PharmacyUnavailableWindow[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [date, setDate] = useState(''), [start, setStart] = useState('09:00'), [end, setEnd] = useState('17:00');
  const [allDay, setAllDay] = useState(true), [removeId, setRemoveId] = useState<number | null>(null);
  const pending = useRef(false);

  const load = async () => {
    const ticket = scope.begin('load');
    setLoading(true); setError('');
    try {
      const teams = await ticket.run(() => pharmacyUnavailability.teams());
      const ownTeam = teams.find(row => row.id === pharmacyId) || null;
      setTeam(ownTeam);
      setRows(ownTeam ? await ticket.run(() => pharmacyUnavailability.list(pharmacyId)) : []);
    } catch (e: any) {
      if (ticket.isCurrent()) { setRows([]); setError(e?.message || 'Unable to load your unavailable times.'); }
    } finally { if (ticket.isCurrent()) setLoading(false); }
  };
  useEffect(() => {
    scope.activate(); void load();
    return () => scope.dispose();
  }, [pharmacyId, scope]);

  const change = async (id?: number) => {
    if (!team || pending.current || (id === undefined && (!date || (!allDay && (!start || !end))))) return;
    if (!navigator.onLine) { setError('Reconnect to change unavailable times. Your entries are kept here.'); return; }
    const ticket = scope.begin('write');
    pending.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (id === undefined) await ticket.run(() => pharmacyUnavailability.create({
        pharmacy: pharmacyId, date, start_time: allDay ? '00:00' : start,
        end_time: allDay ? '00:00' : end, is_all_day: allDay,
      }));
      else await ticket.run(() => pharmacyUnavailability.remove(id));
      if (id === undefined) setDate('');
      setRemoveId(null);
      setNotice(id === undefined ? 'Unavailable time saved for this pharmacy.' : 'Unavailable time removed.');
      await load();
    } catch (e: any) {
      if (ticket.isCurrent()) setError(e?.message || 'The result could not be confirmed. Refresh before trying again.');
    } finally { if (ticket.isCurrent()) { pending.current = false; setBusy(false); } }
  };

  if (loading) return <Box role="status" aria-label="Loading unavailable times" sx={{ mb: 2 }}><CircularProgress size={20} /></Box>;
  if (!team && !error) return null;
  if (team && !expanded && !error && !notice) {
    return <Button sx={{ minHeight: 44, mb: 1 }} onClick={() => setExpanded(true)}>My unavailable times</Button>;
  }
  return <Paper variant="outlined" sx={{ p: 2, mb: 2 }}><Stack spacing={1.5}>
    <Typography variant="h6">My unavailable times</Typography>
    <Typography variant="body2">{`Let ${team?.name || 'your pharmacy'} know when you can’t work. Your roster manager will see this. Your shifts and leave stay as they are.`}</Typography>
    {error && <Alert severity="error" action={<Button disabled={busy} onClick={() => void load()}>Refresh</Button>}>{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    {team && <>
      <Typography variant="caption">Use {pharmacyZoneLabel(team.timezone)} time. An end time earlier than the start finishes the next morning.</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <TextField label="Unavailable date" type="date" value={date} disabled={busy} InputLabelProps={{ shrink: true }} onChange={e => setDate(e.target.value)} />
        <FormControlLabel label="All day" control={<Checkbox checked={allDay} disabled={busy} onChange={e => setAllDay(e.target.checked)} />} />
        {!allDay && <>
          <TextField label="Unavailable from" type="time" value={start} disabled={busy} InputLabelProps={{ shrink: true }} onChange={e => setStart(e.target.value)} />
          <TextField label="Unavailable until" type="time" value={end} disabled={busy} InputLabelProps={{ shrink: true }} onChange={e => setEnd(e.target.value)} />
        </>}
        <Button variant="outlined" disabled={busy || !date || (!allDay && (!start || !end))} onClick={() => void change()}>Save unavailable time</Button>
      </Stack>
      {!rows.length && <Typography variant="body2">No unavailable times set for this pharmacy.</Typography>}
      {rows.map(row => <Stack key={row.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Typography sx={{ flex: 1 }}>{formatSlotLabel({ date: row.date, startTime: row.start_time, endTime: row.end_time, isAllDay: row.is_all_day })}</Typography>
        {removeId === row.id ? <>
          <Typography variant="body2">Remove this unavailable time?</Typography>
          <Button disabled={busy} onClick={() => setRemoveId(null)}>Keep time</Button>
          <Button color="warning" disabled={busy} onClick={() => void change(row.id)}>Confirm removal</Button>
        </> : <Button disabled={busy} onClick={() => setRemoveId(row.id)}>Remove unavailable time</Button>}
      </Stack>)}
    </>}
  </Stack></Paper>;
}
