import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { createAsyncScope, teamCover, teamCoverTerms, type TeamCoverBoard, type TeamCoverPreview } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';

export default function TeamCover(props: { pharmacyId: number; onChanged?: () => void }) {
  const { user } = useAuth();
  return <TeamCoverPanel key={`${user?.id}:${props.pharmacyId}`} {...props} />;
}

export function TeamCoverPanel({ pharmacyId, onChanged }: { pharmacyId: number; onChanged?: () => void }) {
  const scope = useRef(createAsyncScope()).current, pending = useRef(false);
  const [board, setBoard] = useState<TeamCoverBoard | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [targets, setTargets] = useState<Record<number, number>>({});
  const [preview, setPreview] = useState<TeamCoverPreview | null>(null);
  const [approve, setApprove] = useState<{ request: number; target: number; name: string } | null>(null);
  const load = async () => {
    scope.cancel('review'); setPreview(null); setApprove(null);
    const ticket = scope.begin('load'); setLoading(true); setError('');
    try {
      const result = await ticket.run(() => teamCover.list(pharmacyId));
      if (result.pharmacy_id !== pharmacyId) throw new Error('The pharmacy scope could not be verified. Refresh the roster.');
      setBoard(result);
    }
    catch (e: any) { if (ticket.isCurrent()) { setBoard(null); setError(e?.message || 'Team cover could not be loaded.'); } }
    finally { if (ticket.isCurrent()) setLoading(false); }
  };
  useEffect(() => { scope.activate(); void load(); return () => scope.dispose(); }, [scope, pharmacyId]);
  const run = async (operation: () => Promise<unknown>, success: string) => {
    if (pending.current) return;
    if (!navigator.onLine) { setError('Reconnect to send this cover decision.'); return; }
    const ticket = scope.begin('write'); pending.current = true; setBusy(true); setError(''); setNotice('');
    scope.cancel('review');
    try {
      await ticket.run(operation); setPreview(null); setApprove(null); setNotice(success);
      onChanged?.(); await load();
    } catch (e: any) {
      if (ticket.isCurrent()) {
        setPreview(null); setApprove(null);
        if ([403, 404].includes(e?.status)) setBoard(null);
        setError(e?.message || 'The result could not be confirmed. Refresh before retrying.');
      }
    } finally { if (ticket.isCurrent()) { pending.current = false; setBusy(false); } }
  };
  const review = async (id: number) => {
    if (pending.current) return;
    const ticket = scope.begin('review'); setError(''); setPreview(null);
    try {
      const result = await ticket.run(() => teamCover.preview(id));
      if (result.request_id !== id || result.snapshot.pharmacy_id !== pharmacyId) throw new Error('The request changed pharmacies. Refresh before reviewing it.');
      setPreview(result);
    }
    catch (e: any) { if (ticket.isCurrent()) setError(e?.message || 'Unable to review this cover request. Refresh and contact the manager.'); }
  };
  return <Paper variant="outlined" sx={{ p: 2, mb: 2 }}><Stack spacing={1.5}>
    <Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="h6">Team cover</Typography><Button disabled={busy || loading} onClick={() => { setPreview(null); setApprove(null); void load(); }}>Refresh team cover</Button></Stack>
    <Typography variant="body2">A colleague accepts their own staff terms, then a manager approves. The original worker stays assigned until replacement or an explicit manager release.</Typography>
    {loading && <Box role="status"><CircularProgress size={20} /></Box>}
    {error && <Alert severity="error">{error}</Alert>}{notice && <Alert severity="success">{notice}</Alert>}
    {board && <>
      <Typography fontWeight={600}>{board.pharmacy_name}</Typography>
      <Typography variant="caption">{board.worker_publication_enabled ? 'Workers can share their requests with this pharmacy’s team.' : 'A roster manager controls sharing and invitations for this pharmacy.'} Outside cover uses the existing posted shift review.</Typography>
      {!board.requests.length && <Typography>No pending team cover requests.</Typography>}
      {board.requests.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 1.5 }}><Stack spacing={1}>
        <Typography fontWeight={600}>{row.requester_name} · {row.kind === 'SWAP' ? 'Named colleague request' : 'Cover request'}</Typography>
        <Typography>{row.date} · {row.start_time.slice(0, 5)}–{row.end_time.slice(0, 5)} · {row.timezone} · {row.role.replaceAll('_', ' ')}</Typography>
        {row.request_timing?.message && <Alert severity="warning">{row.request_timing.message}</Alert>}
        {row.note && <Typography variant="body2">{row.note}</Typography>}
        <Typography variant="caption">{row.team_visible ? 'Shared with the internal pharmacy team' : 'Visible to the requester, managers and invited colleagues'}</Typography>
        {row.can_invite && <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          {!row.team_visible && <Button disabled={busy} onClick={() => void run(() => teamCover.publish(row.id), 'Request shared with this pharmacy’s internal team.')}>Share with team</Button>}
          <TextField select label="Invite a colleague" value={targets[row.id] || ''} disabled={busy} sx={{ minWidth: 200 }} onChange={e => setTargets(old => ({ ...old, [row.id]: Number(e.target.value) }))}>
            {row.candidates.map(person => <MenuItem key={person.id} value={person.id}>{person.name}</MenuItem>)}
          </TextField>
          <Button disabled={busy || !targets[row.id]} onClick={() => void run(() => teamCover.invite(row.id, targets[row.id]), 'Invitation sent. The colleague must accept before approval.')}>Send invitation</Button>
        </Stack>}
        {row.invitations.map(invite => <Stack key={invite.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
          <Typography variant="body2">{invite.target_name}: {invite.status === 'ACCEPTED' && !invite.consent_current ? 'Needs to review changed terms or occurrence' : invite.status.toLowerCase()}</Typography>
          {board.can_manage && invite.status === 'ACCEPTED' && invite.consent_current && <Button disabled={busy} onClick={() => setApprove({ request: row.id, target: invite.target_id, name: invite.target_name })}>Review approval</Button>}
        </Stack>)}
        {row.can_respond && <Stack direction="row" spacing={1}><Button disabled={busy} onClick={() => void review(row.id)}>Review my cover terms</Button><Button disabled={busy} onClick={() => void run(() => teamCover.respond(row.id, 'DECLINED'), 'Cover request declined. The original assignment remains.')}>Decline cover</Button></Stack>}
        {preview?.request_id === row.id && <Alert severity="info"><Stack spacing={1}>
          <Typography fontWeight={600}>Review your cover commitment</Typography>
          <Typography>{preview.snapshot.pharmacy_name} · {preview.snapshot.date} · {preview.snapshot.start_time.slice(0, 5)}–{preview.snapshot.end_time.slice(0, 5)} · {preview.snapshot.timezone}</Typography>
          {teamCoverTerms(preview).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
          <Typography variant="body2">Your response is for this reviewed occurrence. Manager approval is still required.</Typography>
          <Button disabled={busy} onClick={() => void run(() => teamCover.respond(row.id, 'ACCEPTED', preview.version), 'Cover accepted. Waiting for manager approval.')}>Accept cover and my terms</Button>
        </Stack></Alert>}
        {approve?.request === row.id && <Alert severity="warning"><Stack spacing={1}>
          <Typography>Approve {approve.name} for this occurrence using their accepted staff terms? Unpublish the shift or roster week first if it is currently published, then republish the replacement.</Typography>
          <Stack direction="row" spacing={1}><Button disabled={busy} onClick={() => setApprove(null)}>Keep pending</Button><Button disabled={busy} onClick={() => void run(() => teamCover.approve(approve.request, approve.target), 'Replacement approved. Review and republish the roster change.')}>Confirm replacement approval</Button></Stack>
        </Stack></Alert>}
      </Stack></Paper>)}
    </>}
  </Stack></Paper>;
}
