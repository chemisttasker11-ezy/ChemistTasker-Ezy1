import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Chip, Switch, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { type WorkforceTimesheetDetail, type WorkforceTimesheetCheck, type WorkforceTimesheetDay, workforce, chatDomain } from '@chemisttasker/shared-core';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { ContentState } from '@/components/ui/ContentState';
import { useAuth } from '@/context/AuthContext';
import { canApproveTimesheet, formatPharmacyClock, formatTimesheetMinutes, isSourceCorrectionRequired } from './timesheetDetailPolicy';
import TimesheetAdjustTimesSheet from './TimesheetAdjustTimesSheet';
import TimesheetRosteredRecoverySheet from './TimesheetRosteredRecoverySheet';
import TimesheetCorrectionRequests from './TimesheetCorrectionRequests';
import LeavePayTreatment from '@/features/workforce/LeavePayTreatment';
import { getMessageDetailRoute } from '@/utils/chatRoutes';

type ReadIssue = 'sign-in' | 'invalid' | 'unavailable' | 'retry';

export default function TimesheetDetailScreen({ managerMode }: { managerMode: boolean }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth();
  const accountKey = user ? String(user.id ?? user.email ?? user.username ?? '') : '';
  const timesheetId = typeof id === 'string' && /^[1-9]\d*$/.test(id) ? Number(id) : 0;
  return <ScopedTimesheetDetail key={JSON.stringify([accountKey, managerMode, timesheetId])} {...{ accountKey, managerMode, timesheetId }} />;
}

