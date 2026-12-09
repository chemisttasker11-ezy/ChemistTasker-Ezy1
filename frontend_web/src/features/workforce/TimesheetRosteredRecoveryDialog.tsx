import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useRosteredTimes } from './api';
import type { TimesheetDay, TimesheetDetail } from './types';

export default function TimesheetRosteredRecoveryDialog({ timesheet, day, linkOnly, onClose, onSaved }: {
  timesheet: TimesheetDetail; day: TimesheetDay; linkOnly?: boolean;
  onClose: () => void; onSaved: (next: TimesheetDetail) => void;
}) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(true);
  const inFlight = useRef<string | null>(null);
  const scope = `${timesheet.id}:${timesheet.revision_number}:${day.assignment_id}:${day.session_id}:${timesheet.period_status}:${timesheet.status}:${timesheet.needs_rebuild}:${linkOnly}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { inFlight.current = null; setBusy(false); setReason(''); setConfirmed(false); setSelectedId(''); setError(''); }, [scope]);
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
  const save = async () => {
    if (!active.current || inFlight.current || scopeRef.current !== scope || !canSave) return;
    inFlight.current = scope; setBusy(true); setError('');
    try {
      const next = await useRosteredTimes(timesheet.id, {
        assignment_id: assignmentId!, revision_number: timesheet.revision_number!, reason: reason.trim(),
        ...(linkOnly ? { mode: 'link_only', session_id: day.session_id! } : { session_id: day.session_id, confirmed_worked: true }),
      });
      if (active.current && scopeRef.current === scope) onSaved(next);
    } catch (failure: any) {
      if (active.current && scopeRef.current === scope) setError(failure?.payload?.error || failure?.response?.data?.error || failure?.message || 'Unable to recover these hours. Refresh the timesheet before retrying.');
    } finally {
      if (inFlight.current === scope) inFlight.current = null;
      if (active.current && scopeRef.current === scope) setBusy(false);
    }
  };
  return <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
    <DialogTitle>{linkOnly ? 'Link and keep clock times' : 'Use rostered times'}</DialogTitle>
    <DialogContent><Stack spacing={2} pt={1}>
      {linkOnly ? <>
        <Typography variant="body2">Clock-in {clock(day.actual_start)}<br />Clock-out {clock(day.actual_end)}</Typography>
        {options.length > 1 ? <TextField select label="Roster assignment" value={selectedId} onChange={event => setSelectedId(event.target.value)} disabled={busy || unavailable}>
          {options.map(option => <MenuItem key={option.assignment_id} value={String(option.assignment_id)}>{clock(option.start)} to {clock(option.end)}</MenuItem>)}
        </TextField> : choice && <Typography variant="body2">Rostered {clock(choice.start)} to {clock(choice.end)}</Typography>}
      </> : <>
        <Typography>Confirm {timesheet.worker.name}'s worked hours for {day.date}.</Typography>
        <Typography variant="body2">Start: {clock(day.rostered_start)}<br />Finish: {clock(day.rostered_end)}</Typography>
        <Typography variant="body2">{day.session_id == null ? 'No attendance session was recorded. This creates manager-entered clock times.' : 'This records audited corrections or adds missing clock times.'} Recorded breaks are preserved. Planned breaks are not added as actual breaks; review any remaining break warnings.</Typography>
      </>}
      {unavailable && <Alert severity="warning">Recalculate and review an open timesheet before recovering attendance.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {!linkOnly && <FormControlLabel control={<Checkbox checked={confirmed} onChange={(_, value) => setConfirmed(value)} disabled={busy || unavailable} />} label="I confirmed with the worker that these rostered start and finish times were worked." />}
      <TextField label="Reason for recovery" value={reason} onChange={event => setReason(event.target.value)} inputProps={{ maxLength: 1000 }} required multiline minRows={2} disabled={busy || unavailable} helperText="Your name and reason are saved with the attendance audit." />
    </Stack></DialogContent>
    <DialogActions sx={{ p: 2 }}>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="contained" disabled={busy || !canSave} onClick={() => void save()}>{busy ? 'Saving…' : linkOnly ? 'Link attendance' : 'Save rostered hours'}</Button>
    </DialogActions>
  </Dialog>;
}
