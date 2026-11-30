import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { createAsyncScope, deleteMembershipService, getMembershipRemovalImpact, type MembershipRemovalImpact } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import MemberWorkReview from './MemberWorkReview';
import { cancellationBoardPath } from '../cancellations/links';

type Props = { membershipId: string | number; pharmacyId: string | number; name: string; onClose: () => void; onRemoved: () => void };
export default function MembershipRemovalDialog(props: Props) {
  const { user } = useAuth();
  return user ? <RemovalReview key={`${user.id}:${props.pharmacyId}:${props.membershipId}`} {...props} /> : null;
}

function RemovalReview({ membershipId, pharmacyId, name, onClose, onRemoved }: Props) {
  const navigate = useNavigate(), scope = useRef(createAsyncScope()).current, pending = useRef(false);
  const [impact, setImpact] = useState<MembershipRemovalImpact | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [keep, setKeep] = useState(false), [error, setError] = useState('');
  useEffect(() => { scope.activate(); return () => scope.dispose(); }, [scope]);
  const load = useCallback(async () => {
    const ticket = scope.begin('review');
    setImpact(null); setKeep(false); setLoading(true); setError('');
    try {
      const next = await ticket.run(() => getMembershipRemovalImpact(membershipId));
      if (String(next.membership_id) !== String(membershipId) || String(next.pharmacy_id) !== String(pharmacyId)) throw new Error('The pharmacy selection changed. Close this review and try again.');
      setImpact(next);
    } catch (failure: any) { if (ticket.isCurrent()) setError(failure?.message || 'Unable to review remaining work.'); }
    finally { if (ticket.isCurrent()) setLoading(false); }
  }, [scope, membershipId, pharmacyId]);
  useEffect(() => { void load(); }, [load]);
  const acquire = () => { if (pending.current) return false; pending.current = true; setBusy(true); return true; };
  const release = () => { pending.current = false; setBusy(false); };
  const remove = async () => {
    if (!impact || !keep || !acquire()) return;
    const ticket = scope.begin('remove');
    if (!ticket.isCurrent()) { release(); return; }
    try {
      await ticket.run(() => deleteMembershipService(membershipId, 'keep', impact.review_token));
      onRemoved();
    } catch (failure: any) {
      if (ticket.isCurrent()) { setKeep(false); setImpact(null); setError(failure?.response?.data?.detail || failure?.payload?.detail || failure?.message || 'The work changed. Refresh and review it before removing this member.'); }
    } finally { if (ticket.isCurrent()) release(); }
  };
  return <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="md">
    <DialogTitle>Review work before removing {name}</DialogTitle><DialogContent dividers><Stack spacing={2}>
      <Typography>Membership access will end. Existing roster assignments, confirmed bookings and pay history stay in place. Review each occurrence and choose open cover where needed.</Typography>
      {loading && <Typography>Loading current assignments…</Typography>}
      {error && <Alert severity="error" action={<Button disabled={busy} onClick={() => void load()}>Retry review</Button>}>{error}</Alert>}
      {impact && <>
        {impact.assignments.length ? <MemberWorkReview key={impact.review_token} rows={impact.assignments} onSaved={load} acquire={acquire} release={release} /> : <Alert severity="info">No remaining assignment was found at this pharmacy.</Alert>}
        {impact.roster_url && <Button disabled={busy} onClick={() => { onClose(); navigate(impact.roster_url!); }}>Review in roster</Button>}
        {!!impact.confirmed_bookings.length && <Button disabled={busy} onClick={() => { onClose(); navigate(cancellationBoardPath({ pharmacy_id: Number(pharmacyId), worker_id: impact.worker_id })); }}>Review confirmed-booking cancellation</Button>}
        <Alert severity="info">The roster will remind you about remaining work for members who have left. Cancel or reassign confirmed bookings through their existing booking workflow.</Alert>
        <FormControlLabel control={<Checkbox checked={keep} disabled={busy} onChange={(_, checked) => setKeep(checked)} />} label="I reviewed this work. Keep all remaining assignments and bookings when removing membership access." />
      </>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="contained" disabled={busy || loading || !impact || !keep} onClick={() => void remove()}>{busy ? 'Working…' : 'Remove and keep reviewed work'}</Button></DialogActions>
  </Dialog>;
}
