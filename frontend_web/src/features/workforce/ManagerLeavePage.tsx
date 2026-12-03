import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import { fetchPharmaciesService, leaveBalanceApprovalBlocked, type LeaveStaffingChoice, type WorkforceLeave, type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { decideWorkforceLeave, listWorkforceLeave, listWorkforceLeaveBalances } from './api';
import LeaveCoverActions from './LeaveCoverActions';
import LeavePayTreatment from './LeavePayTreatment';
import { LeaveBalanceAccounts, LeaveBalanceEstimate } from './LeaveBalanceSummary';

const message = (error: any, fallback: string) => {
  const status = error?.response?.status ?? error?.status;
  if (status === 401) return 'Your session expired. Sign in again and review the request.';
  if (status === 403) return 'You do not have permission to manage leave for this pharmacy.';
  const data = error?.response?.data ?? error?.payload;
  return data?.error || data?.detail || data?.staffing_decisions?.join?.(' ') || error?.message || fallback;
};
const localTime = (value: string, zone?: string) => `${new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' })} (${zone || 'UTC'})`;

export default function ManagerLeavePage() {
  const { user } = useAuth();
  return <ManagerLeaveAccount key={String(user?.id ?? '')} />;
}

function ManagerLeaveAccount() {
  const { hasCapability } = useAuth();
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
  return <Container maxWidth="lg" sx={{ py: 3 }}><Stack spacing={2}>
    <Box><Typography variant="h4" fontWeight={900}>Leave requests</Typography><Typography color="text.secondary">Review leave and choose what happens to each affected roster shift.</Typography></Box>
    {error && <Alert severity="error" action={<Button disabled={loading} onClick={() => setAttempt(value => value + 1)}>Retry</Button>}>{error}</Alert>}
    {scopeError && <Alert severity="warning">{scopeError}</Alert>}
    {loading && <Box role="status" aria-label="Loading pharmacies"><CircularProgress size={24} /></Box>}
    {slow && <Alert severity="info">Loading pharmacies is taking longer than usual.</Alert>}
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <FormControl size="small" sx={{ minWidth: 260 }}><InputLabel id="leave-pharmacy-label">Pharmacy</InputLabel><Select labelId="leave-pharmacy-label" label="Pharmacy" disabled={loading || !pharmacies.length} value={pharmacyId ?? ''} onChange={e => selectPharmacy(Number(e.target.value))}>{pharmacies.map(p => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}</Select></FormControl>
      <FormControl size="small" sx={{ minWidth: 180 }}><InputLabel>Status</InputLabel><Select label="Status" value={status} onChange={e => setStatus(String(e.target.value))}><MenuItem value="">All</MenuItem>{['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</Select></FormControl>
    </Stack>
    {pharmacyId && loadedLinkKey === linkedKey && hasCapability('MANAGE_ROSTER', pharmacyId) && !loading && !error ? <LeaveRequests key={`${pharmacyId}:${status}`} pharmacyId={pharmacyId} status={status} /> : !loading && !error ? <Alert severity="info" action={<Button onClick={() => setAttempt(value => value + 1)}>Refresh</Button>}>{pharmacies.length ? 'Select a pharmacy to review leave.' : 'No pharmacies are available for leave management.'}</Alert> : null}
  </Stack></Container>;
}

function LeaveRequests({ pharmacyId, status }: { pharmacyId: number; status: string }) {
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
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current += 1; }; }, []);
  const load = useCallback(async () => {
    if (!mounted.current) return;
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
      }
    } catch (e) {
      if (mounted.current && request === sequence.current) {
        setRows([]); setBalances([]); setError(message(e, 'Unable to load leave requests and balances.'));
      }
    } finally {
      window.clearTimeout(timer);
      if (mounted.current && request === sequence.current) { setLoading(false); setSlow(false); }
    }
  }, [pharmacyId, status]);
  useEffect(() => { void load(); }, [load]);
  const refresh = () => { if (!pending.current) void load(); };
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
  return <>
    {error && <Alert severity="error" action={<Button disabled={busy || loading} onClick={refresh}>Refresh</Button>}>{error}</Alert>}
    {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
    <LeaveBalanceAccounts accounts={balances} loading={loading} disabled={busy} manager onRefresh={refresh} />
    {slow && <Alert severity="info">Loading is taking longer than usual. You can retry if the connection fails.</Alert>}
    {loading ? <Box role="status" aria-label="Loading leave requests"><CircularProgress size={24} /></Box> : !rows.length && !error ? <Alert severity="info">No leave requests match the selected filters.</Alert> : null}
    {rows.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}><Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }}>
      <Box flex={1}><Typography fontWeight={900}>{String(row.worker_name || 'Worker')}</Typography><Typography variant="body2">{row.leave_type} · {localTime(row.start_at, row.timezone)} – {localTime(row.end_at, row.timezone)}</Typography>{row.note && <Typography variant="body2" color="text.secondary">{row.note}</Typography>}{row.staffing_decisions?.some(choice => choice.action === 'NEEDS_COVER') && <Alert severity="warning">Cover required. Review the affected shifts in the roster before arranging a replacement.</Alert>}</Box>
      <Chip label={row.status} />{row.status === 'PENDING' && <Stack direction="row" spacing={1}><Button disabled={busy || loading} color="error" onClick={() => open(row, 'REJECTED')}>Reject</Button><Button disabled={busy || loading} variant="contained" onClick={() => open(row, 'APPROVED')}>Review approval</Button></Stack>}
    </Stack><LeaveBalanceEstimate value={row.leave_balance} approval={row.status === 'PENDING'} stale={row.status === 'PENDING' && balanceStale} disabled={busy || loading} onRefresh={refresh} />{row.status === 'APPROVED' && <LeavePayTreatment value={row.pay_treatment} />}<LeaveCoverActions row={row} onSaved={load} /></Paper>)}
    <Dialog open={!!selected} onClose={() => !busy && setSelected(null)} maxWidth="sm" fullWidth><DialogTitle>{decision === 'APPROVED' ? 'Approve leave and review staffing' : 'Reject leave'}</DialogTitle><DialogContent dividers><Stack spacing={2}>
      {decision === 'APPROVED' && <Alert severity="info">Original assignments remain marked as leave for timesheets and payroll. Marking a shift for cover does not book a replacement.</Alert>}
      {decision === 'APPROVED' && <Typography variant="body2">Approval saves the leave pay classification from the applicable employment terms. Review the current balance and requested amount below.</Typography>}
      {decision === 'APPROVED' && <LeaveBalanceEstimate value={selected?.leave_balance} approval stale={balanceStale} disabled={busy || loading} onRefresh={refresh} />}
      {decision === 'APPROVED' && (selected?.affected_assignments || []).map(row => <FormControl key={row.assignment_id} fullWidth required><InputLabel id={`staffing-${row.assignment_id}`}>Shift on {new Date(row.start_at).toLocaleDateString(undefined, { timeZone: row.timezone || 'UTC' })}</InputLabel><Select labelId={`staffing-${row.assignment_id}`} label={`Shift on ${new Date(row.start_at).toLocaleDateString(undefined, { timeZone: row.timezone || 'UTC' })}`} disabled={busy} value={choices[row.assignment_id] || ''} onChange={e => setChoices(current => ({ ...current, [row.assignment_id]: e.target.value as LeaveStaffingChoice['action'] }))}><MenuItem value="KEEP">Keep marked as leave — no cover requested</MenuItem>{row.can_request_cover && <MenuItem value="NEEDS_COVER">Mark as needing cover</MenuItem>}</Select><Typography variant="caption">{localTime(row.start_at, row.timezone)} – {localTime(row.end_at, row.timezone)}</Typography></FormControl>)}
      {decision === 'APPROVED' && !selected?.affected_assignments?.length && <Typography>No existing roster shifts overlap this leave.</Typography>}
      <TextField label={decision === 'APPROVED' ? 'Manager note (optional)' : 'Rejection reason'} multiline minRows={2} disabled={busy} value={note} onChange={e => setNote(e.target.value)} />
      {error && <Alert severity="error" action={<Button disabled={busy || loading} onClick={refresh}>Refresh</Button>}>{error}</Alert>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={() => setSelected(null)}>Cancel</Button><Button variant="contained" disabled={busy || loading || balanceStale || balanceBlocked || incomplete || (decision === 'REJECTED' && !note.trim())} onClick={() => void submit()}>{busy ? 'Saving…' : decision === 'APPROVED' ? 'Approve leave' : 'Reject leave'}</Button></DialogActions></Dialog>
  </>;
}
