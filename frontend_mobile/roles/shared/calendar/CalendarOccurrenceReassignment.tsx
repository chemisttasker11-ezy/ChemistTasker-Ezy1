import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Checkbox, HelperText, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { ApiError, getCalendarDraftRoster, reassignCalendarWorkNoteOccurrence } from '@chemisttasker/shared-core';
import { withCalendarRequestBudget } from './calendarModel';

type Props = {
  noteId: number | string;
  title: string;
  pharmacy: number;
  date: string;
  dueTime?: string;
  strict?: boolean;
  assigneeIds: number[];
  members: { id: number; label: string }[];
  onClose: () => void;
  onSaved: () => void;
  isCurrent: () => boolean;
};

export default function CalendarOccurrenceReassignment({ noteId, title, pharmacy, date, dueTime, strict, assigneeIds, members, onClose, onSaved, isCurrent }: Props) {
  const [selected, setSelected] = useState(assigneeIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [warningReceipt, setWarningReceipt] = useState<string | null>(null);
  const pending = useRef(false);
  const guarded = async (run: () => Promise<void>) => {
    if (pending.current || !isCurrent()) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await run(); }
    catch (cause) {
      if (!isCurrent()) return;
      if (cause instanceof ApiError && cause.status === 400) {
        const payload = cause.payload as Record<string, unknown> | null;
        const field = payload?.reviewed_roster_warning;
        const raw = Array.isArray(field) ? field[0] : field;
        setWarningReceipt(typeof raw === 'string' && raw ? raw : null);
        setConfirmed(false);
        setError(cause.message);
      } else {
        setError('The change wasn’t confirmed. Check the calendar before trying again.');
      }
    } finally {
      pending.current = false;
      if (isCurrent()) setBusy(false);
    }
  };
  const setAssignees = (ids: number[]) => {
    setSelected(ids);
    setWarningReceipt(null);
    setConfirmed(false);
    setError('');
  };
  return (
    <Dialog visible onDismiss={() => !busy && onClose()}>
      <Dialog.Title>Change just this occurrence</Dialog.Title>
      <Dialog.ScrollArea>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 8, gap: 8 }}>
          <Text variant="titleSmall">{title} · {date}</Text>
          <Text variant="bodySmall">The rest of the series stays unchanged.</Text>
          <Button mode="outlined" disabled={busy} onPress={() => void guarded(async () => {
            const result = await withCalendarRequestBudget((signal) => getCalendarDraftRoster(
              pharmacy, { date, due_time: dueTime, requires_on_duty_pharmacist: strict }, signal,
            ));
            if (!isCurrent()) return;
            const matches = result.membership_ids.filter((id) => members.some((member) => member.id === id)).slice(0, 50);
            if (matches.length) setAssignees(matches);
            else setError(result.roster_published ? 'No eligible on-duty staff found.' : 'No roster is published for this day.');
          })}>Fill from roster</Button>
          {!members.length && <Text variant="bodySmall">No staff available. Refresh the Calendar and try again.</Text>}
          {members.map((member) => (
            <Checkbox.Item key={member.id} label={member.label} status={selected.includes(member.id) ? 'checked' : 'unchecked'}
              disabled={busy} onPress={() => setAssignees(selected.includes(member.id) ? selected.filter((id) => id !== member.id) : [...selected, member.id])} />
          ))}
          <View>{Boolean(error) && <HelperText type="error" accessibilityRole="alert" visible>{error}</HelperText>}</View>
          {warningReceipt && <Checkbox.Item label="Keep the assignment despite the roster warning" status={confirmed ? 'checked' : 'unchecked'}
            disabled={busy} onPress={() => setConfirmed((value) => !value)} />}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button disabled={busy} onPress={onClose}>Cancel</Button>
        <Button mode="contained" loading={busy}
          disabled={busy || !selected.length || selected.some((id) => !members.some((member) => member.id === id)) || (Boolean(warningReceipt) && !confirmed)}
          onPress={() => void guarded(async () => {
            await withCalendarRequestBudget((signal) => reassignCalendarWorkNoteOccurrence(noteId, {
              occurrence_date: date, assignee_ids: selected,
              ...(confirmed && warningReceipt ? { confirm_roster_warning: true, reviewed_roster_warning: warningReceipt } : {}),
            }, signal));
            if (isCurrent()) onSaved();
          })}>Save assignment</Button>
      </Dialog.Actions>
    </Dialog>
  );
}
