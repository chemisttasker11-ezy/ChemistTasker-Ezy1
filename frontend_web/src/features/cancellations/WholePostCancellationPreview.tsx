import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import {
  fetchWholePostCancellationPreview,
  type Shift,
  type WholePostCancellationPreview as Preview,
  type WholePostPreviewDate,
} from '@chemisttasker/shared-core';
import { useLocation } from 'react-router-dom';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
const dateLabel = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const money = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
const rowReasons: Record<string, string> = {
  existing_case: 'A cancellation case already exists',
  own_booking: 'This is your own booking',
  unsupported_booking: 'This booking cannot be handled here',
  booking_review_required: 'This booking needs a separate review',
};
const positiveId = (value: number | null | undefined): value is number => value != null && Number.isSafeInteger(value) && value > 0;
const dateText = (day: string) => {
  const value = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day ? dateLabel.format(value) : 'Date unavailable';
};
const clock = (value: unknown) => typeof value === 'string' && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : 'Time unavailable';
const currency = (value: string) => typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value) && Number.isFinite(Number(value)) ? money.format(Number(value)) : 'Unavailable';

function isPreview(value: Preview | null, shiftId: number, pharmacyId: number): value is Preview {
  // Do not turn an invalid/empty response into a reassuring empty preview.
  return value?.shift_id === shiftId
    && Array.isArray(value.worker_previews)
    && value.worker_previews.every(row => row?.shift_id === shiftId && row.pharmacy_id === pharmacyId
      && row.party === 'pharmacy' && row.kind === 'cancel'
      && positiveId(row.worker_id) && Array.isArray(row.occurrences) && row.occurrences.length > 0
      && row.occurrences.every(date => positiveId(date?.assignment_id) && typeof date.date === 'string'))
    && Array.isArray(value.unassigned_future_occurrences)
    && value.unassigned_future_occurrences.every(row => positiveId(row?.slot_id) && typeof row.date === 'string')
    && Array.isArray(value.checkout_review_occurrences)
    && value.checkout_review_occurrences.every(row => positiveId(row?.slot_id) && typeof row.date === 'string')
    && Array.isArray(value.released_booking_occurrences)
    && value.released_booking_occurrences.every(row => positiveId(row?.assignment_id) && typeof row.date === 'string')
    && Array.isArray(value.blocked_assignments)
    && value.blocked_assignments.every(row => positiveId(row?.assignment_id) && typeof row.reason === 'string')
    && Array.isArray(value.completed_assignment_ids) && value.completed_assignment_ids.every(positiveId)
    && typeof value.has_offers_awaiting_payment === 'boolean';
}

export function WholePostCancellationPreview({ shift }: { shift: Shift }) {
  const { user, activePersona, activeAdminPharmacyId, hasCapability } = useAuth();
  const { selectedPharmacyId, workspace } = useWorkspace();
  const { pathname, search } = useLocation();
  const session = getSessionGeneration();
  const pharmacyId = shift.pharmacyDetail?.id ?? shift.pharmacyId ?? shift.pharmacy;
  const workspaceRoute = /^\/dashboard\/(owner|organization|admin\/([1-9]\d*))(?=\/|$)/.exec(pathname);
  const routeAdminSite = workspaceRoute?.[2] && Number(workspaceRoute[2]);
  const params = new URLSearchParams(search);
  const matchingQuery = ['pharmacy_id', 'pharmacy', 'pharmacyId'].every(key => {
    const ids = params.getAll(key);
    return ids.length === 0 || (ids.length === 1 && ids[0] === String(pharmacyId));
  });
  if (!positiveId(user?.id) || user.role === 'EXPLORER' || !positiveId(shift.id) || !positiveId(pharmacyId)
    || shift.postingState?.state === 'WITHDRAWN' || !workspaceRoute || !matchingQuery
    || (selectedPharmacyId != null && selectedPharmacyId !== pharmacyId)
    || (activePersona === 'admin' ? routeAdminSite !== pharmacyId || activeAdminPharmacyId !== pharmacyId : Boolean(routeAdminSite))
    || !hasCapability('MANAGE_ROSTER', pharmacyId)) return null;

  return <ScopedPreview key={JSON.stringify([user.id, activePersona, activeAdminPharmacyId, workspace, selectedPharmacyId, pathname, search, pharmacyId, shift.id, session])}
    shiftId={shift.id} pharmacyId={pharmacyId} session={session} />;
}

