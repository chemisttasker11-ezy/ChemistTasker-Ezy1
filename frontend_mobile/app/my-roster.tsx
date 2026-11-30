import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Dialog, Portal, Text } from 'react-native-paper';
import { GuardedDatePickerInput as DatePickerInput } from '@/components/security/GuardedModal';
import {
  claimShiftService,
  createLeaveRequestService,
  createWorkerShiftRequestService,
  deleteLeaveRequestService,
  deleteWorkerShiftRequestService,
  fetchCommunityShifts,
  fetchRosterWorkerAssignments,
  fetchRosterWorkerPharmaciesService,
  fetchWorkerShiftRequestsService,
  updateLeaveRequestService,
  updateWorkerShiftRequestService,
  WORKFORCE_LEAVE_TYPE_OPTIONS,
  workerRequestTimingState,
  type LeaveRequest,
  type WorkforceLeaveType,
  type WorkerShiftRequest,
} from '@chemisttasker/shared-core';
import {
  ActionButtons,
  ChoiceChips,
  DataRow,
  EmptyState,
  Field,
  InfoNote,
  MetricGrid,
  ParityPage,
  Section,
} from '@/features/parity/ParityUI';
import { asArray, dateFromIso, errorMessage, isoDate, replaceUnderscore, startOfWeek } from '@/features/parity/utils';
import { useAuth } from '@/context/AuthContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { ContentState } from '@/components/ui';
import { PublishedRosterNotice } from '@/features/parity/PublishedRosterNotice';
import { PharmacyUnavailability } from '@/features/workforce/PharmacyUnavailability';
import { TeamCover } from '@/features/workforce/TeamCover';
import { ownRosterAssignments } from '@/roles/shared/dashboard/workerHomeLogic';

const addDays = (value: string, days: number) => {
  const date = dateFromIso(value);
  if (!date) return value;
  date.setDate(date.getDate() + days);
  return isoDate(date);
};

const assignmentDate = (row: any) =>
  row?.slotDate ?? row?.slot_date ?? row?.slotDetail?.date ?? row?.slot_detail?.date ?? '';

const assignmentStart = (row: any) =>
  row?.slotDetail?.startTime ?? row?.slot_detail?.start_time ?? row?.startTime ?? row?.start_time ?? '';

const assignmentEnd = (row: any) =>
  row?.slotDetail?.endTime ?? row?.slot_detail?.end_time ?? row?.endTime ?? row?.end_time ?? '';

const assignmentRole = (row: any) =>
  row?.shiftDetail?.roleNeeded ?? row?.shift_detail?.role_needed ?? row?.role ?? 'PHARMACIST';

const assignmentLeave = (row: any) => row?.leaveRequest ?? row?.leave_request ?? null;

const pharmacyIdOf = (row: any) => Number(row?.id ?? row?.pharmacyId ?? row?.pharmacy_id ?? 0);

const pharmacyNameOf = (row: any) => row?.name ?? row?.pharmacyName ?? row?.pharmacy_name ?? `Pharmacy #${pharmacyIdOf(row)}`;

const openShiftSlots = (shift: any) => asArray<any>(shift?.slots);

type EditState =
  | { type: 'leave'; assignment: any; existing?: LeaveRequest | null }
  | { type: 'cover'; assignment: any; existing?: WorkerShiftRequest | null }
  | { type: 'claim'; shift: any; slot: any }
  | null;

/** Shell scope owns the pharmacy; remount on changes so old rows and edit dialogs cannot carry across. */
export function ShellRosterScreen() {
  const { user } = useAuth();
  const { selectedPharmacyId, isLoading } = useWorkspace();
  if (isLoading) return <ContentState kind="loading" />;
  return <MyRosterScreen key={`${user?.id}:${selectedPharmacyId}`} scopedPharmacyId={selectedPharmacyId} />;
}

