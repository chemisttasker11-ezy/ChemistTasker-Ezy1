import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { rosterV2, type LeaveAffectedAssignment, type WorkforceLeave } from '@chemisttasker/shared-core';

const localTime = (value: string, zone?: string) => `${new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' })} (${zone || 'UTC'})`;

const labels: Record<string, string> = { LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };

export default function LeaveCoverActions({ row, onSaved }: { row: WorkforceLeave; onSaved: () => Promise<void> }) {
  const [selected, setSelected] = useState<LeaveAffectedAssignment | null>(null);
  const [visibility, setVisibility] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (row.status !== 'APPROVED') return null;
  const needsCover = new Set(row.staffing_decisions?.filter(choice => choice.action === 'NEEDS_COVER').map(choice => choice.assignment_id));
  const shifts = (row.affected_assignments || []).filter(shift => needsCover.has(shift.assignment_id));
  const submit = async () => {
    if (!selected || pending.current || !visibility || (selected.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))) return;
    if (!navigator.onLine) { setError('Reconnect before opening outside cover. Your choices are kept here.'); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const vacancy = await rosterV2.openCover({ assignment_id: selected.assignment_id,
        expected_start_at: selected.start_at, expected_end_at: selected.end_at, visibility,
        ...(selected.role === 'PHARMACIST' ? { fixed_rate: rate } : {}) });
      if (!mounted.current) return;
      setSelected(null);
      setNotice(vacancy.requires_republish ? 'Cover prepared on the same shift. Republish the roster change to share it, then manage offers in Shifts.' : 'Cover is open on the same shift. Manage offers in Shifts.');
      await onSaved();
    } catch (e: any) {
      if (mounted.current) setError(e?.response?.data?.error || e?.response?.data?.detail || e?.message || 'Unable to open cover. Refresh the roster and try again.');
    } finally {
      if (mounted.current) { pending.current = false; setBusy(false); }
    }
  };
  return <Stack spacing={1} sx={{ mt: 1 }}>
    {notice && <Alert severity="success">{notice}</Alert>}
    {shifts.map(shift => <Stack key={shift.assignment_id} direction="row" spacing={1} alignItems="center" flexWrap="wrap">
      <Typography variant="body2">{localTime(shift.start_at, shift.timezone)}</Typography>
      {shift.cover_vacancy && <Chip label={`Cover ${shift.cover_vacancy.status.toLowerCase()}`} size="small" />}
      {(!shift.cover_vacancy || shift.cover_vacancy.audience === 'FULL_PART_TIME') && (shift.can_request_cover || shift.cover_vacancy?.status === 'OPEN') && <Button disabled={busy} onClick={() => { setSelected(shift); setVisibility(''); setRate(''); setError(''); }}>Open outside cover</Button>}
    </Stack>)}
    <Dialog open={!!selected} onClose={() => !busy && setSelected(null)} fullWidth maxWidth="sm"><DialogTitle>Open outside cover</DialogTitle><DialogContent dividers><Stack spacing={2}>
      <Alert severity="info">Unpublish the shift or its roster week before opening cover, then republish the change. The original leave and pay history stays on the roster. Outside cover stays open until the usual booking payment or trial confirmation.</Alert>
      <Typography>{selected && `${localTime(selected.start_at, selected.timezone)} – ${localTime(selected.end_at, selected.timezone)}`}</Typography>
      <FormControl fullWidth required><InputLabel id={`cover-audience-${row.id}`}>Cover audience</InputLabel><Select labelId={`cover-audience-${row.id}`} label="Cover audience" value={visibility} disabled={busy} onChange={e => setVisibility(String(e.target.value))}>{selected?.cover_audiences?.map(value => <MenuItem key={value} value={value}>{labels[value] || value}</MenuItem>)}</Select></FormControl>
      {selected?.role === 'PHARMACIST' && <TextField label="Outside hourly rate ($)" type="number" required value={rate} disabled={busy} onChange={e => setRate(e.target.value)} inputProps={{ min: 0, step: '0.01' }} />}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={() => setSelected(null)}>Cancel</Button><Button disabled={busy || !visibility || (selected?.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))} variant="contained" onClick={() => void submit()}>{busy ? 'Opening…' : 'Open cover'}</Button></DialogActions></Dialog>
  </Stack>;
}
