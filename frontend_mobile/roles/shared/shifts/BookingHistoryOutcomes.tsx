import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Text } from 'react-native-paper';
import { Button } from '@/components/ui/Button';
import { fetchBookingHistoryOutcomes } from '@chemisttasker/shared-core';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { ResponsiveSegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import { colors, font, radius, space } from '@/constants/tokens';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

type Side = 'worker' | 'pharmacy';
type Page = Awaited<ReturnType<typeof fetchBookingHistoryOutcomes>>;
type Row = Page['results'][number];

const labels: Record<Row['outcome'], string> = {
  cancelled: 'Cancelled',
  offer_expired: 'Offer expired',
  no_show_reported: 'No-show reported',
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
    {showOutcomes ? <BookingOutcomeList key={scope} side={side} pharmacyId={pharmacyId ?? undefined}
      isCurrent={isCurrent} onBackToHistory={() => { if (isCurrent()) setSelectedScope(null); }} /> : children}
  </View>;
}

function BookingOutcomeList({ side, pharmacyId, isCurrent, onBackToHistory }:
  { side: Side; pharmacyId?: number; isCurrent: () => boolean; onBackToHistory: () => void }) {
  const router = useRouter();
  const [page, setPage] = useState<Page | null>(null);
  const latestPage = useRef<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ kind: 'access' | 'connection'; text: string; cursor?: string } | null>(null);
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
        setFailure({ kind: 'access', text: 'Booking outcomes are unavailable for this account or pharmacy.' });
      } else {
        setFailure({ kind: 'connection', text: 'Could not load booking outcomes. Check your connection and try again.', cursor });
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
    ListHeaderComponent={<View style={styles.header}>
      <Text variant="titleLarge" accessibilityRole="header" style={styles.heading}>Booking outcomes</Text>
      <Text variant="bodyMedium" style={styles.secondary}>
        {side === 'worker' ? 'Past outcomes for your account.' : 'Past outcomes for your pharmacy selection.'} These records are separate from worked shifts.
      </Text>
    </View>}
    ListEmptyComponent={page && !busy && !failure ? <View style={styles.state}>
      <Text variant="titleMedium" accessibilityRole="header" style={styles.heading}>No booking outcomes yet</Text>
      <Text variant="bodyMedium" style={styles.secondary}>Cancelled bookings, expired offers and no-show case outcomes will appear here. Look in Shift history for completed work.</Text>
      <Button label="Back to shift history" variant="outlined" onPress={onBackToHistory} />
    </View> : undefined}
    ListFooterComponent={<>
      {busy ? <View style={styles.progress}>
        <BrandActivityIndicator accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text accessibilityLiveRegion="polite" variant="bodyMedium" style={styles.progressText}>
          {page ? 'Loading more booking outcomes…' : 'Loading booking outcomes…'}
        </Text>
      </View> : null}
      {failure ? <View style={styles.state}>
        <Text accessibilityRole="alert" variant="titleMedium" style={styles.heading}>
          {failure.kind === 'access' ? 'Booking outcomes unavailable' : failure.cursor ? 'More outcomes couldn’t load' : 'Booking outcomes couldn’t load'}
        </Text>
        <Text variant="bodyMedium" style={styles.secondary}>{failure.text}</Text>
        {failure.kind === 'access' ? <Button label="Back to shift history" onPress={onBackToHistory} /> : null}
        <Button label="Try again" variant="outlined" onPress={() => void load(failure.cursor)} />
      </View> : null}
      {!busy && !failure && page?.next ? <Button label="Load more booking outcomes" variant="outlined" onPress={() => void load(page.next ?? undefined)} /> : null}
    </>}
    renderItem={({ item }) => {
      const expired = item.outcome === 'offer_expired';
      const dates = Array.from(new Set(item.workDates)).map(displayDate).filter((date): date is string => Boolean(date));
      return <View style={styles.row}>
        <View style={styles.identity}>
          <Text variant="titleMedium" accessibilityRole="header" style={styles.heading}>{labels[item.outcome]}</Text>
          {item.outcome === 'no_show_reported' ? <Text variant="labelMedium" style={styles.pending}>Awaiting review</Text> : null}
          {expired ? <Text variant="bodyMedium" style={styles.secondary}>No booking confirmed</Text> : null}
          {item.pharmacyName && (side === 'pharmacy' || !expired) ? <Text variant="bodyMedium" style={styles.name}>{item.pharmacyName}</Text> : null}
          {side === 'pharmacy' && item.workerName ? <Text variant="bodyMedium" style={styles.secondary}>{item.workerName}</Text> : null}
        </View>
        {dates.length ? <View style={styles.dates}>
          <Text variant="labelMedium" style={styles.name}>{expired ? 'Offer dates' : 'Booking dates'}</Text>
          <View style={styles.dateList}>{dates.map(date => <Text key={date} variant="bodySmall" style={styles.date}>{date}</Text>)}</View>
        </View> : null}
        {!expired && item.caseId && caseIdPattern.test(item.caseId)
          ? <Button label="View booking case" variant="outlined" onPress={() => openCase(item)} /> : null}
      </View>;
    }} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  sections: { paddingHorizontal: space.md, marginVertical: space.sm },
  list: { width: '100%', maxWidth: 704, alignSelf: 'center', padding: space.lg, paddingBottom: space['2xl'], gap: space.md },
  header: { gap: space.xs, marginBottom: space.xs },
  heading: { color: colors.textPrimary, fontFamily: font.outfit.medium },
  secondary: { color: colors.textSecondary },
  name: { color: colors.textPrimary, fontFamily: font.inter.semiBold },
  row: { backgroundColor: colors.surfaceBg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: space.lg, gap: space.md },
  identity: { gap: space.xs },
  pending: { color: colors.status.amber.fg, backgroundColor: colors.status.amber.bg, borderRadius: radius.control, alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: space.sm, paddingVertical: space.xs, marginBottom: space.xs },
  dates: { gap: space.xs },
  dateList: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  date: { color: colors.textSecondary, backgroundColor: colors.subtleBg, borderRadius: radius.control, paddingHorizontal: space.sm, paddingVertical: space.xs, maxWidth: '100%' },
  state: { backgroundColor: colors.surfaceBg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: space.lg, gap: space.sm },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  progressText: { color: colors.textSecondary, flex: 1, minWidth: 0 },
});
