import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { useBookingNotes } from './useBookingNotes';

type Controller = ReturnType<typeof useBookingNotes>;
const bookingLabel = (row: { worker_name: string; date: string; start_time: string; end_time: string; timezone: string }) =>
  `${row.worker_name} · ${row.date} · ${row.start_time.slice(0, 5)}–${row.end_time.slice(0, 5)} ${row.timezone}`;

/** Only an open dialog registers navigation protection; cards can mount several closed controls. */
function NotesDialog({ data, onClose }: { data: Controller; onClose: () => void }) {
  const guard = useUnsavedChangesGuard({
    value: { body: data.body, selection: data.selection, pending: Boolean(data.pending) },
    message: data.pending ? 'This note’s result is not confirmed. Stay to retry the same note, or leave and check your booking notes later.'
      : 'Leave without adding this booking note?',
  });
  useEffect(() => { guard.markClean({ body: '', selection: null, pending: false }); }, [data.scope]);
  const close = () => { if (!data.busy) void guard.confirmDiscard(() => { if (data.discardDraft()) onClose(); }); };
  return <Dialog open onClose={data.busy ? undefined : close} fullWidth maxWidth="sm">
    <DialogTitle>Booking notes</DialogTitle>
    <DialogContent dividers><Stack spacing={2}>
      <Alert severity="info">Notes share information about a confirmed booking. They do not change accepted hours, pay or site. Use the existing booking change process for agreed changes.</Alert>
      {data.busy && <Typography role="status">Checking current booking notes…</Typography>}
      {data.error && <Alert severity="error">{data.error}</Alert>}
      {data.notice && <Alert severity="success">{data.notice}</Alert>}
      {data.pending && <Alert severity="warning">The previous result is not confirmed. Retry the same note to check its outcome; its original booking and text are kept.</Alert>}
      {data.panel && <>
        {!data.canWrite && <Typography variant="body2">Notes shared with you for your booked dates are read-only.</Typography>}
        {!data.panel.notes.length && <Typography>No booking notes have been added.</Typography>}
        {data.panel.notes.map(note => <Box key={note.id} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
          <Typography fontWeight={700}>{bookingLabel(note)}</Typography>
          <Typography variant="caption">{note.author_label} · {new Date(note.created_at).toLocaleString()}</Typography>
          <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mt: 1 }}>{note.body}</Typography>
        </Box>)}
        {data.canWrite && <>
          <Typography variant="h6">Add a note</Typography>
          {!data.panel.bookings.length && <Typography>No current confirmed bookings are available for a new note.</Typography>}
          {data.panel.bookings.length > 0 && <Typography variant="body2">Choose the confirmed worker and date this note is for.</Typography>}
          {data.panel.bookings.map(booking => <Button key={booking.assignment_id}
            variant={data.selection?.assignmentId === booking.assignment_id ? 'contained' : 'outlined'}
            aria-pressed={data.selection?.assignmentId === booking.assignment_id}
            disabled={data.busy || Boolean(data.pending)} onClick={() => data.choose(booking.assignment_id)}>
            {bookingLabel(booking)}
          </Button>)}
          {(data.panel.bookings.length > 0 || data.pending) && <>
            <TextField label="Booking note" multiline minRows={3} value={data.pending?.body ?? data.body}
              disabled={data.busy || Boolean(data.pending)} inputProps={{ maxLength: 2000 }}
              helperText={`${(data.pending?.body ?? data.body).length}/2000 characters`}
              onChange={event => data.editBody(event.target.value)} />
            <Button variant="contained" disabled={data.busy || (!data.pending && !data.canSubmit)} onClick={() => void data.save()}>
              {data.pending ? 'Retry same note' : 'Add booking note'}
            </Button>
          </>}
        </>}
      </>}
      <Button disabled={data.busy} onClick={data.refresh}>Refresh booking notes</Button>
    </Stack></DialogContent>
    <DialogActions><Button disabled={data.busy} onClick={close}>Close</Button></DialogActions>
  </Dialog>;
}

export function BookingNotes({ shiftId, readOnly = false }: { shiftId: number; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const data = useBookingNotes({ active: open, shiftId, readOnly });
  return <>
    <Button onClick={() => setOpen(true)}>Booking notes</Button>
    {open && <NotesDialog data={data} onClose={() => setOpen(false)} />}
  </>;
}
