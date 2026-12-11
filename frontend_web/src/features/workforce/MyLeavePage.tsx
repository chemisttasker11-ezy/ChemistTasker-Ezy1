import { BRAND_COLORS } from '../../constants/brandTheme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, Chip, Container, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import { ApiError, formatPharmacyShiftInstant, leaveRequestMemberships, WORKFORCE_LEAVE_TYPE_OPTIONS, type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import { createWorkforceLeave, decideWorkforceLeave, listWorkforceLeave, listWorkforceLeaveBalances } from './api';
import LeavePayTreatment from './LeavePayTreatment';
import { LeaveBalanceAccounts, LeaveBalanceEstimate } from './LeaveBalanceSummary';
import { leaveStatusName, leaveTypeName } from './leaveLabels';
// Pharmacy-local times with a per-end fallback; never fall back to UTC.
const leaveWindow = (row: { start_at: string; end_at: string; timezone?: string | null }) =>
  `${formatPharmacyShiftInstant(row.start_at, row.timezone) || 'Start time unavailable'} – ${formatPharmacyShiftInstant(row.end_at, row.timezone) || 'End time unavailable'}`;
const recoveryAction = {
  mt: 1,
  minHeight: 44,
  '&.Mui-focusVisible, &:focus-visible': { outline: '3px solid var(--ct-accent-strong)', outlineOffset: '-3px' },
};

