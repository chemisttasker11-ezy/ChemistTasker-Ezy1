import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { fetchBookingHistoryOutcomes } from '@chemisttasker/shared-core';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ResponsiveSegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import { colors, space, touch } from '@/constants/tokens';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

type Side = 'worker' | 'pharmacy';
type Page = Awaited<ReturnType<typeof fetchBookingHistoryOutcomes>>;
type Row = Page['results'][number];

const labels: Record<Row['outcome'], string> = {
  cancelled: 'Cancelled',
  offer_expired: 'Offer expired · No booking confirmed',
  no_show_reported: 'No-show reported · Awaiting review',
  no_show_confirmed: 'No-show confirmed',
  no_show_dismissed: 'No-show report dismissed',
  no_show_reviewed: 'No-show report reviewed',
};
const dayLabel = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const displayDate = (day: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? dayLabel.format(parsed) : null;
};
const caseIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sections = [{ value: 'history', label: 'Shift history' }, { value: 'outcomes', label: 'Booking outcomes' }];

export function BookingHistorySections({ side, pharmacyId, enabled, scopeKey, children }: {
  side: Side; pharmacyId?: number | null; enabled: boolean; scopeKey: string; children: ReactNode;
}) {
  const { user, isLoading, hasCapability } = useAuth();
  const session = getSessionGeneration();
  const scope = JSON.stringify([scopeKey, side, pharmacyId, user?.id, user?.role, session]);
  const [selectedScope, setSelectedScope] = useState<string | null>(null);
  const capability = useRef(hasCapability);
  capability.current = hasCapability;
  // An invalid or newly revoked selection is not an instruction to query all sites.
  const canReadSite = useCallback(() => side === 'worker' || pharmacyId == null
    || (Number.isSafeInteger(pharmacyId) && pharmacyId > 0 && capability.current('MANAGE_ROSTER', pharmacyId)),
  [pharmacyId, side]);
  const available = enabled && !isLoading && user?.id != null && canReadSite();
  const liveScope = useRef<string | null>(null);
  liveScope.current = available ? scope : null;
  useEffect(() => { if (!available) setSelectedScope(null); }, [available]);
  const isCurrent = useCallback(() => liveScope.current === scope && session === getSessionGeneration() && canReadSite(),
    [canReadSite, scope, session]);
  const showOutcomes = available && selectedScope === scope;
  return <View style={styles.page}>
    {available ? <ResponsiveSegmentedButtons accessibilityLabel="History sections" style={styles.sections}
      value={showOutcomes ? 'outcomes' : 'history'} buttons={sections}
      onValueChange={value => setSelectedScope(value === 'outcomes' && isCurrent() ? scope : null)} /> : null}
    {showOutcomes ? <BookingOutcomeList key={scope} side={side} pharmacyId={pharmacyId ?? undefined} isCurrent={isCurrent} /> : children}
  </View>;
}

