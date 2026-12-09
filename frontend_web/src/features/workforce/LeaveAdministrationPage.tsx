import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Container, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { workforce, canAdministerLeave, clearLeaveCommandSessions, createLeaveAdministrationWorkspace,
  defaultLeaveAdminForm, leaveAdminFields, leaveAdministrationError, leaveBalanceQuantity, pendingLeaveCommandLines, LEAVE_ADMIN_ACTIONS,
  type LeaveAdministrationCommandKind, type LeaveAdministrationScope, type LeaveAdminForm,
  type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { LeaveBalanceAccounts } from './LeaveBalanceSummary';
import { bindWebLeavePending, getSessionGeneration } from './leavePending';

const recoveryAction = {
  minHeight: 44, textAlign: 'left',
  '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 },
};

export default function LeaveAdministrationPage() {
  const { user } = useAuth();
  const accountKey = user ? `${user.id ?? user.email ?? ''}:${getSessionGeneration()}` : '';
  useEffect(() => { if (!accountKey) clearLeaveCommandSessions(); }, [accountKey]);
  return accountKey ? <LeaveAccount key={accountKey} accountKey={accountKey} accountId={Number(user?.id)} />
    : <Container><Alert severity="info">Sign in to review your leave balances.</Alert></Container>;
}

function LeaveAccount({ accountKey, accountId }: { accountKey: string; accountId: number }) {
  const authGeneration = useRef(getSessionGeneration());
  const [scopes, setScopes] = useState<LeaveAdministrationScope[]>([]);
  const [own, setOwn] = useState<WorkforceLeaveBalanceAccount[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [scopeFailure, setScopeFailure] = useState<{ after?: number; denied: boolean } | null>(null);
  const [ownFailed, setOwnFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const updateBlocked = useCallback((value: boolean) => setBlocked(value), []);
  const mounted = useRef(true), generation = useRef(0);
  useEffect(() => () => { mounted.current = false; generation.current += 1; }, []);
  const load = useCallback(async (after?: number) => {
    if (getSessionGeneration() !== authGeneration.current) return;
    const current = ++generation.current;
    setLoading(true); setScopeFailure(null); setOwnFailed(false);
    const [scopeRead, ownRead] = await Promise.allSettled([workforce.getLeaveAdministrationScopes(after), workforce.listLeaveBalances()]);
    if (!mounted.current || current !== generation.current || getSessionGeneration() !== authGeneration.current) return;
    if (scopeRead.status === 'fulfilled' && Array.isArray(scopeRead.value?.pharmacies)) {
      const { pharmacies, next_cursor } = scopeRead.value;
      setScopes(previous => after !== undefined ? [...previous, ...pharmacies] : pharmacies);
      setNext(next_cursor ?? null);
      setSelected(previous => (after !== undefined && previous !== null) || pharmacies.some(pharmacy => pharmacy.id === previous)
        ? previous : pharmacies[0]?.id ?? null);
    } else {
      const failure = scopeRead.status === 'rejected' ? scopeRead.reason as { status?: number } | null : null;
      const denied = failure?.status === 401 || failure?.status === 403;
      if (after === undefined || denied) {
        setScopes([]); setNext(null);
      }
      setScopeFailure({ after, denied });
    }
    if (ownRead.status === 'fulfilled' && Array.isArray(ownRead.value)) setOwn(ownRead.value);
    else { setOwn([]); setOwnFailed(true); }
    setLoading(false);
  }, []);
  useEffect(() => { mounted.current = true; void load(); }, [load]);
  return <Container maxWidth="lg" sx={{ py: 3 }}><Stack spacing={3}>
    <Box><Typography variant="h4">Leave balances</Typography>
      <Typography color="text.secondary">Certified balances, ordinary hours and leave commitments. Payroll connection is optional.</Typography></Box>
    <Paper variant="outlined" sx={{ p: 2 }}><Typography variant="h6">My recorded entitlement</Typography>
      {ownFailed ? <Alert severity="error"><Stack alignItems="flex-start" spacing={0.5}>
        <Typography variant="body2">We couldn’t load your own recorded balances.</Typography>
        <Button disabled={loading || blocked} sx={{ ...recoveryAction, whiteSpace: 'nowrap' }} aria-label="Try again: load my balances" onClick={() => void load()}>Try again</Button>
      </Stack></Alert> : <LeaveBalanceAccounts accounts={own} loading={loading} disabled={blocked} onRefresh={() => void load()} />}
      <Button component={RouterLink} to="/dashboard/my-leave">Open my leave requests</Button>
    </Paper>
    <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
      <Typography variant="h6">Pharmacy administration</Typography>
      <Typography variant="body2">Only the pharmacy owner and explicitly designated leave administrators can manage these records. The server supplies your authorized pharmacy list.</Typography>
      {scopeFailure && <Alert severity="error"><Stack alignItems="flex-start" spacing={0.5}>
        <Typography variant="body2">{scopeFailure.denied
          ? 'Your current account can’t open pharmacy leave administration.'
          : scopeFailure.after === undefined ? 'We couldn’t check pharmacy access.'
            : 'We couldn’t load more authorised pharmacies.'}</Typography>
        {scopeFailure.denied
          ? <Button component={RouterLink} to="/dashboard/my-leave" sx={recoveryAction}>Open my leave requests</Button>
          : <Button disabled={loading || blocked} sx={{ ...recoveryAction, whiteSpace: 'nowrap' }} aria-label="Try again: check pharmacy access" onClick={() => void load(scopeFailure.after)}>Try again</Button>}
      </Stack></Alert>}
      {scopes.length ? <TextField select label="Authorized pharmacy" value={selected ?? ''} disabled={loading || blocked}
        onChange={event => { if (!loading && !blocked) setSelected(Number(event.target.value)); }}>
        {scopes.map(scope => <MenuItem key={scope.id} value={scope.id}>{scope.name}</MenuItem>)}
      </TextField> : !loading && !scopeFailure && <Alert severity="info">No pharmacy currently authorizes leave administration for this account.{!ownFailed && ' Your own recorded balances remain available above.'}</Alert>}
      {next !== null && !scopeFailure && <Button disabled={loading || blocked} onClick={() => void load(next)}>Load more authorized pharmacies</Button>}
    </Stack></Paper>
    {selected && scopes.some(scope => scope.id === selected) && <LeavePharmacy key={`${accountKey}:${selected}`}
      accountKey={accountKey} accountId={accountId} pharmacyId={selected} onBlocked={updateBlocked} scopeChecking={loading} />}
  </Stack></Container>;
}

function LeavePharmacy({ accountKey, accountId, pharmacyId, onBlocked, scopeChecking }: { accountKey: string; accountId: number; pharmacyId: number; onBlocked: (value: boolean) => void; scopeChecking: boolean }) {
  const [sessionGeneration] = useState(getSessionGeneration);
  const [workspace] = useState(() => {
    const storage = bindWebLeavePending(accountId, pharmacyId, () => getSessionGeneration() === sessionGeneration);
    return createLeaveAdministrationWorkspace(accountKey, pharmacyId, workforce,
      { isCurrent: storage.isCurrent, storage });
  });
  const [view, setView] = useState(workspace.snapshot);
  const [kind, setKind] = useState<LeaveAdministrationCommandKind>('policies');
  const [form, setForm] = useState<LeaveAdminForm>({});
  const [exportError, setExportError] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const stop = workspace.subscribe(setView); void workspace.load();
    return () => { mounted.current = false; stop(); onBlocked(false); };
  }, [workspace, onBlocked]);
  useEffect(() => { onBlocked(view.busy || view.pending); }, [view.busy, view.pending, onBlocked]);
  useEffect(() => {
    if (view.data && !view.pending) {
      setForm(defaultLeaveAdminForm(view.data));
      setKind(previous => canAdministerLeave(view.data!, previous) ? previous
        : LEAVE_ADMIN_ACTIONS.find(action => canAdministerLeave(view.data!, action.value))?.value ?? 'policies');
    }
  }, [view.data, view.pending]);
  const data = view.data;
  const disabled = scopeChecking || view.loading || view.busy || view.pending || Boolean(view.preview);
  const change = (name: string, value: string) => {
    if (disabled) return;
    setForm(previous => ({ ...previous, [name]: value,
      ...(name !== 'confirm_staffing' ? { confirm_staffing: '' } : {}),
      ...(name !== 'confirm_dated' ? { confirm_dated: '' } : {}),
      ...(name === 'ordinary_source' ? { confirm_pattern: '' } : {}),
      ...(name === 'membership_id' ? { engagement_id: '', confirm_pattern: '' } : {}),
      ...(name === 'account_id' ? { leave_id: '' } : {}) }));
  };
  const exportCsv = async () => {
    const current = () => mounted.current && getSessionGeneration() === sessionGeneration;
    if (disabled || !current()) return;
    setExportError('');
    try {
      const { csv, filename } = await workforce.downloadLeaveLedgerCsv(pharmacyId);
      if (!current()) return;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
    } catch (error) { if (current()) setExportError(leaveAdministrationError(error)); }
  };
  return <Stack spacing={2}>
    {view.loading && <Typography role="status">Loading current certified leave records…</Typography>}
    {!data && view.error && <Alert severity="error" action={<Button onClick={() => void workspace.load()}>Retry</Button>}>{view.error}</Alert>}
    {view.pending && <Alert severity="warning">A submitted action has no confirmed result yet. Its exact request is retained for this account and pharmacy. Use Retry same action before editing or starting another operation.
      {pendingLeaveCommandLines(view.pendingCommand, data).map(line => <Typography key={line} variant="body2">{line}</Typography>)}
      <Button disabled={view.busy} onClick={() => void workspace.retry()}>Retry same action</Button></Alert>}
    {data && <>
      <Typography variant="h5">{data.pharmacy_name}</Typography>
      <Typography variant="body2">Pharmacy time zone: {data.timezone}. Record dates with their explicit offset. Empty balances mean uninitialized; a certified zero is shown as zero.</Typography>
      {data.next_membership_cursor !== null && <Alert severity="info">Showing a bounded employee page. Finish the current action before moving to another page.</Alert>}
      <Stack direction="row" spacing={1}>
        <Button disabled={disabled} onClick={() => void workspace.load({})}>First employee page</Button>
        {data.next_membership_cursor !== null && <Button disabled={disabled} onClick={() => void workspace.load({ after_membership_id: data.next_membership_cursor! })}>Next employee page</Button>}
      </Stack>
      <LeaveBalanceAccounts accounts={data.accounts} loading={view.loading} disabled={disabled} manager onRefresh={() => void workspace.load()} />
      <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1}>
        <Typography variant="h6">Certified employment and sources</Typography>
        {!data.certifications.length && <Typography>No employee's coverage and ordinary hours have been certified on this page.</Typography>}
        {data.certifications.map(row => <Box key={row.id}>
          <Typography fontWeight={600}>{data.memberships.find(member => member.id === row.membership_id)?.name} · revision {row.version}</Typography>
          <Typography variant="body2">{row.coverage.instrument.replace(/_/g, ' ')} · {row.effective_from} to {row.effective_to || 'ongoing'} · annual {row.coverage.annual_weeks} ordinary weeks; shared personal/carer {row.coverage.personal_weeks} ordinary weeks.</Typography>
          <Typography variant="body2">{'mode' in row.ordinary_schedule ? 'Only separately certified dates supply ordinary hours.' : `Complete ${row.ordinary_schedule.cycle_days}-day cycle from ${row.ordinary_schedule.anchor_date}.`} Evidence: {row.source_reference}</Typography>
        </Box>)}
        {data.dated_hours?.map(row => <Typography key={row.id} variant="body2">Employee #{row.membership_id}: dated ordinary hours {row.start_date} to {row.end_date} · revision {row.version}. Evidence: {row.source_reference}</Typography>)}
        {data.sources.map(row => <Typography key={row.id} variant="body2">Account #{row.account_id}: {row.mode === 'STANDALONE' ? 'Standalone accrual' : 'External certified source'} · cutover {row.cutover_at} · revision {row.version}.</Typography>)}
        {data.accrual_reviews?.map(row => row.status === 'REVIEW_REQUIRED'
          ? <Alert key={row.id} severity="warning">Account #{row.account_id} requires review: {row.detail} {row.entry_id ? `Earned credit was retained as entry #${row.entry_id}.` : 'No guessed accrual was posted.'}</Alert>
          : <Typography key={row.id} variant="body2">Account #{row.account_id}: {row.status === 'EXTERNAL' ? 'External source; automatic accrual disabled' : `Completed service reviewed through ${row.through}`}.</Typography>)}
        {!!data.accounts.length && !data.sources.length && <Alert severity="warning">Select the explicit balance source after certifying openings. No accrual source is assumed.</Alert>}
      </Stack></Paper>
      {data.can_designate_administrators && <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1}>
        <Typography variant="h6">Administrator designation history</Typography>
        {data.administrator_history?.map(row => <Typography key={row.id} variant="body2">Account #{row.user_id} · revision {row.version} · {row.enabled ? row.operations.join(', ') : 'Revoked'} · {row.reason}</Typography>)}
        {data.next_grant_cursor && <Button disabled={disabled} onClick={() => void workspace.load({ before_grant_id: data.next_grant_cursor! })}>Earlier designation history</Button>}
        {data.next_administrator_cursor && <Button disabled={disabled} onClick={() => void workspace.load({ after_admin_user_id: data.next_administrator_cursor! })}>More existing pharmacy administrators</Button>}
      </Stack></Paper>}
      {LEAVE_ADMIN_ACTIONS.some(action => canAdministerLeave(data, action.value)) && <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
        <Typography variant="h6">Record a leave operation</Typography>
        <TextField select label="Leave operation" value={kind} disabled={disabled} onChange={event => {
          if (disabled) return; setKind(event.target.value as LeaveAdministrationCommandKind); setForm(defaultLeaveAdminForm(data));
        }}>{LEAVE_ADMIN_ACTIONS.filter(action => canAdministerLeave(data, action.value)).map(action => <MenuItem key={action.value} value={action.value}>{action.label}</MenuItem>)}</TextField>
        <Typography variant="body2">{LEAVE_ADMIN_ACTIONS.find(action => action.value === kind)?.description}</Typography>
        {kind === 'certifications' && !data.engagements.length && <Alert severity="info">Create the authoritative dated employment engagement before certifying leave hours. Payroll setup is optional.</Alert>}
        {leaveAdminFields(kind, data, form).map(field => <TextField key={field.name} label={field.label}
          value={form[field.name] ?? ''} select={Boolean(field.options)} multiline={!field.options && field.multiline}
          minRows={field.multiline ? 3 : undefined} helperText={field.help} disabled={disabled}
          onChange={event => change(field.name, event.target.value)}>
          {field.options?.map(option => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
        </TextField>)}
        {view.preview && <Box><Typography fontWeight={700}>Review the exact certified opening batch</Typography>
          <Typography variant="body2">Source: {view.preview.request.source_reference}. Cutover: {view.preview.request.cutover_policy}.</Typography>
          {view.preview.request.rows.map(row => <Typography key={`${row.membership_id}:${row.account_code}`} variant="body2">
            {data.memberships.find(member => member.id === row.membership_id)?.name} (#{row.membership_id}) · {row.account_code} · {leaveBalanceQuantity(row.quantity, row.unit)} · as of {row.as_of}
          </Typography>)}
          <Button disabled={view.busy || view.pending} onClick={() => void workspace.confirmOpening()}>Confirm certified openings</Button>
          <Button disabled={view.busy || view.pending} onClick={() => workspace.discardPreview()}>Edit preview</Button>
        </Box>}
        {view.error && <Alert severity="error">{view.error}</Alert>}
        {view.notice && <Alert severity="success">{view.notice}</Alert>}
        {!view.preview && <Button variant="contained" disabled={disabled} onClick={() => kind === 'opening-import'
          ? void workspace.previewOpening(form) : void workspace.submit(kind, form)}>
          {kind === 'opening-import' ? 'Preview certified openings' : 'Record operation'}
        </Button>}
      </Stack></Paper>}
      {data.capabilities.includes('READ_BALANCES') && <Button disabled={disabled} onClick={() => void exportCsv()}>Download complete leave ledger CSV</Button>}
      {view.error && !LEAVE_ADMIN_ACTIONS.some(action => canAdministerLeave(data, action.value)) && <Alert severity="error">{view.error}</Alert>}
      {exportError && <Alert severity="error">{exportError}</Alert>}
    </>}
  </Stack>;
}
