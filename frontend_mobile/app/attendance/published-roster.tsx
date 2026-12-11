import type { PlannedRosterBreakApi } from '@chemisttasker/shared-core';
import React, { useCallback, useRef, useState } from 'react';
import { useWorkspace } from '@/context/WorkspaceContext';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Chip, Icon, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { rosterV2 } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui/ContentState';
import { useAuth } from '@/context/AuthContext';
import { RootPageHeader, useRootBackAction } from '@/components/RootPageHeader';
import { getSessionGeneration } from '@/utils/authSession';
import { isPendingPublishedRoster } from '@/features/parity/PublishedRosterNotice';
import { colors, radius, space, touch } from '@/constants/tokens';

type PublishedShift = {
  planned_breaks?: PlannedRosterBreakApi[];
  planned_break_minutes?: number;
  assignment_id: number;
  period_id: number | null;
  pharmacy_id: number;
  pharmacy_name: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  role: string;
  is_acknowledged: boolean;
  can_acknowledge: boolean;
  published_at?: string | null;
};

const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const occurrenceTime = /^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const publicationTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const isPublication = (value: unknown): value is string => typeof value === 'string' && publicationTime.test(value) &&
  // Normalize only for validation on JS engines that don't parse microseconds.
  // Keep the original, full-precision publication value for the request.
  Number.isFinite(Date.parse(value.replace(/\.\d+/, '.000')));
const errorStatus = (failure: unknown) => (failure as { status?: unknown; response?: { status?: unknown } } | null)
  ?.status ?? (failure as { response?: { status?: unknown } } | null)?.response?.status;
const unavailable = (status: unknown) => status === 401 || status === 403 || status === 404;

type Snapshot = { rows: PublishedShift[]; actionable: Map<number, string> };
type RosterProblem = 'unavailable' | 'retry' | 'verify';
type AckReceipt = { periodId: number; publishedAt: string };
const staleMessage = 'The roster changed. Review the latest shifts before marking the week as seen.';

function readRoster(value: unknown, workerId: number): Snapshot | null {
  const result = value as { worker_id?: unknown; total_shifts?: unknown; shifts?: unknown[] } | null;
  if (result?.worker_id !== workerId || !Array.isArray(result.shifts) || result.total_shifts !== result.shifts.length) return null;
  const assignments = new Set<number>(), periods = new Map<number, string>(), actionable = new Map<number, string>();
  const rows: PublishedShift[] = [];
  for (const item of result.shifts) {
    const row = item as PublishedShift | null;
    if (!row || !positiveId(row.assignment_id) || assignments.has(row.assignment_id) || !positiveId(row.pharmacy_id) ||
      !(row.period_id === null || positiveId(row.period_id)) ||
      typeof row.pharmacy_name !== 'string' || typeof row.role !== 'string' ||
      typeof row.start_time !== 'string' || !occurrenceTime.test(row.start_time) ||
      typeof row.end_time !== 'string' || !occurrenceTime.test(row.end_time) ||
      typeof row.slot_date !== 'string' || !isoDay.test(row.slot_date) ||
      typeof row.can_acknowledge !== 'boolean' || typeof row.is_acknowledged !== 'boolean' ||
      (row.can_acknowledge && row.period_id === null) ||
      (row.published_at != null && !isPublication(row.published_at)) ||
      (row.planned_breaks != null && (!Array.isArray(row.planned_breaks) || row.planned_breaks.some(item =>
        !item || typeof item.minutes !== 'number' || typeof item.start_time !== 'string' ||
        (item.kind !== 'PAID' && item.kind !== 'UNPAID')))) ||
      (row.planned_break_minutes != null && typeof row.planned_break_minutes !== 'number')) return null;
    const date = new Date(row.slot_date + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.slot_date) return null;
    assignments.add(row.assignment_id);
    rows.push(row);
    if (row.period_id !== null) {
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      const binding = JSON.stringify([row.pharmacy_id, date.toISOString().slice(0, 10),
        row.published_at ?? null, row.can_acknowledge, row.is_acknowledged]);
      const previous = periods.get(row.period_id);
      if (previous && previous !== binding) return null;
      periods.set(row.period_id, binding);
      if (isPendingPublishedRoster(row) && isPublication(row.published_at)) {
        actionable.set(row.period_id, row.published_at);
      }
    }
  }
  return { rows, actionable };
}

// The registered screen spans all the signed-in worker's pharmacies and weeks.
// Do not reuse rows or closures across accounts, even if ids recur after login.
export default function WorkerPublishedRosterScreen() {
  const { user } = useAuth();
  const session = getSessionGeneration();
  return positiveId(user?.id)
    ? <WorkerRosterForSession key={`${user.id}:${session}`} workerId={user.id} session={session} />
    : null;
}

