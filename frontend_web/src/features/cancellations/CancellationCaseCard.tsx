import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Divider, FormControl, FormControlLabel, FormLabel, Paper, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import type { BookingCancellationCase, CancellationActionInput, CancellationController } from '@chemisttasker/shared-core';
import { cancellationCaseStatusLabel, formatPharmacyWallMinute, remainingWorkPreview } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import { publicSiteHomeUrl } from '../../components/PublicRouteBridge';
import { useAuth } from '../../contexts/AuthContext';
import { audienceLabels, humanize, instant, money, occurrenceLabel } from './presentation';
import { cancellationInvoicePath, referralPath, replacementReviewPath } from './links';

const labels: Partial<Record<CancellationActionInput['action'], string>> = {
  agree: 'Agree to mutual cancellation', decline: 'Decline mutual cancellation', response: 'Respond to no-show report',
  dispute: 'Dispute this cancellation', appeal: 'Appeal the decision', invoice: 'Prepare cancellation invoice',
  refund: 'Request platform refund', repost: 'Repost the cancelled work', release_no_show: 'Release no-show work for cover',
  waive_replacement: 'Accept replacement and waive consequences', decline_replacement: 'Decline suggested replacement',
  approve_worker: 'Approve worker cancellation', decline_worker: 'Decline worker cancellation',
  withdraw_worker: 'Withdraw cancellation request',
  prepare_remaining: 'Prepare remaining work for replacement',
};

