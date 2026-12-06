import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { createAsyncScope, rosterCoverRequiresFreshReview, rosterV2, type MemberRemovalAssignment } from '@chemisttasker/shared-core';

const labels: Record<string, string> = { FULL_PART_TIME: 'Own staff', LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };
const clock = (value: string, zone?: string) => new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' });

export default function MemberWorkReview({ rows, onSaved, acquire, release }: {
  rows: MemberRemovalAssignment[]; onSaved: () => Promise<void>;
  acquire?: () => boolean; release?: () => void;
}) {
  const [selected, setSelected] = useState<MemberRemovalAssignment | null>(null);
  const [audience, setAudience] = useState(''), [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const scope = useRef(createAsyncScope()).current, pending = useRef(false);
  const needsFreshReview = useRef(new Map<number, string>());
  useEffect(() => { scope.activate(); return () => scope.dispose(); }, [scope]);
  const mustRefresh = !!selected && needsFreshReview.current.has(selected.assignment_id);
  const priced = selected?.role === 'PHARMACIST' && audience !== 'FULL_PART_TIME';
  const refreshAssignments = async () => {
    if (!selected || !error || pending.current || (acquire && !acquire())) return;
    const ticket = scope.begin('refresh');
    if (!ticket.isCurrent()) { release?.(); return; }
    pending.current = true; setBusy(true);
    try {
      // Reload the same scoped review. Never send another cover command here.
      await ticket.run(onSaved);
      needsFreshReview.current.delete(selected.assignment_id);
      setSelected(null); setError('');
    } catch {
      if (ticket.isCurrent()) setError('Could not refresh assignments. Try refreshing again.');
    } finally {
      pending.current = false; release?.();
      if (ticket.isCurrent()) setBusy(false);
    }
  };
  const submit = async () => {
    if (!selected || needsFreshReview.current.has(selected.assignment_id) || pending.current || !audience || (priced && !(Number(rate) > 0))) return;
    if (acquire && !acquire()) return;
    const ticket = scope.begin('cover');
    if (!ticket.isCurrent()) { release?.(); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await ticket.run(() => rosterV2.openCover({ assignment_id: selected.assignment_id,
        expected_start_at: selected.start_at, expected_end_at: selected.end_at, visibility: audience,
        ...(priced ? { fixed_rate: rate } : {}) }));
      setSelected(null);
      setNotice(result.requires_republish ? 'Cover prepared on the original shift. Republish the roster change to share it.' : 'Cover prepared on the original shift. Review and publish the roster when ready.');
      await onSaved();
    } catch (failure: any) {
      if (ticket.isCurrent()) {
        const message = failure?.payload?.error || failure?.response?.data?.error || failure?.message || 'The cover result could not be confirmed.';
        if (rosterCoverRequiresFreshReview(failure)) needsFreshReview.current.set(selected.assignment_id, message);
        setError(message);
      }
    } finally {
      pending.current = false; release?.();
      if (ticket.isCurrent()) setBusy(false);
    }
  };
  return <Stack spacing={1.5}>
    {notice && <Alert severity="success">{notice}</Alert>}
    {rows.map(row => <Stack key={row.assignment_id} spacing={0.5} sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 1 }}>
      <Typography fontWeight={700}>{row.worker_name} · {clock(row.start_at, row.timezone)} – {clock(row.end_at, row.timezone)} ({row.timezone})</Typography>
      <Typography variant="body2">{row.kind === 'BOOKING' ? 'Confirmed work stays booked. Use the booking workflow to cancel or reassign it.' : row.cover_vacancy ? `Cover is ${row.cover_vacancy.status.toLowerCase()} on the original shift.` : 'Internal roster assignment stays assigned until you choose cover.'}</Typography>
      {row.needs_unpublish && row.kind === 'INTERNAL_ROSTER' && <Typography variant="body2">Unpublish this shift in the roster before opening cover, then republish the reviewed change.</Typography>}
      {row.can_request_cover && (!row.cover_vacancy || row.cover_vacancy.audience === 'FULL_PART_TIME') && <Button disabled={busy || row.needs_unpublish} onClick={() => { setSelected(row); setAudience(''); setRate(''); setError(needsFreshReview.current.get(row.assignment_id) || ''); }}>Review open cover</Button>}
    </Stack>)}
    <Dialog open={!!selected} onClose={busy ? undefined : () => setSelected(null)} fullWidth maxWidth="sm">
      <DialogTitle>Open this shift for cover</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        <Alert severity="info">The original assignment and pay history are retained. Own staff use the internal roster. Outside cover uses the usual offer and booking confirmation process.</Alert>
        <Typography>{selected && `${clock(selected.start_at, selected.timezone)} – ${clock(selected.end_at, selected.timezone)}`}</Typography>
        <FormControl fullWidth><InputLabel id="member-cover-audience">Cover audience</InputLabel><Select labelId="member-cover-audience" label="Cover audience" value={audience} disabled={busy} onChange={event => setAudience(String(event.target.value))}>{selected?.cover_audiences?.map(value => <MenuItem key={value} value={value}>{labels[value] || value}</MenuItem>)}</Select></FormControl>
        {priced && <TextField label="Outside hourly rate ($)" type="number" value={rate} disabled={busy} onChange={event => setRate(event.target.value)} />}
        {error && <Alert severity="error">
          {error}
          {mustRefresh && <Typography variant="body2">Refresh before sending another cover request.</Typography>}
          <Button sx={{ display: 'block', mt: 0.5, minHeight: 44 }} disabled={busy} onClick={() => void refreshAssignments()}>Refresh assignments</Button>
        </Alert>}
      </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={() => setSelected(null)}>Cancel</Button><Button disabled={busy || mustRefresh || !audience || (priced && !(Number(rate) > 0))} onClick={() => void submit()}>{busy ? 'Opening…' : 'Open cover'}</Button></DialogActions>
    </Dialog>
  </Stack>;
}