function BookingOutcomeList({ side, pharmacyId, isCurrent }: { side: Side; pharmacyId?: number; isCurrent: () => boolean }) {
  const router = useRouter();
  const [page, setPage] = useState<Page | null>(null);
  const latestPage = useRef<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ text: string; cursor?: string } | null>(null);
  const focused = useRef(false);
  const activeRequest = useRef<number | null>(null);
  const sequence = useRef(0);
  const current = useCallback(() => focused.current && isCurrent(), [isCurrent]);

  const load = useCallback(async (cursor?: string) => {
    if (!current() || activeRequest.current != null) return;
    const id = ++sequence.current;
    activeRequest.current = id;
    setBusy(true);
    setFailure(null);
    const owns = () => current() && activeRequest.current === id;
    try {
      const result = await fetchBookingHistoryOutcomes(side === 'worker'
        ? { side, ...(cursor ? { cursor } : {}) }
        : { side, ...(pharmacyId != null ? { pharmacyId } : {}), ...(cursor ? { cursor } : {}) });
      if (!owns()) return;
      const previous = cursor ? latestPage.current?.results ?? [] : [];
      const combined = new Map(previous.map(row => [row.key, row]));
      for (const row of result.results) combined.set(row.key, row);
      const nextPage = { ...result, results: [...combined.values()] };
      latestPage.current = nextPage;
      setPage(nextPage);
    } catch (error) {
      if (!owns()) return;
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403 || status === 404) {
        latestPage.current = null;
        setPage(null);
        setFailure({ text: 'Booking outcomes are unavailable for this account or pharmacy.' });
      } else {
        setFailure({ text: 'Could not load booking outcomes. Check your connection and try again.', cursor });
      }
    } finally {
      if (owns()) {
        activeRequest.current = null;
        setBusy(false);
      }
    }
  }, [current, pharmacyId, side]);

  useFocusEffect(useCallback(() => {
    if (!isCurrent()) return;
    focused.current = true;
    void load();
    return () => {
      focused.current = false;
      activeRequest.current = null;
      // Do not show an old private snapshot before rechecking access on return.
      latestPage.current = null;
      setPage(null);
      setFailure(null);
      setBusy(false);
    };
  }, [isCurrent, load]));

  const openCase = (row: Row) => {
    if (!current() || !latestPage.current?.results.includes(row) || row.outcome === 'offer_expired' || !row.caseId || !caseIdPattern.test(row.caseId)) return;
    router.push({ pathname: '/booking-cancellations', params: { caseId: row.caseId,
      ...(side === 'pharmacy' && pharmacyId != null ? { pharmacy_id: String(pharmacyId) } : {}) } });
  };

  return <FlatList data={page?.results ?? []} keyExtractor={item => item.key} style={styles.page}
    contentContainerStyle={styles.list}
    ListHeaderComponent={<>
      <Text variant="titleMedium" accessibilityRole="header">Booking outcomes</Text>
      <Text style={styles.secondary}>{side === 'worker' ? 'Past outcomes for your account.' : 'Past outcomes for your pharmacy selection.'} These records are separate from worked shifts.</Text>
    </>}
    ListEmptyComponent={page && !busy && !failure ? <Text>No booking outcomes yet.</Text> : undefined}
    ListFooterComponent={<>
      {busy ? <BrandActivityIndicator accessibilityLabel="Loading booking outcomes" /> : null}
      {failure ? <View style={styles.group}>
        <Text accessibilityRole="alert">{failure.text}</Text>
        <Button contentStyle={styles.action} onPress={() => void load(failure.cursor)}>Try again</Button>
      </View> : null}
      {!busy && !failure && page?.next ? <Button contentStyle={styles.action} onPress={() => void load(page.next ?? undefined)}>Load more booking outcomes</Button> : null}
    </>}
    renderItem={({ item }) => <View style={styles.row}>
      <Text variant="titleMedium">{labels[item.outcome]}</Text>
      {item.pharmacyName && (side === 'pharmacy' || item.outcome !== 'offer_expired') ? <Text>{item.pharmacyName}</Text> : null}
      {side === 'pharmacy' && item.workerName ? <Text>{item.workerName}</Text> : null}
      {Array.from(new Set(item.workDates)).map(day => {
        const display = displayDate(day);
        return display ? <Text key={day} style={styles.secondary}>{display}</Text> : null;
      })}
      {item.outcome !== 'offer_expired' && item.caseId && caseIdPattern.test(item.caseId)
        ? <Button contentStyle={styles.action} onPress={() => openCase(item)}>View booking case</Button> : null}
    </View>} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  sections: { paddingHorizontal: space.md, marginVertical: space.sm },
  list: { padding: space.lg, gap: space.md },
  row: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: space.sm, gap: space.xs },
  secondary: { color: colors.textSecondary },
  group: { gap: space.sm },
  action: { minHeight: touch.min },
});
