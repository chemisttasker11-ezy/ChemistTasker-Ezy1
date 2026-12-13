import { formatSlotLabel, pharmacyZoneLabel } from '@chemisttasker/shared-core';
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { createAsyncScope, teamCover, teamCoverTerms, type TeamCoverBoard, type TeamCoverPreview } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';

type CoverIssue = { kind: 'unavailable' | 'retry' | 'offline'; text: string };
const statusOf = (failure: unknown) => (failure as { status?: number } | null)?.status;
const actionSize = { minHeight: 44, minWidth: 44 };
const flow = { direction: { xs: 'column', sm: 'row' } as const, spacing: 1, useFlexGap: true, flexWrap: 'wrap' as const };

export default function TeamCover(props: { pharmacyId: number; embedded?: boolean; title?: string; onChanged?: () => void }) {
  const { user } = useAuth();
  return <TeamCoverPanel key={`${user?.id}:${props.pharmacyId}`} {...props} dashboardPath={resolveDashboardPath(user?.role)} />;
}

export function TeamCoverPanel({ pharmacyId, embedded = false, onChanged, dashboardPath = '/dashboard', title = 'Team cover' }: {
  pharmacyId: number; embedded?: boolean; title?: string; onChanged?: () => void; dashboardPath?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const scope = useRef(createAsyncScope()).current;
  const pending = useRef(false), available = useRef(false);
  const [session] = useState(getSessionGeneration);
  const [sessionChanged, setSessionChanged] = useState(false);
  const [board, setBoard] = useState<TeamCoverBoard | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [issue, setIssue] = useState<CoverIssue | null>(null), [notice, setNotice] = useState('');
  const [targets, setTargets] = useState<Record<number, number>>({});
  const [preview, setPreview] = useState<TeamCoverPreview | null>(null);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [approve, setApprove] = useState<{ request: number; target: number; name: string } | null>(null);
  const sectionTitle = useRef<HTMLHeadingElement | null>(null);
  const reviewTitle = useRef<HTMLHeadingElement | null>(null);
  const focusAfterReload = useRef(false);
  const sessionCurrent = () => getSessionGeneration() === session;
  const load = async () => {
    if (!sessionCurrent()) return;
    scope.cancel('review'); setPreview(null); setApprove(null); setReviewing(null);
    available.current = false; setBoard(null); setTargets({});
    const ticket = scope.begin('load'); setLoading(true); setIssue(null);
    const current = () => ticket.isCurrent() && sessionCurrent();
    try {
      const result = await ticket.run(() => teamCover.list(pharmacyId));
      if (!current()) return;
      if (result?.pharmacy_id !== pharmacyId || !Array.isArray(result.requests)) {
        setIssue({ kind: 'retry', text: 'We couldn’t confirm the cover list for this pharmacy. Reload to check again.' });
        return;
      }
      available.current = true;
      if (result.requests.some(row => row.can_respond || row.can_invite || result.can_manage)) setExpanded(true);
      setBoard(result);
    } catch (failure) {
      if (!current()) return;
      setIssue([401, 403, 404, 410].includes(statusOf(failure) ?? 0)
        ? { kind: 'unavailable', text: 'Team cover isn’t available to you for this pharmacy.' }
        : { kind: 'retry', text: 'We couldn’t load team cover for this pharmacy. Reload to check again.' });
    } finally {
      if (current()) setLoading(false);
    }
  };
  useEffect(() => {
    scope.activate();
    const stop = watchSession(() => {
      if (!sessionCurrent()) {
        available.current = false;
        scope.dispose();
        setSessionChanged(true);
      }
    });
    void load();
    return () => { stop(); available.current = false; scope.dispose(); };
  }, [scope, pharmacyId, session]);
  useEffect(() => {
    if (!loading && focusAfterReload.current) {
      focusAfterReload.current = false;
      sectionTitle.current?.focus();
    }
  }, [loading]);
  useEffect(() => { if (preview) reviewTitle.current?.focus(); }, [preview]);

  const reload = () => {
    if (loading || pending.current) return;
    focusAfterReload.current = true;
    setNotice('');
    void load();
  };
  const run = async (operation: () => Promise<unknown>, success: string) => {
    if (pending.current || !available.current || !sessionCurrent()) return;
    if (!navigator.onLine) { setIssue({ kind: 'offline', text: 'Reconnect before sending this cover decision.' }); return; }
    const ticket = scope.begin('write'); pending.current = true; setBusy(true); setIssue(null); setNotice('');
    const current = () => ticket.isCurrent() && sessionCurrent();
    scope.cancel('review'); setReviewing(null);
    try {
      await ticket.run(operation);
      if (!current()) return;
      setNotice(success);
      onChanged?.();
      await load();
    } catch (failure) {
      if (!current()) return;
      available.current = false;
      setBoard(null); setPreview(null); setApprove(null); setTargets({});
      const status = statusOf(failure);
      const accessLost = status === 401 || status === 403;
      setIssue(accessLost
        ? { kind: 'unavailable', text: 'Team cover isn’t available to you for this pharmacy.' }
        : { kind: 'retry', text: status === 400 || status === 409
          ? 'This cover decision couldn’t be completed. Reload team cover before deciding again.'
          : 'We couldn’t confirm this cover decision. Reload team cover to check what happened before deciding again.' });
    } finally {
      if (current()) { pending.current = false; setBusy(false); }
    }
  };
  const review = async (id: number) => {
    if (pending.current || !available.current || !sessionCurrent()) return;
    const ticket = scope.begin('review'); setIssue(null); setPreview(null); setApprove(null); setReviewing(id);
    const current = () => ticket.isCurrent() && sessionCurrent();
    try {
      const result = await ticket.run(() => teamCover.preview(id));
      if (!current()) return;
      if (result?.request_id !== id || result.snapshot?.pharmacy_id !== pharmacyId || !result.version) {
        throw new Error('The requested cover could not be verified.');
      }
      setPreview(result);
    } catch (failure) {
      if (!current()) return;
      available.current = false;
      setBoard(null); setTargets({});
      const status = statusOf(failure);
      setIssue(status === 401 || status === 403
        ? { kind: 'unavailable', text: 'Team cover isn’t available to you for this pharmacy.' }
        : { kind: 'retry', text: 'We couldn’t check the terms for this shift. Reload team cover and open the request again.' });
    } finally {
      if (current()) setReviewing(null);
    }
  };

  if (sessionChanged || !sessionCurrent()) return <Alert severity="warning" action={
    <Button onClick={() => window.location.reload()} sx={actionSize}>Reload this page</Button>
  }>Your session changed. Reload to check team cover.</Alert>;

  const disabled = busy || loading || reviewing !== null;
  const count = board?.requests.length ?? 0;
  const disclosure = embedded && !loading && !notice && (!issue || issue.kind === 'unavailable');
  const show = !disclosure || expanded;
  return <Paper component="section" aria-label="Team cover requests" variant="outlined"
    sx={{ px: { xs: 2, md: 2.5 }, py: 2, mb: 2, borderRadius: 'var(--ct-card-radius)', borderColor: 'var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)' }}>
    <Stack spacing={1.5} sx={{ minWidth: 0 }}>
      <Stack direction={embedded ? 'row' : { xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={embedded ? 'center' : { xs: 'flex-start', sm: 'center' }} gap={1}>
        <Typography component="h2" variant="h6" ref={sectionTitle} tabIndex={-1}
          sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, outlineColor: 'var(--ct-accent-strong)' }}>{title}{embedded && count > 0 ? ` · ${count}` : ''}</Typography>
        {disclosure && <Button aria-expanded={expanded} aria-label={expanded ? 'Hide team cover' : 'Show team cover'}
          disabled={disabled || !!approve || !!preview} onClick={() => setExpanded(!expanded)} sx={actionSize}>{expanded ? 'Hide' : 'Show'}</Button>}
        {!embedded && board && <Button variant="outlined" disabled={disabled} onClick={reload} sx={actionSize}>Refresh team cover</Button>}
      </Stack>
      {show && <>
      {(!embedded || count > 0) && <Typography variant="body2" color="text.secondary">The shift stays with the rostered worker until a manager approves a replacement or explicitly releases them.</Typography>}
      {loading && <Stack role="status" direction="row" alignItems="center" gap={1.25}><CircularProgress size={18} aria-hidden="true" />Loading team cover…</Stack>}
      {issue && <Alert severity={issue.kind === 'offline' ? 'warning' : 'error'} sx={{ '& .MuiAlert-message': { minWidth: 0 } }}>
        <Stack alignItems="flex-start" spacing={0.75}>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{issue.text}</Typography>
          {issue.kind === 'retry' && <Button variant="outlined" onClick={reload} disabled={busy || loading} sx={actionSize}>Reload team cover</Button>}
          {issue.kind === 'unavailable' && <Button component={Link} to={dashboardPath} sx={actionSize}>Open dashboard</Button>}
        </Stack>
      </Alert>}
      {notice && <Alert severity="success" role="status">{notice}</Alert>}
      {board && <>
        {embedded && <Stack direction="row" flexWrap="wrap" alignItems="center" justifyContent="space-between">
          <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>{board.pharmacy_name}</Typography>
          <Button disabled={disabled} onClick={reload} sx={actionSize}>Refresh team cover</Button>
        </Stack>}
        {!embedded && <Box sx={{ minWidth: 0 }}>
          <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>{board.pharmacy_name}</Typography>
          <Typography variant="body2" color="text.secondary">{board.worker_publication_enabled ? 'Your team here can see shared cover requests.' : 'Roster managers choose who sees cover requests here.'}</Typography>
        </Box>}
        {!board.requests.length && <Typography role="status">No pending team cover requests.</Typography>}
        {board.requests.map(row => <Box component="article" aria-label={`Cover request from ${row.requester_name}`} key={row.id}
          sx={{ pt: 1.75, borderTop: '1px solid var(--ct-border-color)', overflowWrap: 'anywhere' }}><Stack spacing={1.1}>
          <Typography component="h3" fontWeight={600}>{row.requester_name} · {row.kind === 'SWAP' ? 'Named colleague request' : 'Cover request'}</Typography>
          <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatSlotLabel({ date: row.date, startTime: row.start_time, endTime: row.end_time })} · {pharmacyZoneLabel(row.timezone)} time · {row.role.replaceAll('_', ' ')}</Typography>
          {row.request_timing?.message && <Alert severity="warning">{row.request_timing.message}</Alert>}
          {row.note && <Typography variant="body2">{row.note}</Typography>}
          <Typography variant="caption" color="text.secondary">{row.team_visible ? 'Shared with the internal pharmacy team' : 'Visible to the requester, managers and invited colleagues'}</Typography>
          {row.can_invite && <Stack {...flow} alignItems={{ sm: 'center' }}>
            {!row.team_visible && <Button disabled={disabled} sx={actionSize} onClick={() => void run(() => teamCover.publish(row.id), 'Request shared with this pharmacy’s internal team.')}>Share with team</Button>}
            {row.candidates.length > 0 ? <>
              <TextField select label="Invite a colleague" value={targets[row.id] || ''} disabled={disabled}
                sx={{ minWidth: { xs: 0, sm: 200 } }} onChange={e => setTargets(old => ({ ...old, [row.id]: Number(e.target.value) }))}>
                {row.candidates.map(person => <MenuItem key={person.id} value={person.id}>{person.name}</MenuItem>)}
              </TextField>
              <Button disabled={disabled || !targets[row.id]} sx={actionSize} onClick={() => void run(() => teamCover.invite(row.id, targets[row.id]), 'Invitation sent. The colleague must accept before approval.')}>Send invitation</Button>
            </> : <Typography variant="body2" color="text.secondary">No eligible colleagues to invite right now.</Typography>}
          </Stack>}
          {row.invitations.map(invite => <Stack key={invite.id} {...flow} alignItems={{ xs: 'flex-start', sm: 'center' }}>
            <Typography variant="body2">{invite.target_name}: {invite.status === 'ACCEPTED' && !invite.consent_current ? 'Needs to review changed terms or occurrence' : invite.status.toLowerCase()}</Typography>
            {board.can_manage && invite.status === 'ACCEPTED' && invite.consent_current && <Button disabled={disabled} sx={actionSize} onClick={() => setApprove({ request: row.id, target: invite.target_id, name: invite.target_name })}>Review approval</Button>}
          </Stack>)}
          {row.can_respond && <Stack {...flow} alignItems={{ xs: 'flex-start', sm: 'center' }}>
            <Button variant="outlined" disabled={disabled} sx={actionSize} onClick={() => void review(row.id)}>Review my cover terms</Button>
            <Button disabled={disabled} sx={actionSize} onClick={() => void run(() => teamCover.respond(row.id, 'DECLINED'), 'Cover request declined. The original assignment remains.')}>Decline cover</Button>
          </Stack>}
          {reviewing === row.id && <Typography role="status" variant="body2">Checking cover terms…</Typography>}
          {preview?.request_id === row.id && <Alert severity="info" role="region" aria-label="Cover commitment"><Stack spacing={1} alignItems="flex-start">
            <Typography component="h4" fontWeight={600} ref={reviewTitle} tabIndex={-1}>Review your cover commitment</Typography>
            <Typography>{preview.snapshot.pharmacy_name} · {formatSlotLabel({ date: preview.snapshot.date, startTime: preview.snapshot.start_time, endTime: preview.snapshot.end_time })} · {pharmacyZoneLabel(preview.snapshot.timezone)} time</Typography>
            {teamCoverTerms(preview).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
            <Typography variant="body2">Your response is for this reviewed occurrence. Manager approval is still required.</Typography>
            <Button variant="contained" disabled={disabled} sx={actionSize} onClick={() => void run(() => teamCover.respond(row.id, 'ACCEPTED', preview.version), 'Cover accepted. Waiting for manager approval.')}>Accept cover and my terms</Button>
          </Stack></Alert>}
          {approve?.request === row.id && <Alert severity="warning"><Stack spacing={1}>
            <Typography>Approve {approve.name} for this occurrence using their accepted staff terms? Unpublish the shift or roster week first if it is currently published, then republish the replacement.</Typography>
            <Stack {...flow}><Button disabled={disabled} sx={actionSize} onClick={() => setApprove(null)}>Keep pending</Button><Button disabled={disabled} sx={actionSize} onClick={() => void run(() => teamCover.approve(approve.request, approve.target), 'Replacement approved. Review and republish the roster change.')}>Confirm replacement approval</Button></Stack>
          </Stack></Alert>}
        </Stack></Box>)}
      </>}
      </>}
    </Stack>
  </Paper>;
}
