import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Checkbox, RadioButton, Text, TextInput } from 'react-native-paper';
import { createCancellationController, initialCancellationState, type BookingCancellationCase,
  type CancellationActionInput, type CancellationController, type CancellationControllerState,
  type CancellationFilters, type CancellationOccurrence } from '@chemisttasker/shared-core';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, space } from '@/constants/tokens';
import { resolvePublicShiftHandoffRoute } from '@/roles/shared/shifts/publicShiftRoute';

const money = (value: string) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(Number(value));
const humanize = (value: string) => value.replace(/_/g, ' ');
const instant = (value: string, zone?: string) => new Date(value).toLocaleString('en-AU', zone ? { timeZone: zone } : undefined);
const occurrence = (row: CancellationOccurrence) => `${instant(row.start_at, row.timezone)} – ${instant(row.end_at, row.timezone)} (${row.timezone})`;
const audienceLabels: Record<string, string> = { FULL_PART_TIME: 'Own staff', LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };
const actionLabels: Partial<Record<CancellationActionInput['action'], string>> = {
  agree: 'Agree to mutual cancellation', decline: 'Decline mutual cancellation', response: 'Respond to no-show report',
  dispute: 'Dispute this cancellation', appeal: 'Appeal the decision', invoice: 'Create cancellation invoice draft',
  refund: 'Request platform refund', repost: 'Repost the cancelled work', release_no_show: 'Release no-show work for cover',
  waive_replacement: 'Accept replacement and waive consequences', decline_replacement: 'Decline suggested replacement',
  approve_worker: 'Approve worker cancellation', decline_worker: 'Decline worker cancellation',
  withdraw_worker: 'Withdraw cancellation request',
};

export function cancellationFilters(params: Record<string, string | string[] | undefined>): CancellationFilters | null {
  const result: CancellationFilters = {};
  for (const key of ['pharmacy_id', 'worker_id'] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
    result[key] = Number(value);
  }
  return result;
}

