import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { rosterV2, type LeaveAffectedAssignment, type WorkforceLeave } from '@chemisttasker/shared-core';

/** Present the persisted window in the pharmacy's zone, without changing the submitted timestamps. */
export function formatLeaveWindow(start: string, end: string, zone?: string) {
  const from = new Date(start), to = new Date(end);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) return 'Shift date or time unavailable';
  const timeZone = zone || 'UTC';
  try {
    const day = new Intl.DateTimeFormat('en-AU', { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const time = new Intl.DateTimeFormat('en-AU', { timeZone, hour: 'numeric', minute: '2-digit' });
    const namedTime = new Intl.DateTimeFormat('en-AU', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
    const zoneName = (value: Date) => namedTime.formatToParts(value).find(part => part.type === 'timeZoneName')?.value;
    const fromDay = day.format(from), toDay = day.format(to);
    const fromZone = zoneName(from), toZone = zoneName(to);
    const sharedZone = fromZone === toZone ? toZone : undefined;
    const startLabel = fromZone && !sharedZone ? `${time.format(from)} ${fromZone}` : time.format(from);
    const endLabel = toZone ? `${time.format(to)} ${toZone}` : time.format(to);
    return `${fromDay} · ${startLabel} to ${fromDay === toDay ? '' : `${toDay} · `}${endLabel}`;
  } catch {
    return 'Pharmacy time zone unavailable. Check the shift in the roster.';
  }
}

const labels: Record<string, string> = { LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };

export default function LeaveCoverActions({ row, onSaved, rosterHref }: { row: WorkforceLeave; onSaved: () => Promise<boolean>; rosterHref?: string }) {
  const [selected, setSelected] = useState<LeaveAffectedAssignment | null>(null);
  const [visibility, setVisibility] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false), mounted = useRef(true);
  const refreshRequired = useRef(new Map<number, string>());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (row.status !== 'APPROVED') return null;
  const needsCover = new Set(row.staffing_decisions?.filter(choice => choice.action === 'NEEDS_COVER').map(choice => choice.assignment_id));
  const shifts = (row.affected_assignments || []).filter(shift => needsCover.has(shift.assignment_id));
  const submit = async () => {
    if (!selected || pending.current || refreshRequired.current.has(selected.assignment_id) || !visibility || (selected.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))) return;
    if (!navigator.onLine) { setError('Reconnect before opening outside cover. Your choices are kept here.'); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const vacancy = await rosterV2.openCover({ assignment_id: selected.assignment_id,
        expected_start_at: selected.start_at, expected_end_at: selected.end_at, visibility,
        ...(selected.role === 'PHARMACIST' ? { fixed_rate: rate } : {}) });
      if (!mounted.current) return;
      setSelected(null);
      setNotice(vacancy.requires_republish ? 'Cover is prepared, but not shared yet. Publish the roster change to share it.' : 'Cover is open. A replacement has not been booked.');
      await onSaved();
    } catch (e: any) {
      if (mounted.current) {
        const status = e?.status ?? e?.response?.status;
        const data = e?.payload ?? e?.response?.data;
        const uncertain = !Number.isInteger(status) || status <= 0 || status >= 500;
        const needsReview = uncertain || status === 409 || status === 403 || status === 401;
        const failure = uncertain
          ? 'We couldn’t tell whether cover opened. Refresh the shift before trying again.'
          : data?.error || data?.detail || e?.message || 'Couldn’t open cover. Check the current shift before trying again.';
        if (needsReview) refreshRequired.current.set(selected.assignment_id, failure);
        setNeedsRefresh(needsReview);
        setError(failure);
      }
    } finally {
      if (mounted.current) { pending.current = false; setBusy(false); }
    }
  };
  const refreshShift = async () => {
    if (!selected || pending.current) return;
    const assignmentId = selected.assignment_id;
    pending.current = true; setBusy(true);
    try {
      if (!await onSaved() || !mounted.current) return;
      refreshRequired.current.delete(assignmentId);
      setNeedsRefresh(false);
      setError('');
      setSelected(null);
    } finally {
      if (mounted.current) { pending.current = false; setBusy(false); }
    }
  };
  if (!shifts.length && !notice) return null;
  return <Stack spacing={1} sx={{ mt: 1.5 }}>
    {notice && <Alert severity="success" sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { pt: 0 } }}
      action={rosterHref ? <Button component={Link} to={rosterHref} color="inherit" sx={{ minHeight: 44 }}>Open roster</Button> : undefined}>{notice}</Alert>}
    {shifts.map(shift => <Stack component="article" key={shift.assignment_id} direction={{ xs: 'column', md: 'row' }}
      gap={1} alignItems={{ xs: 'flex-start', md: 'center' }} justifyContent="space-between"
      sx={{ p: 1.5, border: '1px solid var(--ct-border-color)', bgcolor: 'var(--ct-subtle-bg)', borderRadius: '12px' }}>
      <Stack spacing={0.5} alignItems="flex-start">
        <Typography sx={{ fontWeight: 650, color: 'var(--ct-text-primary)', fontVariantNumeric: 'tabular-nums' }}>{formatLeaveWindow(shift.start_at, shift.end_at, shift.timezone)}</Typography>
        <Chip label={shift.cover_vacancy?.status === 'FILLED' ? 'Cover filled' : shift.cover_vacancy?.status === 'OPEN'
        ? 'Cover open' : shift.cover_vacancy ? 'Check cover status' : 'Needs cover'} size="small" />
      </Stack>
      {(!shift.cover_vacancy && shift.can_request_cover)
        || (shift.cover_vacancy?.status === 'OPEN' && shift.cover_vacancy.audience === 'FULL_PART_TIME')
        ? <Button variant="outlined" disabled={busy} sx={{ minHeight: 44 }}
          onClick={() => {
            const previous = refreshRequired.current.get(shift.assignment_id);
            setSelected(shift); setVisibility(''); setRate('');
            setError(previous ?? ''); setNeedsRefresh(Boolean(previous));
          }}>
          Open outside cover
        </Button> : rosterHref && shift.cover_vacancy?.status !== 'FILLED'
          ? <Button component={Link} to={rosterHref} sx={{ minHeight: 44 }}>Review in roster</Button> : null}
    </Stack>)}
    <Dialog open={!!selected} onClose={() => !busy && setSelected(null)} fullWidth maxWidth="sm"
      aria-labelledby={`outside-cover-title-${row.id}`} slotProps={{ paper: { sx: { width: { xs: 'calc(100% - 24px)', sm: '100%' }, m: { xs: 1.5, sm: 4 } } } }}>
      <DialogTitle id={`outside-cover-title-${row.id}`}>Open outside cover</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {selected && <Box>
            <Typography component="h3" variant="h6">{formatLeaveWindow(selected.start_at, selected.end_at, selected.timezone)}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Choose who can see this shift. Opening cover doesn’t book a replacement or change the approved leave.
            </Typography>
          </Box>}
          {error && <Alert severity="error" sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { pt: 0 } }} action={needsRefresh
            ? <Button color="inherit" disabled={busy} sx={{ minHeight: 44 }} onClick={() => void refreshShift()}>
              Refresh shift details
            </Button> : undefined}>{error}</Alert>}
          <FormControl fullWidth required>
            <InputLabel id={`cover-audience-${row.id}`}>Cover audience</InputLabel>
            <Select labelId={`cover-audience-${row.id}`} label="Cover audience" value={visibility} disabled={busy || needsRefresh}
              onChange={e => setVisibility(String(e.target.value))}>
              {selected?.cover_audiences?.map(value => <MenuItem key={value} value={value}>{labels[value] || value}</MenuItem>)}
            </Select>
          </FormControl>
          {selected?.role === 'PHARMACIST' && <TextField label="Outside hourly rate ($)" type="number" required value={rate}
            disabled={busy || needsRefresh} onChange={e => setRate(e.target.value)} inputProps={{ min: 0, step: '0.01' }} />}
          <Typography variant="body2" color="text.secondary">
            If the shift is published, unpublish it in the roster first. Publish the change when outside cover is ready to share.
          </Typography>
          {rosterHref && <Button component={Link} to={rosterHref} disabled={busy} sx={{ minHeight: 44, alignSelf: 'flex-start' }}>Open roster</Button>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} sx={{ minHeight: 44 }} onClick={() => setSelected(null)}>Cancel</Button>
        <Button disabled={busy || needsRefresh || !visibility || (selected?.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))}
          variant="contained" sx={{ minHeight: 44 }} onClick={() => void submit()}>{busy ? 'Opening…' : 'Open cover'}</Button>
      </DialogActions>
    </Dialog>
  </Stack>;
}