export default function MyRosterScreen({ scopedPharmacyId }: { scopedPharmacyId?: number | null }) {
  const { user } = useAuth();
  const { selectedPharmacyId, isLoading: workspaceLoading } = useWorkspace();
  const accountKey = user ? String(user.id ?? user.email ?? '') : '';
  const isScoped = scopedPharmacyId !== undefined;
  return (
    <MyRosterScreenInner
      key={`${accountKey}:${scopedPharmacyId ?? 'unscoped'}`}
      scopedPharmacyId={scopedPharmacyId}
      preferredPharmacyId={isScoped ? undefined : selectedPharmacyId}
      workspaceLoading={isScoped ? false : workspaceLoading}
      user={user}
      accountKey={accountKey}
    />
  );
}

function MyRosterScreenInner({
  scopedPharmacyId,
  preferredPharmacyId,
  workspaceLoading = false,
  user,
  accountKey,
}: {
  scopedPharmacyId?: number | null;
  preferredPharmacyId?: number | null;
  workspaceLoading?: boolean;
  user: any;
  accountKey: string;
}) {
  const currentUserId = Number(user?.id || 0);
  const accountRef = useRef(accountKey);
  const [pharmacies, setPharmacies] = useState<any[]>([]);
  const [localPharmacyId, setPharmacyId] = useState<number | null>(null);
  const pharmacyId = scopedPharmacyId !== undefined ? scopedPharmacyId : localPharmacyId;
  const pharmacyRef = useRef(pharmacyId);
  const [weekStart, setWeekStart] = useState(startOfWeek());
  const weekRef = useRef(weekStart);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [openShifts, setOpenShifts] = useState<any[]>([]);
  const [requests, setRequests] = useState<WorkerShiftRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const isBusy = busy || Boolean(busyRef.current);
  useUnsavedChangesGuard(null, { enabled: false, saving: isBusy });
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<EditState>(null);
  const [coverNotice, setCoverNotice] = useState('');
  const [timingNow, setTimingNow] = useState(Date.now());
  useEffect(() => { setCoverNotice(''); }, [accountKey, pharmacyId]);
  useEffect(() => {
    if (edit?.type !== 'cover') return;
    setTimingNow(Date.now());
    const timer = setInterval(() => setTimingNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [edit?.type]);
  const [leaveType, setLeaveType] = useState<WorkforceLeaveType>('ANNUAL');
  const [note, setNote] = useState('');

  const pharmaciesRequestRef = useRef(0);
  const rosterRequestRef = useRef(0);
  const actionRequestRef = useRef(0);

  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart]);

  const loadPharmacies = useCallback(async () => {
    const seq = ++pharmaciesRequestRef.current;
    const currentScope = accountKey;
    const isCurrent = () => seq === pharmaciesRequestRef.current && accountRef.current === currentScope;
    try {
      const rows = asArray<any>(await fetchRosterWorkerPharmaciesService());
      if (!isCurrent()) return;
      setPharmacies(rows);
      if (scopedPharmacyId !== undefined) return;
      setPharmacyId((current) => {
        if (current && rows.some((row) => pharmacyIdOf(row) === current)) return current;
        if (preferredPharmacyId && rows.some((row) => pharmacyIdOf(row) === preferredPharmacyId)) {
          return preferredPharmacyId;
        }
        return rows.length ? pharmacyIdOf(rows[0]) : null;
      });
      if (rows.length === 0) setLoading(false);
    } catch (e) {
      if (isCurrent()) {
        setError(errorMessage(e, 'Unable to load roster pharmacies.'));
        setLoading(false);
      }
    }
  }, [scopedPharmacyId, preferredPharmacyId, accountKey]);

  const loadRoster = useCallback(async () => {
    const seq = ++rosterRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const requestedWeekEnd = weekEnd;
    const isCurrent = () =>
      seq === rosterRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    if (!requestedPharmacy) {
      setAssignments([]);
      setOpenShifts([]);
      setRequests([]);
      setEdit(null);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setError('');
    try {
      const [assignmentRows, openRows, requestRows] = await Promise.all([
        fetchRosterWorkerAssignments({ pharmacyId: requestedPharmacy, startDate: requestedWeek, endDate: requestedWeekEnd }),
        fetchCommunityShifts({ pharmacyId: requestedPharmacy, startDate: requestedWeek, endDate: requestedWeekEnd, unassigned: true } as any),
        fetchWorkerShiftRequestsService({ pharmacyId: requestedPharmacy, startDate: requestedWeek, endDate: requestedWeekEnd }),
      ]);
      if (!isCurrent()) return;
      // The worker roster endpoint may include a pharmacy-wide schedule for calendar
      // context. Only the authenticated worker's assignments are actionable here.
      setAssignments(ownRosterAssignments(asArray<any>(assignmentRows), currentUserId));
      setOpenShifts(asArray<any>((openRows as any)?.results ?? openRows));
      setRequests(asArray<WorkerShiftRequest>(requestRows));
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to load your roster.'));
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [accountKey, currentUserId, pharmacyId, weekEnd, weekStart]);

  useEffect(() => {
    pharmacyRef.current = pharmacyId;
    weekRef.current = weekStart;
  }, [pharmacyId, weekStart]);

  useEffect(() => {
    if (workspaceLoading) {
      pharmaciesRequestRef.current += 1;
      return;
    }
    void loadPharmacies().catch((e) => {
      setError(errorMessage(e, 'Unable to load roster pharmacies.'));
      setLoading(false);
    });
  }, [loadPharmacies, workspaceLoading]);

  useEffect(() => {
    if (pharmacyId || scopedPharmacyId === null) void loadRoster();
  }, [loadRoster, pharmacyId, scopedPharmacyId]);

  useEffect(() => {
    return () => {
      pharmaciesRequestRef.current += 1;
      rosterRequestRef.current += 1;
      actionRequestRef.current += 1;
      busyRef.current = false;
    };
  }, []);

  const refresh = () => {
    setRefreshing(true);
    void loadRoster();
  };

  const handlePharmacyChange = (id: number) => {
    if (busy || busyRef.current || id === localPharmacyId) return;
    actionRequestRef.current += 1;
    rosterRequestRef.current += 1;
    busyRef.current = false;
    setBusy(false);
    setAssignments([]);
    setOpenShifts([]);
    setRequests([]);
    setEdit(null);
    setLoading(true);
    setPharmacyId(id);
  };

  const handleWeekChange = (date?: Date) => {
    if (busy || busyRef.current || !date) return;
    const nextWeek = startOfWeek(date);
    if (nextWeek === weekStart) return;
    actionRequestRef.current += 1;
    rosterRequestRef.current += 1;
    busyRef.current = false;
    setBusy(false);
    setAssignments([]);
    setOpenShifts([]);
    setRequests([]);
    setEdit(null);
    setLoading(true);
    setWeekStart(nextWeek);
  };

  const openLeave = (assignment: any) => {
    const existing = assignmentLeave(assignment) as LeaveRequest | null;
    setLeaveType((existing?.leaveType ?? 'ANNUAL') as WorkforceLeaveType);
    setNote(existing?.note ?? '');
    setEdit({ type: 'leave', assignment, existing });
  };

  const openCover = (assignment: any, existing?: WorkerShiftRequest | null) => {
    setNote(existing?.note ?? '');
    setEdit({ type: 'cover', assignment, existing: existing ?? null });
  };

  const saveLeave = async () => {
    if (!edit || edit.type !== 'leave' || busy || busyRef.current) return;
    const seq = ++actionRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const isCurrent = () =>
      seq === actionRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const existingId = Number(edit.existing?.id ?? 0);
      if (existingId) {
        await updateLeaveRequestService(existingId, { leave_type: leaveType, note: note.trim() });
      } else {
        await createLeaveRequestService({
          slot_assignment: Number(edit.assignment?.id),
          leave_type: leaveType,
          note: note.trim(),
        });
      }
      if (!isCurrent()) return;
      setEdit(null);
      setNote('');
      await loadRoster();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to save leave request.'));
    } finally {
      if (seq === actionRequestRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const cancelLeave = async () => {
    if (!edit || edit.type !== 'leave' || !edit.existing?.id || busy || busyRef.current) return;
    const seq = ++actionRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const isCurrent = () =>
      seq === actionRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await deleteLeaveRequestService(Number(edit.existing.id));
      if (!isCurrent()) return;
      setEdit(null);
      setNote('');
      await loadRoster();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to cancel leave request.'));
    } finally {
      if (seq === actionRequestRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const coverPayload = (assignment: any) => ({
    // Link the worker's own assignment so approval releases it instead of posting a second shift.
    ...(assignment?.id ? { shift: assignment.id } : {}),
    pharmacy: pharmacyId,
    role: assignmentRole(assignment),
    slot_date: assignmentDate(assignment),
    start_time: assignmentStart(assignment),
    end_time: assignmentEnd(assignment),
    note: note.trim(),
  });

  const saveCover = async () => {
    if (!edit || edit.type !== 'cover' || !pharmacyId || busy || busyRef.current) return;
    const timing = workerRequestTimingState(edit.existing?.requestTiming || edit.assignment?.requestTiming || edit.assignment?.request_timing);
    if (!timing.canSubmit) { setError(timing.message); return; }
    const seq = ++actionRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const isCurrent = () =>
      seq === actionRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = coverPayload(edit.assignment);
      const existingId = Number(edit.existing?.id ?? 0);
      const saved = existingId ? await updateWorkerShiftRequestService(existingId, payload) : await createWorkerShiftRequestService(payload);
      if (!isCurrent()) return;
      setCoverNotice(workerRequestTimingState((saved as any)?.requestTiming).message);
      setEdit(null);
      setNote('');
      await loadRoster();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to save cover request.'));
    } finally {
      if (seq === actionRequestRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const cancelCover = async () => {
    if (!edit || edit.type !== 'cover' || !edit.existing?.id || busy || busyRef.current) return;
    const seq = ++actionRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const isCurrent = () =>
      seq === actionRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await deleteWorkerShiftRequestService(Number(edit.existing.id));
      if (!isCurrent()) return;
      setEdit(null);
      setNote('');
      await loadRoster();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to cancel cover request.'));
    } finally {
      if (seq === actionRequestRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const claim = async () => {
    if (!edit || edit.type !== 'claim' || busy || busyRef.current) return;
    const shiftId = Number(edit.shift?.id);
    const slotId = Number(edit.slot?.id);
    if (!shiftId || !slotId) return;
    const seq = ++actionRequestRef.current;
    const currentScope = accountKey;
    const requestedPharmacy = pharmacyId;
    const requestedWeek = weekStart;
    const isCurrent = () =>
      seq === actionRequestRef.current &&
      accountRef.current === currentScope &&
      pharmacyRef.current === requestedPharmacy &&
      weekRef.current === requestedWeek;

    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await claimShiftService({ shiftId, slotId });
      if (!isCurrent()) return;
      setEdit(null);
      await loadRoster();
    } catch (e) {
      if (isCurrent()) setError(errorMessage(e, 'Unable to claim this open shift.'));
    } finally {
      if (seq === actionRequestRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const pendingRequests = requests.filter((row) => String(row?.status || '').toUpperCase() === 'PENDING');
  const selectedPharmacy = pharmacies.find((row) => pharmacyIdOf(row) === pharmacyId);
  const coverTiming = workerRequestTimingState(edit?.type === 'cover'
    ? edit.existing?.requestTiming || edit.assignment?.requestTiming || edit.assignment?.request_timing : undefined, timingNow);

  return (
    <ParityPage
      title="My roster"
      subtitle="Your assigned shifts, leave and cover requests, and open roster slots."
      loading={loading || workspaceLoading}
      error={error}
      onRetry={loadRoster}
      onRefresh={refresh}
      refreshing={refreshing}
      backDisabled={isBusy}
    >
      {scopedPharmacyId !== undefined && pharmacyId == null ? (
        <InfoNote title="Choose a pharmacy">Select a pharmacy in the workspace header to see your roster.</InfoNote>
      ) : scopedPharmacyId === undefined && pharmacies.length > 1 ? (
        <Section title="Pharmacy" description="Choose the pharmacy roster you want to review.">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {pharmacies.map((row) => {
              const id = pharmacyIdOf(row);
              return <Chip key={id} disabled={busy} selected={id === pharmacyId} onPress={() => handlePharmacyChange(id)}>{pharmacyNameOf(row)}</Chip>;
            })}
          </View>
        </Section>
      ) : selectedPharmacy ? (
        <InfoNote title="Pharmacy">{pharmacyNameOf(selectedPharmacy)}</InfoNote>
      ) : null}

      <PublishedRosterNotice />
      {coverNotice ? <InfoNote title="Contact your manager">{coverNotice}</InfoNote> : null}
      {pharmacyId ? <PharmacyUnavailability key={`${accountKey}:${pharmacyId}`} pharmacyId={pharmacyId} /> : null}
      {pharmacyId ? <TeamCover pharmacyId={pharmacyId} /> : null}
      <Section title="Week" description="The same weekly roster window used by the web workspace.">
        <DatePickerInput
          locale="en-AU"
          label="Week starting"
          value={dateFromIso(weekStart)}
          onChange={handleWeekChange}
          inputMode="start"
          disabled={busy}
        />
      </Section>

      <MetricGrid items={[
        { label: 'Assigned', value: assignments.length },
        { label: 'Open slots', value: openShifts.reduce((sum, shift) => sum + openShiftSlots(shift).length, 0), tone: openShifts.length ? 'warning' : 'success' },
        { label: 'Cover requests', value: pendingRequests.length, tone: pendingRequests.length ? 'warning' : 'success' },
      ]} />

      <Section title="My assigned shifts" description="Leave and cover requests are tied to the selected roster assignment, matching the web workflow.">
        {assignments.length ? assignments.map((row, index) => {
          const leave = assignmentLeave(row);
          const retained = Boolean(row.coverReleasedAt || row.cover_released_at);
          const leaveStatus = String(leave?.status || '').toUpperCase();
          return (
            <View key={row.id ?? index} style={{ gap: 8 }}>
              <DataRow
                title={replaceUnderscore(assignmentRole(row))}
                subtitle={`${assignmentDate(row)} · ${assignmentStart(row)}–${assignmentEnd(row)}${(row.slotDetail?.plannedBreaks ?? []).map((plan: {kind:string;minutes:number;startTime:string})=>` · ${plan.kind==='PAID'?'Paid':'Unpaid'} ${plan.minutes} min at ${plan.startTime}`).join('')}`}

                status={retained ? (leave ? `Leave: ${replaceUnderscore(leaveStatus)} · cover opened` : 'Released for cover · retained history') : leave ? `Leave: ${replaceUnderscore(leaveStatus)}` : 'Assigned'}
              />
              {!retained && <ActionButtons>
                <Button compact mode="outlined" onPress={() => openLeave(row)}>
                  {leave ? 'Manage leave' : 'Request leave'}
                </Button>
                <Button compact mode="outlined" onPress={() => openCover(row)}>
                  Request cover
                </Button>
              </ActionButtons>}
            </View>
          );
        }) : <EmptyState title="No assigned shifts" body="You have no assigned roster shifts at this pharmacy for the selected week." />}
      </Section>

      <Section title="Open roster slots" description="Claim an unassigned slot at this pharmacy without leaving the roster context.">
        {openShifts.length ? openShifts.flatMap((shift) =>
          openShiftSlots(shift).map((slot: any) => (
            <DataRow
              key={`${shift.id}-${slot.id}`}
              title={replaceUnderscore(shift.roleNeeded ?? shift.role_needed ?? 'Open shift')}
              subtitle={`${slot.date ?? slot.slotDate ?? 'Date'} · ${slot.startTime ?? slot.start_time ?? '—'}–${slot.endTime ?? slot.end_time ?? '—'}`}
              status="Open"
              onPress={() => setEdit({ type: 'claim', shift, slot })}
            />
          ))
        ) : <EmptyState title="No open roster slots" body="There are no unassigned slots for this pharmacy and week." />}
      </Section>

      <Section title="Pending cover requests" description="Pending requests can be updated or cancelled until a manager acts on them.">
        {pendingRequests.length ? pendingRequests.map((request) => {
          const syntheticAssignment = {
            role: request.role,
            slotDate: request.slotDate,
            startTime: request.startTime,
            endTime: request.endTime,
          };
          return (
            <DataRow
              key={request.id}
              title={replaceUnderscore(request.role || 'Cover request')}
              subtitle={`${request.slotDate ?? ''} · ${request.startTime ?? ''}–${request.endTime ?? ''}`}
              status={replaceUnderscore(request.status || 'PENDING')}
              onPress={() => openCover(syntheticAssignment, request)}
            />
          );
        }) : <EmptyState title="No pending cover requests" body="Cover requests submitted from your assigned shifts will appear here." />}
      </Section>

      <Portal>
        <Dialog visible={edit?.type === 'leave'} onDismiss={() => !busy && setEdit(null)}>
          <Dialog.Title>{edit && edit.type === 'leave' && edit.existing ? 'Manage leave request' : 'Request leave'}</Dialog.Title>
          <Dialog.ScrollArea>
            <View style={{ padding: 18, gap: 14 }}>
              <ChoiceChips value={leaveType} options={WORKFORCE_LEAVE_TYPE_OPTIONS} onChange={(value) => setLeaveType(value as WorkforceLeaveType)} disabled={busy} />
              <Field label="Note" value={note} onChangeText={setNote} multiline disabled={busy} />
              {edit?.type === 'leave' && edit.existing && String(edit.existing?.status || '').toUpperCase() !== 'PENDING'
                ? <InfoNote title="Request locked">Only pending leave requests can be changed or cancelled.</InfoNote>
                : null}
            </View>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            {edit?.type === 'leave' && edit.existing?.id && String(edit.existing?.status || '').toUpperCase() === 'PENDING'
              ? <Button textColor="#C53B47" disabled={busy} onPress={() => void cancelLeave()}>Cancel request</Button>
              : null}
            <Button disabled={busy} onPress={() => setEdit(null)}>Close</Button>
            <Button
              mode="contained"
              loading={busy}
              disabled={busy || Boolean(edit?.type === 'leave' && edit.existing && String(edit.existing.status || '').toUpperCase() !== 'PENDING')}
              onPress={() => void saveLeave()}
            >
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={edit?.type === 'cover'} onDismiss={() => !busy && setEdit(null)}>
          <Dialog.Title>{edit && edit.type === 'cover' && edit.existing ? 'Manage cover request' : 'Request cover'}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Your current assignment stays in place until a manager approves a replacement.</Text>
            {coverTiming.message ? <InfoNote title="Request timing">{coverTiming.message}</InfoNote> : null}
            <View style={{ marginTop: 14 }}>
              <Field label="Note" value={note} onChangeText={setNote} multiline disabled={busy} />
            </View>
          </Dialog.Content>
          <Dialog.Actions>
            {edit?.type === 'cover' && edit.existing?.id
              ? <Button textColor="#C53B47" disabled={busy} onPress={() => void cancelCover()}>Cancel request</Button>
              : null}
            <Button disabled={busy} onPress={() => setEdit(null)}>Close</Button>
            <Button mode="contained" loading={busy} disabled={busy || !coverTiming.canSubmit} onPress={() => void saveCover()}>Save</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={edit?.type === 'claim'} onDismiss={() => !busy && setEdit(null)}>
          <Dialog.Title>Claim open roster slot?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">This uses the same claim action as the web roster and will assign the selected open slot if it is still available.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={busy} onPress={() => setEdit(null)}>Cancel</Button>
            <Button mode="contained" loading={busy} disabled={busy} onPress={() => void claim()}>Claim shift</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ParityPage>
  );
}
