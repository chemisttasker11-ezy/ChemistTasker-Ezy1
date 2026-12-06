import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { useRosteredTimes } from './api';
import type { TimesheetDay, TimesheetDetail } from './types';

export default function TimesheetRosteredRecoveryDialog({ timesheet, day, onClose, onSaved, onRefresh }: {
  timesheet: TimesheetDetail; day: TimesheetDay;
  onClose: () => void; onSaved: (next: TimesheetDetail) => void; onRefresh: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requiresRefresh: boolean } | null>(null);
  const staleScope = useRef<string | null>(null);
  const active = useRef(true);
  const inFlight = useRef<string | null>(null);
  const scope = `${timesheet.id}:${timesheet.revision_number}:${day.assignment_id}:${day.session_id}:${timesheet.period_status}:${timesheet.status}:${timesheet.needs_rebuild}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { inFlight.current = null; staleScope.current = null; setBusy(false); setReason(''); setConfirmed(false); setError(null); }, [scope]);
  const unavailable = timesheet.status === 'APPROVED' || timesheet.period_status === 'LOCKED'
    || timesheet.needs_rebuild || !timesheet.revision_number || !day.assignment_id;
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
    if (!active.current || inFlight.current || scopeRef.current !== scope || staleScope.current === scope || unavailable || !confirmed || !reason.trim()) return;
    inFlight.current = scope; setBusy(true); setError(null);
    try {
      const next = await useRosteredTimes(timesheet.id, {
        assignment_id: day.assignment_id!, session_id: day.session_id,
        revision_number: timesheet.revision_number!, reason: reason.trim(), confirmed_worked: true,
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
  return <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
    <DialogTitle>Use rostered times</DialogTitle>
    <DialogContent><Stack spacing={2} pt={1}>
      <Typography>Confirm {timesheet.worker.name}'s worked hours for {day.date}.</Typography>
      <Typography variant="body2">Start: {clock(day.rostered_start)}<br />Finish: {clock(day.rostered_end)}</Typography>
      <Typography variant="body2">{day.session_id == null ? 'No attendance session was recorded. This creates manager-entered clock times.' : 'This records audited corrections or adds missing clock times.'} Recorded breaks are preserved. Planned breaks are not added as actual breaks; review any remaining break warnings.</Typography>
      {unavailable && <Alert severity="warning">Recalculate and review an open timesheet before recovering attendance.</Alert>}
      {error && <Alert severity="error">{error.message}{error.requiresRefresh && <Typography variant="body2">Refresh to review the latest timesheet. This won’t save any hours.</Typography>}</Alert>}
      <FormControlLabel control={<Checkbox checked={confirmed} onChange={(_, value) => setConfirmed(value)} disabled={busy || unavailable || error?.requiresRefresh} />} label="I confirmed with the worker that these rostered start and finish times were worked." />
      <TextField label="Reason for recovery" value={reason} onChange={event => setReason(event.target.value)} inputProps={{ maxLength: 1000 }} required multiline minRows={2} disabled={busy || unavailable || error?.requiresRefresh} helperText="Your name and reason are saved with the attendance audit." />
    </Stack></DialogContent>
    <DialogActions sx={{ p: 2 }}>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      {error?.requiresRefresh
        ? <Button variant="contained" onClick={refresh}>Refresh timesheet</Button>
        : <Button variant="contained" disabled={busy || unavailable || !confirmed || !reason.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save rostered hours'}</Button>}
    </DialogActions>
  </Dialog>;
}
