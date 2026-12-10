import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import { fetchPharmaciesService, leaveBalanceApprovalBlocked, leaveBalanceQuantity, leavePayTreatmentLines, type LeaveStaffingChoice, type WorkforceLeave, type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { decideWorkforceLeave, listWorkforceLeave, listWorkforceLeaveBalances } from './api';
import PageHeader from '../../components/ui/PageHeader';
import LeaveCoverActions, { formatLeaveWindow } from './LeaveCoverActions';
import LeavePayTreatment from './LeavePayTreatment';
import { LeaveBalanceAccounts, LeaveBalanceEstimate } from './LeaveBalanceSummary';

const message = (error: any, fallback: string) => {
  const status = error?.response?.status ?? error?.status;
  if (status === 401) return 'Your session expired. Sign in again and review the request.';
  if (status === 403) return 'You do not have permission to manage leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.';
  const data = error?.response?.data ?? error?.payload;
  return data?.error || data?.detail || data?.staffing_decisions?.join?.(' ') || error?.message || fallback;
};
const statusNames: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };
const leaveType = (value: string) => value.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());

export default function ManagerLeavePage() {
  const { user } = useAuth();
  return <ManagerLeaveAccount key={String(user?.id ?? '')} />;
}

function ManagerLeaveAccount() {
  const { hasCapability, user, activePersona, activeAdminPharmacyId } = useAuth();
  const [params, setParams] = useSearchParams();
  const linkedKey = JSON.stringify(params.getAll('pharmacy_id'));
  const [pharmacies, setPharmacies] = useState<Array<{ id: number; name: string }>>([]);
  const [pharmacyId, setPharmacyId] = useState<number | null>(null);
  const [status, setStatus] = useState('PENDING');
  const [error, setError] = useState('');
  const [scopeError, setScopeError] = useState('');
  const [loadedLinkKey, setLoadedLinkKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true); setSlow(false); setError(''); setScopeError(''); setPharmacyId(null);
    const timer = window.setTimeout(() => current && setSlow(true), 6000);
    fetchPharmaciesService({}).then((items: any[]) => {
      if (!current) return;
      const next = (items || []).map(x => ({ id: Number(x.id), name: x.name || `Pharmacy #${x.id}` }))
        .filter(row => Number.isSafeInteger(row.id) && row.id > 0 && hasCapability('MANAGE_ROSTER', row.id));
      setPharmacies(next);
      setLoadedLinkKey(linkedKey);
      const linked: string[] = JSON.parse(linkedKey);
      const valid = linked.length === 1 && /^[1-9]\d*$/.test(linked[0]) && Number.isSafeInteger(Number(linked[0]));
      const selected = valid ? next.find(row => row.id === Number(linked[0]))?.id : undefined;
      setPharmacyId(linked.length ? selected ?? null : next[0]?.id ?? null);
      if (linked.length && selected == null) setScopeError('This pharmacy link is invalid or unavailable. Select an authorized pharmacy to review leave.');
    }).catch(e => current && setError(message(e, 'Unable to load pharmacies.')))
      .finally(() => { window.clearTimeout(timer); if (current) { setLoading(false); setSlow(false); } });
    return () => { current = false; window.clearTimeout(timer); };
  }, [attempt, linkedKey, hasCapability]);
  const selectPharmacy = (id: number) => {
    if (loading || !pharmacies.some(row => row.id === id) || !hasCapability('MANAGE_ROSTER', id)) return;
    if (id === pharmacyId && !scopeError) return;
    setPharmacyId(null); setScopeError(''); setLoading(true);
    setParams(current => { const next = new URLSearchParams(current); next.set('pharmacy_id', String(id)); return next; });
  };
  const rosterBase = activePersona === 'admin' && activeAdminPharmacyId === pharmacyId ? `/dashboard/admin/${pharmacyId}`
    : user?.role === 'OWNER' ? '/dashboard/owner'
      : user?.role === 'ORG_ADMIN' ? '/dashboard/organization' : undefined;
  const rosterHref = rosterBase && pharmacyId
    ? `${rosterBase}/manage-pharmacies/roster?${new URLSearchParams({ workspace: 'internal', pharmacy: String(pharmacyId), pharmacy_id: String(pharmacyId) })}`
    : undefined;
  return <Container maxWidth="lg" data-ct-tokens="" sx={{ py: { xs: 1.5, md: 3 }, px: { xs: 0, sm: 2 } }}>
    <PageHeader title="Leave requests" subtitle="Review a request and decide which roster shifts need cover." />
    <Stack spacing={2}>
      {error && <Alert severity="error" action={<Button sx={{ minHeight: 44 }} disabled={loading} onClick={() => setAttempt(value => value + 1)}>Retry</Button>}>{error}</Alert>}
      {scopeError && <Alert severity="warning">{scopeError}</Alert>}
      {loading && <Box role="status" aria-label="Loading pharmacies"><CircularProgress size={24} /></Box>}
      {slow && <Alert severity="info">Loading pharmacies is taking longer than usual.</Alert>}
      <Stack direction={{ xs: 'column', sm: 'row' }} gap={1}>
        <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 240 } }}><InputLabel id="leave-pharmacy-label">Pharmacy</InputLabel><Select labelId="leave-pharmacy-label" label="Pharmacy" disabled={loading || !pharmacies.length} value={pharmacyId ?? ''} onChange={e => selectPharmacy(Number(e.target.value))}>{pharmacies.map(p => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}</Select></FormControl>
        <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 180 } }}><InputLabel id="leave-status-label">Status</InputLabel><Select labelId="leave-status-label" label="Status" value={status} onChange={e => setStatus(String(e.target.value))}><MenuItem value="">All</MenuItem>{Object.entries(statusNames).map(([value, name]) => <MenuItem key={value} value={value}>{name}</MenuItem>)}</Select></FormControl>
      </Stack>
      {pharmacyId && loadedLinkKey === linkedKey && hasCapability('MANAGE_ROSTER', pharmacyId) && !loading && !error
        ? <LeaveRequests key={`${pharmacyId}:${status}`} pharmacyId={pharmacyId} status={status} rosterHref={rosterHref} />
        : !loading && !error ? <Alert severity="info" action={<Button sx={{ minHeight: 44 }} onClick={() => setAttempt(value => value + 1)}>Refresh</Button>}>{pharmacies.length ? 'Select a pharmacy to review leave.' : 'No pharmacies are available for leave management.'}</Alert> : null}
    </Stack>
  </Container>;
}

