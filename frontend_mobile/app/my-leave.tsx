import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CalendarDays } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Button, Menu, Portal } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { GuardedDatePickerInput as DatePickerInput, GuardedTimePickerModal as TimePickerModal } from '@/components/security/GuardedModal';
import { leaveRequestMemberships, workforce, WORKFORCE_LEAVE_TYPE_OPTIONS, type WorkforceLeaveType, type WorkforceLeave, type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { Button as WorkflowButton } from '@/components/ui/Button';
import { colors, radius, space, type as typography } from '@/constants/tokens';
import WorkerLeaveReadback from '@/features/workforce/WorkerLeaveReadback';
import { LeaveBalanceAccounts } from '@/features/workforce/LeaveBalanceSummary';
import {
  ChoiceChips,
  EmptyState,
  Field,
  InfoNote,
  ParityPage,
  Section,
} from '@/features/parity/ParityUI';

const parseTime = (value: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? { h, m } : null;
};

const combine = (day: Date | undefined, text: string) => {
  if (!day) return null;
  const time = parseTime(text);
  if (!time) return null;
  // The picker supplies calendar fields, not an instant in the pharmacy.
  if (!Number.isFinite(day.getTime())) return null;
  const two = (value: number) => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}T${two(time.h)}:${two(time.m)}`;
};

const pharmacyName = (membership: any) =>
  membership?.pharmacy_name || membership?.pharmacyName || membership?.pharmacy?.name || `Pharmacy #${membership?.pharmacy_id || membership?.pharmacy?.id || ''}`;

export function validateMembershipSelection(memberships: any[], selectedId: number | null): number | null {
  if (!Array.isArray(memberships) || !memberships.length) return null;
  const match = memberships.find((m: any) => Number(m.id) === Number(selectedId));
  return match ? Number(match.id) : Number(memberships[0].id);
}

export default function MyLeaveScreen() {
  const { user } = useAuth();
  const accountKey = user ? String(user.id ?? user.email ?? '') : '';
  return <MyLeaveAccountScreen key={accountKey} accountKey={accountKey} user={user} />;
}

function MyLeaveAccountScreen({ accountKey, user }: { accountKey: string; user: any }) {
  const router = useRouter();
  const memberships = useMemo(() => leaveRequestMemberships((user as any)?.memberships), [user]);
  const [readback, setReadback] = useState<{
    requests: WorkforceLeave[] | null;
    balances: WorkforceLeaveBalanceAccount[] | null;
  }>({ requests: [], balances: [] });
  const [visible, setVisible] = useState(false);
  const [membershipId, setMembershipId] = useState<number | null>(() => validateMembershipSelection(memberships, null));
  const [type, setType] = useState<WorkforceLeaveType>('ANNUAL');
  const [startDate, setStartDate] = useState<Date | undefined>(undefined);
  const [endDate, setEndDate] = useState<Date | undefined>(undefined);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [timeTarget, setTimeTarget] = useState<'start' | 'end' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [membershipMenu, setMembershipMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const submitRef = useRef(false);
  const isBusy = busy || Boolean(submitRef.current);
  useUnsavedChangesGuard(null, { enabled: false, saving: isBusy });

  const loadSequence = useRef(0);
  const submitSequence = useRef(0);
  const accountRef = useRef(accountKey);
  const mounted = useRef(true);

  useEffect(() => {
    setMembershipId((current) => validateMembershipSelection(memberships, current));
  }, [memberships]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadSequence.current += 1;
      submitSequence.current += 1;
      submitRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!mounted.current) return;
    if (!accountKey) {
      setReadback({ requests: [], balances: [] });
      setLoading(false);
      return;
    }
    const seq = ++loadSequence.current;
    const currentAccount = accountKey;
    const isCurrent = () => mounted.current && seq === loadSequence.current && accountRef.current === currentAccount;
    setError(''); setLoading(true);
    const [requests, balances] = await Promise.allSettled([
      Promise.resolve().then(() => workforce.listLeave()),
      Promise.resolve().then(() => workforce.listLeaveBalances()),
    ]);
    if (!isCurrent()) return;
    // An unread section is unknown, not an empty result or the last snapshot.
    setReadback({
      requests: requests.status === 'fulfilled' && Array.isArray(requests.value) ? requests.value : null,
      balances: balances.status === 'fulfilled' && Array.isArray(balances.value) ? balances.value : null,
    });
    setLoading(false);
  }, [accountKey]);

  useEffect(() => { void load(); }, [load]);

  const start = combine(startDate, startTime);
  const end = combine(endDate, endTime);

  const submit = async () => {
    if (!mounted.current || !accountKey) return;
    if (busy || submitRef.current || !membershipId || !start || !end || end <= start) {
      if (!membershipId || !start || !end || end <= start) {
        setError('Enter a valid start and end date/time.');
      }
      return;
    }
    const seq = ++submitSequence.current;
    const currentAccount = accountKey;
    const isCurrent = () => mounted.current && seq === submitSequence.current && accountRef.current === currentAccount;
    submitRef.current = true;
    setBusy(true);
    setError('');
    try {
      await workforce.createLeave({
        membership_id: membershipId,
        leave_type: type,
        pharmacy_local_start: start,
        pharmacy_local_end: end,
        note: note.trim(),
      });
      if (!isCurrent()) return;
      setVisible(false);
      setNote('');
      await load();
    } catch (e: any) {
      if (isCurrent()) setError(e?.response?.data?.error || e?.payload?.error || e?.message || 'Unable to request leave.');
    } finally {
      if (isCurrent()) {
        submitRef.current = false;
        setBusy(false);
      }
    }
  };

  const cancel = async (id: number) => {
    if (!mounted.current || !accountKey || busy || submitRef.current) return;
    const seq = ++submitSequence.current;
    const currentAccount = accountKey;
    const isCurrent = () => mounted.current && seq === submitSequence.current && accountRef.current === currentAccount;
    submitRef.current = true;
    setBusy(true);
    setError('');
    try {
      await workforce.decideLeave(id, 'CANCELLED', 'Cancelled by worker');
      if (!isCurrent()) return;
      await load();
    } catch (e: any) {
      if (isCurrent()) setError(e?.payload?.error || e?.message || 'Unable to cancel request.');
    } finally {
      if (isCurrent()) {
        submitRef.current = false;
        setBusy(false);
      }
    }
  };

  const { requests, balances } = readback;
  const rows = requests ?? [];
  const readError = !loading && (requests === null || balances === null) ? 'We couldn’t load all your leave details.' : '';
  const pending = rows.filter((row) => String(row.status || '').toUpperCase() === 'PENDING').length;
  const approved = rows.filter((row) => String(row.status || '').toUpperCase() === 'APPROVED').length;

  return (
    <ParityPage
      title="My leave"
      loading={loading}
      error={(visible ? '' : error) || readError}
      onRetry={load}
      headerContent={
        <View style={introStyles.panel}>
          <View style={introStyles.row}>
            <View style={introStyles.titleGroup}>
              <View accessible={false} importantForAccessibility="no-hide-descendants">
                <CalendarDays size={16} color={colors.tone.violet.fg} />
              </View>
              <Text accessibilityRole="header" style={introStyles.title}>My leave</Text>
            </View>
            {memberships.length ? <WorkflowButton label="Request leave" style={introStyles.action}
              onPress={() => setVisible(true)} /> : null}
          </View>
          <Text style={introStyles.subtitle}>Full or partial days, rostered or not.</Text>
        </View>
      }
      backDisabled={isBusy}
    >
      <Section title="Leave requests" description={rows.length ? `${pending} waiting for approval · ${approved} approved` : undefined}>
        {requests === null ? <InfoNote title="Leave requests unavailable" tone="warning">
          We couldn’t check your requests. Try again to see their current status.
        </InfoNote> : rows.length ? rows.map((row) => (
          <WorkerLeaveReadback key={row.id} row={row} busy={isBusy} onCancel={() => void cancel(Number(row.id))} />
        )) : <EmptyState title="No leave requests"
          body={memberships.length ? 'Requests you send show here with their status while your manager reviews them.' : 'You need an active pharmacy membership to request leave.'} />}
      </Section>

      {memberships.length ? <>
        <InfoNote title="Need time off a rostered shift?">
          Open My roster and request leave from that shift so your pharmacy can see which work is affected.
        </InfoNote>
        <WorkflowButton variant="outlined" label="Open my roster" disabled={isBusy}
          onPress={() => router.push('/my-roster')} />
      </> : null}

      {balances === null ? <Section title="Leave balances">
        <InfoNote title="Couldn’t load leave balances" tone="warning">
          We couldn’t check your current balance. Try again to refresh it.
        </InfoNote>
      </Section> : <LeaveBalanceAccounts accounts={balances} loading={loading} disabled={busy} onRefresh={() => void load()} />}

      <Portal>
        <Dialog visible={visible} onDismiss={() => !busy && setVisible(false)}>
          <Dialog.Title>Request leave</Dialog.Title>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }} keyboardShouldPersistTaps="handled">
              <Menu
                visible={membershipMenu}
                onDismiss={() => setMembershipMenu(false)}
                anchor={
                  <Button mode="outlined" onPress={() => setMembershipMenu(true)}>
                    {pharmacyName(memberships.find((membership: any) => Number(membership.id) === membershipId)) || 'Select pharmacy'}
                  </Button>
                }
              >
                {memberships.map((membership: any) => (
                  <Menu.Item
                    key={membership.id}
                    title={pharmacyName(membership)}
                    onPress={() => {
                      setMembershipId(Number(membership.id));
                      setMembershipMenu(false);
                    }}
                  />
                ))}
              </Menu>

              <InfoNote title="Pharmacy time">Enter both times in the selected pharmacy’s local time.</InfoNote>
              {error ? <InfoNote title="Couldn’t submit leave" tone="warning">{error}</InfoNote> : null}
              <ChoiceChips value={type} options={WORKFORCE_LEAVE_TYPE_OPTIONS} onChange={(value) => setType(value as WorkforceLeaveType)} disabled={busy} />
              <DatePickerInput locale="en-AU" label="Start date" value={startDate} onChange={setStartDate} inputMode="start" />
              <Button mode="outlined" icon="clock-outline" disabled={busy} onPress={() => setTimeTarget('start')}>
                Start time · {startTime}
              </Button>
              <DatePickerInput locale="en-AU" label="End date" value={endDate} onChange={setEndDate} inputMode="start" />
              <Button mode="outlined" icon="clock-outline" disabled={busy} onPress={() => setTimeTarget('end')}>
                End time · {endTime}
              </Button>
              <Field label="Note" value={note} onChangeText={setNote} multiline disabled={busy} />
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button disabled={busy} onPress={() => setVisible(false)}>Cancel</Button>
            <Button mode="contained" loading={busy} disabled={busy || !membershipId || !start || !end || end <= start} onPress={() => void submit()}>
              Submit
            </Button>
          </Dialog.Actions>
        </Dialog>
        <TimePickerModal
          visible={timeTarget !== null}
          onDismiss={() => setTimeTarget(null)}
          onConfirm={({ hours, minutes }) => {
            const value = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
            if (timeTarget === 'start') setStartTime(value);
            else if (timeTarget === 'end') setEndTime(value);
            setTimeTarget(null);
          }}
          hours={parseTime(timeTarget === 'end' ? endTime : startTime)?.h ?? 9}
          minutes={parseTime(timeTarget === 'end' ? endTime : startTime)?.m ?? 0}
          label="Select time"
          locale="en"
        />
      </Portal>
    </ParityPage>
  );
}


const introStyles = StyleSheet.create({
  panel: {
    backgroundColor: colors.tone.violet.bg, borderColor: colors.tone.violet.border, borderWidth: 1,
    borderRadius: radius.banner, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.xs,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, rowGap: space.sm, alignItems: 'center', justifyContent: 'space-between' },
  titleGroup: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  title: {
    fontFamily: typography.headlineLarge.fontFamily, fontSize: typography.headlineLarge.fontSize,
    lineHeight: typography.headlineLarge.lineHeight, letterSpacing: typography.headlineLarge.letterSpacing,
    color: colors.textPrimary, flexShrink: 1,
  },
  action: { maxWidth: '100%', paddingHorizontal: space.sm },
  subtitle: { fontFamily: typography.bodySmall.fontFamily, fontSize: typography.bodySmall.fontSize,
    lineHeight: typography.bodySmall.lineHeight, color: colors.textSecondary },
});
