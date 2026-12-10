import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Divider, Surface, Text } from 'react-native-paper';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { fetchPillBalanceService, fetchPillHistoryService, fetchPillReferralsService } from '@chemisttasker/shared-core';
import { colors, themed } from '@/constants/tokens';

type PillBalance = {
  balance: number;
  shift_post_cost: number;
};

type PillLedgerEntry = {
  id: number;
  entry_type: string;
  source: string;
  delta: number;
  balance_after: number;
  description: string;
  rule_code?: string | null;
  referral_type?: string | null;
  shift_id?: number | null;
  created_at: string;
};

type PillReferralEvent = {
  id: number;
  referral_type: string;
  status: string;
  referred_user_email?: string | null;
  referred_email?: string | null;
  shift_id?: number | null;
  created_at: string;
};

const formatSource = (source?: string) =>
  String(source || 'PILL_ACTIVITY')
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const formatDate = (value?: string) => {
  if (!value) return '';
  try {
    return new Date(value).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return value;
  }
};

const ACTIVITY_PAGE_SIZE = 10;

type PillSnapshot = { balance: PillBalance; entries: PillLedgerEntry[]; referrals: PillReferralEvent[] };
type PillRead = { kind: 'loading' } | { kind: 'ready'; data: PillSnapshot } |
  { kind: 'retry' | 'sign-in' | 'unavailable' };
const emptySnapshot: PillSnapshot = { balance: { balance: 0, shift_post_cost: 0 }, entries: [], referrals: [] };

