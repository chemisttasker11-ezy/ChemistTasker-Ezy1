import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { workforce, leaveBalanceApprovalBlocked, type LeaveStaffingChoice, type LeaveAffectedAssignment, type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import {
  ActionButtons,
  ChoiceChips,
  DataRow,
  EmptyState,
  Field,
  InfoNote,
  MetricGrid,
  ParityPage,
  PharmacyRequired,
  Section,
} from '@/features/parity/ParityUI';
import { errorMessage, replaceUnderscore } from '@/features/parity/utils';
import { LeaveCoverActions } from '@/features/workforce/LeaveCoverActions';
import LeavePayTreatment from '@/features/workforce/LeavePayTreatment';
import { LeaveBalanceAccounts, LeaveBalanceEstimate } from '@/features/workforce/LeaveBalanceSummary';
import { colors, themed } from '@/constants/tokens';

const localTime = (value: string, zone?: string) => `${new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' })} (${zone || 'UTC'})`;
const statusOf = (failure: any) => failure?.response?.status ?? failure?.status;

const statusOptions = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: '', label: 'All' },
];

export default function ManagerLeaveScreen() {
  const { user, hasCapability, identityGeneration, isLoading } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const workspace = useWorkspace();
  const router = useRouter();
  // A leave notice links its pharmacy; open it only for a manager of that roster.
  const rawPharmacyId = useLocalSearchParams<{ pharmacy_id?: string | string[] }>().pharmacy_id;
  const explicit = rawPharmacyId !== undefined;
  const linkedPharmacyId = typeof rawPharmacyId === 'string' && /^[1-9]\d*$/.test(rawPharmacyId)
    && Number.isSafeInteger(Number(rawPharmacyId)) ? Number(rawPharmacyId) : null;
  const requestedPharmacyId = explicit ? linkedPharmacyId : workspace.selectedPharmacyId;
  const pharmacyId = requestedPharmacyId && Number.isSafeInteger(requestedPharmacyId) && requestedPharmacyId > 0
    && hasCapability('MANAGE_ROSTER', requestedPharmacyId) ? requestedPharmacyId : null;
  const accountKey = user ? String(user.id ?? user.email ?? '') : '';
  const [status, setStatus] = useState('PENDING');

  if (isLoading || (user && identityGeneration !== session) || (!explicit && workspace.isLoading)) {
    return <ParityPage title="Leave requests" loading>{null}</ParityPage>;
  }
  if (!accountKey || !pharmacyId) {
    const currentPharmacyId = workspace.selectedPharmacyId;
    const canSelectCurrent = !workspace.isLoading && currentPharmacyId && Number.isSafeInteger(currentPharmacyId) && currentPharmacyId > 0
      && hasCapability('MANAGE_ROSTER', currentPharmacyId);
    return (
      <ParityPage title="Leave requests" subtitle="Review workforce leave for the selected pharmacy.">
        {explicit ? <InfoNote title="Pharmacy selection required" tone="warning">This pharmacy link is invalid or unavailable. Select an authorized pharmacy to review leave.</InfoNote> : null}
        {accountKey && explicit && canSelectCurrent ? <Button mode="outlined" onPress={() => router.setParams({ pharmacy_id: String(currentPharmacyId) })}>
          {`Use ${workspace.selectedPharmacyName || 'current pharmacy'}`}
        </Button> : null}
        <PharmacyRequired />
      </ParityPage>
    );
  }

  return (
    <ManagerLeaveScoped
      key={`${accountKey}:${pharmacyId}:${status}:${session}`}
      session={session}
      accountKey={accountKey}
      pharmacyId={pharmacyId}
      status={status}
      onStatusChange={setStatus}
    />
  );
}

