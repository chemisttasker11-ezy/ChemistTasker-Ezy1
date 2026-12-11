import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View, type TextInputInstance } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Checkbox, RadioButton, Text, TextInput } from 'react-native-paper';
import { cancellationCaseStatusLabel, createCancellationController, initialCancellationState, formatPharmacyWallMinute, remainingWorkPreview, type BookingCancellationCase,
  type CancellationActionInput, type CancellationController, type CancellationControllerState,
  type CancellationFilters, type CancellationOccurrence } from '@chemisttasker/shared-core';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { Button as WorkflowButton } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { resolvePublicShiftHandoffRoute } from '@/roles/shared/shifts/publicShiftRoute';
import { GuardedDatePickerModal, GuardedTimePickerModal } from '@/components/security/GuardedModal';

const money = (value: string) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(Number(value));
const humanize = (value: string) => value.replace(/_/g, ' ');
const instant = (value: string, zone?: string) => new Date(value).toLocaleString('en-AU', zone ? { timeZone: zone } : undefined);
const occurrence = (row: CancellationOccurrence) => `${instant(row.start_at, row.timezone)} – ${instant(row.end_at, row.timezone)} (${row.timezone})`;
// Cancellation selections use the pharmacy day and zone, including overnight work.
function bookingWindow(row: CancellationOccurrence) {
  const start = new Date(row.start_at), end = new Date(row.end_at);
  const timeZone = row.timezone;
  const day = new Intl.DateTimeFormat('en-AU', { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat('en-AU', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const startDay = day.format(start), endDay = day.format(end);
  if (startDay !== endDay) return `${startDay}, ${time.format(start)} to ${endDay}, ${time.format(end)}`;
  const startParts = time.formatToParts(start), endParts = time.formatToParts(end);
  const zoneOf = (parts: Intl.DateTimeFormatPart[]) => parts.find(part => part.type === 'timeZoneName')?.value;
  const startZone = zoneOf(startParts), endZone = zoneOf(endParts);
  // If the offset changes during a shift, both abbreviations remain visible.
  const startTime = startZone === endZone
    ? startParts.filter(part => part.type !== 'timeZoneName').map(part => part.value).join('').trim()
    : time.format(start);
  return `${startDay} · ${startTime} to ${time.format(end)}`;
}
const audienceLabels: Record<string, string> = { FULL_PART_TIME: 'Own staff', LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };
const actionLabels: Partial<Record<CancellationActionInput['action'], string>> = {
  agree: 'Agree to mutual cancellation', decline: 'Decline mutual cancellation', response: 'Respond to no-show report',
  dispute: 'Dispute this cancellation', appeal: 'Appeal the decision', invoice: 'Create cancellation invoice draft',
  refund: 'Request platform refund', repost: 'Repost the cancelled work', release_no_show: 'Release no-show work for cover',
  waive_replacement: 'Accept replacement and waive consequences', decline_replacement: 'Decline suggested replacement',
  approve_worker: 'Approve worker cancellation', decline_worker: 'Decline worker cancellation',
  withdraw_worker: 'Withdraw cancellation request',
  prepare_remaining: 'Prepare remaining work for replacement',
};

export function cancellationFilters(params: Record<string, string | string[] | undefined>): CancellationFilters | null {
  const result: CancellationFilters = {};
  for (const key of ['pharmacy_id', 'worker_id', 'shift_id'] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
    result[key] = Number(value);
  }
  if (params.intent !== undefined) {
    if (params.intent !== 'report_no_show' || !result.shift_id) return null;
    result.intent = 'report_no_show';
  }
  return result;
}

function CancellationCase({ item, controller, busy }: { item: BookingCancellationCase; controller: CancellationController; busy: boolean }) {
  const router = useRouter();
  const { user, isLoading, hasCapability } = useAuth();
  const bookedWorker = user?.id === item.worker_id;
  const generation = getSessionGeneration(), mounted = useRef(true), account = useRef(user?.id);
  account.current = user?.id;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [action, setAction] = useState<CancellationActionInput['action'] | null>(null);
  const [message, setMessage] = useState(''), [evidence, setEvidence] = useState('');
  const [attested, setAttested] = useState(false), [audience, setAudience] = useState(''), [notify, setNotify] = useState(false);
  const [shareError, setShareError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const reviewingRef = useRef(false);
  const authoritativeCase = useRef(item); authoritativeCase.current = item;
  const current = () => mounted.current && account.current === user?.id && generation === getSessionGeneration() && authoritativeCase.current === item;
  const [remainingStart, setRemainingStart] = useState(''), [remainingBreak, setRemainingBreak] = useState('');
  const [dateOpen, setDateOpen] = useState(false), [timeOpen, setTimeOpen] = useState(false), [formError, setFormError] = useState('');
  const pending = controller.getPendingAction(item.id), blocked = busy || !!pending;
  const editable = () => current() && !busy && !controller.getPendingAction(item.id);
  const remainingZone = item.remaining_work?.timezone || item.snapshot.occurrences[0]?.timezone || '';
  const remaining = remainingWorkPreview(item.remaining_work, remainingStart, remainingBreak);
  const [remainingDay = '', remainingClock = ''] = remainingStart.split('T');
  const pickerDay = remainingDay || (item.remaining_work ? formatPharmacyWallMinute(item.remaining_work.start_at, remainingZone).slice(0, 10) : '');
  const pickerDate = /^\d{4}-\d{2}-\d{2}$/.test(pickerDay) ? new Date(`${pickerDay}T12:00:00`) : undefined;
  useEffect(() => {
    setDateOpen(false); setTimeOpen(false); setFormError('');
    const saved = controller.getPendingAction(item.id);
    if (saved) {
      setAction(saved.action); setMessage(saved.message || ''); setEvidence(saved.evidence || '');
      setAttested(saved.attested === true); setAudience(saved.target_visibility || ''); setNotify(saved.notify_matches === true);
      setRemainingStart(saved.remaining_start_at ? formatPharmacyWallMinute(saved.remaining_start_at, remainingZone) : '');
      setRemainingBreak(saved.remaining_unpaid_break_minutes === undefined ? '' : String(saved.remaining_unpaid_break_minutes));
    } else {
      setAction(null); setMessage(''); setEvidence(''); setAttested(false); setAudience(''); setNotify(false);
      setRemainingStart(''); setRemainingBreak('');
    }
  }, [item, controller, pending?.request_key, remainingZone]);
  const replacementTarget = typeof item.shift_id === 'number' && Number.isSafeInteger(item.shift_id) && item.shift_id > 0
    && typeof item.pharmacy_id === 'number' && Number.isSafeInteger(item.pharmacy_id) && item.pharmacy_id > 0
    ? { shiftId: item.shift_id, pharmacyId: item.pharmacy_id } : null;
  const reviewReplacement = async () => {
    if (!current() || busy || reviewingRef.current || !item.replacement_review_url || !replacementTarget) return;
    reviewingRef.current = true; setReviewing(true); setShareError('');
    try {
      // The server grants access to this case; the canonical handoff checks the
      // exact pharmacy assignment and constructs a finite native destination.
      const options = { user, shiftId: replacementTarget.shiftId, targetPharmacyId: replacementTarget.pharmacyId,
        canManageShift: true, hasCapability, isHydrated: !isLoading, isCurrent: current };
      const route = await resolvePublicShiftHandoffRoute(options);
      if (!current()) return;
      if (route) router.push(route as any);
      else setShareError('Replacement details are unavailable in your current pharmacy role. Refresh this case.');
    } catch {
      if (current()) setShareError('Replacement details could not open. Refresh this case and try again.');
    } finally {
      reviewingRef.current = false;
      if (current()) setReviewing(false);
    }
  };
  const isPharmacyCancellation = item.initiator === 'pharmacy' && item.kind === 'cancel';
  const cents = item.platform_booking_fee_refund_amount_cents;
  const refundAmount = isPharmacyCancellation && item.can_request_remedy && item.available_remedies.includes('refund')
    && typeof cents === 'number' && Number.isSafeInteger(cents) && cents > 0 ? money((cents / 100).toFixed(2)) : null;
  const remedies = item.available_remedies.filter(remedy => remedy !== 'refund' || !isPharmacyCancellation || refundAmount !== null);
  const needsEvidence = action === 'dispute' || action === 'appeal';
  const needsMessage = needsEvidence || action === 'response' || action === 'approve_worker' || action === 'decline_worker' || action === 'withdraw_worker';
  const needsAttestation = action === 'prepare_remaining' || action === 'release_no_show' || (action === 'approve_worker' && item.approval_requires_attestation);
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
    // The shared controller retains the request identity on uncertain failure.
    // Keep the form mounted so retrying cannot accidentally create a new decision.
  };
  const named = item as BookingCancellationCase & { pharmacy_name?: string; worker_name?: string };
  const invoiceWorkspace = item.invoice_workspace;
  const invoiceRoute = Number.isSafeInteger(item.invoice_id) && Number(item.invoice_id) > 0
    ? invoiceWorkspace === 'issued' ? `/finance?invoice=${item.invoice_id}`
      : invoiceWorkspace === 'received' ? `/finance/received/${item.invoice_id}` : null : null;
  return <Card mode="outlined"><Card.Content style={styles.group}>
    <Text variant="titleLarge">{named.pharmacy_name || 'Booking case'} · {humanize(item.kind)}</Text>
    {named.worker_name ? <Text>{named.worker_name}</Text> : null}
    <Text testID={`cancellation-status-${item.id}`}>Status: {cancellationCaseStatusLabel(item.state)} · {item.snapshot.fee_recipient === 'worker' ? 'Worker cancellation pay' : 'Cancellation pay'}: {money(item.fee_amount)} ({humanize(item.fee_state)})</Text>
    {item.state === 'awaiting_approval' ? <Text accessibilityRole="alert">The cancellation request is awaiting the pharmacy manager’s decision. The booking remains confirmed until approval; waiting does not release the work.{item.snapshot.approval_mode === 'urgent' ? ' This is urgent. Contact the pharmacy promptly.' : ''}</Text> : null}
    {item.snapshot.requested_at ? <Text>Cancellation requested: {instant(item.snapshot.requested_at)}</Text> : null}
    {item.snapshot.manager_approved_at ? <Text>Manager approval recorded: {instant(item.snapshot.manager_approved_at)}</Text> : null}
    {item.initiator === 'worker' || item.kind === 'no_show' ? <Text>Workers do not pay a monetary cancellation penalty.{!bookedWorker && ' Incident review and the pharmacy’s platform refund or replacement are handled separately.'}</Text> : null}
    {item.platform_remedy ? <Text>Platform payment: {humanize(item.platform_remedy)}</Text> : null}
    {item.snapshot.occurrences.map(row => <Text key={row.assignment_id} testID={`cancellation-original-${item.id}-${row.assignment_id}`}>{occurrence(row)}</Text>)}
    {item.replacement_occurrences?.map(row => <Text key={row.id} testID={`cancellation-replacement-${item.id}-${row.id}`}>Replacement window: {instant(row.start_at, row.timezone)} – {instant(row.end_at, row.timezone)} ({row.timezone}). Unpaid break: {row.unpaid_break_minutes} minutes. The original accepted work remains in the case history.</Text>)}
    <Text>Reason: {item.reason}</Text>
    {item.response_due_at ? <Text>No-show response due: {instant(item.response_due_at)}</Text> : null}
    {item.appeal_until ? <Text>Appeal deadline: {instant(item.appeal_until)}</Text> : null}
    {item.support_due_at ? <Text>Support response due: {instant(item.support_due_at)}</Text> : null}
    {item.resolution_summary ? <Text>Decision: {item.resolution_summary}</Text> : null}
    {item.snapshot.pill_return ? <Text>Pills returned: {item.snapshot.pill_return.returned}{item.snapshot.pill_return.review_required ? '. The remaining allocation needs support review.' : '.'}</Text> : null}
    {item.platform_remedy.includes('review') || item.fee_state === 'review' ? <Text>A financial review remains open.{!bookedWorker && ' This status does not confirm a refund or an amended invoice.'}</Text> : null}
    {item.can_prepare_remaining ? <Button disabled={blocked} onPress={() => choose('prepare_remaining')}>{actionLabels.prepare_remaining}</Button> : null}
    {item.can_review_worker_request ? <><Button disabled={blocked} onPress={() => choose('approve_worker')}>{actionLabels.approve_worker}</Button><Button disabled={blocked} onPress={() => choose('decline_worker')}>{actionLabels.decline_worker}</Button></> : null}
    {item.can_withdraw_worker_request ? <Button disabled={blocked} onPress={() => choose('withdraw_worker')}>{actionLabels.withdraw_worker}</Button> : null}
    {item.can_agree ? <><Button disabled={blocked} onPress={() => choose('agree')}>{actionLabels.agree}</Button><Button disabled={blocked} onPress={() => choose('decline')}>{actionLabels.decline}</Button></> : null}
    {item.can_respond ? <Button disabled={blocked} onPress={() => choose('response')}>{actionLabels.response}</Button> : null}
    {item.can_dispute ? <Button testID={`cancellation-dispute-${item.id}`} disabled={blocked} onPress={() => choose('dispute')}>{actionLabels.dispute}</Button> : null}
    {item.can_appeal ? <Button disabled={blocked} onPress={() => choose('appeal')}>{actionLabels.appeal}</Button> : null}
    {item.can_release_no_show ? <Button disabled={blocked} onPress={() => choose('release_no_show')}>{actionLabels.release_no_show}</Button> : null}
    {item.can_invoice ? <Button disabled={blocked} onPress={() => choose('invoice')}>{actionLabels.invoice}</Button> : null}
    {invoiceRoute ? <Button disabled={blocked} onPress={() => { if (current()) router.push(invoiceRoute as any); }}>Review cancellation invoice</Button> : null}
    {item.can_request_remedy ? remedies.map(remedy => <Button key={remedy} disabled={blocked} onPress={() => choose(remedy)}>{actionLabels[remedy]}</Button>) : null}
    {item.can_waive_replacement ? <Button disabled={blocked} onPress={() => choose('waive_replacement')}>{actionLabels.waive_replacement}</Button> : null}
    {item.can_decline_replacement ? <Button disabled={blocked} onPress={() => choose('decline_replacement')}>{actionLabels.decline_replacement}</Button> : null}
    {item.replacement_review_url && replacementTarget
      ? <Button disabled={blocked || reviewing} onPress={() => void reviewReplacement()}>Review suggested replacement</Button> : null}
    {item.referral_url ? <><Text>A colleague must review the shift, apply and consent before the pharmacy considers them. A suggestion does not confirm work or waive a fee.</Text>
      <Button disabled={blocked} onPress={() => { setShareError(''); void Share.share({ message: `Review this replacement opportunity: https://chemisttasker.com.au${item.referral_url}` }).catch(() => setShareError('The share sheet could not open. Please try again.')); }}>Share replacement invitation</Button></> : null}
    {shareError ? <Text accessibilityRole="alert">{shareError}</Text> : null}
    {action ? <View style={styles.form}>
      <Text variant="titleMedium" testID={`cancellation-action-title-${item.id}`}>{actionLabels[action]}</Text>
      {pending ? <Text accessibilityRole="alert">This request is unconfirmed. Its original details and request identity are retained. Refresh the case or confirm the same action again; a refresh with no recorded result does not cancel the earlier request.</Text> : null}
      {action === 'prepare_remaining' ? <>
        <Text>Choose the future start in {remainingZone || 'the pharmacy timezone'}. The original accepted work and end time are retained. Preparing a replacement window does not confirm a new worker or a refund.</Text>
        {item.remaining_work ? <Text>Original window: {instant(item.remaining_work.start_at, remainingZone)} – {instant(item.remaining_work.end_at, remainingZone)} ({remainingZone})</Text> : null}
        <Text>Remaining work date: {remainingDay || 'Not selected'}</Text><Button disabled={blocked} onPress={() => { if (editable()) setDateOpen(true); }}>Choose remaining date</Button>
        <Text>Remaining work time: {remainingClock || 'Not selected'} ({remainingZone})</Text><Button disabled={blocked} onPress={() => { if (editable()) setTimeOpen(true); }}>Choose remaining time</Button>
        <TextInput label="Remaining unpaid break minutes" keyboardType="number-pad" value={remainingBreak} disabled={blocked} onChangeText={value => { if (editable()) setRemainingBreak(value); }} />
        <Text>Enter zero if there is no unpaid break in the remaining work.</Text>
        {remaining.startAt && !pending ? <Text>Replacement starts: {instant(remaining.startAt, remainingZone)} ({remainingZone})</Text> : null}
        {pending?.remaining_start_at ? <Text>Original submitted start: {instant(pending.remaining_start_at, remainingZone)}. Unpaid break: {pending.remaining_unpaid_break_minutes} minutes.</Text> : null}
        {!pending && (formError || remaining.error) ? <Text accessibilityRole="alert">{formError || remaining.error}</Text> : null}
        <Checkbox.Item label="I confirm this future window is the work still needing replacement" status={attested ? 'checked' : 'unchecked'} disabled={blocked} onPress={() => { if (editable()) setAttested(value => !value); }} />
        <GuardedDatePickerModal locale="en" mode="single" visible={dateOpen && !blocked} date={pickerDate}
          onDismiss={() => { if (current()) setDateOpen(false); }} onConfirm={({ date }) => {
            if (!editable() || !date || !Number.isFinite(date.getTime())) return;
            const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
            setRemainingStart(`${day}T${remainingClock}`); setDateOpen(false);
          }} />
        <GuardedTimePickerModal locale="en" visible={timeOpen && !blocked} hours={Number(remainingClock.split(':')[0]) || 0} minutes={Number(remainingClock.split(':')[1]) || 0}
          onDismiss={() => { if (current()) setTimeOpen(false); }} onConfirm={({ hours, minutes }) => {
            if (!editable() || !Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return;
            setRemainingStart(`${remainingDay}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`); setTimeOpen(false);
          }} />
      </> : null}
      {needsMessage ? <TextInput testID={`cancellation-action-message-${item.id}`} label="Message for the other party and support" multiline maxLength={2000} value={message} disabled={blocked} onChangeText={value => { if (editable()) setMessage(value); }}/> : null}
      {needsEvidence ? <><TextInput testID={`cancellation-action-evidence-${item.id}`} label="Private supporting evidence for support (optional)" multiline maxLength={8000} value={evidence} disabled={blocked} onChangeText={value => { if (editable()) setEvidence(value); }}/>
        <Text>The message is part of the case history. Private evidence is available to authorized support staff.</Text></> : null}
      {action === 'approve_worker' ? <><Text>Approval releases these occurrences through the normal booking workflow. Workers do not pay a monetary cancellation penalty. Record the reason for your decision.</Text>
        {needsAttestation ? <Checkbox.Item label="I confirm the worker has not performed the selected work being released" status={attested ? 'checked' : 'unchecked'} disabled={blocked} onPress={() => { if (editable()) setAttested(value => !value); }}/> : null}</> : null}
      {action === 'decline_worker' ? <Text>Declining keeps the booking confirmed. Explain the decision so the worker can respond or seek support.</Text> : null}
      {action === 'withdraw_worker' ? <Text>Withdrawing your undecided request keeps the booking confirmed.</Text> : null}
      {action === 'agree' ? <Text>Both parties must explicitly agree. Confirming records your agreement to cancel these occurrences without a cancellation fee.</Text> : null}
      {action === 'invoice' ? <Text>This creates a draft in your invoice workspace. Review its details and delivery there.</Text> : null}
      {action === 'refund' ? <Text>{refundAmount !== null ? <>{refundAmount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice.</> : 'Request the approved platform remedy for this booking.'} The case will show whether the provider has confirmed it or support must review it.</Text> : null}
      {action === 'waive_replacement' ? <Text>Only a colleague already confirmed for every cancelled occurrence can qualify. An existing invoice still requires financial reconciliation.</Text> : null}
      {action === 'release_no_show' ? <><Text>Release for cover is separate from deciding the incident. The 48-hour response window remains open; reliability requires adjudication and workers do not pay a monetary cancellation penalty. Already-started work may need a revised future offer before replacement booking.</Text>
        <Checkbox.Item label="I confirm the booked worker has not arrived and this work needs cover" status={attested ? 'checked' : 'unchecked'} disabled={blocked} onPress={() => { if (editable()) setAttested(value => !value); }}/></> : null}
      {action === 'repost' ? <><Text>Choose an allowed audience for the original cancelled occurrences.</Text>
        <RadioButton.Group value={audience} onValueChange={value => { if (editable()) setAudience(value); }}>{item.repost_audiences.map(value => <RadioButton.Item key={value} value={value} label={audienceLabels[value] || humanize(value)} disabled={blocked}/>)}</RadioButton.Group>
        {audience === 'PLATFORM' ? <Checkbox.Item label="Notify matching workers who opted in" status={notify ? 'checked' : 'unchecked'} disabled={blocked} onPress={() => { if (editable()) setNotify(value => !value); }}/> : null}</> : null}
      <Button testID={`cancellation-action-confirm-${item.id}`} mode="contained" disabled={!ready} onPress={() => void submit()}>Confirm this action</Button>
      <Button disabled={blocked} onPress={() => { if (editable()) setAction(null); }}>Close action</Button>
    </View> : null}
    <Text variant="titleMedium">Case history</Text>
    {item.actions.length ? item.actions.map(row => <Text key={row.id}>{instant(row.created_at)} · {humanize(row.kind)}: {row.summary}</Text>) : <Text>No additional case actions yet.</Text>}
  </Card.Content></Card>;
}

function CancellationBoard({ accountId, generation, filters, caseId }: { accountId: number; generation: number; filters: CancellationFilters; caseId?: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const shiftsRoute = ({ PHARMACIST: '/next-shifts', OTHER_STAFF: '/next-shifts', OWNER: '/owner/shifts', ORGANIZATION: '/organization/shifts' } as Record<string, string>)[String(user?.role).toUpperCase()];
  const [state, setState] = useState<CancellationControllerState>(initialCancellationState);
  const [online, setOnline] = useState(true);
  const reasonInput = useRef<TextInputInstance>(null);
  const alive = useRef(false), connected = useRef(true), controller = useRef<CancellationController | null>(null);
  useEffect(() => {
    alive.current = true;
    const next = createCancellationController({ filters, newRequestKey: randomUUID,
      isCurrent: () => alive.current && generation === getSessionGeneration(), isOnline: () => connected.current, onChange: setState });
    controller.current = next;
    const unsubscribe = NetInfo.addEventListener(network => { connected.current = network.isConnected !== false && network.isInternetReachable !== false; if (alive.current) setOnline(connected.current); });
    void next.load();
    return () => { alive.current = false; next.dispose(); unsubscribe(); controller.current = null; };
  }, [accountId, generation, filters.pharmacy_id, filters.worker_id, filters.shift_id, filters.intent]);
  const api = controller.current;
  const reporting = filters.intent === 'report_no_show';
  const bookings = (state.data?.bookings ?? []).filter(row => !reporting || (row.shift_id === filters.shift_id && row.can_report_no_show));
  const chosen = (state.data?.bookings || []).filter(row => state.selected.includes(row.assignment_id));
  const cases = caseId ? state.data?.cases.filter(row => row.id === caseId) || [] : state.data?.cases || [];
  return <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Button icon="arrow-left" style={{ alignSelf: 'flex-start' }} contentStyle={{ minHeight: touch.min }} onPress={() => router.back()}>Back</Button>
    <Text accessibilityRole="header" variant="headlineMedium" style={styles.pageTitle}>{reporting ? `Report a no-show · Posting #${filters.shift_id}` : 'Cancellations and booking cases'}</Text>
    <Text variant="bodyMedium" style={styles.body}>{reporting ? 'You can report a no-show from the booked start time. A missing clock-in does not establish that the worker was absent. Report only after checking what happened.'
      : 'Review confirmed posted work, cancellation fees, no-show reports and case decisions. Ordinary internal roster changes stay in the roster.'}</Text>
    {!online ? <Text accessibilityRole="alert">You are offline. Previously loaded information may be out of date. Reconnect before taking action.</Text> : null}
    {state.loading ? <BrandActivityIndicator accessibilityLabel="Loading booking cases"/> : null}
    {state.slow ? <Text accessibilityRole="alert">This request is taking longer than usual. Keep this screen open while its result is checked.</Text> : null}
    {state.error ? <Text accessibilityRole="alert" style={styles.error}>{state.error}</Text> : null}
    {state.success ? <Text accessibilityRole="alert">{state.success}</Text> : null}
    <Button mode="text" icon="refresh" style={{ alignSelf: 'flex-start' }} accessibilityLabel="Refresh bookings and cases" contentStyle={{ minHeight: touch.min }} disabled={state.busy || !online} onPress={() => void api?.load()}>Refresh</Button>
    {state.data?.reliability ? <Card mode="outlined"><Card.Content style={styles.group}>
      <Text variant="titleMedium">Your public booking reliability</Text>
      <Text variant="headlineMedium">{state.data.reliability.qualifying_incidents}</Text><Text>Qualifying incidents in six months. {state.data.reliability.warning_active ? 'A warning is active.' : 'No active warning.'}</Text>
      {state.data.reliability.clears_at ? <Text>Current warning clears after {instant(state.data.reliability.clears_at)} if there is no further qualifying incident.</Text> : null}
      {state.data.reliability.pending_reviews ? <Text>{state.data.reliability.pending_reviews} incident reports await review.</Text> : null}
    </Card.Content></Card> : null}
    {!caseId && state.data ? <View style={styles.bookingPanel}>
      <Text accessibilityRole="header" variant="titleLarge" style={styles.pageTitle}>Review a confirmed booking</Text>
      {!bookings.length ? <Text>{reporting ? 'No confirmed work on this posting is currently eligible for a no-show report. Refresh when the booked shift starts.'
        : 'No confirmed public bookings can be cancelled or reviewed right now.'}</Text>
        : <Text>{reporting ? 'Select the work you want to report.' : 'Choose the shifts for one worker on the same posting. You can review the fee before sending.'}</Text>}
      {!bookings.length && !reporting && shiftsRoute ? <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => router.push(shiftsRoute as any)}>{shiftsRoute === '/next-shifts' ? 'View my shifts' : 'View shifts'}</Button> : null}
      {bookings.map(row => {
        const named = row as typeof row & { pharmacy_name?: string; worker_name?: string };
        const title = named.pharmacy_name || 'Confirmed booking';
        const schedule = bookingWindow(row);
        const checked = state.selected.includes(row.assignment_id);
        const disabled = state.busy || !online;
        return <Pressable key={row.assignment_id} accessibilityRole="checkbox"
          accessibilityLabel={[title, named.worker_name, schedule, row.timezone].filter(Boolean).join('. ')}
          accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled}
          style={[styles.bookingOption, checked && styles.selectedOption]}
          onPress={() => api?.select(checked ? state.selected.filter(id => id !== row.assignment_id) : [...state.selected, row.assignment_id])}>
          <View style={styles.optionDetails}>
            <Text variant="titleSmall" style={styles.optionTitle}>{title}</Text>
            {named.worker_name ? <Text variant="bodyMedium" style={styles.body}>{named.worker_name}</Text> : null}
            <Text variant="bodySmall" style={styles.body}>{schedule}</Text>
          </View>
          <View style={styles.optionIndicator} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
            <Checkbox status={checked ? 'checked' : 'unchecked'} disabled={disabled} color={colors.primary} />
            <Text variant="labelSmall" style={styles.body}>{checked ? 'Selected' : 'Select'}</Text>
          </View>
        </Pressable>;
      })}
      {chosen.length ? <>
        {!reporting && <><RadioButton.Group value={state.party} onValueChange={value => api?.setParty(value as 'worker' | 'pharmacy')}>
          {(['worker', 'pharmacy'] as const).filter(party => chosen.every(row => row.parties.includes(party))).map(party => <RadioButton.Item key={party} value={party} label={party === 'worker' ? 'Acting as the booked worker' : 'Acting for the pharmacy'} disabled={state.busy || !online}/>)}</RadioButton.Group>
        <RadioButton.Group value={state.kind} onValueChange={value => api?.setKind(value as 'cancel' | 'mutual' | 'no_show')}>
          <RadioButton.Item value="cancel" label={state.party === 'worker' ? 'Request cancellation of confirmed work' : 'Cancel confirmed work'} disabled={state.busy || !online || chosen.some(row => !row.can_cancel)}/>
          <RadioButton.Item value="mutual" label="Propose mutual cancellation" disabled={state.busy || !online || chosen.some(row => !row.can_cancel)}/>
          <RadioButton.Item value="no_show" label="Report a worker no-show" disabled={state.busy || !online || state.party !== 'pharmacy' || chosen.some(row => !row.can_report_no_show)}/>
        </RadioButton.Group></>}
        <TextField ref={reasonInput} label="Reason for the other party and support" multiline maxLength={2000}
          hint="You can check the fee before adding a reason. A reason is required to send."
          value={state.reason} disabled={state.busy || !online} onChangeText={value => api?.setReason(value)} />
        <WorkflowButton variant="outlined" disabled={state.busy || !online} onPress={() => void api?.previewSelection()}
          label={reporting ? 'Review no-show report' : 'Review fees and affected work'} />
      </> : null}
      {state.preview ? <View style={styles.preview}>
        <Text accessibilityRole="header" variant="titleMedium" style={styles.pageTitle}>Review before confirming</Text>
        {state.preview.occurrences.map(row => <View key={row.assignment_id} style={styles.previewDate}>
          <Text variant="bodyMedium" style={styles.optionTitle}>{bookingWindow(row)}</Text>
          <Text variant="bodySmall" style={styles.body}>Cancellation pay: {row.fee_percent}% · {money(row.fee_amount)}</Text>
        </View>)}
        <Text variant="bodyMedium" style={styles.optionTitle}>Total cancellation pay: {money(state.preview.fee_amount)}.</Text>
        {Number(state.preview.fee_amount) > 0 ? <Text variant="bodyMedium" style={styles.body}>
          {`Recipient: ${state.preview.fee_recipient === 'worker' ? 'booked worker' : 'pharmacy'}.`}
        </Text> : null}
        {accountId !== state.preview.worker_id ? <Text variant="bodyMedium" style={styles.body}>Platform booking-fee refunds are separate.</Text> : null}
        {state.party === 'worker' || state.kind === 'no_show' ? <Text>Workers do not pay a monetary cancellation penalty. The applicable incident, response and appeal rules remain separate.</Text> : null}
        {Number(state.preview.super_amount) > 0 ? <Text>Recorded superannuation component: {money(state.preview.super_amount)}</Text> : null}
        {state.kind === 'mutual' ? <Text>This sends a proposal. The booking stays confirmed until the other party explicitly agrees.</Text> : null}
        {state.kind === 'no_show' ? <Text>This reports an incident. The worker has 48 hours to respond. It does not automatically prove fault or release the work.</Text> : null}
        {state.kind === 'cancel' && state.preview.manager_approval_required ? <View style={styles.approvalNotice}>
          <Text accessibilityRole="header" variant="titleSmall" style={styles.optionTitle}>Manager approval required</Text>
          <Text variant="bodyMedium" style={styles.body}>This sends a request. Your booking remains confirmed until the pharmacy manager approves it. Waiting does not automatically cancel the booking.</Text>
          {state.preview.approval_mode === 'urgent' ? <Text variant="bodyMedium" style={styles.optionTitle}>This is urgent. Contact the pharmacy promptly.</Text> : null}
        </View> : null}
        {!state.reason.trim() && online && !state.busy ? <WorkflowButton variant="outlined" label="Add a reason before sending"
          onPress={() => reasonInput.current?.focus()} /> : null}
        <WorkflowButton disabled={state.busy || !online || !state.reason.trim()} onPress={() => void api?.confirmCancellation()}
          label={state.kind === 'mutual' ? 'Send mutual cancellation proposal' : state.kind === 'no_show' ? 'Submit no-show report' : state.preview.manager_approval_required ? 'Send cancellation request' : 'Confirm cancellation'} />
      </View> : null}
    </View> : null}
    <Text accessibilityRole="header" variant="titleLarge" style={styles.pageTitle}>{caseId ? 'Selected case' : 'Your cases'}</Text>
    {state.data && !cases.length ? <Text>{caseId ? 'This case is unavailable to your current account or selection.' : 'No cancellation or incident cases were found.'}</Text> : null}
    {api ? cases.map(item => <CancellationCase key={`${item.id}:${item.actions.at(-1)?.id || ''}:${item.state}`} item={item} controller={api} busy={state.busy || !online}/>) : null}
    {caseId ? <Button onPress={() => router.replace('/booking-cancellations' as any)}>See all my booking cases</Button> : null}
  </ScrollView></SafeAreaView>;
}

export default function BookingCancellationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ pharmacy_id?: string; worker_id?: string; shift_id?: string; intent?: string; caseId?: string }>();
  const filters = cancellationFilters(params), generation = getSessionGeneration();
  const caseId = typeof params.caseId === 'string' ? params.caseId : undefined;
  if (!user?.id) return <SafeAreaView style={styles.content}><Text>Sign in to review your bookings and cancellation cases.</Text></SafeAreaView>;
  if (!filters || (params.caseId !== undefined && (!caseId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(caseId)))) return <SafeAreaView style={styles.content}>
    <Text accessibilityRole="alert">This booking link is invalid.</Text>
    <Button mode="contained" onPress={() => router.replace('/booking-cancellations' as any)}>Review my own bookings</Button>
  </SafeAreaView>;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <CancellationBoard key={`${user.id}:${generation}:${filters.pharmacy_id || ''}:${filters.worker_id || ''}:${filters.shift_id || ''}:${filters.intent || ''}:${caseId || ''}:${authority}`} accountId={user.id} generation={generation} filters={filters} caseId={caseId}/>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  pageTitle: { color: colors.textPrimary, fontFamily: font.outfit.medium },
  body: { color: colors.textSecondary },
  optionTitle: { color: colors.textPrimary, fontFamily: font.inter.semiBold },
  bookingPanel: { backgroundColor: colors.surfaceBg, padding: space.lg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, gap: space.md },
  bookingOption: {
    flexDirection: 'row', gap: space.sm, alignItems: 'center', minHeight: touch.min, padding: space.md,
    borderColor: colors.border, borderWidth: 1, borderRadius: radius.nested,
  },
  selectedOption: { backgroundColor: colors.tone.violet.bg, borderColor: colors.tone.violet.border },
  optionDetails: { flex: 1, minWidth: 0, gap: space.xs },
  optionIndicator: { maxWidth: '32%', alignItems: 'center' },
  preview: { gap: space.sm, padding: space.md, borderRadius: radius.nested, backgroundColor: colors.subtleBg },
  previewDate: { gap: space.xs, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border },
  approvalNotice: { gap: space.xs, padding: space.md, borderRadius: radius.control, backgroundColor: colors.status.amber.bg },
  group: { gap: space.md },
  form: { gap: space.md, padding: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.control },
  error: { color: colors.status.red.fg },
});
