import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { formatAttendanceMinutes, workforce } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { RootPageHeader } from '@/components/RootPageHeader';
import { colors, font, radius, space, touch } from '@/constants/tokens';

type Row = {
  id: number;
  pharmacy: { id: number; name: string };
  start_date: string;
  end_date: string;
  status: string;
  revision_number: number | null;
  needs_rebuild: boolean;
  rostered_minutes: number;
  worked_minutes: number;
  approved_leave_minutes: number;
  reviewed_minutes: number;
  blocking_checks: number;
  warning_checks: number;
};

type ReadIntent = { kind: 'first' | 'refresh' } | { kind: 'earlier'; cursor: string }
  | { kind: 'return'; id: number; pharmacyId: number };
type ReadIssue = { kind: 'retry'; intent: ReadIntent } | { kind: 'sign-in' | 'unavailable' | 'restart' | 'removed' };
type HoursSnapshot = { account: string; rows: Row[]; nextCursor: string | null };

const first: ReadIntent = { kind: 'first' };
const refresh: ReadIntent = { kind: 'refresh' };
const actionSize = { minHeight: touch.min };
const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const canSubmit = (row: Row) => Boolean(row.revision_number && !row.needs_rebuild
  && row.status !== 'APPROVED' && row.status !== 'SUBMITTED' && row.status !== 'LOCKED');

