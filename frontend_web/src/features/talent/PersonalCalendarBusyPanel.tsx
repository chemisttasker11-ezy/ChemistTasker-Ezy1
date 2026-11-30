import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { personalCalendar, type CalendarBusyInterval } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

export default function PersonalCalendarBusyPanel() {
  const { user } = useAuth();
  return typeof user?.id === 'number' ? <BusyTimes key={`${user.id}:${getSessionGeneration()}`} accountId={user.id} /> : null;
}

function BusyTimes({ accountId }: { accountId: number }) {
  const [rows, setRows] = useState<CalendarBusyInterval[]>([]);
  const [conflicts, setConflicts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef(false), request = useRef(0), session = useRef(getSessionGeneration()).current;
  const load = useCallback(async (announce = false) => {
    if (!active.current || session !== getSessionGeneration()) return;
    const sequence = ++request.current;
    const current = () => active.current && sequence === request.current && session === getSessionGeneration();
    setLoading(true); setError(''); setNotice(''); setRows([]); setConflicts(0);
    try {
      const now = Date.now(), start = new Date(now - 7 * 86400000).toISOString(), end = new Date(now + 180 * 86400000).toISOString();
      const [busy, work] = await Promise.all([personalCalendar.busy(accountId, start, end), personalCalendar.work(accountId, start, end)]);
      if (!current()) return;
      if (busy.account_id !== accountId || work.account_id !== accountId || !Array.isArray(busy.busy) || !Array.isArray(work.work)) {
        throw new Error('Calendar response does not match the current account');
      }
      setRows(busy.busy); setConflicts(work.work.filter(row => row.busy_conflict).length);
      if (announce) setNotice('Private busy times refreshed.');
    } catch {
      if (current()) setError('Your private busy times could not be loaded. Retry when connected.');
    } finally { if (current()) setLoading(false); }
  }, [accountId, session]);
  useEffect(() => {
    active.current = true; void load();
    const refresh = () => { void load(); };
    window.addEventListener('focus', refresh);
    return () => { active.current = false; request.current++; window.removeEventListener('focus', refresh); };
  }, [load]);

  return <Paper variant="outlined" sx={{ p: 2, mb: 3 }} aria-label="Personal calendar busy times">
    <Stack spacing={1.5}>
      <Typography variant="h6">Personal calendar busy times</Typography>
      <Typography>Connect calendars in the ChemistTasker Android or iPhone app. Only busy start and end times are saved. Personal event details and calendar names stay on your phone.</Typography>
      <Typography>Imported busy time is separate from your manual availability. Managers see availability conflicts. Confirmed bookings stay confirmed.</Typography>
      {loading && <Typography role="status">Loading private busy times…</Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      {conflicts > 0 && <Alert severity="warning">{conflicts} confirmed work occurrence{conflicts === 1 ? '' : 's'} overlap personal busy time. Review the affected work with the other party.</Alert>}
      {!loading && !error && !rows.length && <Typography>No personal busy times are imported for the next 180 days or previous 7 days.</Typography>}
      {rows.slice(0, 40).map((row, index) => <Typography key={`${row.start_at}:${row.end_at}:${index}`}>
        Unavailable · {new Date(row.start_at).toLocaleString()} – {new Date(row.end_at).toLocaleString()}
      </Typography>)}
      {rows.length > 40 && <Typography>Showing the first 40 intervals. All imported intervals still apply to availability.</Typography>}
      <Button onClick={() => void load(true)} disabled={loading}>Refresh private busy times</Button>
      <Typography variant="caption">Open the mobile app to update or disconnect the calendar link. Withdrawing import consent removes its saved busy times when the device reconnects.</Typography>
    </Stack>
  </Paper>;
}