export default function CancellationCaseCard({ item, controller, busy, invoiceTrail }: {
  item: BookingCancellationCase; controller: CancellationController; busy: boolean;
  invoiceTrail?: Parameters<typeof cancellationInvoicePath>[2];
}) {
  const { user } = useAuth();
  const bookedWorker = user?.id === item.worker_id;
  const [action, setAction] = useState<CancellationActionInput['action'] | null>(null);
  const [message, setMessage] = useState(''), [evidence, setEvidence] = useState('');
  const [attested, setAttested] = useState(false), [audience, setAudience] = useState(''), [notify, setNotify] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  const [remainingStart, setRemainingStart] = useState(''), [remainingBreak, setRemainingBreak] = useState('');
  const [formError, setFormError] = useState('');
  const pending = controller.getPendingAction(item.id);
  const blocked = busy || !!pending;
  const remainingZone = item.remaining_work?.timezone || item.snapshot.occurrences[0]?.timezone || '';
  const session = useRef(getSessionGeneration()).current;
  const authoritativeCase = useRef(item);
  authoritativeCase.current = item;
  useEffect(() => {
    const saved = controller.getPendingAction(item.id);
    if (saved) {
      setAction(saved.action); setMessage(saved.message || ''); setEvidence(saved.evidence || '');
      setAttested(saved.attested === true); setAudience(saved.target_visibility || ''); setNotify(saved.notify_matches === true);
      setRemainingStart(saved.remaining_start_at ? formatPharmacyWallMinute(saved.remaining_start_at, remainingZone) : '');
      setRemainingBreak(saved.remaining_unpaid_break_minutes === undefined ? '' : String(saved.remaining_unpaid_break_minutes));
      setFormError(''); return;
    }
    // A confirmed action returns a fresh authoritative case. Transport failures
    // leave the existing case unchanged, so its explanation and retry survive.
    setAction(null); setMessage(''); setEvidence(''); setAttested(false); setAudience(''); setNotify(false);
    setRemainingStart(''); setRemainingBreak(''); setFormError('');
  }, [item, controller, pending?.request_key, remainingZone]);
  const current = () => session === getSessionGeneration() && authoritativeCase.current === item;
  const editable = () => current() && !busy && !controller.getPendingAction(item.id);
  const isPharmacyCancellation = item.initiator === 'pharmacy' && item.kind === 'cancel';
  const cents = item.platform_booking_fee_refund_amount_cents;
  const refundAmount = isPharmacyCancellation && item.can_request_remedy && item.available_remedies.includes('refund')
    && typeof cents === 'number' && Number.isSafeInteger(cents) && cents > 0 ? money((cents / 100).toFixed(2)) : null;
  const remedies = item.available_remedies.filter(remedy => remedy !== 'refund' || !isPharmacyCancellation || refundAmount !== null);
  const needsEvidence = action === 'dispute' || action === 'appeal';
  const needsMessage = needsEvidence || action === 'response' || action === 'approve_worker' || action === 'decline_worker' || action === 'withdraw_worker';
  const needsAttestation = action === 'prepare_remaining' || action === 'release_no_show' || (action === 'approve_worker' && item.approval_requires_attestation);
  const remaining = remainingWorkPreview(item.remaining_work, remainingStart, remainingBreak);
  const ready = !!action && !busy && (pending ? pending.action === action : (!needsMessage || !!message.trim())
    && (!needsAttestation || attested) && (action !== 'repost' || item.repost_audiences.includes(audience))
    && (action !== 'refund' || !isPharmacyCancellation || refundAmount !== null)
    && (action !== 'prepare_remaining' || (item.can_prepare_remaining && !remaining.error)));
  const choose = (next: CancellationActionInput['action']) => {
    if (!editable()) return;
    setAction(next); setMessage(''); setEvidence(''); setAttested(false); setAudience(''); setNotify(false);
    setRemainingStart(''); setRemainingBreak(''); setFormError('');
  };
  const submit = async () => {
    if (!current() || !ready || !action) return;
    if (pending) { await controller.caseAction(item.id, pending); return; }
    const freshRemaining = remainingWorkPreview(item.remaining_work, remainingStart, remainingBreak);
    if (action === 'prepare_remaining' && freshRemaining.error) { setFormError(freshRemaining.error); return; }
    await controller.caseAction(item.id, { action, ...(needsMessage ? { message: message.trim() } : {}),
      ...(needsEvidence ? { evidence: evidence.trim() } : {}), ...(needsAttestation ? { attested: true } : {}),
      ...(action === 'prepare_remaining' ? { remaining_start_at: freshRemaining.startAt!, remaining_unpaid_break_minutes: freshRemaining.unpaidBreakMinutes! } : {}),
      ...(action === 'repost' ? { target_visibility: audience, notify_matches: audience === 'PLATFORM' && notify } : {}) });
  };
  const review = replacementReviewPath(item.replacement_review_url, item.shift_id, item.pharmacy_id);
  const referral = referralPath(item.referral_url);
  const shareUrl = referral ? new URL(referral, publicSiteHomeUrl()).href : '';
  const copy = async () => {
    if (!current() || busy || !shareUrl) return;
    try { await navigator.clipboard.writeText(shareUrl); if (current()) setShareStatus('Replacement invitation copied.'); }
    catch { if (current()) setShareStatus('Copy was unavailable. Select and copy the invitation below.'); }
  };
  const invoice = cancellationInvoicePath(item.invoice_id, item.invoice_workspace, invoiceTrail);
  return <Paper component="article" variant="outlined" sx={{ p: { xs: 2, md: 3 }, overflowWrap: 'anywhere' }}><Stack spacing={2}>
    <Typography variant="h6" component="h3">{item.pharmacy_name || 'Booking case'} · {humanize(item.kind)}</Typography>
    {item.worker_name && <Typography>{item.worker_name}</Typography>}
    <Typography>Status: {cancellationCaseStatusLabel(item.state)} · {item.snapshot.fee_recipient === 'worker' ? 'Worker cancellation pay' : 'Cancellation pay'}: {money(item.fee_amount)} ({humanize(item.fee_state)})</Typography>
    {item.state === 'awaiting_approval' && <Alert severity={item.snapshot.approval_mode === 'urgent' ? 'warning' : 'info'}>
      The cancellation request is awaiting the pharmacy manager's decision. The booking remains confirmed; submitting or waiting does not release the work.
      {item.snapshot.approval_mode === 'urgent' ? ' This is an urgent request. Contact the pharmacy promptly.' : ''}
    </Alert>}
    {item.snapshot.requested_at && <Typography>Cancellation requested: {instant(item.snapshot.requested_at)}</Typography>}
    {item.snapshot.manager_approved_at && <Typography>Manager approval recorded: {instant(item.snapshot.manager_approved_at)}</Typography>}
    {item.platform_remedy ? <Typography>Platform payment: {humanize(item.platform_remedy)}</Typography> : null}
    <Stack spacing={0.5}>{item.snapshot.occurrences.map(row => <Typography key={row.assignment_id}>{occurrenceLabel(row)}</Typography>)}</Stack>
    {item.replacement_occurrences?.map(row => <Typography key={row.id}>Replacement window: {instant(row.start_at, row.timezone)} – {instant(row.end_at, row.timezone)} ({row.timezone}). Unpaid break: {row.unpaid_break_minutes} minutes. The original accepted work remains in the case history.</Typography>)}
    <Typography sx={{ whiteSpace: 'pre-wrap' }}>Reason: {item.reason}</Typography>
    {item.response_due_at && <Typography>No-show response due: {instant(item.response_due_at)}</Typography>}
    {item.appeal_until && <Typography>Appeal deadline: {instant(item.appeal_until)}</Typography>}
    {item.support_due_at && <Typography>Support response due: {instant(item.support_due_at)}</Typography>}
    {item.resolution_summary && <Typography sx={{ whiteSpace: 'pre-wrap' }}>Decision: {item.resolution_summary}</Typography>}
    {item.snapshot.pill_return && <Typography>Pills returned: {item.snapshot.pill_return.returned}{item.snapshot.pill_return.review_required ? '. The remaining allocation needs support review.' : '.'}</Typography>}
    {(item.platform_remedy.includes('review') || item.fee_state === 'review') && <Alert severity="info">A financial review remains open.{!bookedWorker && ' This status does not confirm a refund or an amended invoice.'}</Alert>}
    <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}
      sx={{ '& > .MuiButton-root': { minHeight: 44, px: 2, border: '1px solid var(--ct-border-color)' } }}>
      {item.can_prepare_remaining && <Button disabled={blocked} onClick={() => choose('prepare_remaining')}>{labels.prepare_remaining}</Button>}
      {item.can_review_worker_request && <><Button disabled={blocked} onClick={() => choose('approve_worker')}>{labels.approve_worker}</Button><Button disabled={blocked} onClick={() => choose('decline_worker')}>{labels.decline_worker}</Button></>}
      {item.can_withdraw_worker_request && <Button disabled={blocked} onClick={() => choose('withdraw_worker')}>{labels.withdraw_worker}</Button>}
      {item.can_agree && <><Button disabled={blocked} onClick={() => choose('agree')}>{labels.agree}</Button><Button disabled={blocked} onClick={() => choose('decline')}>{labels.decline}</Button></>}
      {item.can_respond && <Button disabled={blocked} onClick={() => choose('response')}>{labels.response}</Button>}
      {item.can_dispute && <Button disabled={blocked} onClick={() => choose('dispute')}>{labels.dispute}</Button>}
      {item.can_appeal && <Button disabled={blocked} onClick={() => choose('appeal')}>{labels.appeal}</Button>}
      {item.can_release_no_show && <Button disabled={blocked} onClick={() => choose('release_no_show')}>{labels.release_no_show}</Button>}
      {item.can_invoice && <Button disabled={blocked} onClick={() => choose('invoice')}>{labels.invoice}</Button>}
      {invoice && <Button component={Link} disabled={blocked} to={invoice}>Review cancellation invoice</Button>}
      {item.can_request_remedy && remedies.map(remedy => <Button key={remedy} disabled={blocked} onClick={() => choose(remedy)}>{labels[remedy]}</Button>)}
      {review && <Button component={Link} disabled={blocked} to={review}>Review suggested replacement</Button>}
      {item.can_waive_replacement && <Button disabled={blocked} onClick={() => choose('waive_replacement')}>{labels.waive_replacement}</Button>}
      {item.can_decline_replacement && <Button disabled={blocked} onClick={() => choose('decline_replacement')}>{labels.decline_replacement}</Button>}
    </Stack>
    {shareUrl && <Stack spacing={1}><Typography>A colleague must review the shift, apply and consent before the pharmacy considers them. A suggestion does not confirm work or waive consequences.</Typography>
      <Button disabled={blocked} onClick={() => void copy()}>Copy replacement invitation</Button>
      {shareStatus && <><Alert severity="info" role="status">{shareStatus}</Alert><TextField label="Replacement invitation" value={shareUrl} slotProps={{ input: { readOnly: true } }} /></>}
    </Stack>}
    {action && <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
      <Typography variant="h6" component="h4">{labels[action]}</Typography>
      {pending && <Alert severity="warning">This request is unconfirmed. Its original details and request identity are retained. Refresh the case or confirm the same action again; a refresh with no recorded result does not cancel the earlier request.</Alert>}
      {action === 'prepare_remaining' && <>
        <Typography>Choose the future start in {remainingZone || 'the pharmacy timezone'}. The original accepted work and end time are retained. Preparing a replacement window does not confirm a new worker or a refund.</Typography>
        {item.remaining_work && <Typography>Original window: {instant(item.remaining_work.start_at, remainingZone)} – {instant(item.remaining_work.end_at, remainingZone)} ({remainingZone})</Typography>}
        <TextField label="Remaining work start in pharmacy timezone" type="datetime-local" required value={remainingStart} disabled={blocked} onChange={event => { if (editable()) setRemainingStart(event.target.value); }} slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 60 } }} />
        <TextField label="Remaining unpaid break minutes" type="number" required value={remainingBreak} disabled={blocked} onChange={event => { if (editable()) setRemainingBreak(event.target.value); }} slotProps={{ htmlInput: { min: 0, step: 1 } }} helperText="Enter zero if there is no unpaid break in the remaining work." />
        {remaining.startAt && !pending && <Typography>Replacement starts: {instant(remaining.startAt, remainingZone)} ({remainingZone})</Typography>}
        {pending?.remaining_start_at && <Typography>Original submitted start: {instant(pending.remaining_start_at, remainingZone)}. Unpaid break: {pending.remaining_unpaid_break_minutes} minutes.</Typography>}
        {!pending && (formError || remaining.error) && <Alert severity="info">{formError || remaining.error}</Alert>}
        <FormControlLabel control={<Checkbox checked={attested} disabled={blocked} onChange={(_, checked) => { if (editable()) setAttested(checked); }} />} label="I confirm this future window is the work still needing replacement" />
      </>}
      {needsMessage && <TextField label="Message for the other party and support" required multiline minRows={3} value={message} disabled={blocked} onChange={event => { if (editable()) setMessage(event.target.value); }} slotProps={{ htmlInput: { maxLength: 2000 } }} />}
      {needsEvidence && <>
        <TextField label="Private supporting evidence for support (optional)" multiline minRows={3} value={evidence} disabled={blocked} onChange={event => { if (editable()) setEvidence(event.target.value); }} slotProps={{ htmlInput: { maxLength: 8000 } }} />
        <Typography variant="body2">The message is part of the case history. Private evidence is available to authorized support staff.</Typography></>}
      {action === 'response' && <Typography>Your response is part of the case history. Use the dispute action if you need to submit private supporting evidence to support.</Typography>}
      {action === 'approve_worker' && <><Typography>Approval releases the requested occurrences through the booking service. The worker is not charged a monetary penalty. Record the reason for your decision.</Typography>
        {needsAttestation && <FormControlLabel control={<Checkbox checked={attested} disabled={blocked} onChange={(_, checked) => { if (editable()) setAttested(checked); }} />} label="I confirm the worker has not performed the selected work being released" />}</>}
      {action === 'decline_worker' && <Typography>Declining the request keeps the booking confirmed. Explain your decision so the worker can respond or seek support.</Typography>}
      {action === 'withdraw_worker' && <Typography>Withdrawing an undecided request keeps your booking confirmed. Record why you are withdrawing it.</Typography>}
      {action === 'agree' && <Typography>Both parties must explicitly agree. Confirming records your agreement to cancel these occurrences without a cancellation fee.</Typography>}
      {action === 'invoice' && <Typography>This prepares a draft in your invoice workspace. Review its details and delivery there.</Typography>}
      {action === 'refund' && <Typography>{refundAmount !== null ? <>{refundAmount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice.</> : 'Request the approved platform remedy.'} The case will show whether the provider confirmed it or support must review it.</Typography>}
      {action === 'waive_replacement' && <Typography>The suggested colleague must already be confirmed for every cancelled occurrence. An existing invoice still requires financial reconciliation.</Typography>}
      {action === 'release_no_show' && <><Typography>Release for cover is separate from deciding the incident. The 48-hour response window remains open; reliability requires adjudication. Workers are not charged monetary penalties. Work that has started may need a revised future offer before replacement booking.</Typography>
        <FormControlLabel control={<Checkbox checked={attested} disabled={blocked} onChange={(_, checked) => { if (editable()) setAttested(checked); }} />} label="I confirm the booked worker has not arrived and this work needs cover" /></>}
      {action === 'repost' && <><FormControl component="fieldset" disabled={blocked}><FormLabel component="legend">Choose an allowed audience</FormLabel>
        <RadioGroup value={audience} onChange={(_, value) => { if (editable()) setAudience(value); }}>{item.repost_audiences.map(value => <FormControlLabel key={value} value={value} control={<Radio />} label={audienceLabels[value] || humanize(value)} />)}</RadioGroup></FormControl>
        {audience === 'PLATFORM' && <FormControlLabel control={<Checkbox checked={notify} disabled={blocked} onChange={(_, checked) => { if (editable()) setNotify(checked); }} />} label="Notify matching workers who opted in" />}</>}
      <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}><Button variant="contained" disabled={!ready} onClick={() => void submit()}>Confirm this action</Button><Button disabled={blocked} onClick={() => { if (editable()) setAction(null); }}>Close action</Button></Stack>
    </Stack></Paper>}
    <Divider /><Typography variant="subtitle1" component="h4">Case history</Typography>
    {item.actions.length ? item.actions.map(entry => <Stack key={entry.id} spacing={0.5}>
      <Typography variant="body2" color="text.secondary">{instant(entry.created_at)} · {humanize(entry.kind)}</Typography>
      <Typography sx={{ whiteSpace: 'pre-wrap' }}>{entry.summary}</Typography>
    </Stack>) : <Typography>No further action is recorded.</Typography>}
  </Stack></Paper>;
}
