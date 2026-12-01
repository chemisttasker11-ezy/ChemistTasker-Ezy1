import { useEffect, useState } from 'react';
import { Alert, Button, Paper, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { getBookingReminderOccurrence } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../../landing_next/shared/browser-session';
import PageHeader from '../../../components/ui/PageHeader';
import { useAuth } from '../../../contexts/AuthContext';

const unavailable = 'This booking reminder is no longer available.';

function Occurrence({ assignmentId, version }: { assignmentId: string; version: string }) {
  const [booking, setBooking] = useState<Awaited<ReturnType<typeof getBookingReminderOccurrence>>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    const generation = getSessionGeneration();
    const current = () => !request.signal.aborted && generation === getSessionGeneration();
    getBookingReminderOccurrence(assignmentId, version, request.signal)
      .then((result) => { if (current()) setBooking(result); })
      .catch(() => { if (current()) setFailed(true); });
    return () => request.abort();
  }, [assignmentId, version]);

  if (failed) return <Alert severity="info">{unavailable}</Alert>;
  if (!booking) return <Typography role="status">Loading your booked shift…</Typography>;
  const start = new Intl.DateTimeFormat('en-AU', {
    dateStyle: 'full', timeStyle: 'short', timeZone: booking.timezone,
  }).format(new Date(booking.start_at));
  return <Paper variant="outlined" sx={{ p: 3 }}>
    <Typography component="h2" variant="h6">{booking.pharmacy_name}</Typography>
    <Typography>Starts {start} ({booking.timezone})</Typography>
  </Paper>;
}

export default function BookingReminderPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const ids = params.getAll('reminder_assignment_id');
  const versions = params.getAll('reminder_version');
  const valid = ids.length === 1 && /^[1-9]\d{0,18}$/.test(ids[0])
    && versions.length === 1 && versions[0].length > 0 && versions[0].length <= 100;

  return <>
    <PageHeader title="Booking reminder" actions={<Button component={Link} to="/dashboard/alerts">Back to alerts</Button>} />
    {user && valid
      ? <Occurrence key={JSON.stringify([user.id, getSessionGeneration(), ids[0], versions[0]])} assignmentId={ids[0]} version={versions[0]} />
      : <Alert severity="info">{unavailable}</Alert>}
  </>;
}
