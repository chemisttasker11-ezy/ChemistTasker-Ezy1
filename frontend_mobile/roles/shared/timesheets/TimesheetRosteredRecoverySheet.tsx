import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Checkbox, RadioButton, Text, TextInput } from 'react-native-paper';
import { type WorkforceTimesheetDay, type WorkforceTimesheetDetail, workforce } from '@chemisttasker/shared-core';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { colors, space } from '@/constants/tokens';

export default function TimesheetRosteredRecoverySheet({ timesheet, day, linkOnly, onClose, onSaved, onRefresh }: {
  timesheet: WorkforceTimesheetDetail; day: WorkforceTimesheetDay; linkOnly?: boolean;
  onClose: () => void; onSaved: (next: WorkforceTimesheetDetail) => void; onRefresh: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requiresRefresh: boolean } | null>(null);
  const staleScope = useRef<string | null>(null);
  const active = useRef(true);
  const inFlight = useRef<string | null>(null);
  const scope = `${timesheet.id}:${timesheet.revision_number}:${day.assignment_id}:${day.session_id}:${timesheet.period_status}:${timesheet.status}:${timesheet.needs_rebuild}:${linkOnly}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { inFlight.current = null; staleScope.current = null; setBusy(false); setReason(''); setConfirmed(false); setSelectedId(''); setError(null); }, [scope]);
  const options = day.attendance_link_options ?? [];
  const choice = options.length === 1 ? options[0] : options.find(option => String(option.assignment_id) === selectedId);
  const assignmentId = linkOnly ? choice?.assignment_id : day.assignment_id;
  const unavailable = timesheet.status === 'APPROVED' || timesheet.period_status === 'LOCKED'
    || timesheet.needs_rebuild || !timesheet.revision_number || (linkOnly ? day.session_id == null || !options.length : !day.assignment_id);
  const canSave = !unavailable && Boolean(assignmentId && reason.trim() && (linkOnly || confirmed));
  const zone = timesheet.period_timezone || timesheet.snapshot?.period.timezone;
  const clock = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, {
    timeZone: zone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value)) : 'Not recorded';
  const refresh = () => {
    if (!active.current || inFlight.current || scopeRef.current !== scope || staleScope.current !== scope) return;
    inFlight.current = scope;
    onRefresh();
  };
  const save = async () => {
    if (!active.current || inFlight.current || scopeRef.current !== scope || staleScope.current === scope || !canSave) return;
    inFlight.current = scope; setBusy(true); setError(null);
    try {
      const next = await workforce.useRosteredTimes(timesheet.id, {
        assignment_id: assignmentId!, revision_number: timesheet.revision_number!, reason: reason.trim(),
        ...(linkOnly ? { mode: 'link_only', session_id: day.session_id! } : { session_id: day.session_id, confirmed_worked: true }),
      });
      if (active.current && scopeRef.current === scope) onSaved(next);
    } catch (failure: any) {
      if (active.current && scopeRef.current === scope) {
        const requiresRefresh = (failure?.status ?? failure?.response?.status) === 409;
        if (requiresRefresh) staleScope.current = scope;
        setError({
          message: failure?.payload?.error || failure?.response?.data?.error || failure?.message || 'Unable to recover these hours.',
          requiresRefresh,
        });
      }
    } finally {
      if (inFlight.current === scope) inFlight.current = null;
      if (active.current && scopeRef.current === scope) setBusy(false);
    }
  };
  return <BottomSheet open title={linkOnly ? 'Link and keep clock times' : 'Use rostered times'} onClose={onClose} dismissable={!busy}
    subtitle={`Times shown in ${zone}`}
    footer={<View style={styles.actions}>
      <Button mode="outlined" disabled={busy} onPress={onClose}>Cancel</Button>
      {error?.requiresRefresh
        ? <Button mode="contained" onPress={refresh}>Refresh timesheet</Button>
        : <Button mode="contained" loading={busy} disabled={busy || !canSave} onPress={() => void save()}>{linkOnly ? 'Link attendance' : 'Save rostered hours'}</Button>}
    </View>}>
    <View style={styles.content}>
      {linkOnly ? <>
        <Text>Clock-in {clock(day.actual_start)}{`\n`}Clock-out {clock(day.actual_end)}</Text>
        {options.length > 1 ? <>
          <Text>Roster assignment</Text>
          <RadioButton.Group value={selectedId} onValueChange={setSelectedId}>
            {options.map(option => <RadioButton.Item key={option.assignment_id} value={String(option.assignment_id)} label={`${clock(option.start)} to ${clock(option.end)}`} disabled={busy || unavailable || error?.requiresRefresh} />)}
          </RadioButton.Group>
        </> : choice ? <Text>Rostered {clock(choice.start)} to {clock(choice.end)}</Text> : null}
      </> : <>
        <Text>Confirm {timesheet.worker.name}'s worked hours for {day.date}.</Text>
        <Text>Start: {clock(day.rostered_start)}{`\n`}Finish: {clock(day.rostered_end)}</Text>
        <Text>{day.session_id == null ? 'No attendance session was recorded. This creates manager-entered clock times.' : 'This records audited corrections or adds missing clock times.'} Recorded breaks are preserved. Planned breaks are not added as actual breaks; review any remaining break warnings.</Text>
      </>}
      {unavailable ? <Text accessibilityRole="alert">Recalculate and review an open timesheet before recovering attendance.</Text> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error.message}{error.requiresRefresh ? ' Refresh to review the latest timesheet. This won’t save any hours.' : ''}</Text> : null}
      {!linkOnly ? <Checkbox.Item label="I confirmed with the worker that these rostered start and finish times were worked." status={confirmed ? 'checked' : 'unchecked'} onPress={() => setConfirmed(value => !value)} disabled={busy || unavailable || error?.requiresRefresh} position="leading" /> : null}
      <TextInput mode="outlined" label="Reason for recovery" value={reason} onChangeText={setReason} maxLength={1000} multiline disabled={busy || unavailable || error?.requiresRefresh} />
      <Text>Your name and reason are saved with the attendance audit.</Text>
    </View>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  content: { gap: space.md, paddingVertical: space.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
  error: { color: colors.status.red.fg },
});
