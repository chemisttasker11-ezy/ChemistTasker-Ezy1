import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Card, Portal, Text, TextInput } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { useBookingNotes } from './useBookingNotes';

type Controller = ReturnType<typeof useBookingNotes>;
const bookingLabel = (row: { worker_name: string; date: string; start_time: string; end_time: string; timezone: string }) =>
  `${row.worker_name} · ${row.date} · ${row.start_time.slice(0, 5)}–${row.end_time.slice(0, 5)} ${row.timezone}`;

function NotesDialog({ data, onClose }: { data: Controller; onClose: () => void }) {
  const guard = useUnsavedChangesGuard({ body: data.body, selection: data.selection, pending: Boolean(data.pending) }, {
    saving: data.busy,
    message: data.pending ? 'This note’s result is not confirmed. Stay to retry the same note, or leave and check your booking notes later.'
      : 'Leave without adding this booking note?',
  });
  useEffect(() => { guard.markClean({ body: '', selection: null, pending: false }); }, [data.scope]);
  const close = () => { if (!data.busy) guard.confirmDiscard(() => { if (data.discardDraft()) onClose(); }); };
  return <Portal><Dialog visible onDismiss={close} style={{ maxHeight: '85%' }}>
    <Dialog.Title>Booking notes</Dialog.Title>
    <Dialog.ScrollArea style={{ flexShrink: 1 }}><ScrollView contentContainerStyle={{ gap: 16, paddingVertical: 12 }}>
      <Text>Notes share information about a confirmed booking. They do not change accepted hours, pay or site. Use the existing booking change process for agreed changes.</Text>
      {data.busy ? <Text accessibilityRole="progressbar">Checking current booking notes…</Text> : null}
      {data.error ? <Text accessibilityRole="alert">{data.error}</Text> : null}
      {data.notice ? <Text accessibilityRole="alert">{data.notice}</Text> : null}
      {data.pending ? <Text accessibilityRole="alert">The previous result is not confirmed. Retry the same note to check its outcome; its original booking and text are kept.</Text> : null}
      {data.panel ? <>
        {!data.canWrite ? <Text>Notes shared with you for your booked dates are read-only.</Text> : null}
        {!data.panel.notes.length ? <Text>No booking notes have been added.</Text> : null}
        {data.panel.notes.map(note => <Card key={note.id} mode="outlined"><Card.Content style={{ gap: 8 }}>
          <Text variant="titleMedium">{bookingLabel(note)}</Text>
          <Text variant="bodySmall">{note.author_label} · {new Date(note.created_at).toLocaleString()}</Text>
          <Text>{note.body}</Text>
        </Card.Content></Card>)}
        {data.canWrite ? <View style={{ gap: 12 }}>
          <Text variant="titleLarge">Add a note</Text>
          {!data.panel.bookings.length ? <Text>No current confirmed bookings are available for a new note.</Text> : null}
          {data.panel.bookings.length > 0 ? <Text>Choose the confirmed worker and date this note is for.</Text> : null}
          {data.panel.bookings.map(booking => <View key={booking.assignment_id} style={{ gap: 4 }}>
            <Text>{booking.date} · {booking.start_time.slice(0, 5)}–{booking.end_time.slice(0, 5)} {booking.timezone}</Text>
            <Button mode={data.selection?.assignmentId === booking.assignment_id ? 'contained' : 'outlined'}
              accessibilityLabel={bookingLabel(booking)}
              accessibilityState={{ selected: data.selection?.assignmentId === booking.assignment_id }}
              disabled={data.busy || Boolean(data.pending)} onPress={() => data.choose(booking.assignment_id)}>
              {booking.worker_name}
            </Button>
          </View>)}
          {data.panel.bookings.length > 0 || data.pending ? <>
            <TextInput label="Booking note" multiline numberOfLines={3} value={data.pending?.body ?? data.body}
              disabled={data.busy || Boolean(data.pending)} maxLength={2000} onChangeText={data.editBody} />
            <Text variant="bodySmall">{(data.pending?.body ?? data.body).length}/2000 characters</Text>
            <Button mode="contained" disabled={data.busy || (!data.pending && !data.canSubmit)} onPress={() => void data.save()}>
              {data.pending ? 'Retry same note' : 'Add booking note'}
            </Button>
          </> : null}
        </View> : null}
      </> : null}
      <Button disabled={data.busy} onPress={data.refresh}>Refresh booking notes</Button>
    </ScrollView></Dialog.ScrollArea>
    <Dialog.Actions><Button disabled={data.busy} onPress={close}>Close</Button></Dialog.Actions>
  </Dialog></Portal>;
}

export function BookingNotes({ shiftId, readOnly = false }: { shiftId: number; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const data = useBookingNotes({ active: open, shiftId, readOnly });
  return <>
    <Button onPress={() => setOpen(true)}>Booking notes</Button>
    {open ? <NotesDialog data={data} onClose={() => setOpen(false)} /> : null}
  </>;
}