function LeaveRequests({ pharmacyId, status, rosterHref }: { pharmacyId: number; status: string; rosterHref?: string }) {
  const [rows, setRows] = useState<WorkforceLeave[]>([]);
  const [balances, setBalances] = useState<WorkforceLeaveBalanceAccount[]>([]);
  const [balanceStale, setBalanceStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<WorkforceLeave | null>(null);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [note, setNote] = useState('');
  const [choices, setChoices] = useState<Record<number, LeaveStaffingChoice['action']>>({});
  const mounted = useRef(true);
  const sequence = useRef(0);
  const pending = useRef(false);
  const reviewReady = useRef(false);
  const refreshedRequest = useRef<number | null>(null);
  const conflict = useRef<HTMLDivElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current += 1; }; }, []);
  const load = useCallback(async () => {
    if (!mounted.current) return false;
    const request = ++sequence.current;
    reviewReady.current = false;
    setSelected(null);
    setLoading(true); setSlow(false); setError('');
    const timer = window.setTimeout(() => mounted.current && request === sequence.current && setSlow(true), 6000);
    try {
      const [result, nextBalances] = await Promise.all([
        listWorkforceLeave({ pharmacy_id: pharmacyId, status: status || undefined }),
        listWorkforceLeaveBalances({ pharmacy_id: pharmacyId }),
      ]);
      if (!Array.isArray(result) || !Array.isArray(nextBalances)) throw new Error('Unable to read the current leave requests and balances. Refresh to try again.');
      if (mounted.current && request === sequence.current) {
        setRows(result); setBalances(nextBalances); setBalanceStale(false); reviewReady.current = true;
        return true;
      }
      return false;
    } catch (e) {
      if (mounted.current && request === sequence.current) {
        setRows([]); setBalances([]); setError(message(e, 'Unable to load leave requests and balances.'));
      }
      return false;
    } finally {
      window.clearTimeout(timer);
      if (mounted.current && request === sequence.current) { setLoading(false); setSlow(false); }
    }
  }, [pharmacyId, status]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!balanceStale) return;
    conflict.current?.focus({ preventScroll: true });
    conflict.current?.scrollIntoView({ block: 'start' });
  }, [balanceStale]);
  useEffect(() => {
    if (loading || refreshedRequest.current == null) return;
    document.getElementById(`review-leave-${refreshedRequest.current}`)?.focus();
    refreshedRequest.current = null;
  }, [loading]);
  const refresh = () => {
    if (!pending.current) {
      refreshedRequest.current = selected?.id ?? null;
      void load();
    }
  };
  const open = (row: WorkforceLeave, next: 'APPROVED' | 'REJECTED') => { setSelected(row); setDecision(next); setNote(''); setChoices({}); setError(''); };
  const incomplete = decision === 'APPROVED' && (selected?.affected_assignments || []).some(row => !choices[row.assignment_id]);
  const balanceBlocked = decision === 'APPROVED' && (balanceStale || leaveBalanceApprovalBlocked(selected?.leave_balance));
  const submit = async () => {
    if (!mounted.current || !reviewReady.current || loading || !selected || pending.current || incomplete || balanceBlocked || (decision === 'REJECTED' && !note.trim())) return;
    if (!navigator.onLine) { setError('Reconnect before approving or rejecting leave. Your choices are kept here.'); return; }
    pending.current = true; setBusy(true); setError('');
    const staffing = (selected.affected_assignments || []).map(row => ({ assignment_id: row.assignment_id, start_at: row.start_at, end_at: row.end_at, action: choices[row.assignment_id] }));
    try {
      await decideWorkforceLeave(selected.id, decision, note, decision === 'APPROVED' ? staffing : undefined, decision === 'APPROVED' ? selected.leave_balance?.approval_token ?? undefined : undefined);
      if (!mounted.current) return;
      setSelected(null); setNotice(decision === 'APPROVED' ? 'Leave approved. Staffing choices have been recorded.' : 'Leave rejected. The worker will be notified.');
      await load();
    } catch (e: any) {
      if (mounted.current) {
        const status = e?.response?.status ?? e?.status;
        if (status === 401 || status === 403) {
          // A denied decision is newer than the data used to open the review.
          // Discard the old scope and ignore any read already in flight.
          sequence.current += 1;
          reviewReady.current = false;
          setSelected(null); setRows([]); setBalances([]); setNotice('');
          setLoading(false); setSlow(false);
        } else if (status === 409) {
          reviewReady.current = false;
          setBalanceStale(true);
        }
        setError(message(e, 'Unable to save. Refresh to review any changed shifts, then try again.'));
      }
    } finally {
      if (mounted.current) { pending.current = false; setBusy(false); }
    }
  };
  const requested = (row: WorkforceLeave) => row.leave_balance?.requested_quantity != null
    ? leaveBalanceQuantity(row.leave_balance.requested_quantity, row.leave_balance.unit) : null;

  return <>
    {error && !selected && <Alert severity="error" action={<Button disabled={busy || loading} sx={{ minHeight: 44 }} onClick={refresh}>Refresh</Button>}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
    {slow && <Alert severity="info">Loading is taking longer than usual. You can retry if the connection fails.</Alert>}
    {loading ? <Box role="status" aria-label="Loading leave requests"><CircularProgress size={24} /></Box> : !rows.length && !error ? <Alert severity="info">No leave requests match the selected filters.</Alert> : null}
    {rows.map(row => {
      const windowLabel = formatLeaveWindow(row.start_at, row.end_at, row.timezone);
      const affectedCount = row.affected_assignments?.length ?? 0;
      const coverNeeded = row.staffing_decisions?.some(choice => choice.action === 'NEEDS_COVER');
      return (
        <Paper component="article" key={row.id} variant="outlined" sx={{ p: { xs: 1.75, md: 2.25 }, bgcolor: 'var(--ct-surface-bg)', borderRadius: 'var(--ct-card-radius)' }}>
          <Stack direction={{ xs: 'column', md: 'row' }} gap={1.5} alignItems={{ md: 'center' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
                <Typography component="h2" variant="h6" sx={{ overflowWrap: 'anywhere' }}>{String(row.worker_name || 'Worker')}</Typography>
                <Chip size="small" label={statusNames[row.status] || row.status} />
              </Stack>
              <Typography sx={{ color: 'var(--ct-text-primary)', fontWeight: 650, mt: 0.75, fontVariantNumeric: 'tabular-nums' }}>{windowLabel}</Typography>
              <Typography variant="body2" color="text.secondary">
                {leaveType(row.leave_type)} leave{requested(row) ? ` · ${requested(row)} requested` : ''} · {affectedCount ? `${affectedCount} roster ${affectedCount === 1 ? 'shift' : 'shifts'} affected` : 'No roster shifts affected'}
              </Typography>
              {row.note && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>{row.note}</Typography>}
            </Box>
            {row.status === 'PENDING' && <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
              <Button id={`review-leave-${row.id}`} disabled={busy || loading} variant="contained" sx={{ minHeight: 44 }} onClick={() => open(row, 'APPROVED')}>Review approval</Button>
              <Button disabled={busy || loading} color="error" sx={{ minHeight: 44 }} onClick={() => open(row, 'REJECTED')}>Reject</Button>
            </Stack>}
          </Stack>
          {coverNeeded && <Typography component="h3" variant="subtitle1" fontWeight={650} sx={{ mt: 1.5 }}>Shifts marked for cover</Typography>}
          <LeaveCoverActions row={row} onSaved={load} rosterHref={rosterHref} />
          {row.status === 'APPROVED' && <Box component="details" sx={{ mt: 1.5 }}>
            <Box component="summary" sx={{ cursor: 'pointer', color: 'var(--ct-accent-strong)', fontSize: 14, fontWeight: 600, minHeight: 44, py: 1.25 }}>
              {row.pay_treatment ? leavePayTreatmentLines(row.pay_treatment)[0] : 'Leave pay details'}
            </Box>
            <LeavePayTreatment value={row.pay_treatment} />
          </Box>}
        </Paper>
      );
    })}
    <Box sx={{ mt: 1.5 }}>
      <LeaveBalanceAccounts accounts={balances} loading={loading} disabled={busy} manager onRefresh={refresh} />
    </Box>
    <Dialog open={!!selected} onClose={() => !busy && setSelected(null)} maxWidth="sm" fullWidth
      aria-labelledby="review-leave-title" slotProps={{ paper: { sx: { width: { xs: 'calc(100% - 24px)', sm: '100%' }, m: { xs: 1.5, sm: 4 } } } }}>
      <DialogTitle id="review-leave-title">{decision === 'APPROVED' ? 'Approve leave and review staffing' : 'Reject leave'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {selected && <Box>
            <Typography component="h3" variant="h6">{String(selected.worker_name || 'Worker')}</Typography>
            <Typography sx={{ color: 'var(--ct-text-primary)', fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>
              {formatLeaveWindow(selected.start_at, selected.end_at, selected.timezone)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {leaveType(selected.leave_type)} leave{requested(selected) ? ` · ${requested(selected)} requested` : ''}
            </Typography>
          </Box>}
          {balanceStale && <Alert ref={conflict} tabIndex={-1} severity="warning"
            sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { pt: 0 } }}
            action={<Button color="inherit" disabled={busy || loading} sx={{ minHeight: 44 }} onClick={refresh}>Refresh</Button>}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>Nothing was saved.</Typography>
            <Typography variant="body2">{error || 'This request changed.'}</Typography>
            <Typography variant="caption" display="block">Choose cover again after checking the latest request.</Typography>
          </Alert>}
          {decision === 'APPROVED' && !balanceStale && <>
            <Stack spacing={1}>
              <Typography component="h3" variant="h6">Choose what happens to each shift</Typography>
              <Typography variant="body2" color="text.secondary">The original shifts stay marked as leave. Choosing cover here does not book anyone.</Typography>
              {(selected?.affected_assignments || []).map(row => {
                const time = formatLeaveWindow(row.start_at, row.end_at, row.timezone);
                return <Box key={row.assignment_id} sx={{ p: 1.25, border: '1px solid var(--ct-border-color)', borderRadius: '12px', bgcolor: 'var(--ct-subtle-bg)' }}>
                  <Typography id={`staffing-time-${row.assignment_id}`} sx={{ fontWeight: 650, mb: 1, fontVariantNumeric: 'tabular-nums' }}>{time}</Typography>
                  <FormControl fullWidth required size="small">
                    <InputLabel id={`staffing-${row.assignment_id}`}>Staffing decision</InputLabel>
                    <Select labelId={`staffing-${row.assignment_id}`} label="Staffing decision" SelectDisplayProps={{
                      'aria-labelledby': `staffing-${row.assignment_id} staffing-time-${row.assignment_id}`,
                    }} disabled={busy} value={choices[row.assignment_id] || ''}
                      onChange={e => setChoices(current => ({ ...current, [row.assignment_id]: e.target.value as LeaveStaffingChoice['action'] }))}>
                      <MenuItem value="KEEP">Keep marked as leave — no cover requested</MenuItem>
                      {row.can_request_cover && <MenuItem value="NEEDS_COVER">Mark as needing cover</MenuItem>}
                    </Select>
                  </FormControl>
                  {!row.can_request_cover && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Cover isn’t available for this shift.</Typography>}
                </Box>;
              })}
              {!selected?.affected_assignments?.length && <Typography variant="body2" color="text.secondary">No roster shifts overlap this leave.</Typography>}
            </Stack>
            <Box>
              <Typography component="h3" variant="h6">Leave balance for this request</Typography>
              <LeaveBalanceEstimate value={selected?.leave_balance} approval disabled={busy || loading} onRefresh={refresh} />
            </Box>
          </>}
          {!balanceStale && <TextField label={decision === 'APPROVED' ? 'Manager note (optional)' : 'Rejection reason'} multiline minRows={2} disabled={busy} value={note} onChange={e => setNote(e.target.value)} />}
          {error && !balanceStale && <Alert severity="error" action={<Button disabled={busy || loading} sx={{ minHeight: 44 }} onClick={refresh}>Refresh</Button>}>{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} sx={{ minHeight: 44 }} onClick={() => setSelected(null)}>Cancel</Button>
        <Button variant="contained" sx={{ minHeight: 44 }}
          disabled={busy || loading || balanceStale || balanceBlocked || incomplete || (decision === 'REJECTED' && !note.trim())}
          onClick={() => void submit()}>{busy ? 'Saving…' : decision === 'APPROVED' ? 'Approve leave' : 'Reject leave'}</Button>
      </DialogActions>
    </Dialog>
  </>;
}
