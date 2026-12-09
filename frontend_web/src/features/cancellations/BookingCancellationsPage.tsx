import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, CircularProgress, Container, Divider, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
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
  return <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }}><Stack spacing={3}>
    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', sm: 'center' }} gap={2}>
      <Typography component="h1" variant="h4">{reporting ? `Report a no-show · Posting #${filters.shift_id}` : 'Cancellations and incidents'}</Typography>
      <Button variant="outlined" disabled={busy} onClick={() => void controller.current?.load()}>Refresh current bookings</Button>
    </Stack>
    {reporting ? <Typography>You can report a no-show from the booked start time. A missing clock-in does not establish that the worker was absent. Report only after checking what happened.</Typography> : <>
      <Typography>Review confirmed posted work, the fee preview and each party's choices. Ordinary internal roster assignments stay in the roster.</Typography>
      <Typography variant="body2">Workers are not charged monetary cancellation penalties. Pharmacy-initiated cancellations may require cancellation pay to the worker; the current preview shows the approved amount.</Typography>
    </>}
    {caseId && <Button component={Link} to="/dashboard/booking-cancellations" sx={{ alignSelf: 'flex-start' }}>Review all my cases and bookings</Button>}
    {!online && <Alert severity="warning">You are offline. Existing information may be out of date. Reconnect before refreshing or confirming an action.</Alert>}
    {state.loading && <Stack direction="row" spacing={1} alignItems="center"><CircularProgress size={24} /><Typography role="status">Loading current bookings and cases…</Typography></Stack>}
    {state.slow && <Alert severity="info" role="status">This is taking longer than usual. Keep this page open while we confirm the result.</Alert>}
    {state.error && <Alert severity="error">{state.error}</Alert>}
    {state.success && <Alert severity="success" role="status">{state.success}</Alert>}
    {state.data && <>
      <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={1}>
        <Typography component="h2" variant="h6">My public-booking reliability</Typography>
        <Typography>{state.data.reliability.qualifying_incidents} reviewed qualifying incidents in six months. {state.data.reliability.pending_reviews} pending reviews.</Typography>
        {state.data.reliability.warning_active ? <Alert severity="warning">A reliability warning is active.{state.data.reliability.clears_at ? ` It clears after an incident-free period ending ${instant(state.data.reliability.clears_at)}.` : ''}</Alert> : <Typography>No active reliability warning.</Typography>}
        <Typography variant="body2">Three qualifying public-booking incidents within six months trigger a warning. A warning clears after six months without another qualifying incident. Ratings remain separate.</Typography>
      </Stack></Paper>
      <TextField label="Search current bookings and cases" value={search} onChange={event => setSearch(event.target.value)} helperText="Search by pharmacy, worker, posting reference or case reason." />
      {!state.data.bookings.length && !state.data.cases.length && <Alert severity="info">You have no confirmed posted work or cancellation cases to review.</Alert>}
      {caseId && !state.data.cases.some(row => row.id === caseId) && <Alert severity="warning">This case is unavailable to your current account. Refresh your access or return to your own cases.</Alert>}
      {query && !bookings.length && !cases.length && <Alert severity="info" role="status">No results match this search. Clear it to review your current work.</Alert>}
      {!caseId && <>
        <Typography component="h2" variant="h5">Confirmed work</Typography>
        {!bookings.length && <Typography>{reporting ? 'No confirmed work on this posting is currently eligible for a no-show report. Refresh when the booked shift starts.' : 'No posted occurrences are currently available for cancellation or a no-show report.'}</Typography>}
        {[...groups.entries()].map(([key, rows]) => {
          const first = rows[0];
          return <Paper key={key} variant="outlined" sx={{ p: 2 }}><Stack spacing={1}>
            <Typography component="h3" variant="h6">{first.pharmacy_name || `Pharmacy ${first.pharmacy_id}`} · {first.worker_name || `Worker ${first.worker_id}`}</Typography>
            <Typography variant="body2">Posting {first.shift_id}. Select occurrences for one worker on one posting.</Typography>
            {rows.map(row => <FormControlLabel key={row.assignment_id} control={<Checkbox checked={state.selected.includes(row.assignment_id)} disabled={busy}
              onChange={(_, checked) => controller.current?.select(checked ? [...state.selected, row.assignment_id] : state.selected.filter(id => id !== row.assignment_id))} />}
              label={`${occurrenceLabel(row)}${row.booking_kind === 'OWN_TEAM_POSTING' ? ' · Own-team posted work' : ''}${!row.can_cancel && row.can_report_no_show ? ' · No-show report only' : ''}`} />)}
          </Stack></Paper>;
        })}
        {!!state.selected.length && <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}><Stack spacing={2}>
          <Typography component="h3" variant="h6">Review the selected work</Typography>
          {!reporting && <><FormControl component="fieldset" disabled={busy}><FormLabel component="legend">Acting as</FormLabel><RadioGroup row value={state.party} onChange={(_, value) => controller.current?.setParty(value as CancellationParty)}>
            {parties.map(party => <FormControlLabel key={party} value={party} control={<Radio />} label={party === 'worker' ? 'Booked worker' : 'Pharmacy'} />)}
          </RadioGroup></FormControl>
          <FormControl component="fieldset" disabled={busy}><FormLabel component="legend">Action</FormLabel><RadioGroup value={state.kind} onChange={(_, value) => controller.current?.setKind(value as CancellationKind)}>
            <FormControlLabel value="cancel" control={<Radio />} label={state.party === 'worker' ? 'Request cancellation of these occurrences' : 'Cancel these occurrences'} />
            <FormControlLabel value="mutual" control={<Radio />} label="Propose mutual cancellation — the other party must agree" />
            {state.party === 'pharmacy' && <FormControlLabel value="no_show" control={<Radio />} label="Report a no-show — the worker has 48 hours to respond" />}
          </RadioGroup></FormControl></>}
          <TextField label="Reason shared with the other party and support" required multiline minRows={3} value={state.reason} disabled={busy} onChange={event => controller.current?.setReason(event.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
          <Button variant="outlined" disabled={busy} onClick={() => void controller.current?.previewSelection()}>{reporting ? 'Review no-show report' : 'Review current fee preview'}</Button>
          {state.preview && <Stack spacing={1}>
            <Typography component="h4" variant="h6">Cancellation pay: {money(state.preview.fee_amount)}</Typography>
            {state.preview.occurrences.map(row => <Typography key={row.assignment_id}>{occurrenceLabel(row)} · {row.fee_percent}% · {money(row.fee_amount)}</Typography>)}
            <Typography>{Number(state.preview.fee_amount) > 0 ? `Payable to the ${state.preview.fee_recipient}.` : 'No cancellation payment applies to this selection.'}{user?.id !== state.preview.worker_id && ' Platform refunds are reviewed separately.'} No super is added.</Typography>
            <Typography>{state.kind === 'mutual' ? 'This records a proposal. Work stays confirmed until both parties explicitly agree.' : state.kind === 'no_show' ? 'This records a report, not an immediate fee or incident finding. Releasing work for cover requires a separate explicit action.'
              : state.preview.manager_approval_required ? 'This sends a cancellation request. Your booking remains confirmed until the pharmacy manager approves it. Waiting does not automatically cancel the booking.'
              : 'Confirming cancels only the selected occurrences and preserves their booking and financial history.'}</Typography>
            {state.preview.manager_approval_required && state.preview.approval_mode === 'urgent' && <Alert severity="warning">This is an urgent request. Contact the pharmacy promptly; the manager must still review it.</Alert>}
            <Button variant="contained" disabled={busy || !state.reason.trim()} onClick={() => void controller.current?.confirmCancellation()}>{state.preview.manager_approval_required && state.kind === 'cancel' ? 'Send reviewed cancellation request' : `Confirm reviewed ${state.kind === 'mutual' ? 'proposal' : state.kind === 'no_show' ? 'report' : 'cancellation'}`}</Button>
          </Stack>}
        </Stack></Paper>}
      </>}
      <Divider /><Typography component="h2" variant="h5">Cases and decisions</Typography>
      {!state.data.cases.length && <Typography>No cancellation case has been recorded for your current access.</Typography>}
      {controller.current && cases.map(item => <CancellationCaseCard key={`${item.id}:${item.actions.slice(-1)[0]?.id ?? ''}:${item.state}`} item={item} controller={controller.current!} busy={busy} />)}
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