export default function MyLeavePage(){
  const { user } = useAuth();
  const accountKey = user ? String(user.id ?? user.email ?? '') : '';
  return <MyLeaveAccount key={accountKey} accountKey={accountKey} user={user} />;
}
function MyLeaveAccount({ accountKey, user }: { accountKey: string; user: any }) {
  const memberships=useMemo(()=>leaveRequestMemberships(user?.memberships),[user]);
  const mounted = useRef(true), sequence = useRef(0), writing = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current += 1; }; }, []);
  const [balances, setBalances] = useState<WorkforceLeaveBalanceAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [readFailure, setReadFailure] = useState<'unavailable' | 'denied' | null>(null);
  const [rows,setRows]=useState<any[]>([]); const [open,setOpen]=useState(false); const [error,setError]=useState('');
  const [withdrawal, setWithdrawal] = useState<{ id: number; body: string } | null>(null);
  const [form,setForm]=useState({membership_id:'',leave_type:'ANNUAL',start_at:'',end_at:'',note:''});
  const load = useCallback(async () => {
    if (!mounted.current) return;
    const request = ++sequence.current;
    if (!accountKey) { setRows([]); setBalances([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const [next, nextBalances] = await Promise.all([listWorkforceLeave(), listWorkforceLeaveBalances()]);
      if (!Array.isArray(next) || !Array.isArray(nextBalances)) throw new Error('Invalid leave response.');
      if (mounted.current && request === sequence.current) {
        setRows(next); setBalances(nextBalances); setReadFailure(null);
      }
    } catch (error) {
      if (mounted.current && request === sequence.current) {
        const denied = error instanceof ApiError && error.status === 403;
        setRows([]);
        setBalances([]);
        setReadFailure(denied ? 'denied' : 'unavailable');
        if (denied) setOpen(false);
      }
    } finally { if (mounted.current && request === sequence.current) setLoading(false); }
  }, [accountKey]);
  useEffect(() => { void load(); }, [load]);
  useEffect(()=>{if(!form.membership_id&&memberships.length)setForm(f=>({...f,membership_id:String(memberships[0].id)}));},[memberships]);
  const mutate = async (action: () => Promise<unknown>, complete?: () => void) => {
    if (!mounted.current || !accountKey || writing.current) return;
    writing.current = true; setBusy(true); setError('');
    try { await action(); if (mounted.current) { complete?.(); await load(); } }
    catch (e: any) { if (mounted.current) setError(e?.response?.data?.error || e?.payload?.error || e?.message || 'Unable to update leave.'); }
    finally { if (mounted.current) { writing.current = false; setBusy(false); } }
  };
  const submit = () => mutate(() => createWorkforceLeave({membership_id:Number(form.membership_id),leave_type:form.leave_type,pharmacy_local_start:form.start_at,pharmacy_local_end:form.end_at,note:form.note}),
    () => { setOpen(false); setForm(f=>({...f,start_at:'',end_at:'',note:''})); });
  return <Container maxWidth="md" sx={{ py: 3 }}>
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} gap={1.5}>
        <Box>
          <Typography variant="h4" fontWeight={900} color={BRAND_COLORS.navy}>My leave</Typography>
          <Typography color="text.secondary">Request full-day or partial-day leave before or after a roster is created.</Typography>
        </Box>
        {(readFailure === null || (readFailure === 'unavailable' && memberships.length > 0)) && (
          <Button variant="contained" onClick={() => setOpen(true)} sx={{ minHeight: 44, flexShrink: 0, whiteSpace: 'nowrap' }}>Request leave</Button>
        )}
      </Stack>
      {error && !open && <Alert severity="error" action={<Button disabled={loading || busy} onClick={() => void load()}>Refresh</Button>} onClose={() => setError('')}>{error}</Alert>}
      {readFailure ? (
        <Alert severity={readFailure === 'denied' ? 'warning' : 'error'}>
          <Typography fontWeight={700}>{readFailure === 'denied' ? 'Leave access is unavailable' : 'We couldn’t load your leave'}</Typography>
          <Typography variant="body2">
            {readFailure === 'denied'
              ? 'Your leave requests and balances aren’t available in this workspace.'
              : 'Try again to check your leave requests and balances.'}
          </Typography>
          {readFailure === 'denied'
            ? <Button component={Link} to={resolveDashboardPath(user?.role)} sx={recoveryAction}>Open dashboard</Button>
            : <Button disabled={loading || busy} onClick={() => void load()} sx={recoveryAction}>{loading ? 'Checking leave…' : 'Try again'}</Button>}
        </Alert>
      ) : <LeaveBalanceAccounts accounts={balances} loading={loading} disabled={busy} onRefresh={() => void load()} />}
      {!loading && !readFailure && !error && !rows.length && <Alert severity="info">No leave requests yet.</Alert>}
      {rows.map(row => <Paper key={row.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
          <Stack flex={1} spacing={0.5} alignItems="flex-start">
            <Typography fontWeight={900}>{row.pharmacy_name}</Typography>
            <Chip size="small" label={leaveStatusName(row.status)} />
            <Typography variant="body2">{leaveTypeName(row.leave_type)} · {leaveWindow(row)}</Typography>
            {row.manager_note && <Typography variant="body2" color="text.secondary">{row.manager_note}</Typography>}
          </Stack>
          {row.status === 'PENDING' && <Button color="error" sx={{ alignSelf: { xs: 'flex-start', sm: 'center' }, minHeight: 44 }} disabled={busy} onClick={() => setWithdrawal({
            id: row.id,
            body: `${row.pharmacy_name} · ${leaveWindow(row)}`,
          })}>Cancel request</Button>}
        </Stack>
        <LeaveBalanceEstimate value={row.leave_balance} />
        {row.status === 'APPROVED' && <LeavePayTreatment value={row.pay_treatment} />}
      </Paper>)}
    </Stack>
    <ConfirmDialog
      open={withdrawal !== null}
      title="Withdraw this leave request?"
      body={withdrawal?.body}
      confirmLabel="Withdraw request"
      cancelLabel="Keep request"
      busyLabel="Withdrawing request…"
      busy={busy}
      onClose={() => setWithdrawal(null)}
      onConfirm={() => {
        if (!withdrawal) return;
        setWithdrawal(null);
        void mutate(() => decideWorkforceLeave(withdrawal.id, 'CANCELLED', 'Cancelled by worker'));
      }}
    />
    <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
      <DialogTitle>Request leave</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} pt={0.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography color="text.secondary" variant="body2">Enter both times in the selected pharmacy’s local time.</Typography>
          <FormControl><InputLabel id="my-leave-pharmacy-label">Pharmacy</InputLabel><Select labelId="my-leave-pharmacy-label" label="Pharmacy" value={form.membership_id} onChange={e=>setForm(f=>({...f,membership_id:String(e.target.value)}))}>{memberships.map((m:any)=><MenuItem key={m.id} value={String(m.id)}>{m.pharmacy_name||m.pharmacy?.name||`Pharmacy #${m.pharmacy_id||m.pharmacy?.id}`}</MenuItem>)}</Select></FormControl>
          <FormControl>
            <InputLabel id="my-leave-type-label">Leave type</InputLabel>
            <Select labelId="my-leave-type-label" label="Leave type" value={form.leave_type} onChange={e => setForm(f => ({ ...f, leave_type: String(e.target.value) }))}>
              {WORKFORCE_LEAVE_TYPE_OPTIONS.map(({ value }) => <MenuItem key={value} value={value}>{leaveTypeName(value)}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField type="datetime-local" label="Start" InputLabelProps={{shrink:true}} value={form.start_at} onChange={e=>setForm(f=>({...f,start_at:e.target.value}))}/>
          <TextField type="datetime-local" label="End" InputLabelProps={{shrink:true}} value={form.end_at} onChange={e=>setForm(f=>({...f,end_at:e.target.value}))}/>
          <TextField multiline minRows={2} label="Note" value={form.note} onChange={e=>setForm(f=>({...f,note:e.target.value}))}/>
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={()=>setOpen(false)}>Cancel</Button><Button variant="contained" disabled={busy||!form.membership_id||!form.start_at||!form.end_at} onClick={submit}>Submit</Button></DialogActions>
    </Dialog>
  </Container>;
}