function CancellationCase({ item, controller, busy }: { item: BookingCancellationCase; controller: CancellationController; busy: boolean }) {
  const router = useRouter();
  const { user, isLoading, hasCapability } = useAuth();
  const generation = getSessionGeneration(), mounted = useRef(true), account = useRef(user?.id);
  account.current = user?.id;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [action, setAction] = useState<CancellationActionInput['action'] | null>(null);
  const [message, setMessage] = useState(''), [evidence, setEvidence] = useState('');
  const [attested, setAttested] = useState(false), [audience, setAudience] = useState(''), [notify, setNotify] = useState(false);
  const [shareError, setShareError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const reviewingRef = useRef(false);
  const current = () => mounted.current && account.current === user?.id && generation === getSessionGeneration();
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
  const needsEvidence = action === 'dispute' || action === 'appeal';
  const needsMessage = needsEvidence || action === 'response' || action === 'approve_worker' || action === 'decline_worker' || action === 'withdraw_worker';
  const needsAttestation = action === 'release_no_show' || (action === 'approve_worker' && item.approval_requires_attestation);
  const ready = !!action && !busy && (!needsMessage || !!message.trim())
    && (!needsAttestation || attested) && (action !== 'repost' || item.repost_audiences.includes(audience));
  const choose = (next: CancellationActionInput['action']) => { setAction(next); setMessage(''); setEvidence(''); setAttested(false); setAudience(''); setNotify(false); };
  const submit = async () => {
    if (!ready || !action) return;
    await controller.caseAction(item.id, { action, ...(needsMessage ? { message: message.trim() } : {}),
      ...(needsEvidence ? { evidence: evidence.trim() } : {}), ...(needsAttestation ? { attested: true } : {}),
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
    <Text>Status: {humanize(item.state)} · Fee: {money(item.fee_amount)} ({humanize(item.fee_state)})</Text>
    {item.state === 'awaiting_approval' ? <Text accessibilityRole="alert">The cancellation request is awaiting the pharmacy manager’s decision. The booking remains confirmed until approval; waiting does not release the work.{item.snapshot.approval_mode === 'urgent' ? ' This is urgent. Contact the pharmacy promptly.' : ''}</Text> : null}
    {item.snapshot.requested_at ? <Text>Cancellation requested: {instant(item.snapshot.requested_at)}</Text> : null}
    {item.snapshot.manager_approved_at ? <Text>Manager approval recorded: {instant(item.snapshot.manager_approved_at)}</Text> : null}
    {item.initiator === 'worker' || item.kind === 'no_show' ? <Text>Workers do not pay a monetary cancellation penalty. Incident review and the pharmacy’s platform refund or replacement are handled separately.</Text> : null}
    <Text>Platform payment: {humanize(item.platform_remedy)}</Text>
    {item.snapshot.occurrences.map(row => <Text key={row.assignment_id}>{occurrence(row)}</Text>)}
    <Text>Reason: {item.reason}</Text>
    {item.response_due_at ? <Text>No-show response due: {instant(item.response_due_at)}</Text> : null}
    {item.appeal_until ? <Text>Appeal deadline: {instant(item.appeal_until)}</Text> : null}
    {item.support_due_at ? <Text>Support response due: {instant(item.support_due_at)}</Text> : null}
    {item.resolution_summary ? <Text>Decision: {item.resolution_summary}</Text> : null}
    {item.snapshot.pill_return ? <Text>Pills returned: {item.snapshot.pill_return.returned}{item.snapshot.pill_return.review_required ? '. The remaining allocation needs support review.' : '.'}</Text> : null}
    {item.platform_remedy.includes('review') || item.fee_state === 'review' ? <Text>A financial review remains open. This status does not confirm a refund or an amended invoice.</Text> : null}
    {item.can_review_worker_request ? <><Button disabled={busy} onPress={() => choose('approve_worker')}>{actionLabels.approve_worker}</Button><Button disabled={busy} onPress={() => choose('decline_worker')}>{actionLabels.decline_worker}</Button></> : null}
    {item.can_withdraw_worker_request ? <Button disabled={busy} onPress={() => choose('withdraw_worker')}>{actionLabels.withdraw_worker}</Button> : null}
    {item.can_agree ? <><Button disabled={busy} onPress={() => choose('agree')}>{actionLabels.agree}</Button><Button disabled={busy} onPress={() => choose('decline')}>{actionLabels.decline}</Button></> : null}
    {item.can_respond ? <Button disabled={busy} onPress={() => choose('response')}>{actionLabels.response}</Button> : null}
    {item.can_dispute ? <Button disabled={busy} onPress={() => choose('dispute')}>{actionLabels.dispute}</Button> : null}
    {item.can_appeal ? <Button disabled={busy} onPress={() => choose('appeal')}>{actionLabels.appeal}</Button> : null}
    {item.can_release_no_show ? <Button disabled={busy} onPress={() => choose('release_no_show')}>{actionLabels.release_no_show}</Button> : null}
    {item.can_invoice ? <Button disabled={busy} onPress={() => choose('invoice')}>{actionLabels.invoice}</Button> : null}
    {invoiceRoute ? <Button disabled={busy} onPress={() => { if (current()) router.push(invoiceRoute as any); }}>Review cancellation invoice</Button> : null}
    {item.can_request_remedy ? item.available_remedies.map(remedy => <Button key={remedy} disabled={busy} onPress={() => choose(remedy)}>{actionLabels[remedy]}</Button>) : null}
    {item.can_waive_replacement ? <Button disabled={busy} onPress={() => choose('waive_replacement')}>{actionLabels.waive_replacement}</Button> : null}
    {item.can_decline_replacement ? <Button disabled={busy} onPress={() => choose('decline_replacement')}>{actionLabels.decline_replacement}</Button> : null}
    {item.replacement_review_url && replacementTarget
      ? <Button disabled={busy || reviewing} onPress={() => void reviewReplacement()}>Review suggested replacement</Button> : null}
    {item.referral_url ? <><Text>A colleague must review the shift, apply and consent before the pharmacy considers them. A suggestion does not confirm work or waive a fee.</Text>
      <Button disabled={busy} onPress={() => { setShareError(''); void Share.share({ message: `Review this replacement opportunity: https://chemisttasker.com.au${item.referral_url}` }).catch(() => setShareError('The share sheet could not open. Please try again.')); }}>Share replacement invitation</Button></> : null}
    {shareError ? <Text accessibilityRole="alert">{shareError}</Text> : null}
    {action ? <View style={styles.form}>
      <Text variant="titleMedium">{actionLabels[action]}</Text>
      {needsMessage ? <TextInput label="Message for the other party and support" multiline maxLength={2000} value={message} disabled={busy} onChangeText={setMessage}/> : null}
      {needsEvidence ? <><TextInput label="Private supporting evidence for support (optional)" multiline maxLength={8000} value={evidence} disabled={busy} onChangeText={setEvidence}/>
        <Text>The message is part of the case history. Private evidence is available to authorized support staff.</Text></> : null}
      {action === 'approve_worker' ? <><Text>Approval releases these occurrences through the normal booking workflow. Workers do not pay a monetary cancellation penalty. Record the reason for your decision.</Text>
        {needsAttestation ? <Checkbox.Item label="I confirm the worker has not performed the selected work being released" status={attested ? 'checked' : 'unchecked'} disabled={busy} onPress={() => setAttested(value => !value)}/> : null}</> : null}
      {action === 'decline_worker' ? <Text>Declining keeps the booking confirmed. Explain the decision so the worker can respond or seek support.</Text> : null}
      {action === 'withdraw_worker' ? <Text>Withdrawing your undecided request keeps the booking confirmed.</Text> : null}
      {action === 'agree' ? <Text>Both parties must explicitly agree. Confirming records your agreement to cancel these occurrences without a cancellation fee.</Text> : null}
      {action === 'invoice' ? <Text>This creates a draft in your invoice workspace. Review its details and delivery there.</Text> : null}
      {action === 'refund' ? <Text>Request the approved platform remedy for this booking. The case will show whether the provider has confirmed it or support must review it.</Text> : null}
      {action === 'waive_replacement' ? <Text>Only a colleague already confirmed for every cancelled occurrence can qualify. An existing invoice still requires financial reconciliation.</Text> : null}
      {action === 'release_no_show' ? <><Text>Release for cover is separate from deciding the incident. The 48-hour response window remains open; reliability requires adjudication and workers do not pay a monetary cancellation penalty. Already-started work may need a revised future offer before replacement booking.</Text>
        <Checkbox.Item label="I confirm the booked worker has not arrived and this work needs cover" status={attested ? 'checked' : 'unchecked'} disabled={busy} onPress={() => setAttested(value => !value)}/></> : null}
      {action === 'repost' ? <><Text>Choose an allowed audience for the original cancelled occurrences.</Text>
        <RadioButton.Group value={audience} onValueChange={setAudience}>{item.repost_audiences.map(value => <RadioButton.Item key={value} value={value} label={audienceLabels[value] || humanize(value)} disabled={busy}/>)}</RadioButton.Group>
        {audience === 'PLATFORM' ? <Checkbox.Item label="Notify matching workers who opted in" status={notify ? 'checked' : 'unchecked'} disabled={busy} onPress={() => setNotify(value => !value)}/> : null}</> : null}
      <Button mode="contained" disabled={!ready} onPress={() => void submit()}>Confirm this action</Button>
      <Button disabled={busy} onPress={() => setAction(null)}>Close action</Button>
    </View> : null}
    <Text variant="titleMedium">Case history</Text>
    {item.actions.length ? item.actions.map(row => <Text key={row.id}>{instant(row.created_at)} · {humanize(row.kind)}: {row.summary}</Text>) : <Text>No additional case actions yet.</Text>}
  </Card.Content></Card>;
}

function CancellationBoard({ accountId, generation, filters, caseId }: { accountId: number; generation: number; filters: CancellationFilters; caseId?: string }) {
  const router = useRouter();
  const [state, setState] = useState<CancellationControllerState>(initialCancellationState);
  const [online, setOnline] = useState(true);
  const alive = useRef(false), connected = useRef(true), controller = useRef<CancellationController | null>(null);
  useEffect(() => {
    alive.current = true;
    const next = createCancellationController({ filters, newRequestKey: randomUUID,
      isCurrent: () => alive.current && generation === getSessionGeneration(), isOnline: () => connected.current, onChange: setState });
    controller.current = next;
    const unsubscribe = NetInfo.addEventListener(network => { connected.current = network.isConnected !== false && network.isInternetReachable !== false; if (alive.current) setOnline(connected.current); });
    void next.load();
    return () => { alive.current = false; next.dispose(); unsubscribe(); controller.current = null; };
  }, [accountId, generation, filters.pharmacy_id, filters.worker_id]);
  const api = controller.current;
  const chosen = (state.data?.bookings || []).filter(row => state.selected.includes(row.assignment_id));
  const cases = caseId ? state.data?.cases.filter(row => row.id === caseId) || [] : state.data?.cases || [];
  return <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Button icon="arrow-left" onPress={() => router.back()}>Back</Button>
    <Text variant="headlineMedium">Cancellations and booking cases</Text>
    <Text>Review confirmed posted work, cancellation fees, no-show reports and case decisions. Ordinary internal roster changes stay in the roster.</Text>
    {!online ? <Text accessibilityRole="alert">You are offline. Previously loaded information may be out of date. Reconnect before taking action.</Text> : null}
    {state.loading ? <BrandActivityIndicator accessibilityLabel="Loading booking cases"/> : null}
    {state.slow ? <Text accessibilityRole="alert">This request is taking longer than usual. Keep this screen open while its result is checked.</Text> : null}
    {state.error ? <Text accessibilityRole="alert" style={styles.error}>{state.error}</Text> : null}
    {state.success ? <Text accessibilityRole="alert">{state.success}</Text> : null}
    <Button disabled={state.busy || !online} onPress={() => void api?.load()}>Refresh bookings and cases</Button>
    {state.data?.reliability ? <Card mode="outlined"><Card.Content style={styles.group}>
      <Text variant="titleMedium">Your public booking reliability</Text>
      <Text>{state.data.reliability.qualifying_incidents} qualifying incidents in the current six-month period. {state.data.reliability.warning_active ? 'A warning is active.' : 'No active warning.'}</Text>
      {state.data.reliability.clears_at ? <Text>Current warning clears after {instant(state.data.reliability.clears_at)} if there is no further qualifying incident.</Text> : null}
      {state.data.reliability.pending_reviews ? <Text>{state.data.reliability.pending_reviews} incident reports await review.</Text> : null}
    </Card.Content></Card> : null}
    {!caseId && state.data ? <Card mode="outlined"><Card.Content style={styles.group}>
      <Text variant="titleLarge">Review a confirmed booking</Text>
      {!state.data.bookings.length ? <Text>No eligible confirmed posted work was found for this account and selection.</Text> : <Text>Select occurrences for one worker on one posting. Review the server-calculated fee before confirming.</Text>}
      {state.data.bookings.map(row => { const named = row as typeof row & { pharmacy_name?: string; worker_name?: string };
        return <Checkbox.Item key={row.assignment_id} label={`${named.pharmacy_name || 'Confirmed booking'}${named.worker_name ? ` · ${named.worker_name}` : ''} · ${occurrence(row)}`}
          status={state.selected.includes(row.assignment_id) ? 'checked' : 'unchecked'} disabled={state.busy || !online}
          onPress={() => api?.select(state.selected.includes(row.assignment_id) ? state.selected.filter(id => id !== row.assignment_id) : [...state.selected, row.assignment_id])}/>; })}
      {chosen.length ? <>
        <RadioButton.Group value={state.party} onValueChange={value => api?.setParty(value as 'worker' | 'pharmacy')}>
          {(['worker', 'pharmacy'] as const).filter(party => chosen.every(row => row.parties.includes(party))).map(party => <RadioButton.Item key={party} value={party} label={party === 'worker' ? 'Acting as the booked worker' : 'Acting for the pharmacy'} disabled={state.busy || !online}/>)}</RadioButton.Group>
        <RadioButton.Group value={state.kind} onValueChange={value => api?.setKind(value as 'cancel' | 'mutual' | 'no_show')}>
          <RadioButton.Item value="cancel" label={state.party === 'worker' ? 'Request cancellation of confirmed work' : 'Cancel confirmed work'} disabled={state.busy || !online || chosen.some(row => !row.can_cancel)}/>
          <RadioButton.Item value="mutual" label="Propose mutual cancellation" disabled={state.busy || !online || chosen.some(row => !row.can_cancel)}/>
          <RadioButton.Item value="no_show" label="Report a worker no-show" disabled={state.busy || !online || state.party !== 'pharmacy' || chosen.some(row => !row.can_report_no_show)}/>
        </RadioButton.Group>
        <TextInput label="Reason for the other party and support" multiline maxLength={2000} value={state.reason} disabled={state.busy || !online} onChangeText={value => api?.setReason(value)}/>
        <Button mode="outlined" disabled={state.busy || !online} onPress={() => void api?.previewSelection()}>Review fees and affected work</Button>
      </> : null}
      {state.preview ? <View style={styles.form}>
        <Text variant="titleMedium">Review before confirming</Text>
        {state.preview.occurrences.map(row => <Text key={row.assignment_id}>{occurrence(row)} · {row.fee_percent}% · {money(row.fee_amount)}</Text>)}
        <Text>Total cancellation fee: {money(state.preview.fee_amount)}.{Number(state.preview.fee_amount) > 0 ? ` Recipient: ${state.preview.fee_recipient === 'worker' ? 'booked worker' : 'pharmacy'}.` : ''}</Text>
        {state.party === 'worker' || state.kind === 'no_show' ? <Text>Workers do not pay a monetary cancellation penalty. The applicable incident, response and appeal rules remain separate.</Text> : null}
        {Number(state.preview.super_amount) > 0 ? <Text>Recorded superannuation component: {money(state.preview.super_amount)}</Text> : null}
        {state.kind === 'mutual' ? <Text>This sends a proposal. The booking stays confirmed until the other party explicitly agrees.</Text> : null}
        {state.kind === 'no_show' ? <Text>This reports an incident. The worker has 48 hours to respond. It does not automatically prove fault or release the work.</Text> : null}
        {state.kind === 'cancel' && state.preview.manager_approval_required ? <Text>This sends a request. Your booking remains confirmed until the pharmacy manager approves it. Waiting does not automatically cancel the booking.{state.preview.approval_mode === 'urgent' ? ' This is urgent. Contact the pharmacy promptly.' : ''}</Text> : null}
        <Button mode="contained" disabled={state.busy || !online || !state.reason.trim()} onPress={() => void api?.confirmCancellation()}>{state.kind === 'mutual' ? 'Send mutual cancellation proposal' : state.kind === 'no_show' ? 'Submit no-show report' : state.preview.manager_approval_required ? 'Send cancellation request' : 'Confirm cancellation'}</Button>
      </View> : null}
    </Card.Content></Card> : null}
    <Text variant="titleLarge">{caseId ? 'Selected case' : 'Your cases'}</Text>
    {state.data && !cases.length ? <Text>{caseId ? 'This case is unavailable to your current account or selection.' : 'No cancellation or incident cases were found.'}</Text> : null}
    {api ? cases.map(item => <CancellationCase key={`${item.id}:${item.actions.at(-1)?.id || ''}:${item.state}`} item={item} controller={api} busy={state.busy || !online}/>) : null}
    {caseId ? <Button onPress={() => router.replace('/booking-cancellations' as any)}>See all my booking cases</Button> : null}
  </ScrollView></SafeAreaView>;
}

export default function BookingCancellationsScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ pharmacy_id?: string; worker_id?: string; caseId?: string }>();
  const filters = cancellationFilters(params), generation = getSessionGeneration();
  const caseId = typeof params.caseId === 'string' ? params.caseId : undefined;
  if (!user?.id) return <SafeAreaView style={styles.content}><Text>Sign in to review your bookings and cancellation cases.</Text></SafeAreaView>;
  if (!filters || (params.caseId !== undefined && (!caseId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(caseId)))) return <SafeAreaView style={styles.content}><Text accessibilityRole="alert">This booking link is invalid. Open cancellations from your confirmed bookings.</Text></SafeAreaView>;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <CancellationBoard key={`${user.id}:${generation}:${filters.pharmacy_id || ''}:${filters.worker_id || ''}:${caseId || ''}:${authority}`} accountId={user.id} generation={generation} filters={filters} caseId={caseId}/>;
}
const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.pageBg }, content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  group: { gap: space.md }, form: { gap: space.md, padding: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: 12 }, error: { color: colors.status.red.fg } });
