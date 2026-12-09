import { useEffect, useId, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, Container, Divider, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { createCancellationController, initialCancellationState, type CancellationControllerState, type CancellationFilters, type CancellationKind, type CancellationParty, type CancellableBooking } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import CancellationCaseCard from './CancellationCaseCard';
import useConnection from './useConnection';
import { cancellationFilters, caseIdPattern } from './links';
import { money, occurrenceLabel, instant } from './presentation';

export function CancellationBoard({ filters, caseId, generation }: { filters: CancellationFilters; caseId?: string; generation: number }) {
  const { user } = useAuth();
  const [state, setState] = useState<CancellationControllerState>(initialCancellationState);
  const [search, setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement | null>(null);
  const previewHeading = useRef<HTMLHeadingElement | null>(null);
  const reviewId = useId();
  const { online, connected } = useConnection();
  const active = useRef(false);
  const controller = useRef<ReturnType<typeof createCancellationController> | null>(null);
  useEffect(() => {
    active.current = true;
    const control = createCancellationController({ isCurrent: () => active.current && generation === getSessionGeneration(),
      isOnline: () => connected.current, newRequestKey: () => crypto.randomUUID(), onChange: setState, filters });
    controller.current = control;
    void control.load();
    return () => { active.current = false; control.dispose(); controller.current = null; };
  }, [generation, filters.pharmacy_id, filters.worker_id, filters.shift_id, filters.intent, connected]);
  useEffect(() => {
    if (state.preview) previewHeading.current?.focus();
  }, [state.preview]);
  const busy = state.busy || !online;
  const reporting = filters.intent === 'report_no_show';
  const query = search.trim().toLocaleLowerCase();
  const matches = (row: { shift_id: number | null; worker_id: number | null; pharmacy_id: number | null; pharmacy_name?: string; worker_name?: string; reason?: string }) =>
    !query || [row.pharmacy_name, row.worker_name, row.reason, row.shift_id, row.worker_id, row.pharmacy_id].some(value => String(value ?? '').toLocaleLowerCase().includes(query));
  const bookings = (state.data?.bookings ?? []).filter(row => matches(row) && (!reporting || (row.shift_id === filters.shift_id && row.can_report_no_show)));
  const groups = new Map<string, CancellableBooking[]>();
  for (const row of bookings) { const key = `${row.shift_id}:${row.worker_id}`; groups.set(key, [...(groups.get(key) ?? []), row]); }
  const cases = (state.data?.cases ?? []).filter(row => (!caseId || row.id === caseId) && matches(row));
  const selected = (state.data?.bookings ?? []).filter(row => state.selected.includes(row.assignment_id));
  const parties: CancellationParty[] = selected.length ? ['worker', 'pharmacy'].filter(party => selected.every(row => row.parties.includes(party as CancellationParty))) as CancellationParty[] : [];
  const showDecisionControls = !caseId && Boolean(state.data && selected.length);
  const immediateCancellation = state.kind === 'cancel' && state.preview && !state.preview.manager_approval_required;
  return <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }}><Stack spacing={3}>
    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', sm: 'center' }} gap={2}>
      <Typography component="h1" variant="h4" sx={{ overflowWrap: 'anywhere' }}>{reporting ? `Report a no-show · Posting #${filters.shift_id}` : 'Cancellations and incidents'}</Typography>
      <Button variant="outlined" sx={{ minHeight: 44, flexShrink: 0 }} disabled={busy} onClick={() => void controller.current?.load()}>Refresh current bookings</Button>
    </Stack>
    {reporting ? <Typography>You can report a no-show from the booked start time. A missing clock-in does not establish that the worker was absent. Report only after checking what happened.</Typography> : <>
      <Typography sx={{ maxWidth: '68ch' }}>Choose the booked dates you need to change and review what will happen before you submit. Internal roster shifts are managed in the roster.</Typography>
    </>}
    {caseId && <Button component={Link} to="/dashboard/booking-cancellations" sx={{ alignSelf: 'flex-start' }}>Review all my cases and bookings</Button>}
    {!online && <Alert severity="warning">You are offline. Existing information may be out of date. Reconnect before refreshing or confirming an action.</Alert>}
    {state.loading && <Stack direction="row" spacing={1} alignItems="center"><CircularProgress size={24} /><Typography role="status">Loading current bookings and cases…</Typography></Stack>}
    {state.slow && <Alert severity="info" role="status">This is taking longer than usual. Keep this page open while we confirm the result.</Alert>}
    {state.error && !showDecisionControls && <Alert severity="error">{state.error}</Alert>}
    {state.success && <Alert severity="success" role="status">{state.success}</Alert>}
    {state.data && <>
      {state.data.reliability.warning_active && <Alert severity="warning">A reliability warning is active.{state.data.reliability.clears_at ? ` It clears after an incident-free period ending ${instant(state.data.reliability.clears_at)}.` : ''}</Alert>}
      <TextField inputRef={searchInput} label="Search current bookings and cases" value={search} onChange={event => setSearch(event.target.value)} helperText="Search by pharmacy, worker, posting reference or case reason." />
      {!state.data.bookings.length && !state.data.cases.length && <Alert severity="info">You have no confirmed posted work or cancellation cases to review.</Alert>}
      {caseId && !state.data.cases.some(row => row.id === caseId) && <Alert severity="warning">This case is unavailable to your current account. Refresh your access or return to your own cases.</Alert>}
      {query && !bookings.length && !cases.length && <Alert severity="info" role="status"
        action={<Button color="inherit" size="small" sx={{ minHeight: 44 }} onClick={() => { setSearch(''); searchInput.current?.focus(); }}>Clear search</Button>}>
        No results match this search.
      </Alert>}
      {!caseId && <>
        <Typography component="h2" variant="h5">Confirmed work</Typography>
        {!bookings.length && <Typography>{reporting ? 'No confirmed work on this posting is currently eligible for a no-show report. Refresh when the booked shift starts.' : 'No posted occurrences are currently available for cancellation or a no-show report.'}</Typography>}
        {[...groups.entries()].map(([key, rows]) => {
          const first = rows[0];
          return <Paper key={key} variant="outlined" sx={{ p: { xs: 1.5, md: 2 }, borderRadius: '14px', overflowWrap: 'anywhere' }}><Stack spacing={1}>
            <Typography component="h3" variant="h6">{first.pharmacy_name || `Pharmacy ${first.pharmacy_id}`} · {first.worker_name || `Worker ${first.worker_id}`}</Typography>
            <Typography variant="body2" color="text.secondary">Posting {first.shift_id}. Select booked dates for one worker on this posting.</Typography>
            {rows.map(row => <FormControlLabel key={row.assignment_id} sx={{ minHeight: 44, mr: 0 }} control={<Checkbox checked={state.selected.includes(row.assignment_id)} disabled={busy}
              onChange={(_, checked) => controller.current?.select(checked ? [...state.selected, row.assignment_id] : state.selected.filter(id => id !== row.assignment_id))} />}
              label={`${occurrenceLabel(row)}${row.booking_kind === 'OWN_TEAM_POSTING' ? ' · Own-team posted work' : ''}${!row.can_cancel && row.can_report_no_show ? ' · No-show report only' : ''}`} />)}
          </Stack></Paper>;
        })}
        {showDecisionControls && <Paper component="section" aria-labelledby={`${reviewId}-heading`} variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: '14px' }}><Stack spacing={2}>
          <Box>
            <Typography component="h3" variant="h6" id={`${reviewId}-heading`}>Review the selected work</Typography>
            <Typography variant="body2" color="text.secondary">{selected.length} booked {selected.length === 1 ? 'date' : 'dates'} selected. Reviewing does not change the booking.</Typography>
          </Box>
          {!reporting && <><FormControl component="fieldset" disabled={busy}><FormLabel component="legend" id={`${reviewId}-party`}>Acting as</FormLabel><RadioGroup aria-labelledby={`${reviewId}-party`} row value={state.party} onChange={(_, value) => controller.current?.setParty(value as CancellationParty)}>
            {parties.map(party => <FormControlLabel key={party} sx={{ minHeight: 44 }} value={party} control={<Radio />} label={party === 'worker' ? 'Booked worker' : 'Pharmacy'} />)}
          </RadioGroup></FormControl>
          <FormControl component="fieldset" disabled={busy}><FormLabel component="legend" id={`${reviewId}-action`}>Action</FormLabel><RadioGroup aria-labelledby={`${reviewId}-action`} value={state.kind} onChange={(_, value) => controller.current?.setKind(value as CancellationKind)}>
            <FormControlLabel sx={{ minHeight: 44, mr: 0 }} value="cancel" control={<Radio />} label={state.party === 'worker' ? 'Request cancellation of these occurrences' : 'Cancel these occurrences'} />
            <FormControlLabel sx={{ minHeight: 44, mr: 0 }} value="mutual" control={<Radio />} label="Propose mutual cancellation — the other party must agree" />
            {state.party === 'pharmacy' && <FormControlLabel sx={{ minHeight: 44, mr: 0 }} value="no_show" control={<Radio />} label="Report a no-show — the worker has 48 hours to respond" />}
          </RadioGroup></FormControl></>}
          <Button variant="outlined" sx={{ minHeight: 44, alignSelf: { sm: 'flex-start' } }} disabled={busy} onClick={() => void controller.current?.previewSelection()}>{reporting ? 'Review no-show report' : 'Review current fee preview'}</Button>
          {state.preview && <Stack spacing={1.25} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: '12px', bgcolor: 'var(--ct-subtle-bg)', border: '1px solid var(--ct-border-color)' }}>
            <Typography component="h4" variant="h6" tabIndex={-1} ref={previewHeading}
              sx={{ scrollMarginTop: '96px', fontVariantNumeric: 'tabular-nums' }}>Cancellation pay: {money(state.preview.fee_amount)}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.25, display: 'grid', gap: .5 }}>
              {state.preview.occurrences.map(row => <Typography component="li" variant="body2" key={row.assignment_id}
                sx={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{occurrenceLabel(row)} · {row.fee_percent}% · {money(row.fee_amount)}</Typography>)}
            </Box>
            <Typography variant="body2">{Number(state.preview.fee_amount) > 0 ? `Payable to the ${state.preview.fee_recipient}.` : 'No cancellation payment applies to this selection.'}{user?.id !== state.preview.worker_id && ' Platform refunds are reviewed separately.'} No super is added.</Typography>
            <Divider />
            <Typography>{state.kind === 'mutual' ? 'This records a proposal. Work stays confirmed until both parties explicitly agree.' : state.kind === 'no_show' ? 'This records a report, not an immediate fee or incident finding. Releasing work for cover requires a separate explicit action.'
              : state.preview.manager_approval_required ? 'This sends a cancellation request. Your booking remains confirmed until the pharmacy manager approves it. Waiting does not automatically cancel the booking.'
              : 'Confirming cancels only the selected occurrences and preserves their booking and financial history.'}</Typography>
            {state.preview.manager_approval_required && state.preview.approval_mode === 'urgent' && <Alert severity="warning">This is an urgent request. Contact the pharmacy promptly; the manager must still review it.</Alert>}
          </Stack>}
          <TextField label="Reason for this decision" helperText="The other party and support can see this reason." required multiline minRows={3} value={state.reason} disabled={busy} onChange={event => controller.current?.setReason(event.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          {state.error && <Alert severity="error">{state.error}
            {state.preview && <Button color="inherit" sx={{ display: 'block', minHeight: 44, mt: .5 }} disabled={busy}
              onClick={() => void controller.current?.load()}>Check recorded result</Button>}
          </Alert>}
          {state.preview && <Button variant="contained" color={immediateCancellation ? 'error' : 'primary'}
            sx={{ minHeight: 44, alignSelf: { sm: 'flex-start' } }} disabled={busy || !state.reason.trim()}
            onClick={() => void controller.current?.confirmCancellation()}>{state.preview.manager_approval_required && state.kind === 'cancel' ? 'Send reviewed cancellation request' : `Confirm reviewed ${state.kind === 'mutual' ? 'proposal' : state.kind === 'no_show' ? 'report' : 'cancellation'}`}</Button>}
        </Stack></Paper>}
      </>}
      <Divider /><Typography component="h2" variant="h5">Cases and decisions</Typography>
      {!state.data.cases.length && <Typography>No cancellation case has been recorded for your current access.</Typography>}
      {controller.current && cases.map(item => <CancellationCaseCard key={`${item.id}:${item.actions.slice(-1)[0]?.id ?? ''}:${item.state}`}
        item={item} controller={controller.current!} busy={busy} invoiceTrail={caseId ? { caseId, filters } : undefined} />)}
      <Divider />
      <Stack spacing={.75} sx={{ maxWidth: '68ch' }}>
        <Typography component="h2" variant="h6">My public-booking reliability</Typography>
        <Typography variant="body2">{state.data.reliability.qualifying_incidents} reviewed qualifying incidents in six months. {state.data.reliability.pending_reviews} pending reviews.</Typography>
        {!state.data.reliability.warning_active && <Typography variant="body2">No active reliability warning.</Typography>}
        <Typography variant="body2" color="text.secondary">Three qualifying public-booking incidents within six months trigger a warning. A warning clears after six months without another qualifying incident. Ratings remain separate.</Typography>
        {!reporting && <Typography variant="body2" color="text.secondary">Workers are not charged monetary cancellation penalties. Pharmacy-initiated cancellations may require cancellation pay to the worker.</Typography>}
      </Stack>
    </>}
  </Stack></Container>;
}

export default function BookingCancellationsPage() {
  const { user, adminAssignments, activeAdminAssignmentId } = useAuth();
  const [params] = useSearchParams();
  const { caseId } = useParams<{ caseId?: string }>();
  const filters = cancellationFilters(params), generation = getSessionGeneration();
  if (!user) return <Container sx={{ py: 3 }}><Alert severity="info">Sign in to review your bookings and cases.</Alert></Container>;
  if (!filters || (caseId !== undefined && !caseIdPattern.test(caseId))) return <Container sx={{ py: 3 }}><Alert severity="error">This booking selection is invalid.</Alert><Button component={Link} to="/dashboard/booking-cancellations">Review my own bookings</Button></Container>;
  const authority = JSON.stringify([user.role, user.memberships, adminAssignments, activeAdminAssignmentId]);
  return <CancellationBoard key={`${user.id}:${generation}:${filters.pharmacy_id ?? ''}:${filters.worker_id ?? ''}:${filters.shift_id ?? ''}:${filters.intent ?? ''}:${caseId ?? ''}:${authority}`} filters={filters} caseId={caseId} generation={generation} />;
}