function WorkerRosterForSession({ workerId, session }: { workerId: number; session: number }) {
  const request = useRef(0), focus = useRef(0), focused = useRef(false);
  const latest = useRef<Snapshot | null>(null);
  const busyRef = useRef<object | null>(null);
  // A successful command receipt is not proof of what the worker roster currently displays.
  const pendingReceipt = useRef<AckReceipt | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<RosterProblem | null>(null);
  const { selectedPharmacyName } = useWorkspace();
  const { handleBack } = useRootBackAction({ active: false });
  const [notice, setNotice] = useState<{ text: string; success: boolean } | null>(null);
  const [busyPeriod, setBusyPeriod] = useState<number | null>(null);

  const ownsFocus = useCallback((epoch: number) => focused.current && epoch === focus.current &&
    session === getSessionGeneration(), [session]);

  const load = useCallback(async (epoch: number, noticeStale = false) => {
    if (!ownsFocus(epoch) || busyRef.current) return;
    const serial = ++request.current;
    const receipt = pendingReceipt.current;
    const ownsRead = () => ownsFocus(epoch) && serial === request.current;
    latest.current = null;
    setLoading(true);
    setProblem(null);
    setSnapshot(null);
    setNotice(noticeStale ? { text: staleMessage, success: false } : null);
    try {
      const response = await rosterV2.getWorkerRoster({});
      if (!ownsRead()) return;
      const roster = readRoster(response, workerId);
      if (!roster) {
        setProblem(receipt ? 'verify' : 'retry');
        return;
      }
      latest.current = roster;
      setSnapshot(roster);
      if (receipt) {
        const matches = roster.rows.filter(row => row.period_id === receipt.periodId && row.published_at === receipt.publishedAt);
        if (matches.length && matches.every(row => row.is_acknowledged)) {
          pendingReceipt.current = null;
          setNotice({ text: 'Your manager can now see that you’ve seen this roster.', success: true });
        } else if (roster.rows.some(row => row.period_id === receipt.periodId && isPublication(row.published_at) && row.published_at !== receipt.publishedAt)) {
          pendingReceipt.current = null;
          setNotice({ text: staleMessage, success: false });
        } else {
          setProblem('verify');
        }
      }
    } catch (failure) {
      if (!ownsRead()) return;
      setProblem(unavailable(errorStatus(failure)) ? 'unavailable' : receipt ? 'verify' : 'retry');
    } finally {
      if (ownsRead()) setLoading(false);
    }
  }, [ownsFocus, workerId]);

  useFocusEffect(useCallback(() => {
    const epoch = ++focus.current;
    focused.current = true;
    setBusyPeriod(null);
    void load(epoch);
    return () => {
      focused.current = false;
      ++focus.current;
      ++request.current;
      latest.current = null;
      busyRef.current = null;
    };
  }, [load]));

  const acknowledge = async (periodId: number, publishedAt: string, viewed: Snapshot) => {
    const epoch = focus.current;
    if (!ownsFocus(epoch) || busyRef.current || pendingReceipt.current || latest.current !== viewed ||
      viewed.actionable.get(periodId) !== publishedAt) return;
    const operation = {};
    busyRef.current = operation;
    const ownsWrite = () => ownsFocus(epoch) && busyRef.current === operation;
    setBusyPeriod(periodId);
    setNotice(null);
    setProblem(null);
    let refreshAfterWrite = false;
    let noticeStale = false;
    try {
      const response = await rosterV2.acknowledge({ period_id: periodId, published_at: publishedAt, notes: 'Acknowledged in the mobile app' }) as {
        status?: unknown; period_id?: unknown;
      } | null;
      if (!ownsWrite()) return;
      if (response?.status === 'ACKNOWLEDGED' && response.period_id === periodId) {
        pendingReceipt.current = { periodId, publishedAt };
        refreshAfterWrite = true;
      } else {
        latest.current = null;
        setSnapshot(null);
        setProblem('verify');
      }
    } catch (failure) {
      if (!ownsWrite()) return;
      const status = errorStatus(failure);
      if (status === 409) {
        noticeStale = true;
        refreshAfterWrite = true;
      } else if (unavailable(status)) {
        latest.current = null;
        setSnapshot(null);
        setProblem('unavailable');
      } else {
        latest.current = null;
        setSnapshot(null);
        setProblem('verify');
      }
    } finally {
      if (ownsWrite()) {
        busyRef.current = null;
        setBusyPeriod(null);
        if (refreshAfterWrite) void load(epoch, noticeStale);
      }
    }
  };
  const epoch = focus.current;
  const refresh = () => void load(epoch);
  const shifts = snapshot?.rows ?? [];
  const receipt = pendingReceipt.current;
  const seenPeriods = new Set<number>();

  return <><RootPageHeader title="Published shifts" /><ScrollView style={styles.page} contentContainerStyle={styles.content}>
    {selectedPharmacyName ? <Text style={styles.pharmacy}>{selectedPharmacyName}</Text> : null}
    <Text style={styles.subtext}>Review your published pharmacy shifts. Marking a roster as seen is optional. It does not confirm or change your shifts.</Text>
    {notice ? <Text accessibilityLiveRegion="polite" style={notice.success ? styles.success : styles.subtext}>{notice.text}</Text> : null}
    {problem === 'unavailable' ? <ContentState kind="error" title="Published roster unavailable"
      description="You can’t open this roster right now." actionLabel="Leave published shifts" onAction={handleBack} />
      : problem ? <ContentState kind="error"
        title={problem === 'verify' ? 'Roster status not confirmed' : 'Couldn’t load published shifts'}
        description={problem === 'verify'
          ? 'We couldn’t confirm that the roster was marked as seen.'
          : 'We couldn’t check which shifts are published.'}
        actionLabel={problem === 'verify' ? 'Check roster status' : 'Try again'} onAction={refresh} />
      : null}
    {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.subtext}>Loading published shifts…</Text></View>
      : !problem && snapshot && shifts.length === 0 ? <ContentState kind="empty" icon={<Icon source="calendar" size={24} />} title="No published shifts" description="Your pharmacy's published roster will appear here." actionLabel="Refresh roster" onAction={refresh} />
      : snapshot?.rows.map(shift => {
        const period = shift.period_id;
        const publication = period == null ? undefined : snapshot.actionable.get(period);
        const showAction = period != null && !receipt && publication !== undefined && !seenPeriods.has(period);
        const uncertain = receipt && period === receipt.periodId && shift.published_at === receipt.publishedAt;
        if (showAction && period != null) seenPeriods.add(period);
        return <Card key={shift.assignment_id} mode="outlined" style={styles.card}>
          <Card.Content style={styles.cardContent}>
            <View style={styles.row}>
              <Text style={styles.pharmacy}>{shift.pharmacy_name}</Text>
              <Chip compact style={shift.is_acknowledged ? styles.acknowledged : styles.awaiting}>{uncertain ? 'Status unconfirmed' : shift.is_acknowledged ? 'Acknowledged' : 'Not acknowledged'}</Chip>
            </View>
            <Text style={styles.shift}>{shift.slot_date} · {String(shift.start_time || '').slice(0,5)}–{String(shift.end_time || '').slice(0,5)}</Text>
            {shift.planned_breaks?.map((row,index)=><Text key={index} style={styles.subtext}>Planned {row.kind==='PAID'?'paid':'unpaid'} break: {row.minutes} min at {row.start_time} (pharmacy local time)</Text>)}
            {!shift.planned_breaks?.length && shift.planned_break_minutes ? <Text style={styles.subtext}>Planned unpaid break: {shift.planned_break_minutes} min (time not scheduled)</Text> : null}
            <Text style={styles.subtext}>{String(shift.role || '').replace(/_/g, ' ')}</Text>
            {showAction && period != null && publication ? <Button mode="contained" disabled={busyPeriod !== null || loading} loading={busyPeriod === period} onPress={() => void acknowledge(period, publication, snapshot)} contentStyle={styles.action}>Mark this week as seen</Button> : null}
          </Card.Content>
        </Card>;
      })}
    {!loading && shifts.some(shift => isPendingPublishedRoster(shift) && !shift.published_at) ?
      <Text style={styles.subtext}>Refresh roster to load the current publication before marking this week as seen.</Text> : null}
    {!loading && !problem && shifts.length > 0 ? (
      <Button mode="outlined" onPress={refresh} disabled={busyPeriod !== null} contentStyle={styles.action}>Refresh roster</Button>
    ) : null}
  </ScrollView></>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.md, paddingBottom: space['3xl'] },
  title: { color: colors.textPrimary, fontWeight: '700' },
  subtext: { color: colors.textSecondary, lineHeight: 20 },
  success: { color: colors.status.green.fg },
  loading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.lg },
  card: { borderRadius: radius.card, borderColor: colors.border, backgroundColor: colors.surfaceBg },
  cardContent: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  pharmacy: { flex: 1, color: colors.textPrimary, fontWeight: '700' },
  shift: { color: colors.textPrimary, fontWeight: '600' },
  acknowledged: { backgroundColor: colors.status.green.bg },
  awaiting: { backgroundColor: colors.status.amber.bg },
  action: { minHeight: touch.min },
});