function PillReadState({ title, body, busy, action }: {
  title: string; body?: string; busy?: boolean; action?: { label: string; press: () => void };
}) {
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <Surface style={styles.readPanel}>
          <View style={styles.readState} accessibilityLiveRegion="polite">
            {busy ? <BrandActivityIndicator size="small" accessibilityLabel="Loading pill rewards" /> : null}
            <Text accessibilityRole="header" variant="titleMedium">{title}</Text>
            {body ? <Text variant="bodyMedium">{body}</Text> : null}
            {action ? <Button style={styles.readAction} contentStyle={styles.readAction} mode="outlined" onPress={action.press}>{action.label}</Button> : null}
          </View>
        </Surface>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function PillsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const { isLoading, user, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const params = useLocalSearchParams<{ pharmacyId?: string }>();
  const pharmacyId = typeof params.pharmacyId === 'string' ? params.pharmacyId : null;
  const signIn = () => router.replace({ pathname: '/login', params: { returnTo: pathname } });
  if (isLoading || (user && identityGeneration !== generation)) {
    return <PillReadState title="Checking your account" busy />;
  }
  if (!user?.id) {
    return <PillReadState title="Sign in to view your pills" action={{ label: 'Sign in', press: signIn }} />;
  }
  return <ScopedPillsScreen key={JSON.stringify([generation, user.id, pathname, pharmacyId])}
    generation={generation} pharmacyId={pharmacyId} signIn={signIn} />;
}

function ScopedPillsScreen({ generation, pharmacyId, signIn }: {
  generation: number; pharmacyId: string | null; signIn: () => void;
}) {
  const router = useRouter();
  const [read, setRead] = useState<PillRead>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [activityPage, setActivityPage] = useState(1);
  const alive = useRef(false);
  const inFlight = useRef(false);

  const loadPills = useCallback(async () => {
    const current = () => alive.current && getSessionGeneration() === generation;
    if (!current() || inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const [balanceRes, historyRes, referralRes] = await Promise.all([
        fetchPillBalanceService(),
        fetchPillHistoryService(),
        fetchPillReferralsService(),
      ]);
      if (!current()) return;
      const entries = Array.isArray(historyRes?.results) ? historyRes.results : Array.isArray(historyRes) ? historyRes : null;
      const referrals = Array.isArray(referralRes?.results) ? referralRes.results : Array.isArray(referralRes) ? referralRes : null;
      if (!Number.isFinite(balanceRes?.balance) || !Number.isFinite(balanceRes?.shift_post_cost) || !entries || !referrals) {
        setRead({ kind: 'retry' });
        return;
      }
      setRead({ kind: 'ready', data: { balance: balanceRes, entries, referrals } });
    } catch (error) {
      if (!current()) return;
      const { status } = (error ?? {}) as { status?: number };
      setRead({ kind: status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry' });
    } finally {
      inFlight.current = false;
      if (current()) setRefreshing(false);
    }
  }, [generation]);

  useEffect(() => {
    alive.current = true;
    void loadPills();
    return () => { alive.current = false; };
  }, [loadPills]);

  const { balance, entries, referrals } = read.kind === 'ready' ? read.data : emptySnapshot;

  const earned = useMemo(
    () => entries.filter((entry) => entry.delta > 0).reduce((sum, entry) => sum + entry.delta, 0),
    [entries]
  );
  const spent = useMemo(
    () => Math.abs(entries.filter((entry) => entry.delta < 0).reduce((sum, entry) => sum + entry.delta, 0)),
    [entries]
  );
  const pendingReferrals = useMemo(
    () => referrals.filter((event) => event.status === 'CLAIMED'),
    [referrals]
  );
  const sharedReferralLinks = useMemo(
    () => referrals.filter((event) => event.status === 'PENDING' && !event.referred_user_email),
    [referrals]
  );
  const sharedShiftLinks = useMemo(
    () => sharedReferralLinks.filter((event) => event.referral_type === 'SHIFT'),
    [sharedReferralLinks]
  );
  const sharedFriendLinks = useMemo(
    () => sharedReferralLinks.filter((event) => event.referral_type === 'FRIEND'),
    [sharedReferralLinks]
  );
  const awardedReferrals = useMemo(
    () => referrals.filter((event) => event.status === 'AWARDED'),
    [referrals]
  );
  const latestSharedLink = sharedReferralLinks[0];
  const activityPageCount = Math.ceil(entries.length / ACTIVITY_PAGE_SIZE);
  const visibleEntries = useMemo(
    () => entries.slice((activityPage - 1) * ACTIVITY_PAGE_SIZE, activityPage * ACTIVITY_PAGE_SIZE),
    [activityPage, entries]
  );

  useEffect(() => {
    if (activityPage > Math.max(activityPageCount, 1)) {
      setActivityPage(1);
    }
  }, [activityPage, activityPageCount]);

  if (read.kind !== 'ready') {
    if (read.kind === 'loading' || refreshing) return <PillReadState title="Loading pill rewards" busy />;
    if (read.kind === 'sign-in') return <PillReadState title="Sign in to view your pills"
      body="Your session ended. Sign in to see your balance and activity." action={{ label: 'Sign in', press: signIn }} />;
    if (read.kind === 'unavailable') return <PillReadState title="Pill rewards are unavailable"
      body="We couldn’t open this page for your account." action={{ label: 'Go to dashboard', press: () => router.replace('/') }} />;
    return <PillReadState title="Could not load your pills" body="Try again to check your balance and activity."
      action={{ label: 'Try again', press: () => void loadPills() }} />;
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadPills} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <Surface style={styles.heroSurface}>
          <LinearGradient colors={[colors.accent, colors.persona.pharmacist.accentFill]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroGradient}>
            <View style={styles.heroText}>
              <Text variant="labelMedium" style={styles.eyebrow}>
                Pill rewards
              </Text>
              <View style={styles.balanceRow}>
                <Text variant="displaySmall" style={styles.balanceValue}>
                  {balance.balance}
                </Text>
                <Text variant="titleMedium" style={styles.balanceLabel}>
                  pills
                </Text>
              </View>
              <Text variant="bodySmall" style={styles.heroDescription}>
                A readable summary of every action that added or used pills for shift posting.
              </Text>
              {pharmacyId ? (
                <Text variant="bodySmall" style={styles.heroContext}>
                  Viewing from Pharmacy #{pharmacyId} · Your personal balance
                </Text>
              ) : null}
              <View style={styles.heroChips}>
                <Chip compact style={styles.heroChip} textStyle={styles.heroChipText}>
                  {earned} earned
                </Chip>
                <Chip compact style={styles.heroChip} textStyle={styles.heroChipText}>
                  {spent} spent
                </Chip>
              </View>
            </View>
            <Image source={require('@/assets/images/drugs.png')} style={styles.heroImage} resizeMode="contain" />
          </LinearGradient>
        </Surface>

        <View style={styles.rateRow}>
          <Surface style={styles.rateCard}>
            <Text variant="labelMedium" style={styles.rateLabel}>
              Shift post cost
            </Text>
            <Text variant="headlineSmall" style={styles.rateValue}>
              {balance.shift_post_cost}
            </Text>
            <Text variant="bodySmall" style={styles.rateHelp}>
              pills
            </Text>
          </Surface>
          <Surface style={styles.rateCard}>
            <Text variant="labelMedium" style={styles.rateLabel}>
              Current balance
            </Text>
            <Text variant="headlineSmall" style={styles.rateValue}>
              {balance.balance}
            </Text>
            <Text variant="bodySmall" style={styles.rateHelp}>
              pills
            </Text>
          </Surface>
        </View>

        <Button mode="outlined" style={styles.rewardsButton} onPress={() => { if (getSessionGeneration() === generation) router.push('/rewards/pills'); }}>
          Referral code &amp; rewards
        </Button>

        <Surface style={styles.activityCard}>
          <View style={styles.activityHeader}>
            <Text variant="titleMedium" style={styles.activityTitle}>
              Referral Pipeline
            </Text>
            <Text variant="bodySmall" style={styles.activitySubtitle}>
              Shared links, registrations waiting for verification, and completed rewards.
            </Text>
          </View>
          <Divider />
          <View style={styles.pipelineBody}>
            <View style={styles.pipelineGrid}>
              {[
                ['Shift links', sharedShiftLinks.length],
                ['Friend links', sharedFriendLinks.length],
                ['Waiting', pendingReferrals.length],
                ['Awarded', awardedReferrals.length],
              ].map(([label, value]) => (
                <View key={String(label)} style={styles.pipelineStat}>
                  <Text style={styles.pipelineValue}>{value}</Text>
                  <Text style={styles.pipelineLabel}>{label}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.pipelineLatest}>
              {latestSharedLink
                ? `Latest shared link: ${
                    latestSharedLink.referral_type === 'SHIFT' ? 'shift' : 'friend'
                  } referral${
                    latestSharedLink.shift_id ? ` for Shift #${latestSharedLink.shift_id}` : ''
                  }, created ${formatDate(latestSharedLink.created_at)}.`
                : 'No referral links have been created yet.'}
            </Text>
          </View>
        </Surface>

        <Surface style={styles.activityCard}>
          <View style={styles.activityHeader}>
            <Text variant="titleMedium" style={styles.activityTitle}>
              Pending Referrals
            </Text>
            <Text variant="bodySmall" style={styles.activitySubtitle}>
              Registered referrals waiting for profile verification.
            </Text>
          </View>
          <Divider />
          {pendingReferrals.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No pending referrals.</Text>
              <Text style={styles.emptyText}>No registered referrals are waiting for verification.</Text>
            </View>
          ) : (
            pendingReferrals.map((event, index) => (
              <View key={event.id}>
                <View style={styles.entryRow}>
                  <View style={styles.entryCopy}>
                    <Text variant="labelLarge" style={styles.entryTitle}>
                      {event.referral_type === 'SHIFT' ? 'Shift referral' : 'Friend referral'}
                      {event.shift_id ? ` - Shift #${event.shift_id}` : ''}
                    </Text>
                    <Text variant="bodySmall" style={styles.entryMeta}>
                      {event.referred_user_email || event.referred_email || 'Registered user waiting for verification'}
                    </Text>
                    <Text variant="bodySmall" style={styles.entryDate}>
                      {formatDate(event.created_at)}
                    </Text>
                  </View>
                  <Chip compact>waiting</Chip>
                </View>
                {index < pendingReferrals.length - 1 ? <Divider /> : null}
              </View>
            ))
          )}
        </Surface>

        <Surface style={styles.activityCard}>
          <View style={styles.activityHeader}>
            <Text variant="titleMedium" style={styles.activityTitle}>
              Pill Activity
            </Text>
            <Text variant="bodySmall" style={styles.activitySubtitle}>
              Each referral and pill payment appears here.
            </Text>
          </View>
          <Divider />
          {entries.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No pill activity yet.</Text>
              <Text style={styles.emptyText}>Referrals and future pill payments will appear here.</Text>
            </View>
          ) : (
            visibleEntries.map((entry, index) => (
              <View key={entry.id}>
                <View style={styles.entryRow}>
                  <View style={styles.entryCopy}>
                    <Text variant="labelLarge" style={styles.entryTitle}>
                      {entry.description || formatSource(entry.source)}
                    </Text>
                    <Text variant="bodySmall" style={styles.entryMeta}>
                      {formatSource(entry.source)}
                      {entry.shift_id ? ` - Shift #${entry.shift_id}` : ''}
                    </Text>
                    <Text variant="bodySmall" style={styles.entryDate}>
                      {formatDate(entry.created_at)}
                    </Text>
                  </View>
                  <View style={styles.entryAmount}>
                    <Text style={[styles.entryDelta, entry.delta >= 0 ? styles.entryDeltaEarned : styles.entryDeltaSpent]}>
                      {entry.delta >= 0 ? '+' : ''}
                      {entry.delta}
                    </Text>
                    <Text style={styles.entryBalance}>After {entry.balance_after}</Text>
                  </View>
                </View>
                {index < visibleEntries.length - 1 ? <Divider /> : null}
              </View>
            ))
          )}
          {entries.length > ACTIVITY_PAGE_SIZE ? (
            <View style={styles.paginationRow}>
              <Button
                mode="outlined"
                compact
                disabled={activityPage <= 1}
                onPress={() => setActivityPage((page) => Math.max(1, page - 1))}
              >
                Previous
              </Button>
              <Text style={styles.paginationText}>
                {activityPage} / {activityPageCount}
              </Text>
              <Button
                mode="outlined"
                compact
                disabled={activityPage >= activityPageCount}
                onPress={() => setActivityPage((page) => Math.min(activityPageCount, page + 1))}
              >
                Next
              </Button>
            </View>
          ) : null}
        </Surface>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  readState: { gap: 8 },
  readAction: { minHeight: 44 },
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  scrollView: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 32 },
  heroSurface: {
    borderRadius: 24,
    overflow: 'hidden',
    elevation: 5,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
  },
  heroGradient: {
    minHeight: 210,
    padding: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroText: { flex: 1, paddingRight: 8 },
  eyebrow: {
    color: 'rgba(255, 255, 255, 0.78)',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  balanceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  balanceValue: { color: '#FFFFFF', fontWeight: '900', lineHeight: 48 },
  balanceLabel: { color: 'rgba(255, 255, 255, 0.9)', fontWeight: '700' },
  heroDescription: { color: 'rgba(255, 255, 255, 0.9)', marginTop: 8, maxWidth: 230 },
  heroContext: { color: 'rgba(255, 255, 255, 0.82)', marginTop: 6, maxWidth: 230 },
  heroChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  heroChip: { backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  heroChipText: { color: '#FFFFFF', fontWeight: '700', fontSize: 11 },
  heroImage: { width: 136, height: 136, marginRight: -10 },
  rateRow: { flexDirection: 'row', gap: 12, marginTop: 18 },
  rewardsButton: { alignSelf: 'flex-start', marginTop: 16 },
  rateCard: {
    flex: 1,
    borderRadius: 18,
    backgroundColor: colors.surfaceBg,
    padding: 16,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  rateLabel: { color: colors.textSubtle, marginBottom: 8 },
  rateValue: { color: colors.textStrong, fontWeight: '900' },
  rateHelp: { color: colors.textSubtle },
  readPanel: { borderRadius: 14, padding: 16, marginTop: 12 },
  errorText: { color: colors.dangerText, fontWeight: '600' },
  activityCard: {
    marginTop: 18,
    borderRadius: 18,
    backgroundColor: colors.surfaceBg,
    overflow: 'hidden',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  activityHeader: { padding: 18 },
  activityTitle: { color: colors.textStrong, fontWeight: '800' },
  activitySubtitle: { color: colors.textSubtle, marginTop: 4 },
  emptyState: { padding: 24 },
  emptyTitle: { color: colors.textStrong, fontWeight: '700' },
  emptyText: { color: colors.textSubtle, marginTop: 4 },
  entryRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, padding: 16 },
  entryCopy: { flex: 1, minWidth: 0 },
  entryTitle: { color: colors.textStrong, fontWeight: '800' },
  entryMeta: { color: colors.textSubtle, marginTop: 3 },
  entryDate: { color: colors.textFaint, marginTop: 4 },
  entryAmount: { alignItems: 'flex-end', justifyContent: 'center' },
  entryDelta: { fontWeight: '900', fontSize: 18 },
  entryDeltaEarned: { color: themed('#059669', colors.status.green.fg) },
  entryDeltaSpent: { color: colors.danger },
  entryBalance: { color: colors.textSubtle, fontSize: 11, marginTop: 4 },
  pipelineBody: { padding: 16 },
  pipelineGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pipelineStat: {
    width: '48%',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.divider,
    backgroundColor: themed('#F8FAFC', colors.surfaceMuted),
    borderRadius: 14,
    padding: 14,
  },
  pipelineValue: { color: colors.textStrong, fontWeight: '900', fontSize: 22 },
  pipelineLabel: { color: colors.textSubtle, marginTop: 3, fontSize: 12 },
  pipelineLatest: { color: colors.textSubtle, marginTop: 12, lineHeight: 18 },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  paginationText: { color: themed('#374151', colors.textSecondary), fontWeight: '700' },
});
