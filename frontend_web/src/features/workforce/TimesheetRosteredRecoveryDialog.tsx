import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useRosteredTimes } from './api';
import type { TimesheetDay, TimesheetDetail } from './types';

export default function TimesheetRosteredRecoveryDialog({ timesheet, day, linkOnly, onClose, onSaved, onRefresh }: {
  timesheet: TimesheetDetail; day: TimesheetDay; linkOnly?: boolean;
  onClose: () => void; onSaved: (next: TimesheetDetail) => void; onRefresh: () => void;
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
  const calendarDate = new Date(`${day.date}T12:00:00Z`);
  const readableDate = Number.isNaN(calendarDate.valueOf()) ? day.date : new Intl.DateTimeFormat(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(calendarDate);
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
      const next = await useRosteredTimes(timesheet.id, {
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
  return <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth slotProps={{ paper: { sx: theme => ({
    '& .recovery-mobile-only': { display: 'none' },
    [theme.breakpoints.down('sm')]: {
      m: 1.5, width: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)',
      '& .MuiDialogTitle-root': { px: 2, pt: 1.75, pb: 0.75 },
      '& .MuiDialogContent-root': { px: 2, pb: 2 },
      '& .recovery-body > :not(style) ~ :not(style)': { mt: 1.25 },
      '& .recovery-mobile-only': { display: 'inline' },
      '& .recovery-desktop-only': { display: 'none' },
      '& .recovery-context': { fontSize: '0.875rem', lineHeight: 1.35, overflowWrap: 'anywhere' },
      '& .recovery-times': {
        bgcolor: 'var(--ct-subtle-bg)', border: '1px solid var(--ct-border-color)',
        borderRadius: '14px', p: 1.25, display: 'grid', gap: 0.75,
        fontVariantNumeric: 'tabular-nums', color: 'var(--ct-text-primary)',
      },
      '& .recovery-times > span': { display: 'block', lineHeight: 1.35, overflowWrap: 'anywhere' },
      '& .recovery-time-caption': { color: 'var(--ct-text-secondary)', fontSize: '0.75rem', fontWeight: 600 },
      '& .recovery-time-label': { fontWeight: 600 },
      '& .recovery-notes': { fontSize: '0.8125rem', lineHeight: 1.38, color: 'var(--ct-text-secondary)' },
      '& .MuiFormControlLabel-root': { mx: 0, alignItems: 'flex-start' },
      '& .MuiFormControlLabel-label': { fontSize: '0.875rem', lineHeight: 1.38, py: 0.75 },
      '& .MuiCheckbox-root': { minWidth: 44, minHeight: 44 },
      '& .MuiDialogActions-root': {
        px: 2, py: 1.25, borderTop: '1px solid var(--ct-border-color)',
        display: 'grid', gridTemplateColumns: 'minmax(0, auto) minmax(0, 1fr)', gap: 1,
        '& > .MuiButton-root': {
          m: 0, minHeight: 44, minWidth: 44, px: 1.25, lineHeight: 1.25,
          fontSize: '0.8125rem', textWrap: 'balance', overflowWrap: 'anywhere',
          '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 },
        },
        '& > .MuiButton-root:first-child': { px: 0.5 },
        '& > .MuiButton-root:last-child': { px: 1 },
      },
    },
  }) } }}>
    <DialogTitle>{linkOnly ? 'Link and keep clock times' : 'Use rostered times'}</DialogTitle>
    <DialogContent><Stack spacing={2} pt={1} className="recovery-body">
      {linkOnly ? <>
        <Typography variant="body2" component="div" className="recovery-times">
          {zone && <span className="recovery-mobile-only recovery-time-caption">Pharmacy local time</span>}
          <span><span className="recovery-time-label">Clock-in:</span>{' '}{clock(day.actual_start)}</span>
          <br className="recovery-desktop-only" />
          <span><span className="recovery-time-label">Clock-out:</span>{' '}{clock(day.actual_end)}</span>
        </Typography>
        {options.length > 1 ? <TextField select label="Roster assignment" value={selectedId} onChange={event => setSelectedId(event.target.value)} disabled={busy || unavailable || error?.requiresRefresh}>
          {options.map(option => <MenuItem key={option.assignment_id} value={String(option.assignment_id)}>{clock(option.start)} to {clock(option.end)}</MenuItem>)}
        </TextField> : choice && <Typography variant="body2" className="recovery-notes">Rostered {clock(choice.start)} to {clock(choice.end)}</Typography>}
      </> : <>
        <Typography className="recovery-context">Confirm {timesheet.worker.name}'s worked hours for <span className="recovery-desktop-only">{day.date}</span><span className="recovery-mobile-only">{readableDate}</span>.</Typography>
        <Typography variant="body2" component="div" className="recovery-times">
          {zone && <span className="recovery-mobile-only recovery-time-caption">Pharmacy local time</span>}
          <span><span className="recovery-time-label">Start:</span>{' '}{clock(day.rostered_start)}</span>
          <br className="recovery-desktop-only" />
          <span><span className="recovery-time-label">Finish:</span>{' '}{clock(day.rostered_end)}</span>
        </Typography>
        <Typography variant="body2" className="recovery-notes">{day.session_id == null ? 'No attendance session was recorded. This creates manager-entered clock times.' : 'This records audited corrections or adds missing clock times.'} Recorded breaks are preserved. Planned breaks are not added as actual breaks; review any remaining break warnings.</Typography>
      </>}
      {unavailable && <Alert severity="warning">Recalculate and review an open timesheet before recovering attendance.</Alert>}
      {error && <Alert severity="error">{error.message}{error.requiresRefresh && <Typography variant="body2">Refresh to review the latest timesheet. This won’t save any hours.</Typography>}</Alert>}
      {!linkOnly && <FormControlLabel control={<Checkbox checked={confirmed} onChange={(_, value) => setConfirmed(value)} disabled={busy || unavailable || error?.requiresRefresh} />} label="I confirmed with the worker that these rostered start and finish times were worked." />}
      <TextField label="Reason for recovery" value={reason} onChange={event => setReason(event.target.value)} inputProps={{ maxLength: 1000 }} required multiline minRows={2} disabled={busy || unavailable || error?.requiresRefresh} helperText="Your name and reason are saved with the attendance audit." />
    </Stack></DialogContent>
    <DialogActions sx={{ p: 2 }}>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      {error?.requiresRefresh
        ? <Button variant="contained" onClick={refresh}>Refresh timesheet</Button>
        : <Button variant="contained" disabled={busy || !canSave} onClick={() => void save()}>{busy ? 'Saving…' : linkOnly ? 'Link attendance' : 'Save rostered hours'}</Button>}
    </DialogActions>
  </Dialog>;
}