function ScopedPreview({ shiftId, pharmacyId, session }: { shiftId: number; pharmacyId: number; session: number }) {
  const titleId = useId();
  const [retired, setRetired] = useState(false);
  const [state, setState] = useState<{ status: 'closed' | 'loading' | 'error' | 'unavailable' }
    | { status: 'ready'; preview: Preview }>({ status: 'closed' });
  const active = useRef(false);
  const pending = useRef<AbortController | null>(null);

  const cancelRead = () => {
    const request = pending.current;
    pending.current = null;
    request?.abort();
  };
  useLayoutEffect(() => {
    active.current = true;
    const retire = () => {
      if (session === getSessionGeneration()) return;
      cancelRead();
      setState({ status: 'closed' });
      setRetired(true);
    };
    const unsubscribe = watchSession(retire);
    retire();
    return () => { active.current = false; cancelRead(); unsubscribe(); };
  }, [session]);

  const read = async () => {
    if (!active.current || session !== getSessionGeneration() || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    const current = () => active.current && pending.current === request && session === getSessionGeneration();
    setState({ status: 'loading' });
    try {
      const data = await fetchWholePostCancellationPreview(shiftId, { signal: request.signal, expectedSessionGeneration: session });
      if (!current()) return;
      setState(isPreview(data, shiftId, pharmacyId) ? { status: 'ready', preview: data } : { status: 'error' });
    } catch (failure) {
      if (!current()) return;
      const status = (failure as { status?: number } | null)?.status;
      setState({ status: status != null && [400, 401, 403, 404].includes(status) ? 'unavailable' : 'error' });
    } finally {
      if (pending.current === request) pending.current = null;
    }
  };

  if (retired || session !== getSessionGeneration()) return null;
  const close = () => { cancelRead(); setState({ status: 'closed' }); };
  return <>
    <Button variant="outlined" onClick={() => void read()} sx={{ minHeight: 44 }}>Preview whole-post cancellation</Button>
    <Dialog open={state.status !== 'closed'} onClose={close} fullWidth maxWidth="sm" aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Whole-post cancellation preview</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography>Review the dates and estimated worker pay before making any separate booking changes. This preview does not cancel anything, issue a refund or notify anyone.</Typography>
          {state.status === 'loading' && <Typography role="status">Loading the current post…</Typography>}
          {state.status === 'error' && <Alert severity="error">We couldn’t load this preview. Check your connection and try again.</Alert>}
          {state.status === 'unavailable' && <Alert severity="warning">This post can’t be reviewed here. Refresh your shift list and check you’re in the right pharmacy.</Alert>}
          {state.status === 'ready' && <PreviewSummary preview={state.preview} />}
        </Stack>
      </DialogContent>
      <DialogActions>
        {state.status === 'error' && <Button onClick={() => void read()}>Try again</Button>}
        <Button onClick={close}>Close preview</Button>
      </DialogActions>
    </Dialog>
  </>;
}

function PreviewSummary({ preview }: { preview: Preview }) {
  const dates = (rows: WholePostPreviewDate[]) => rows.map(row => <li key={`${row.slot_id}:${row.date}`}>{dateText(row.date)} · {clock(row.start_at?.split('T')[1])}</li>);
  const heading = (label: string) => <Typography variant="subtitle1" component="h3" fontWeight={700}>{label}</Typography>;
  const {
    worker_previews: workers, unassigned_future_occurrences: openDates, checkout_review_occurrences: checkout,
    released_booking_occurrences: released, blocked_assignments: blocked, completed_assignment_ids: completed,
    has_offers_awaiting_payment: pending,
  } = preview;
  return <>
    <Alert severity="info">All dates and times use the pharmacy’s local time. Payment provider outcomes and platform booking-fee refunds are not checked here.</Alert>
    {!workers.length && !openDates.length && !checkout.length && !released.length && !blocked.length && !completed.length && !pending
      && <Typography>No dates or bookings were found for this review.</Typography>}
    {workers.length > 0 && <Stack spacing={1}>
      {heading('Current bookings')}
      {workers.map((worker, number) => <Stack key={worker.worker_id} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
        <Typography fontWeight={650}>Worker {number + 1} · Estimated cancellation pay: {currency(worker.fee_amount)}</Typography>
        <Typography component="ul" variant="body2" sx={{ pl: 3, my: 0.5 }}>
          {worker.occurrences.map(row => {
            const endDay = row.end_at?.split('T')[0];
            return <li key={row.assignment_id}>{dateText(row.date)} · {clock(row.start_time)} to {clock(row.end_time)}
              {endDay && endDay !== row.date ? ` on ${dateText(endDay)}` : ''}
              {row.booking_kind === 'OWN_TEAM_POSTING' ? ' · Own-team booking' : ` · ${currency(row.fee_amount)}`}
            </li>;
          })}
        </Typography>
      </Stack>)}
    </Stack>}
    {openDates.length > 0 && <div>{heading('Open future dates')}<Typography component="ul" variant="body2" sx={{ pl: 3, my: 0.5 }}>{dates(openDates)}</Typography></div>}
    {(checkout.length > 0 || pending) && <div>{heading('Offers or dates that need payment review')}
      {pending && <Typography variant="body2">At least one offer is awaiting payment. Its outcome is not confirmed here.</Typography>}
      {checkout.length > 0 && <Typography component="ul" variant="body2" sx={{ pl: 3, my: 0.5 }}>{dates(checkout)}</Typography>}
    </div>}
    {released.length > 0 && <div>{heading('Previously released bookings')}
      <Typography component="ul" variant="body2" sx={{ pl: 3, my: 0.5 }}>{released.map(row => <li key={row.assignment_id}>{dateText(row.date)}</li>)}</Typography>
    </div>}
    {blocked.length > 0 && <div>{heading('Bookings that need a separate review')}
      <Typography component="ul" variant="body2" sx={{ pl: 3, my: 0.5 }}>{blocked.map(row => <li key={row.assignment_id}>Booking #{row.assignment_id} · {Object.prototype.hasOwnProperty.call(rowReasons, row.reason) ? rowReasons[row.reason] : 'Review required'}</li>)}</Typography>
    </div>}
    {completed.length > 0 && <div>{heading('Completed bookings')}
      <Typography variant="body2">{completed.length} {completed.length === 1 ? 'booking cannot' : 'bookings cannot'} be cancelled here.</Typography>
    </div>}
  </>;
}