export default function MyHoursScreen() {
  const router = useRouter();
  const { user, isLoading, identityGeneration } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const checkingAccount = isLoading || (!!user && identityGeneration !== session);
  const accountKey = !checkingAccount && user?.id != null ? `${user.id}:${session}` : '';
  const accountRef = useRef(accountKey);
  accountRef.current = accountKey;
  const requestRef = useRef(0);
  const readPending = useRef<ReadIntent | null>(null);
  const openedDetail = useRef<{ account: string; row: Row } | null>(null);
  const submitRef = useRef(false);
  const submitGeneration = useRef(0);
  const issueRef = useRef<ReadIssue | null>(null);
  const [snapshot, setSnapshot] = useState<HoursSnapshot>({ account: '', rows: [], nextCursor: null });
  const snapshotRef = useRef(snapshot);
  const rows = snapshot.account === accountKey ? snapshot.rows : [];
  const nextCursor = snapshot.account === accountKey ? snapshot.nextCursor : null;
  const [reading, setReading] = useState<ReadIntent | null>(null);
  const [issue, setIssue] = useState<ReadIssue | null>(null);
  const [confirmedFirstPage, setConfirmedFirstPage] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState<number | null>(null);

  // Retire old row handlers immediately, including before the next paint.
  const updateSnapshot = useCallback((change: (previous: HoursSnapshot) => HoursSnapshot) => {
    const next = change(snapshotRef.current);
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);
  const publishIssue = useCallback((next: ReadIssue | null) => {
    issueRef.current = next;
    setIssue(next);
  }, []);

  const load = useCallback(async (intent: ReadIntent = first) => {
    if (!accountKey || accountRef.current !== accountKey || session !== getSessionGeneration() || readPending.current) return;
    const request = ++requestRef.current;
    const current = () => request === requestRef.current && accountRef.current === accountKey && session === getSessionGeneration();
    readPending.current = intent;
    setReading(intent);
    publishIssue(null);
    try {
      const response = await workforce.getMyHoursHistory(intent.kind === 'earlier' ? { cursor: intent.cursor }
        : intent.kind === 'return' ? { timesheet_id: intent.id } : undefined);
      if (!current()) return;
      if (!Array.isArray(response?.items) || !response.items.every(row => positiveId(row?.id) && positiveId(row.pharmacy?.id)
        && typeof row.pharmacy.name === 'string' && typeof row.status === 'string')
        || new Set(response.items.map(row => row.id)).size !== response.items.length
        || (response.next_cursor !== null && (typeof response.next_cursor !== 'string' || !response.next_cursor || !response.items.length))) {
        throw new Error('Invalid time history response.');
      }
      if (intent.kind === 'return') {
        const matched = response.items.length === 1 && response.items[0].id === intent.id
          && response.items[0].pharmacy.id === intent.pharmacyId ? response.items[0] : null;
        updateSnapshot(previous => previous.account !== accountKey ? previous : ({
          ...previous, rows: previous.rows.flatMap(row => row.id !== intent.id ? [row] : matched ? [matched] : []),
        }));
        if (!matched) publishIssue({ kind: 'removed' });
        return;
      }
      if (intent.kind === 'earlier' && response.next_cursor === intent.cursor) {
        publishIssue({ kind: 'restart' });
        return;
      }
      updateSnapshot(previous => ({
        account: accountKey, nextCursor: response.next_cursor,
        rows: intent.kind === 'earlier' && previous.account === accountKey
          ? [...previous.rows, ...response.items.filter(item => !previous.rows.some(row => row.id === item.id))]
          : response.items,
      }));
      if (intent.kind !== 'earlier') setConfirmedFirstPage(true);
    } catch (failure) {
      if (!current()) return;
      const error = failure as { status?: number; response?: { status?: number } } | null;
      const status = error?.response?.status ?? error?.status;
      if (status === 401 || status === 403 || ((status === 404 || status === 410) && intent.kind !== 'return')) {
        // Do not retain private hours once the server refuses the current account.
        updateSnapshot(() => ({ account: accountKey, rows: [], nextCursor: null }));
        setConfirmedFirstPage(false);
        publishIssue({ kind: status === 401 ? 'sign-in' : 'unavailable' });
      } else if ((status === 404 || status === 410) && intent.kind === 'return') {
        updateSnapshot(previous => previous.account !== accountKey ? previous : ({
          ...previous, rows: previous.rows.filter(row => row.id !== intent.id),
        }));
        publishIssue({ kind: 'removed' });
      } else if (status === 400 && intent.kind === 'earlier') {
        publishIssue({ kind: 'restart' });
      } else {
        publishIssue({ kind: 'retry', intent });
      }
    } finally {
      if (current()) {
        readPending.current = null;
        setReading(null);
      }
    }
  }, [accountKey, publishIssue, session, updateSnapshot]);

  useEffect(() => {
    requestRef.current += 1;
    submitGeneration.current += 1;
    submitRef.current = false;
    updateSnapshot(() => ({ account: accountKey, rows: [], nextCursor: null }));
    readPending.current = null;
    openedDetail.current = null;
    publishIssue(null);
    setReading(null);
    setConfirmedFirstPage(false);
    setSubmitError('');
    setSubmitting(null);
    if (accountKey) void load();
    return () => { requestRef.current += 1; submitGeneration.current += 1; };
  }, [accountKey, load, publishIssue, updateSnapshot]);

  useFocusEffect(useCallback(() => {
    const opened = openedDetail.current;
    if (!opened || opened.account !== accountKey || accountRef.current !== accountKey
      || session !== getSessionGeneration() || readPending.current) return;
    openedDetail.current = null;
    void load({ kind: 'return', id: opened.row.id, pharmacyId: opened.row.pharmacy.id });
  }, [accountKey, load, session]));

  const lostAccess = (current: ReadIssue | null) => current?.kind === 'sign-in' || current?.kind === 'unavailable';
  const staleHead = (current: ReadIssue | null) => current?.kind === 'retry'
    && (current.intent.kind === 'first' || current.intent.kind === 'refresh');
  const blockStaleSubmit = (current: ReadIssue | null) => lostAccess(current)
    || (current?.kind === 'retry' && current.intent.kind !== 'earlier');
  const ownsRow = (row: Row) => snapshotRef.current.account === accountKey && snapshotRef.current.rows.includes(row);

  const openDetail = (row: Row) => {
    if (!accountKey || accountRef.current !== accountKey || session !== getSessionGeneration()
      || !ownsRow(row) || lostAccess(issueRef.current) || staleHead(issueRef.current)
      || readPending.current || submitRef.current || openedDetail.current) return;
    openedDetail.current = { account: accountKey, row };
    router.push(`/my-hours/${row.id}` as any);
  };
  const submit = async (row: Row) => {
    if (!canSubmit(row) || submitRef.current || !accountKey || accountRef.current !== accountKey
      || session !== getSessionGeneration() || readPending.current || openedDetail.current
      || !ownsRow(row) || blockStaleSubmit(issueRef.current)) return;
    const action = ++submitGeneration.current;
    const scope = accountKey;
    const current = () => submitGeneration.current === action && accountRef.current === scope && session === getSessionGeneration();
    submitRef.current = true;
    setSubmitting(row.id);
    setSubmitError('');
    try {
      await workforce.submitTimesheet(row.id, row.revision_number!);
      if (current()) await load();
    } catch (err: any) {
      if (current()) setSubmitError(err?.response?.data?.error || err?.message || 'Unable to submit the timesheet.');
    } finally {
      if (current()) {
        submitRef.current = false;
        setSubmitting(null);
      }
    }
  };

  const canShowSnapshot = !!accountKey && snapshot.account === accountKey;
  const loading = checkingAccount || (!!accountKey && (!canShowSnapshot || reading?.kind === 'first'));
  const refreshing = reading?.kind === 'refresh';
  const scopedIssue = canShowSnapshot ? issue : null;
  const olderIssue = scopedIssue?.kind === 'restart' || (scopedIssue?.kind === 'retry' && scopedIssue.intent.kind === 'earlier')
    ? scopedIssue : null;
  const firstIssue = !checkingAccount && !accountKey ? { kind: 'sign-in' as const } : olderIssue ? null : scopedIssue;
  const rowBusy = !!reading || submitting != null;
  const retry = (readIssue: ReadIssue) => {
    if (readIssue.kind === 'sign-in') router.replace('/login' as any);
    else if (readIssue.kind === 'retry') void load(readIssue.intent);
    else if (readIssue.kind === 'restart' || readIssue.kind === 'removed') void load(refresh);
  };

  const notice = (readIssue: ReadIssue) => {
    const intent = readIssue.kind === 'retry' ? readIssue.intent : null;
    const title = readIssue.kind === 'sign-in' ? 'Sign in to view your hours'
      : readIssue.kind === 'unavailable' ? 'Your hours are unavailable'
      : readIssue.kind === 'restart' ? 'Earlier timesheets couldn’t open'
      : readIssue.kind === 'removed' ? 'That timesheet is no longer in this list'
      : intent?.kind === 'earlier' ? 'We couldn’t load earlier timesheets.'
      : intent?.kind === 'return' ? 'We couldn’t check the latest status for that timesheet.'
      : 'We couldn’t load your hours.';
    const description = readIssue.kind === 'unavailable' ? 'Your account couldn’t open this history.'
      : readIssue.kind === 'restart' ? 'Start from your latest timesheets to continue.'
      : readIssue.kind === 'removed' ? 'Reload your hours to check what’s currently available.'
      : intent?.kind === 'refresh' || intent?.kind === 'return' ? 'Last checked timesheets are shown below.' : null;
    const action = readIssue.kind === 'sign-in' ? 'Sign in'
      : readIssue.kind === 'unavailable' ? null
      : readIssue.kind === 'restart' || readIssue.kind === 'removed' ? 'Reload latest'
      : intent?.kind === 'earlier' ? 'Retry earlier'
      : intent?.kind === 'return' ? 'Retry timesheet'
      : 'Try again';
    return <Card mode="outlined" style={styles.notice}>
      <Card.Content style={styles.noticeContent}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" variant="titleSmall">{title}</Text>
        {description ? <Text variant="bodyMedium" style={styles.subtitle}>{description}</Text> : null}
        {action ? <Button mode="outlined" contentStyle={actionSize} disabled={rowBusy}
          onPress={() => retry(readIssue)}>{action}</Button> : null}
      </Card.Content>
    </Card>;
  };

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <RootPageHeader title="My hours" disabled={submitting != null} />
      <ScrollView contentContainerStyle={styles.content} refreshControl={accountKey && !loading && !scopedIssue
        ? <RefreshControl refreshing={refreshing} onRefresh={() => { if (!submitRef.current && !openedDetail.current) void load(refresh); }} /> : undefined}>
        <Text variant="bodyMedium" style={styles.subtitle}>See the hours you've worked and any changes your pharmacy has approved.</Text>
        {firstIssue ? notice(firstIssue) : null}
        {submitError && canShowSnapshot ? <Text accessibilityRole="alert" style={styles.errorText}>{submitError}</Text> : null}
        {loading ? <ActivityIndicator accessibilityLabel="Loading your hours" style={styles.loading} /> : null}
        {reading?.kind === 'return' ? <Text accessibilityLiveRegion="polite" style={styles.subtitle}>Checking the timesheet you opened…</Text> : null}
        {canShowSnapshot && confirmedFirstPage && !scopedIssue && !loading && !refreshing && rows.length === 0 ? (
          <Card mode="outlined" style={styles.card}>
            <Card.Content style={styles.noticeContent}>
              <Text variant="titleMedium">No timesheets yet</Text>
              <Text>Timesheets show up here after you work a rostered shift. Paid by invoice instead? You don&apos;t need a timesheet to invoice.</Text>
              <Button mode="contained" contentStyle={actionSize} onPress={() => router.push(`/${user?.role === 'PHARMACIST' ? 'pharmacist' : 'otherstaff'}/invoice` as any)}>Go to invoices</Button>
              <Button mode="outlined" contentStyle={actionSize} onPress={() => router.push('/attendance/clock' as any)}>Clock &amp; breaks</Button>
            </Card.Content>
          </Card>
        ) : null}
        {rows.map((row) => (
          <Card key={row.id} mode="outlined" style={styles.card}>
            <Card.Content>
              <View style={styles.headerRow}>
                <View style={styles.flex}>
                  <Text variant="titleMedium" style={styles.pharmacy}>{row.pharmacy.name}</Text>
                  <Text variant="bodySmall">{row.start_date} – {row.end_date}</Text>
                </View>
                <Chip compact style={styles.status}>{row.status.replaceAll('_', ' ')}</Chip>
              </View>
              <View style={styles.metricRow}>
                <View><Text variant="labelSmall">Rostered</Text><Text variant="titleMedium">{formatAttendanceMinutes(row.rostered_minutes)}</Text></View>
                <View><Text variant="labelSmall">Worked</Text><Text variant="titleMedium">{formatAttendanceMinutes(row.worked_minutes)}</Text></View>
                <View><Text variant="labelSmall">Leave</Text><Text variant="titleMedium">{formatAttendanceMinutes(row.approved_leave_minutes)}</Text></View>
                <View><Text variant="labelSmall">Reviewed</Text><Text variant="titleMedium">{formatAttendanceMinutes(row.reviewed_minutes)}</Text></View>
              </View>
              <View style={styles.checkRow}>
                {row.blocking_checks > 0 && <Chip compact style={styles.blocker}>{row.blocking_checks} blocking</Chip>}
                {row.warning_checks > 0 && <Chip compact>{row.warning_checks} warnings</Chip>}
                {row.needs_rebuild && <Chip compact>Recalculation pending</Chip>}
              </View>
              <Button mode="outlined" accessibilityLabel="View days and checks" contentStyle={actionSize}
                onPress={() => openDetail(row)} disabled={rowBusy || staleHead(scopedIssue)}>View details</Button>
              <Button mode="contained" accessibilityLabel="Submit reviewed hours" contentStyle={actionSize} style={styles.submit} loading={submitting === row.id}
                disabled={!canSubmit(row) || rowBusy || blockStaleSubmit(scopedIssue)} onPress={() => void submit(row)}>
                Submit hours
              </Button>
            </Card.Content>
          </Card>
        ))}
        {olderIssue ? notice(olderIssue) : nextCursor ? <Button mode="outlined" accessibilityLabel="Load earlier timesheets" contentStyle={actionSize}
          loading={reading?.kind === 'earlier'} disabled={rowBusy || staleHead(scopedIssue)}
          onPress={() => { if (!staleHead(issueRef.current)) void load({ kind: 'earlier', cursor: nextCursor }); }}>Earlier timesheets</Button> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.md, paddingBottom: space['2xl'] },
  title: { fontFamily: font.outfit.semiBold, color: colors.textPrimary },
  subtitle: { color: colors.textSecondary },
  loading: { marginVertical: space['2xl'] },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  notice: { backgroundColor: colors.subtleBg, borderColor: colors.border, borderRadius: radius.card },
  noticeContent: { gap: space.sm },
  errorText: { color: colors.status.red.fg },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  flex: { flexGrow: 1, flexShrink: 1, minWidth: 144 },
  pharmacy: { fontFamily: font.outfit.semiBold, color: colors.textPrimary },
  status: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: colors.tone.violet.bg },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm, marginVertical: space.md },
  checkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  blocker: { backgroundColor: colors.status.red.bg },
  submit: { marginTop: space.sm },
});
