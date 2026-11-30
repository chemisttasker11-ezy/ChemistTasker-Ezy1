import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { workforce, type LeaveStaffingChoice, type LeaveAffectedAssignment } from '@chemisttasker/shared-core';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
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

const localTime = (value: string, zone?: string) => `${new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' })} (${zone || 'UTC'})`;

const statusOptions = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: '', label: 'All' },
];

export default function ManagerLeaveScreen() {
  const { user, hasCapability } = useAuth();
  const workspace = useWorkspace();
  // A leave notice links its pharmacy; open it only for a manager of that roster.
  const linkedPharmacyId = Number(useLocalSearchParams<{ pharmacy_id?: string }>().pharmacy_id) || null;
  const pharmacyId = linkedPharmacyId && hasCapability('MANAGE_ROSTER', linkedPharmacyId) ? linkedPharmacyId : workspace.selectedPharmacyId;
  const accountKey = user ? String(user.id ?? user.email ?? '') : '';
  const [status, setStatus] = useState('PENDING');

  if (!pharmacyId) {
    return (
      <ParityPage title="Leave requests" subtitle="Review workforce leave for the selected pharmacy.">
        <PharmacyRequired />
      </ParityPage>
    );
  }

  return (
    <ManagerLeaveScoped
      key={`${accountKey}:${pharmacyId}:${status}`}
      accountKey={accountKey}
      pharmacyId={pharmacyId}
      status={status}
      onStatusChange={setStatus}
    />
  );
}

function ManagerLeaveScoped({
  accountKey,
  pharmacyId,
  status,
  onStatusChange,
}: {
  accountKey: string;
  pharmacyId: number;
  status: string;
  onStatusChange: (status: string) => void;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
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
  const accountRef = useRef(accountKey);
  const pharmacyRef = useRef(pharmacyId);
  const statusRef = useRef(status);

  const load = useCallback(async () => {
    const seq = ++loadSequence.current;
    const currentAccount = accountKey;
    const currentPharmacy = pharmacyId;
    const currentStatus = status;
    const isCurrent = () =>
      seq === loadSequence.current &&
      accountRef.current === currentAccount &&
      pharmacyRef.current === currentPharmacy &&
      statusRef.current === currentStatus;

    setError('');
    try {
      const result = await workforce.listLeave({
        pharmacy_id: currentPharmacy,
        ...(currentStatus ? { status: currentStatus } : {}),
      });
      if (!isCurrent()) return;
      setRows(Array.isArray(result) ? result : []);
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to load leave requests.'));
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [accountKey, pharmacyId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      loadSequence.current += 1;
      mutationSequence.current += 1;
      busyRef.current = false;
    };
  }, []);

  const openDecision = (row: any, next: 'APPROVED' | 'REJECTED') => {
    setDecisionRow(row);
    setDecision(next);
    setNote('');
    setStaffingChoices({});
  };

  const staffingIncomplete = decision === 'APPROVED' && (decisionRow?.affected_assignments || []).some((row: LeaveAffectedAssignment) => !staffingChoices[row.assignment_id]);

  const submitDecision = async () => {
    if (busy || busyRef.current || staffingIncomplete || !decisionRow?.id || (decision === 'REJECTED' && !note.trim())) return;
    const seq = ++mutationSequence.current;
    const currentAccount = accountKey;
    const currentPharmacy = pharmacyId;
    const currentStatus = status;
    const isCurrent = () =>
      seq === mutationSequence.current &&
      accountRef.current === currentAccount &&
      pharmacyRef.current === currentPharmacy &&
      statusRef.current === currentStatus;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const choices = (decisionRow.affected_assignments || []).map((row: LeaveAffectedAssignment) => ({ assignment_id: row.assignment_id, start_at: row.start_at, end_at: row.end_at, action: staffingChoices[row.assignment_id] }));
      await workforce.decideLeave(Number(decisionRow.id), decision, note.trim(), decision === 'APPROVED' ? choices : undefined);
      if (!isCurrent()) return;
      setDecisionRow(null);
      setNote('');
      setNotice(decision === 'APPROVED' ? 'Leave approved. Staffing choices have been recorded.' : 'Leave rejected. The worker will be notified.');
      await load();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to update the leave request.'));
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
      onRetry={load}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      refreshing={refreshing}
    >
      <MetricGrid items={[
        { label: 'Matching', value: rows.length },
        { label: 'Pending', value: pending, tone: pending ? 'warning' : 'success' },
      ]} />

      {notice ? <InfoNote title="Saved">{notice}</InfoNote> : null}

      <Section title="Status filter">
        <ChoiceChips value={status} options={statusOptions} onChange={onStatusChange} />
      </Section>

      <InfoNote title="One leave record">
        Leave can be requested from My Leave or directly from an assigned roster shift. Both paths use the same workforce leave record and approval workflow.
      </InfoNote>

      <Section title="Requests">
        {rows.length ? rows.map((row) => (
          <View key={row.id} style={{ gap: 8 }}>
            <DataRow
              title={row.worker_name || row.workerName || 'Worker'}
              subtitle={`${replaceUnderscore(row.leave_type || row.leaveType || '')} · ${localTime(row.start_at || row.startAt, row.timezone)} – ${localTime(row.end_at || row.endAt, row.timezone)}`}
              status={replaceUnderscore(row.status || '')}
            />
            {row.note ? <Text variant="bodySmall">{row.note}</Text> : null}
            {row.status === 'APPROVED' ? <LeavePayTreatment value={row.pay_treatment} /> : null}
            {row.staffing_decisions?.some((choice: LeaveStaffingChoice) => choice.action === 'NEEDS_COVER') ? <InfoNote title="Cover required">Review the affected shifts in the roster before arranging a replacement.</InfoNote> : null}
            <LeaveCoverActions row={row} onSaved={load} />
            {String(row.status || '').toUpperCase() === 'PENDING' ? (
              <ActionButtons>
                <Button mode="contained" disabled={busy} onPress={() => openDecision(row, 'APPROVED')}>Approve</Button>
                <Button mode="outlined" textColor="#C53B47" disabled={busy} onPress={() => openDecision(row, 'REJECTED')}>Reject</Button>
              </ActionButtons>
            ) : null}
          </View>
        )) : <EmptyState title="No leave requests" body="No requests match the selected pharmacy and status." />}
      </Section>

      <Portal>
        <Dialog visible={!!decisionRow} onDismiss={() => !busy && setDecisionRow(null)}>
          <Dialog.Title>{decision === 'APPROVED' ? 'Approve leave' : 'Reject leave'}</Dialog.Title>
          <Dialog.ScrollArea>
          <ScrollView contentContainerStyle={{ paddingVertical: 12 }}>
            <Text variant="bodyMedium">
              {decision === 'APPROVED'
                ? 'Choose what happens to each affected shift. Original assignments remain marked as leave for timesheets and payroll. Marking cover does not book a replacement.'
                : 'A rejection reason is required so the worker has a clear audit trail.'}
            </Text>
            {decision === 'APPROVED' ? <Text variant="bodySmall">Approval saves the leave pay classification from the applicable employment terms. Leave amounts and balances still need review in your payroll process.</Text> : null}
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
            <View style={{ marginTop: 14 }}>
              <Field label={decision === 'APPROVED' ? 'Manager note (optional)' : 'Rejection reason'} value={note} onChangeText={setNote} multiline disabled={busy} />
            </View>
          </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button disabled={busy} onPress={() => setDecisionRow(null)}>Cancel</Button>
            <Button
              mode="contained"
              loading={busy}
              disabled={busy || staffingIncomplete || (decision === 'REJECTED' && !note.trim())}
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