function ManagerLeaveScoped({
  session,
  accountKey,
  pharmacyId,
  status,
  onStatusChange,
}: {
  session: number;
  accountKey: string;
  pharmacyId: number;
  status: string;
  onStatusChange: (status: string) => void;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [balances, setBalances] = useState<WorkforceLeaveBalanceAccount[]>([]);
  const [balanceStale, setBalanceStale] = useState(false);
  const [readState, setReadState] = useState<'loading' | 'ready' | 'unavailable' | 'denied' | 'expired'>('loading');
  const loading = readState === 'loading';
  const ready = readState === 'ready';
  const terminal = readState === 'denied' || readState === 'expired';
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [decisionRow, setDecisionRow] = useState<any | null>(null);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const [staffingChoices, setStaffingChoices] = useState<Record<number, LeaveStaffingChoice['action']>>({});

  const loadSequence = useRef(0);
  const mutationSequence = useRef(0);
  const busyRef = useRef(false);
  const reviewReady = useRef(false);
  const loadPending = useRef(false);
  const accountRef = useRef(accountKey);
  const pharmacyRef = useRef(pharmacyId);
  const statusRef = useRef(status);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reviewReady.current = false;
      loadPending.current = false;
      loadSequence.current += 1;
      mutationSequence.current += 1;
      busyRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!mounted.current || !accountKey || session !== getSessionGeneration()) return;
    loadPending.current = true;
    const seq = ++loadSequence.current;
    reviewReady.current = false;
    setDecisionRow(null);
    const currentAccount = accountKey;
    const currentPharmacy = pharmacyId;
    const currentStatus = status;
    const isCurrent = () =>
      mounted.current && session === getSessionGeneration() &&
      seq === loadSequence.current &&
      accountRef.current === currentAccount &&
      pharmacyRef.current === currentPharmacy &&
      statusRef.current === currentStatus;

    setError(''); setReadState('loading');
    try {
      const responses = await Promise.allSettled([
        workforce.listLeave({ pharmacy_id: currentPharmacy, ...(currentStatus ? { status: currentStatus } : {}) }),
        workforce.listLeaveBalances({ pharmacy_id: currentPharmacy }),
      ]);
      if (!isCurrent()) return;
      // A temporary failure from one half must not hide a denial from the other.
      for (const terminalStatus of [401, 403]) {
        const denied = responses.find(response => response.status === 'rejected' && statusOf(response.reason) === terminalStatus);
        if (denied?.status === 'rejected') throw denied.reason;
      }
      const [requests, balanceAccounts] = responses;
      if (requests.status === 'rejected') throw requests.reason;
      if (balanceAccounts.status === 'rejected') throw balanceAccounts.reason;
      const result = requests.value, nextBalances = balanceAccounts.value;
      if (!Array.isArray(result) || !Array.isArray(nextBalances)) throw new Error('Unable to read the current leave requests and balances. Refresh to try again.');
      setRows(result); setBalances(nextBalances); setBalanceStale(false);
      reviewReady.current = true;
      setReadState('ready');
    } catch (e: any) {
      if (isCurrent()) {
        const responseStatus = statusOf(e);
        setRows([]); setBalances([]);
        if (responseStatus === 401 || responseStatus === 403) {
          setNotice('');
          setReadState(responseStatus === 401 ? 'expired' : 'denied');
          setError(responseStatus === 401 ? 'Your session expired. Sign in again to review leave requests.' :
            'You do not have permission to review leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.');
        } else {
          setReadState('unavailable');
          setError('Could not check current leave requests and balances. Try again before reviewing leave.');
        }
      }
    } finally {
      if (isCurrent()) {
        loadPending.current = false;
        setRefreshing(false);
      }
    }
  }, [accountKey, pharmacyId, status, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => { if (!terminal && !busyRef.current && !loadPending.current) void load(); };

  const openDecision = (row: any, next: 'APPROVED' | 'REJECTED') => {
    if (!mounted.current || loadPending.current || busyRef.current || session !== getSessionGeneration() || !reviewReady.current) return;
    setDecisionRow(row);
    setDecision(next);
    setNote('');
    setStaffingChoices({});
  };

  const staffingIncomplete = decision === 'APPROVED' && (decisionRow?.affected_assignments || []).some((row: LeaveAffectedAssignment) => !staffingChoices[row.assignment_id]);
  const balanceBlocked = decision === 'APPROVED' && (balanceStale || leaveBalanceApprovalBlocked(decisionRow?.leave_balance));

  const submitDecision = async () => {
    if (!mounted.current || session !== getSessionGeneration() || !reviewReady.current || loading || busy || busyRef.current || staffingIncomplete || balanceBlocked || !decisionRow?.id || (decision === 'REJECTED' && !note.trim())) return;
    const seq = ++mutationSequence.current;
    const currentAccount = accountKey;
    const currentPharmacy = pharmacyId;
    const currentStatus = status;
    const isCurrent = () =>
      mounted.current && session === getSessionGeneration() &&
      seq === mutationSequence.current &&
      accountRef.current === currentAccount &&
      pharmacyRef.current === currentPharmacy &&
      statusRef.current === currentStatus;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const choices = (decisionRow.affected_assignments || []).map((row: LeaveAffectedAssignment) => ({ assignment_id: row.assignment_id, start_at: row.start_at, end_at: row.end_at, action: staffingChoices[row.assignment_id] }));
      await workforce.decideLeave(Number(decisionRow.id), decision, note.trim(), decision === 'APPROVED' ? choices : undefined, decision === 'APPROVED' ? decisionRow.leave_balance?.approval_token ?? undefined : undefined);
      if (!isCurrent()) return;
      setDecisionRow(null);
      setNote('');
      setNotice(decision === 'APPROVED' ? 'Leave approved. Staffing choices have been recorded.' : 'Leave rejected. The worker will be notified.');
      await load();
    } catch (e: any) {
      if (isCurrent()) {
        const responseStatus = statusOf(e);
        if (responseStatus === 401 || responseStatus === 403) {
          // A denied decision supersedes the scope used to open the review.
          loadSequence.current += 1;
          reviewReady.current = false;
          setDecisionRow(null); setRows([]); setBalances([]); setNotice('');
          setReadState(responseStatus === 401 ? 'expired' : 'denied'); setRefreshing(false);
          setError(responseStatus === 401 ? 'Your session expired. Sign in again and review the request.' :
            'You do not have permission to manage leave for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.');
        } else {
          if (responseStatus === 409) { reviewReady.current = false; setBalanceStale(true); }
          setError(e?.response?.data?.error || e?.payload?.error || errorMessage(e, 'Unable to update the leave request.'));
        }
      }
    } finally {
      if (isCurrent()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const pending = rows.filter((row) => String(row.status || '').toUpperCase() === 'PENDING').length;

  return (
    <ParityPage
      title="Leave requests"
      subtitle="Review dated and partial-day leave independently of whether a roster assignment already exists."
      loading={loading}
      error={error}
      onRetry={terminal ? undefined : refresh}
      onRefresh={terminal ? undefined : () => {
        if (busyRef.current || loadPending.current) return;
        setRefreshing(true);
        void load();
      }}
      refreshing={refreshing}
    >
      {ready ? <MetricGrid items={[
        { label: 'Matching', value: rows.length },
        { label: 'Pending', value: pending, tone: pending ? 'warning' : 'success' },
      ]} /> : null}

      {notice ? <InfoNote title="Saved">{notice}</InfoNote> : null}

      {!terminal ? <Section title="Status filter">
        <ChoiceChips value={status} options={statusOptions} onChange={onStatusChange} />
      </Section> : null}

      {ready ? <>
        <InfoNote title="One leave record">
          Leave can be requested from My Leave or directly from an assigned roster shift. Both paths use the same workforce leave record and approval workflow.
        </InfoNote>

        <LeaveBalanceAccounts accounts={balances} loading={loading} disabled={busy} manager onRefresh={refresh} />

        <Section title="Requests">
          {rows.length ? rows.map((row) => (
            <View key={row.id} style={{ gap: 8 }}>
              <DataRow
                title={row.worker_name || row.workerName || 'Worker'}
                subtitle={`${replaceUnderscore(row.leave_type || row.leaveType || '')} · ${localTime(row.start_at || row.startAt, row.timezone)} – ${localTime(row.end_at || row.endAt, row.timezone)}`}
                status={replaceUnderscore(row.status || '')}
              />
              {row.note ? <Text variant="bodySmall">{row.note}</Text> : null}
              <LeaveBalanceEstimate value={row.leave_balance} approval={row.status === 'PENDING'} stale={row.status === 'PENDING' && balanceStale} disabled={busy || loading} onRefresh={refresh} />
              {row.status === 'APPROVED' ? <LeavePayTreatment value={row.pay_treatment} /> : null}
              {row.staffing_decisions?.some((choice: LeaveStaffingChoice) => choice.action === 'NEEDS_COVER') ? <InfoNote title="Cover required">Review the affected shifts in the roster before arranging a replacement.</InfoNote> : null}
              <LeaveCoverActions row={row} onSaved={load} />
              {String(row.status || '').toUpperCase() === 'PENDING' ? (
                <ActionButtons>
                  <Button testID={`leave-approve-${row.id}`} mode="contained" disabled={busy || loading || balanceStale} onPress={() => openDecision(row, 'APPROVED')}>Approve</Button>
                  <Button mode="outlined" textColor={themed('#C53B47', colors.status.red.fg)} disabled={busy || loading || balanceStale} onPress={() => openDecision(row, 'REJECTED')}>Reject</Button>
                </ActionButtons>
              ) : null}
            </View>
          )) : <EmptyState title="No leave requests" body="No requests match the selected pharmacy and status." />}
        </Section>
      </> : null}

      <Portal>
        <Dialog visible={ready && !!decisionRow} onDismiss={() => !busy && setDecisionRow(null)}>
          <Dialog.Title>{decision === 'APPROVED' ? 'Approve leave' : 'Reject leave'}</Dialog.Title>
          <Dialog.ScrollArea>
          <ScrollView contentContainerStyle={{ paddingVertical: 12 }}>
            <Text variant="bodyMedium">
              {decision === 'APPROVED'
                ? 'Choose what happens to each affected shift. Original assignments remain marked as leave for timesheets and payroll. Marking cover does not book a replacement.'
                : 'A rejection reason is required so the worker has a clear audit trail.'}
            </Text>
            {decision === 'APPROVED' ? <Text variant="bodySmall">Approval saves the leave pay classification from the applicable employment terms. Review the current balance and requested amount below.</Text> : null}
            {decision === 'APPROVED' ? <LeaveBalanceEstimate value={decisionRow?.leave_balance} approval stale={balanceStale} disabled={busy || loading} onRefresh={refresh} /> : null}
            {decision === 'APPROVED' ? (decisionRow?.affected_assignments || []).map((row: LeaveAffectedAssignment) => (
              <View key={row.assignment_id} style={{ marginTop: 14, gap: 8 }}>
                <Text>{localTime(row.start_at, row.timezone)} – {localTime(row.end_at, row.timezone)}</Text>
                <ChoiceChips value={staffingChoices[row.assignment_id] || ''}
                  options={[{ value: 'KEEP', label: 'Keep as leave' }, ...(row.can_request_cover ? [{ value: 'NEEDS_COVER', label: 'Needs cover' }] : [])]}
                  onChange={value => setStaffingChoices(current => ({ ...current, [row.assignment_id]: value as LeaveStaffingChoice['action'] }))}
                  disabled={busy} />
              </View>
            )) : null}
            {staffingIncomplete ? <Text>Select a staffing choice for every affected shift.</Text> : null}
            {error ? <InfoNote title="Unable to save">{error}</InfoNote> : null}
            {error ? <Button disabled={busy || loading} onPress={refresh}>Refresh</Button> : null}
            <View style={{ marginTop: 14 }}>
              <Field label={decision === 'APPROVED' ? 'Manager note (optional)' : 'Rejection reason'} value={note} onChangeText={setNote} multiline disabled={busy} />
            </View>
          </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button disabled={busy} onPress={() => setDecisionRow(null)}>Cancel</Button>
            <Button
              testID="leave-decision-confirm"
              mode="contained"
              loading={busy}
              disabled={busy || loading || balanceStale || balanceBlocked || staffingIncomplete || (decision === 'REJECTED' && !note.trim())}
              onPress={() => void submitDecision()}
            >
              {decision === 'APPROVED' ? 'Approve' : 'Reject'}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ParityPage>
  );
}