function ScopedTimesheetDetail({ accountKey, managerMode, timesheetId }: { accountKey: string; managerMode: boolean; timesheetId: number }) {
  const router = useRouter();
  const { hasCapability, user } = useAuth();
  const listRoute = managerMode ? '/workforce-timesheets' : '/my-hours';
  const goToList = () => router.canGoBack() ? router.back() : router.replace(listRoute);
  const currentAccountRef = useRef(accountKey);
  currentAccountRef.current = accountKey;
  const writeGeneration = useRef(0);
  const valid = Number.isSafeInteger(timesheetId) && timesheetId > 0;
  const generation = useRef(0);
  const writeRef = useRef(false);
  const [data, setData] = useState<WorkforceTimesheetDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [readIssue, setReadIssue] = useState<ReadIssue | null>(null);
  const [success, setSuccess] = useState('');
  const [comment, setComment] = useState('');
  const [workerVisible, setWorkerVisible] = useState(true);
  const [reasonsByCheck, setReasonsByCheck] = useState<Record<number, string>>({});
  const [reopenReason, setReopenReason] = useState('');
  const [coverReasons, setCoverReasons] = useState<Record<number, string>>({});
  const [missingPunchCheck, setMissingPunchCheck] = useState<WorkforceTimesheetCheck | null>(null);
  const [missingPunchAt, setMissingPunchAt] = useState('');
  const [missingPunchReason, setMissingPunchReason] = useState('');
  const [adjustingDay, setAdjustingDay] = useState<WorkforceTimesheetDay | null>(null);
  const [recovery, setRecovery] = useState<{ day: WorkforceTimesheetDay; linkOnly?: boolean } | null>(null);
  const [periodRecovery, setPeriodRecovery] = useState<{ mode: 'open'; date: string } | { mode: 'correct'; id: number; start: string; end: string } | null>(null);
  const [recoveryStart, setRecoveryStart] = useState('');
  const [recoveryEnd, setRecoveryEnd] = useState('');
  const [periodReason, setPeriodReason] = useState('');
  const recoveryRangeValid = periodRecovery?.mode === 'open' && /^\d{4}-\d{2}-\d{2}$/.test(recoveryStart)
    && /^\d{4}-\d{2}-\d{2}$/.test(recoveryEnd)
    && recoveryStart <= periodRecovery.date && recoveryEnd >= periodRecovery.date;
  const managerAllowed = Boolean(managerMode && data?.pharmacy?.id && hasCapability('MANAGE_ROSTER', data.pharmacy.id));
  const periodLocked = data?.period_status === 'LOCKED';
  const managerCanChange = managerAllowed && !periodLocked;
  useLayoutEffect(() => {
    currentAccountRef.current = accountKey;
    return () => {
      generation.current += 1;
      writeGeneration.current += 1;
      currentAccountRef.current = '';
    };
  }, [accountKey]);

  useEffect(() => {
    // Do not display another account's timesheet or keep its draft corrections.
    generation.current += 1;
    writeGeneration.current += 1;
    writeRef.current = false;
    setData(null);
    setLoading(Boolean(accountKey));
    setBusy('');
    setError('');
    setSuccess('');
    setComment('');
    setReasonsByCheck({});
    setReopenReason('');
    setMissingPunchCheck(null);
    setMissingPunchAt('');
    setMissingPunchReason('');
    setAdjustingDay(null);
    setRecovery(null);
    setPeriodRecovery(null);
    setPeriodReason('');
  }, [accountKey, timesheetId]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    const requestedAccount = accountKey;
    const current = () => request === generation.current && currentAccountRef.current === requestedAccount;
    setLoading(Boolean(requestedAccount));
    setReadIssue(null);
    setError('');
    setData(null);
    if (!valid || !requestedAccount) {
      setReadIssue(!requestedAccount ? 'sign-in' : 'invalid');
      setLoading(false);
      return;
    }
    try {
      const result = await workforce.getTimesheet(timesheetId, managerMode ? undefined : { ownOnly: true });
      if (!managerMode && (!user?.id || result.worker?.id !== user.id)) {
        if (current()) setReadIssue('unavailable');
        return;
      }
      if (current()) {
        const comments = managerMode ? result.comments : result.comments.filter(row => row.worker_visible);
        setData({ ...result, comments, comments_count: comments.length });
      }
    } catch (failure: any) {
      const status = failure?.status ?? failure?.response?.status;
      if (current()) setReadIssue(status === 401 ? 'sign-in'
        : status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retry');
    } finally {
      if (current()) setLoading(false);
    }
  }, [timesheetId, valid, accountKey, managerMode, user?.id]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { generation.current += 1; };
  }, [load]));

  const run = async (label: string, action: () => Promise<unknown>, done: string) => {
    if (writeRef.current || !valid || !accountKey || currentAccountRef.current !== accountKey) return false;
    const requestedAccount = accountKey;
    const writeRequest = ++writeGeneration.current;
    const current = () => writeRequest === writeGeneration.current && currentAccountRef.current === requestedAccount;
    writeRef.current = true;
    setBusy(label);
    setError('');
    setSuccess('');
    try {
      await action();
      if (!current()) return false;
      setSuccess(done);
      await load();
      return current();
    } catch (failure: any) {
      if (current()) setError(failure?.response?.data?.error || failure?.response?.data?.detail || failure?.message || 'The action could not be saved.');
      return false;
    } finally {
      if (current()) {
        writeRef.current = false;
        setBusy('');
      }
    }
  };

  const savePeriodRecovery = () => {
    if (!managerAllowed || !data || !periodRecovery || busy !== '' || writeRef.current) return;
    if (periodRecovery.mode === 'correct' && !periodReason.trim()) return;
    if (periodRecovery.mode === 'open' && !recoveryRangeValid) return;
    void run('period-recovery', async () => {
      if (periodRecovery.mode === 'correct') await workforce.correctTimesheetPeriod(periodRecovery.id, periodReason.trim());
      else await workforce.openTimesheetPeriod(data.pharmacy.id, recoveryStart, recoveryEnd);
    }, periodRecovery.mode === 'correct' ? 'Period reopened. Review and lock it again after correcting the hours.' : 'Period opened. Review the roster-date timesheet.').then(saved => {
      if (saved) setPeriodRecovery(null);
    });
  };

  const messageWorker = async () => {
    if (!managerAllowed || !data || writeRef.current) return;
    let roomId: number | undefined;
    const saved = await run('chat', async () => {
      const room = await chatDomain.startDirectMessageByUser(data.worker.id);
      roomId = room.id;
    }, 'Chat ready.');
    if (saved && roomId && currentAccountRef.current === accountKey) {
      router.push(getMessageDetailRoute(user?.role, roomId) as any);
    }
  };

  const decideCheck = (check: WorkforceTimesheetCheck, decision: 'RESOLVED' | 'WAIVED' | 'REOPENED') => {
    if (!managerCanChange || writeRef.current) return;
    if (isSourceCorrectionRequired(check)) {
      setError('Fix this check at its attendance source. It cannot be waived.');
      return;
    }
    const notes = (reasonsByCheck[check.id] ?? '').trim();
    if (decision !== 'REOPENED' && !notes) {
      setError('A reason is required to resolve or waive this check.');
      return;
    }
    void run('check', () => workforce.decideTimesheetCheck(check.id, decision, notes || 'Reopened for review'), 'Timesheet check updated.').then(saved => { if (saved) setReasonsByCheck(previous => ({ ...previous, [check.id]: '' })); });
  };

  const saveMissingPunch = () => {
    if (!managerCanChange || !missingPunchCheck || writeRef.current) return;
    const sessionId = Number(missingPunchCheck.details?.session_id);
    const when = missingPunchAt.trim();
    const note = missingPunchReason.trim();
    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) { setError('This check has no attendance session to correct.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when) || !Number.isFinite(Date.parse(when))) { setError('Enter a valid local date and time in YYYY-MM-DDTHH:mm format.'); return; }
    if (!note) { setError('A reason is required for this attendance correction.'); return; }
    const eventType = missingPunchCheck.code === 'MISSING_CLOCK_IN' ? 'CLOCK_IN' : 'CLOCK_OUT';
    void run('punch', () => workforce.addMissingPunch(timesheetId, { session_id: sessionId, event_type: eventType, occurred_at_local: when, reason: note }), 'Missing attendance time added for review.').then(saved => {
      if (saved) { setMissingPunchCheck(null); setMissingPunchAt(''); setMissingPunchReason(''); }
    });
  };

  const approve = () => {
    if (!managerCanChange || !data || !canApproveTimesheet(data, periodLocked) || writeRef.current) return;
    const revision = data.revision_number!;
    Alert.alert('Approve timesheet?', `Approve reviewed hours for version ${revision}? Reopening later requires an audit reason.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => void run('approve', () => workforce.approveTimesheet(timesheetId, revision), 'Timesheet approved.') },
    ]);
  };

  const timeZone = data?.period_timezone || data?.snapshot?.period?.timezone || 'Australia/Brisbane';
  if (managerMode && data && !managerAllowed) {
    return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <ContentState kind="forbidden" title="Timesheet unavailable" description="You don’t have permission to review hours for this pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin." actionLabel="Open timesheets" onAction={() => router.replace(listRoute)} />
    </ScrollView>;
  }
  const listLabel = managerMode ? 'Open timesheets' : 'Open My Hours';
  const issueCopy = readIssue === 'sign-in' ? 'Sign in to review this timesheet.'
    : readIssue === 'invalid' ? 'This timesheet link isn’t valid.'
    : readIssue === 'unavailable' ? 'This timesheet isn’t available in your workspace.'
    : 'Reload to try opening the same timesheet.';

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Button icon="arrow-left" mode="text" style={styles.back} contentStyle={styles.touch} onPress={goToList}>{managerMode ? 'Timesheets' : 'My Hours'}</Button>
      <Text variant="headlineSmall" style={styles.title}>{data?.worker?.name || 'Timesheet detail'}</Text>
      <Text style={styles.subtitle}>{data?.pharmacy?.name || 'Review worked and rostered hours'}{data?.snapshot?.period ? ` · ${data.snapshot.period.start_date} to ${data.snapshot.period.end_date}` : ''}</Text>
      {readIssue ? <ContentState
        kind={readIssue === 'retry' ? 'error' : 'forbidden'}
        title={readIssue === 'retry' ? 'Couldn’t load hours' : 'Timesheet unavailable'}
        description={issueCopy}
        actionLabel={readIssue === 'retry' ? 'Reload hours' : readIssue === 'sign-in' ? 'Sign in' : listLabel}
        onAction={readIssue === 'retry' ? () => void load() : () => router.replace(readIssue === 'sign-in' ? '/login' : listRoute)}
      /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.saveFeedback}>{error}</Text> : null}
      {success ? <Text style={styles.success} accessibilityRole="alert">{success}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loading} color={colors.primary} /> : null}
      {!loading && data ? <>
        <View style={styles.statuses}>
          <Chip compact>{String(data.status).replaceAll('_', ' ')}</Chip>
          {data.needs_rebuild ? <Chip compact style={styles.warning}>Recalculation needed</Chip> : null}
          {periodLocked ? <Chip compact style={styles.warning}>Payroll period locked</Chip> : null}
          {(data.effective_blocking_checks ?? data.blocking_checks) > 0 ? <Chip compact style={styles.danger}>{data.effective_blocking_checks ?? data.blocking_checks} blockers</Chip> : null}
          {data.revision_number != null ? <Chip compact>Version {data.revision_number}</Chip> : null}
        </View>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Reviewed hours</Text>
          <View style={styles.metrics}>
            {([
              ['Worked', data.worked_minutes], ['Rostered', data.rostered_minutes],
              ['Planned paid breaks', data.planned_paid_break_minutes ?? 0],
              ['Planned unpaid breaks', data.planned_unpaid_break_minutes ?? data.planned_break_minutes],
              ['Recorded paid breaks', data.recorded_paid_break_minutes ?? 0], ['Contracted', data.contracted_minutes],
              ['Approved leave', data.approved_leave_minutes], ['Reviewed', data.reviewed_minutes],
            ] as const).map(([label, amount]) => <View key={label} style={styles.metric}><Text style={styles.small}>{label}</Text><Text style={styles.metricValue}>{formatTimesheetMinutes(amount)}</Text></View>)}
          </View>
        </Card.Content></Card>

        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Daily attendance</Text>
          <Text style={styles.small}>Times shown in {timeZone}, the pharmacy's timezone.</Text>
          {!data.snapshot ? <Text style={styles.subtitle}>No calculated revision yet. Ask the pharmacy manager to recalculate this timesheet before reviewing the hours.</Text> : data.snapshot.days.length === 0 ? <Text style={styles.subtitle}>No rostered or worked days in this period.</Text> : data.snapshot.days.map((day, index) =>
            <View key={`${day.date}-${day.session_id ?? 'roster'}-${index}`} style={styles.record}>
              <View style={styles.headingRow}><Text style={styles.day}>{day.date}</Text><Text style={styles.day}>{formatTimesheetMinutes(day.worked_minutes)} worked</Text></View>
              <View style={styles.compare}><Text style={styles.small}> </Text><Text style={styles.columnTitle}>{day.worked_start === undefined ? 'Punches' : 'Counted time'}</Text><Text style={styles.columnTitle}>Rostered</Text></View>
              <View style={styles.compare}><Text style={styles.small}>Start</Text><Text style={styles.value}>{formatPharmacyClock(day.worked_start === undefined ? day.actual_start : day.worked_start, timeZone)}</Text><Text style={styles.value}>{formatPharmacyClock(day.rostered_start, timeZone)}</Text></View>
              <View style={styles.compare}><Text style={styles.small}>Finish</Text><Text style={styles.value}>{formatPharmacyClock(day.worked_end === undefined ? day.actual_end : day.worked_end, timeZone)}</Text><Text style={styles.value}>{formatPharmacyClock(day.rostered_end, timeZone)}</Text></View>
              <View style={styles.compare}><Text style={styles.small}>Break</Text><Text style={styles.value}>{day.recorded_break_minutes} min</Text><Text style={styles.value}>{day.planned_total_break_minutes ?? day.planned_break_minutes} min</Text></View>
              <Text style={styles.small}>Recorded: {day.recorded_paid_break_minutes ?? 0} min paid (included in worked time) · {day.recorded_unpaid_break_minutes ?? day.recorded_break_minutes} min unpaid.</Text>
              {day.recorded_legacy_break_minutes ? <Text style={styles.small}>{day.recorded_legacy_break_minutes} min has no recorded type; its existing unpaid calculation is retained.</Text> : null}
              {day.planned_breaks?.map((row,index)=><Text key={index} style={styles.small}>Planned {row.kind==='PAID'?'paid':'unpaid'} break: {row.minutes} min at {row.start_time}</Text>)}
              {day.clock_out_note ? <Text style={styles.value}>Clock-out note: {day.clock_out_note}</Text> : null}
              {([['Start', day.start_variance_minutes], ['Finish', day.finish_variance_minutes]] as const).map(([label, minutes]) =>
                typeof minutes === 'number' && Math.abs(minutes) > 15 ? <Text key={label} style={styles.warningText}>{label}: {Number(Math.abs(minutes).toFixed(1))} minutes {minutes < 0 ? 'earlier' : 'later'} than rostered. Review the attendance.</Text> : null)}
              {managerCanChange && data.status !== 'APPROVED' && day.session_id != null ?
                <Button mode="outlined" disabled={busy !== ''} onPress={() => setAdjustingDay(day)}>Adjust times</Button> : null}
              {managerAllowed && day.recovery_timesheet_id != null ?
                <Button mode="outlined" onPress={() => router.push(`/workforce-timesheets/${day.recovery_timesheet_id}` as any)}>Open roster-date timesheet</Button> :
                managerAllowed && day.recovery_timesheet_id === null ? <View style={styles.section}>
                  {day.recovery_blocking_periods?.length ? <>
                    <Text style={styles.subtitle}>Attendance for this shift is in a locked period. Correct the affected periods before changing the hours.</Text>
                    {day.recovery_blocking_periods.map(period => <Button key={period.id} mode="outlined" disabled={busy !== ''} contentStyle={styles.touch}
                      onPress={() => { setPeriodReason(''); setPeriodRecovery({ mode: 'correct', id: period.id, start: period.start_date, end: period.end_date }); }}>
                      Correct period {period.start_date} – {period.end_date}
                    </Button>)}
                  </> : day.recovery_roster_date ? <>
                    <Text style={styles.subtitle}>Open a period covering {day.recovery_roster_date} to recover these hours.</Text>
                    <Button mode="outlined" contentStyle={styles.touch} disabled={busy !== ''} onPress={() => {
                      const date = day.recovery_roster_date!;
                      setRecoveryStart(date); setRecoveryEnd(date); setPeriodRecovery({ mode: 'open', date });
                    }}>Open roster-date period</Button>
                  </> : <Button mode="outlined" disabled={busy !== ''} onPress={() => void load()}>Refresh recovery options</Button>}
                </View> :
                managerCanChange && data.status !== 'APPROVED' && day.recovery_timesheet_id === undefined && day.assignment_id && day.rostered_start && day.rostered_end ?
                <Button mode="outlined" disabled={busy !== '' || data.needs_rebuild || !data.revision_number} onPress={() => setRecovery({ day })}>Use rostered times</Button> : null}
              {managerCanChange && data.status !== 'APPROVED' && day.attendance_link_options?.length ?
                <Button mode="outlined" disabled={busy !== '' || data.needs_rebuild || !data.revision_number} onPress={() => setRecovery({ day, linkOnly: true })}>Link and keep clock times</Button> : null}
            </View>)}
        </Card.Content></Card>

        {managerAllowed && periodRecovery ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>{periodRecovery.mode === 'correct' ? 'Correct locked period' : 'Open roster-date period'}</Text>
          {periodRecovery.mode === 'correct' ? <>
            <Text style={styles.subtitle}>{periodRecovery.start} – {periodRecovery.end}. The locked record stays in the audit history. Review and lock it again after correcting attendance.</Text>
            <TextInput mode="outlined" label="Reason for correction" multiline value={periodReason} onChangeText={setPeriodReason} disabled={busy !== ''} />
          </> : <>
            <Text style={styles.subtitle}>Choose reporting dates covering {periodRecovery.date}, in pharmacy local time.</Text>
            <TextInput mode="outlined" label="Period start (YYYY-MM-DD)" value={recoveryStart} onChangeText={setRecoveryStart} disabled={busy !== ''} />
            <TextInput mode="outlined" label="Period end (YYYY-MM-DD)" value={recoveryEnd} onChangeText={setRecoveryEnd} disabled={busy !== ''} />
          </>}
          <Button mode="contained" contentStyle={styles.touch} disabled={busy !== '' || (periodRecovery.mode === 'correct' ? !periodReason.trim() : !recoveryRangeValid)} onPress={savePeriodRecovery}>
            {periodRecovery.mode === 'correct' ? 'Reopen for correction' : 'Open period'}
          </Button>
          <Button disabled={busy !== ''} onPress={() => setPeriodRecovery(null)}>Cancel</Button>
        </Card.Content></Card> : null}

        {data.snapshot?.leave?.length ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Approved leave</Text>
          {data.snapshot.leave.map(row => <View key={row.id} style={styles.record}>
            <Text>{row.leave_type} · {formatTimesheetMinutes(row.minutes)} overlapping rostered time</Text>
            <LeavePayTreatment value={row.pay_treatment} />
          </View>)}
        </Card.Content></Card> : null}

        {managerCanChange && recovery ? <TimesheetRosteredRecoverySheet
          key={`${accountKey}:${timesheetId}:${data.revision_number}:${recovery.day.assignment_id}:${recovery.day.session_id}:${recovery.linkOnly}`}
          timesheet={data} {...recovery} onClose={() => setRecovery(null)}
          onRefresh={() => { setRecovery(null); void load(); }}
          onSaved={(next) => {
            if (currentAccountRef.current !== accountKey) return;
            setData(next); setRecovery(null);
            setSuccess(recovery.linkOnly ? 'Attendance linked. Clock times were kept.' : 'Rostered clock times recorded with an attendance audit. Review any remaining checks.');
          }}
        /> : null}
        {managerCanChange && data.status !== 'APPROVED' && adjustingDay?.session_id != null ?
          <TimesheetAdjustTimesSheet
            timesheetId={timesheetId} sessionId={adjustingDay.session_id}
            pharmacyId={data.pharmacy.id} workerId={data.worker.id}
            timeZone={timeZone} onClose={() => setAdjustingDay(null)}
            onSaved={async () => { if (currentAccountRef.current !== accountKey) return; setAdjustingDay(null); await load(); }}
          /> : null}
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Checks and exceptions</Text>
          {data.checks.length === 0 ? <Text style={styles.subtitle}>No checks on this revision.</Text> :
            data.checks.map(check => {
              const resolved = ['RESOLVED', 'WAIVED'].includes(check.decision?.decision ?? '');
              const sourceRequired = isSourceCorrectionRequired(check);
              return <View key={check.id} style={styles.record}>
                <View style={styles.headingRow}><Text style={styles.day}>{check.severity}</Text><Chip compact>{check.decision?.decision || 'Open'}</Chip></View>
                <Text style={styles.value}>{check.message}</Text>
                {check.work_date ? <Text style={styles.small}>{check.work_date}</Text> : null}
                {managerCanChange && sourceRequired && !resolved ? <>
                  <Text style={styles.warningText}>Correct the source record before approving.</Text>
                  {check.code === 'UNRESOLVED_PROVISIONAL_ATTENDANCE' ?
                    <Button mode="outlined" onPress={() => router.push('/attendance/reviews' as any)}>Open attendance approvals</Button> :
                    check.code === 'MISSING_CLOCK_IN' || check.code === 'MISSING_CLOCK_OUT' ?
                      <Button mode="outlined" onPress={() => { setMissingPunchCheck(check); setMissingPunchAt(''); setMissingPunchReason(''); }}>Add missing clock time</Button> : null}
                </> : null}
                {managerCanChange && !sourceRequired ? <>
                  <TextInput mode="outlined" dense label={resolved ? 'Reason to reopen (optional)' : 'Reason to resolve or waive'} value={reasonsByCheck[check.id] ?? ''} onChangeText={value => setReasonsByCheck(previous => ({ ...previous, [check.id]: value }))} multiline disabled={busy !== ''} />
                  <View style={styles.actions}>
                    {resolved ? <Button mode="outlined" disabled={busy !== ''} onPress={() => decideCheck(check, 'REOPENED')}>Reopen check</Button> : <>
                      <Button mode="outlined" disabled={!(reasonsByCheck[check.id] ?? '').trim() || busy !== ''} onPress={() => decideCheck(check, 'RESOLVED')}>Resolve</Button>
                      <Button mode="outlined" disabled={!(reasonsByCheck[check.id] ?? '').trim() || busy !== ''} onPress={() => decideCheck(check, 'WAIVED')}>Waive</Button>
                    </>}
                  </View>
                </> : null}
              </View>;
            })}
        </Card.Content></Card>

        {managerCanChange && missingPunchCheck ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Add missing {missingPunchCheck.code === 'MISSING_CLOCK_IN' ? 'clock-in' : 'clock-out'}</Text>
          <Text style={styles.subtitle}>Enter the worker's confirmed time in {timeZone}. This appends a manager correction without erasing original attendance.</Text>
          <TextInput mode="outlined" label="Local date and time (YYYY-MM-DDTHH:mm)" placeholder="2026-11-04T09:00" value={missingPunchAt} onChangeText={setMissingPunchAt} autoCapitalize="none" disabled={busy !== ''} />
          <TextInput mode="outlined" label="Reason for correction" value={missingPunchReason} onChangeText={setMissingPunchReason} multiline disabled={busy !== ''} />
          <View style={styles.actions}>
            <Button mode="outlined" disabled={busy !== ''} onPress={() => setMissingPunchCheck(null)}>Cancel</Button>
            <Button mode="contained" disabled={busy !== '' || !missingPunchAt.trim() || !missingPunchReason.trim()} onPress={saveMissingPunch}>Save attendance time</Button>
          </View>
        </Card.Content></Card> : null}
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <TimesheetCorrectionRequests key={`${accountKey}:${timesheetId}`} timesheetId={timesheetId} revisionNumber={data.revision_number} managerMode={managerMode} />
          <Text style={styles.sectionTitle}>Comments</Text>
          {data.comments.length === 0 ? <Text style={styles.subtitle}>No comments yet.</Text> : data.comments.filter(row => managerAllowed || row.worker_visible).map(row =>
            <View key={row.id} style={styles.record}><Text style={styles.day}>{row.author_name}{managerAllowed && !row.worker_visible ? ' · Managers only' : ''}</Text><Text style={styles.value}>{row.body}</Text><Text style={styles.small}>{new Date(row.created_at).toLocaleString('en-AU')}</Text></View>)}
          <TextInput mode="outlined" label="Add a comment" multiline value={comment} onChangeText={setComment} maxLength={2000} disabled={busy !== ''} />
          {managerAllowed ? <View style={styles.headingRow}><Text style={styles.small}>Worker can see this comment</Text><Switch value={workerVisible} onValueChange={setWorkerVisible} disabled={busy !== ''} /></View> : null}
          <Button mode="outlined" disabled={!comment.trim() || busy !== ''} onPress={() => void run('comment', async () => {
            await workforce.addTimesheetComment(timesheetId, comment.trim(), managerAllowed ? workerVisible : true);
            setComment('');
          }, 'Comment added.')}>Add comment</Button>
        </Card.Content></Card>

        {managerAllowed ? data.included_payroll_cover?.map(flag => <Card key={flag.session_id} mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text>{flag.message}: {formatTimesheetMinutes(flag.worked_minutes)} on {flag.date}.</Text>
          {!periodLocked && <>
            <TextInput mode="outlined" label="Reason to remove from payroll" value={coverReasons[flag.session_id] ?? ''} onChangeText={text => setCoverReasons(prev => ({ ...prev, [flag.session_id]: text }))} disabled={busy !== ''} />
            <Button mode="outlined" disabled={!(coverReasons[flag.session_id] ?? '').trim() || !data.revision_number || busy !== '' || data.needs_rebuild} contentStyle={styles.touch}
              onPress={() => void run('cover', async () => { await workforce.removeCoverFromPayroll(timesheetId, flag.session_id, coverReasons[flag.session_id].trim(), data.revision_number!); setCoverReasons(prev => ({ ...prev, [flag.session_id]: '' })); }, 'Cover removed from payroll. Review and approve the updated hours.')}>Remove from payroll</Button>
          </>}
        </Card.Content></Card>) : null}
        {managerAllowed ? data.payroll_cover_flags?.map(flag => <Card key={flag.session_id} mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.warningText}>{flag.message}: {formatTimesheetMinutes(flag.worked_minutes)} on {flag.date}.</Text>
          {periodLocked ? null : flag.payroll_details_complete ? <>
            <TextInput mode="outlined" label="Reason to include in payroll" value={coverReasons[flag.session_id] ?? ''} onChangeText={text => setCoverReasons(prev => ({ ...prev, [flag.session_id]: text }))} disabled={busy !== ''} />
            <Button mode="outlined" disabled={!(coverReasons[flag.session_id] ?? '').trim() || !data.revision_number || busy !== ''} contentStyle={styles.touch}
              onPress={() => void run('cover', async () => { await workforce.includeCoverInPayroll(timesheetId, flag.session_id, coverReasons[flag.session_id].trim(), data.revision_number!); setCoverReasons(prev => ({ ...prev, [flag.session_id]: '' })); }, 'Cover hours included in payroll.')}>Include in payroll</Button>
          </> : <>
            <Text style={styles.subtitle}>Ask the worker to complete their payroll details in their own profile. Don’t request TFN or super details in chat.</Text>
            <Button mode="outlined" contentStyle={styles.touch} disabled={busy !== ''} onPress={() => void messageWorker()}>Message worker</Button>
            <Button mode="text" disabled={busy !== ''} onPress={() => void load()}>Check payroll details again</Button>
          </>}
        </Card.Content></Card>) : null}
        {managerAllowed && periodLocked ? <Text style={styles.warningText}>This payroll period is locked. Corrections require the audited period-correction workflow.</Text> : null}
        {managerCanChange ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
          <Text style={styles.sectionTitle}>Manager decisions</Text>
          {data.status === 'APPROVED' ? <>
            <Text style={styles.subtitle}>A reason is required to reopen approved hours. The audit history is preserved.</Text>
            <TextInput mode="outlined" label="Reason to reopen" multiline value={reopenReason} onChangeText={setReopenReason} disabled={busy !== ''} />
            <Button mode="outlined" disabled={!reopenReason.trim() || busy !== ''} onPress={() => void run('reopen', () => workforce.reopenTimesheet(timesheetId, reopenReason.trim()), 'Timesheet reopened for review.')}>Reopen timesheet</Button>
          </> : <>
            <Button mode="outlined" disabled={busy !== ''} onPress={() => void run('recalculate', () => workforce.recalculateTimesheet(timesheetId), 'Timesheet recalculated.')}>Recalculate from attendance</Button>
            {!canApproveTimesheet(data, periodLocked) ? <Text style={styles.warningText}>Approval requires a fresh revision with no blocking exceptions.</Text> : null}
            <Button mode="contained" disabled={busy !== '' || !canApproveTimesheet(data, periodLocked)} onPress={approve} contentStyle={styles.touch}>Approve reviewed hours</Button>
          </>}
        </Card.Content></Card> : <>
          {data.status !== 'APPROVED' && data.status !== 'SUBMITTED' && !periodLocked ? <Button mode="contained" disabled={!data.revision_number || data.needs_rebuild || busy !== ''} onPress={() => void run('submit', () => workforce.submitTimesheet(timesheetId, data.revision_number!), 'Timesheet submitted for review.')}>Submit reviewed hours</Button> : null}
        </>}
      </> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  back: { alignSelf: 'flex-start' },
  title: { fontFamily: font.outfit.semiBold, color: colors.textPrimary },
  subtitle: { color: colors.textSecondary, lineHeight: 21 },
  success: { color: colors.status.green.fg },
  saveFeedback: { color: colors.status.red.fg, backgroundColor: colors.status.red.bg, borderRadius: radius.nested, padding: space.md },
  loading: { paddingVertical: space['3xl'] },
  statuses: { flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' },
  warning: { backgroundColor: colors.status.amber.bg },
  danger: { backgroundColor: colors.status.red.bg },
  warningText: { color: colors.status.amber.fg, lineHeight: 20 },
  card: { borderColor: colors.border, borderRadius: radius.card, backgroundColor: colors.surfaceBg },
  section: { gap: space.md },
  sectionTitle: { color: colors.textPrimary, fontFamily: font.outfit.semiBold, fontSize: 18 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  metric: { width: '48%', padding: space.md, backgroundColor: colors.subtleBg, borderRadius: radius.nested, gap: space.xs },
  metricValue: { color: colors.textPrimary, fontFamily: font.outfit.semiBold, fontSize: 19, fontVariant: ['tabular-nums'] },
  small: { color: colors.textMuted, fontSize: 12 },
  columnTitle: { flex: 1, color: colors.textSecondary, fontFamily: font.inter.semiBold },
  value: { flex: 1, color: colors.textPrimary, lineHeight: 20 },
  compare: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  day: { color: colors.textPrimary, fontFamily: font.inter.semiBold, flexShrink: 1 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  record: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, gap: space.sm },
  actions: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  touch: { minHeight: touch.min },
});
