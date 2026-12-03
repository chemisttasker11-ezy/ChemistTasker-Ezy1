import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Button, Paper, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { formatPharmacyShiftInstant, getBookingReminderOccurrence } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../../landing_next/shared/browser-session';
import PageHeader from '../../../components/ui/PageHeader';
import { useAuth } from '../../../contexts/AuthContext';

const unavailable = 'This booking reminder is no longer available.';

function Occurrence({ assignmentId, version, session }: { assignmentId: string; version: string; session: number }) {
  const [booking, setBooking] = useState<Awaited<ReturnType<typeof getBookingReminderOccurrence>>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    const current = () => !request.signal.aborted && session === getSessionGeneration();
    if (!current()) return () => request.abort();
    getBookingReminderOccurrence(assignmentId, version, request.signal)
      .then((result) => {
        if (!current()) return;
        if (result) setBooking(result);
        else setFailed(true);
      })
      .catch(() => { if (current()) setFailed(true); });
    return () => request.abort();
  }, [assignmentId, version, session]);

  if (failed || session !== getSessionGeneration()) return <Alert severity="info">{unavailable}</Alert>;
  if (!booking) return <Typography role="status">Loading your booked shift…</Typography>;
  const start = typeof booking.start_at === 'string' && typeof booking.timezone === 'string'
    ? formatPharmacyShiftInstant(booking.start_at, booking.timezone) : null;
  if (String(booking.assignment_id) !== assignmentId || !start || typeof booking.pharmacy_name !== 'string' || !booking.pharmacy_name) {
    return <Alert severity="info">{unavailable}</Alert>;
  }
  return <Paper variant="outlined" sx={{ p: 3 }}>
    <Typography component="h2" variant="h6">{booking.pharmacy_name}</Typography>
    <Typography>Starts {start}</Typography>
  </Paper>;
}

export default function BookingReminderPage() {
  const { user } = useAuth();
  const session = useSyncExternalStore(watchSession, getSessionGeneration);
  const [params] = useSearchParams();
  const ids = params.getAll('reminder_assignment_id');
  const versions = params.getAll('reminder_version');
  const valid = ids.length === 1 && /^[1-9]\d{0,18}$/.test(ids[0])
    && versions.length === 1 && versions[0].length > 0 && versions[0].length <= 100;

  return <>
    <PageHeader title="Booking reminder" actions={<Button component={Link} to="/dashboard/alerts">Back to alerts</Button>} />
    {user && valid
      ? <Occurrence key={JSON.stringify([user.id, session, ids[0], versions[0]])} assignmentId={ids[0]} version={versions[0]} session={session} />
      : <Alert severity="info">{unavailable}</Alert>}
  </>;
}
