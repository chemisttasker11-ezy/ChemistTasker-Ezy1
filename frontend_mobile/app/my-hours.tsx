import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { formatAttendanceMinutes, workforce } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { RootPageHeader } from '@/components/RootPageHeader';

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

export default function MyHoursScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const session = getSessionGeneration();
  const accountKey = user?.id ? `${user.id}:${session}` : '';
  const accountRef = useRef(accountKey);
  accountRef.current = accountKey;
  const requestRef = useRef(0);
  const pagePending = useRef(false);
  const submitRef = useRef(false);
  const submitGeneration = useRef(0);
  const [snapshot, setSnapshot] = useState<{ account: string; rows: Row[]; nextCursor: string | null }>({ account: '', rows: [], nextCursor: null });
  const rows = snapshot.account === accountKey ? snapshot.rows : [];
  const nextCursor = snapshot.account === accountKey ? snapshot.nextCursor : null;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [failedFirstPage, setFailedFirstPage] = useState(false);
  const [submitting, setSubmitting] = useState<number | null>(null);

  const load = useCallback(async (refresh = false, cursor?: string) => {
    if (session !== getSessionGeneration() || (cursor && pagePending.current)) return;
    const request = ++requestRef.current;
    const current = () => request === requestRef.current && accountRef.current === accountKey && session === getSessionGeneration();
    if (!accountKey) {
      setLoading(false);
      return;
    }
    pagePending.current = true;
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    setFailedFirstPage(false);
    try {
      const response = await workforce.getMyHoursHistory(cursor ? { cursor } : undefined);
      if (current()) setSnapshot(previous => ({
        account: accountKey, nextCursor: response.next_cursor,
        rows: cursor && previous.account === accountKey
          ? [...previous.rows, ...response.items.filter(item => !previous.rows.some(row => row.id === item.id))]
          : response.items,
      }));
    } catch {
      if (current()) {
        setFailedFirstPage(!cursor);
        setError(cursor ? 'We couldn’t load earlier timesheets.' : 'We couldn’t load your hours.');
      }
    } finally {
      if (current()) {
        pagePending.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [accountKey, session]);

  useEffect(() => {
    requestRef.current += 1;
    submitGeneration.current += 1;
    submitRef.current = false;
    setSnapshot({ account: accountKey, rows: [], nextCursor: null });
    pagePending.current = false;
    setError('');
    setFailedFirstPage(false);
    setSubmitting(null);
    setRefreshing(false);
    setLoading(Boolean(accountKey));
    if (accountKey) void load();
    return () => { requestRef.current += 1; submitGeneration.current += 1; };
  }, [accountKey, load]);

  const submit = async (row: Row) => {
    if (!row.revision_number || submitRef.current || !accountKey) return;
    const action = ++submitGeneration.current;
    const scope = accountKey;
    const current = () => submitGeneration.current === action && accountRef.current === scope && session === getSessionGeneration();
    submitRef.current = true;
    setSubmitting(row.id);
    setError('');
    setFailedFirstPage(false);
    try {
      await workforce.submitTimesheet(row.id, row.revision_number);
      if (current()) await load();
    } catch (err: any) {
      if (current()) setError(err?.response?.data?.error || err?.message || 'Unable to submit the timesheet.');
    } finally {
      if (current()) {
        submitRef.current = false;
        setSubmitting(null);
      }
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <RootPageHeader title="My Hours" disabled={submitting != null} />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}>
        <Text variant="headlineMedium" style={styles.title}>My Hours</Text>
        <Text variant="bodyMedium" style={styles.subtitle}>Compare rostered and captured hours. Your manager must correct source attendance before approved time changes.</Text>
        {!!error && (
          <Card style={styles.errorCard}>
            <Card.Content>
              <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text>
              {failedFirstPage && <Button mode="text" disabled={loading || refreshing || submitting != null} onPress={() => void load()}>Try again</Button>}
            </Card.Content>
          </Card>
        )}
        {loading && <ActivityIndicator style={styles.loading} />}
        {!error && !loading && !refreshing && rows.length === 0 && (
          <Card>
            <Card.Content>
              <Text>No timesheet periods are available yet.</Text>
              <Text variant="bodySmall">If an invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice.</Text>
            </Card.Content>
          </Card>
        )}
        {rows.map((row) => (
          <Card key={row.id} style={styles.card}>
            <Card.Content>
              <View style={styles.headerRow}>
                <View style={styles.flex}>
                  <Text variant="titleMedium" style={styles.pharmacy}>{row.pharmacy.name}</Text>
                  <Text variant="bodySmall">{row.start_date} – {row.end_date}</Text>
                </View>
                <Chip compact>{row.status.replaceAll('_', ' ')}</Chip>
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
              <Button mode="outlined" onPress={() => router.push(`/my-hours/${row.id}` as any)} disabled={submitting != null}>View days & checks</Button>
              <Button mode="contained" loading={submitting === row.id} disabled={!row.revision_number || row.needs_rebuild || row.status === 'APPROVED' || row.status === 'SUBMITTED' || row.status === 'LOCKED' || submitting != null} onPress={() => submit(row)}>
                Submit reviewed hours
              </Button>
            </Card.Content>
          </Card>
        ))}
        {nextCursor ? <Button mode="outlined" disabled={loading || refreshing || submitting != null} onPress={() => void load(false, nextCursor)}>Load earlier timesheets</Button> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7FAFF' },
  content: { padding: 18, gap: 14, paddingBottom: 40 },
  title: { fontWeight: '800', color: '#06214A' },
  subtitle: { color: '#52617A', marginBottom: 6 },
  loading: { marginVertical: 32 },
  card: { backgroundColor: '#FFFFFF' },
  errorCard: { backgroundColor: '#FFF1F0' },
  errorText: { color: '#B42318' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  pharmacy: { fontWeight: '800' },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginVertical: 16 },
  checkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  blocker: { backgroundColor: '#FEE4E2' },
});
