import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Inbox, LogIn, Search, UserPlus, X } from 'lucide-react-native';
import { getPublicJobBoard, type Shift } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { BottomSheet, Button, ContentState, ScalePressable } from '@/components/ui';
import { colors, font, radius, space, type } from '@/constants/tokens';
import { ShiftSummary } from './ShiftSummary';
import { ResponsiveSegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  buildReferralAuthParams,
  mapPublicShift,
  resolvePublicShiftHandoffRoute,
} from './publicShiftRoute';

function parseNextPage(nextUrl?: string | null): number | null {
  if (!nextUrl) return null;
  try {
    const parsed = new URL(nextUrl, 'http://localhost');
    const page = parsed.searchParams.get('page');
    if (page) {
      const num = Number(page);
      return Number.isFinite(num) ? num : null;
    }
  } catch {
    const match = /[?&]page=(\d+)/.exec(nextUrl);
    if (match) return Number(match[1]);
  }
  return null;
}

const ROLE_OPTIONS = [
  { key: 'ALL', label: 'All roles' },
  { key: 'PHARMACIST', label: 'Pharmacist' },
  { key: 'INTERN', label: 'Intern' },
  { key: 'ASSISTANT', label: 'Assistant' },
  { key: 'TECHNICIAN', label: 'Technician' },
  { key: 'STUDENT', label: 'Student' },
  { key: 'EXPLORER', label: 'New to Pharmacy' },
] as const;

const EXPLORER_ROLE_HINT = 'You can apply for shifts marked New to Pharmacy.';
const EXPLORER_ELIGIBILITY_UNKNOWN = 'Refresh the board to check if you can apply.';

export function AnonymousShiftBoardScreen() {
  const { user } = useAuth();
  const generation = getSessionGeneration();
  return <AccountScopedPublicShiftBoard key={`${generation}:${user?.id ?? ''}:${user?.role ?? ''}`} sessionGeneration={generation} />;
}

function AccountScopedPublicShiftBoard({ sessionGeneration }: { sessionGeneration: number }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 400;
  const largeText = fontScale >= 1.3;
  const reflowDetails = width < 360 || largeText;
  const { user, hasCapability } = useAuth();
  const { isLoading: workspaceLoading, selectedPharmacyId } = useWorkspace();
  const viewerEligibility = user?.role === 'EXPLORER';

  const searchParams = useLocalSearchParams<{ referral_code?: string; referral_event_id?: string; referral_shift_id?: string; organization?: string }>();
  const referralCode = searchParams.referral_code ?? null;
  const referralEventId = searchParams.referral_event_id ?? null;
  const referralShiftId = searchParams.referral_shift_id ?? null;
  const organizationId = Number(searchParams.organization);
  const validOrganizationId = Number.isSafeInteger(organizationId) && organizationId > 0 ? organizationId : null;

  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('ALL');
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);
  const requestGenRef = useRef(0);
  const searchTerm = search.trim();
  const hasFilters = Boolean(searchTerm) || selectedRole !== 'ALL';
  const queryKey = JSON.stringify([searchTerm, selectedRole, validOrganizationId]);
  const currentQuery = useRef(queryKey);
  currentQuery.current = queryKey;
  const [settledQuery, setSettledQuery] = useState<string | null>(null);
  const hasCurrentResults = settledQuery === queryKey;
  const searching = !hasCurrentResults || (loading && !refreshing) || (refreshing && shifts.length === 0);
  const accountScope = `${user?.id || ''}:${user?.role || ''}`;
  const accountScopeRef = useRef(accountScope);
  accountScopeRef.current = accountScope;
  const handoffGeneration = useRef(0);
  useEffect(() => { setSelectedShift(null); return () => { handoffGeneration.current++; }; }, [accountScope]);

  const updateFilters = (nextSearch: string, nextRole: string) => {
    if (nextSearch.trim() !== searchTerm || nextRole !== selectedRole) {
      requestGenRef.current++;
      setSettledQuery(null);
    }
    setSearch(nextSearch);
    setSelectedRole(nextRole);
  };

  const loadShifts = useCallback(async (isRefresh = false) => {
    if (currentQuery.current !== queryKey || getSessionGeneration() !== sessionGeneration) return;
    const gen = ++requestGenRef.current;
    const isCurrent = () => gen === requestGenRef.current && currentQuery.current === queryKey
      && getSessionGeneration() === sessionGeneration;
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setLoadingMore(false);
    setLoadMoreError(null);
    setError(null);

    try {
      const payload: any = { page: 1 };
      if (validOrganizationId) payload.organization = validOrganizationId;
      if (searchTerm) payload.search = searchTerm;
      if (selectedRole !== 'ALL') payload.roles = [selectedRole];

      const response: any = await getPublicJobBoard(payload, { viewerEligibility });
      if (!isCurrent()) return;

      const list = Array.isArray(response) ? response : response?.results;
      if (!Array.isArray(list)) throw new TypeError('Invalid public shift list');
      const mapped = list.map(mapPublicShift);
      setShifts(mapped);

      const count = typeof response?.count === 'number' ? response.count : null;
      setTotalCount(count);
      const nextNum = parseNextPage(response?.next) ?? (response?.next ? 2 : null);
      setNextPage(nextNum);
    } catch {
      if (!isCurrent()) return;
      setShifts([]);
      setNextPage(null);
      setTotalCount(null);
      setError('Try again to check for available shifts.');
    } finally {
      if (isCurrent()) {
        setSettledQuery(queryKey);
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [queryKey, searchTerm, selectedRole, validOrganizationId, sessionGeneration, viewerEligibility]);

  const loadMoreShifts = useCallback(async () => {
    if (!hasCurrentResults || currentQuery.current !== queryKey || !nextPage || error
      || loadingMore || loading || refreshing || getSessionGeneration() !== sessionGeneration) return;
    const gen = requestGenRef.current;
    const isCurrent = () => gen === requestGenRef.current && currentQuery.current === queryKey
      && getSessionGeneration() === sessionGeneration;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const payload: any = { page: nextPage };
      if (validOrganizationId) payload.organization = validOrganizationId;
      if (searchTerm) payload.search = searchTerm;
      if (selectedRole !== 'ALL') payload.roles = [selectedRole];

      const response: any = await getPublicJobBoard(payload, { viewerEligibility });
      if (!isCurrent()) return;

      const list = Array.isArray(response?.results) ? response.results : Array.isArray(response) ? response : [];
      const mapped = list.map(mapPublicShift);
      setShifts((prev) => [...prev, ...mapped]);

      const count = typeof response?.count === 'number' ? response.count : null;
      setTotalCount(count);
      const nextNum = parseNextPage(response?.next) ?? (response?.next ? nextPage + 1 : null);
      setNextPage(nextNum);
    } catch (err: any) {
      if (isCurrent()) {
        setLoadMoreError(err?.message || 'Could not load more shifts. Your current results are still available.');
      }
    } finally {
      if (isCurrent()) {
        setLoadingMore(false);
      }
    }
  }, [hasCurrentResults, queryKey, nextPage, error, loadingMore, loading, refreshing, searchTerm, selectedRole, validOrganizationId, sessionGeneration, viewerEligibility]);

  useEffect(() => {
    const handle = setTimeout(() => { void loadShifts(false); }, 250);
    return () => {
      clearTimeout(handle);
      requestGenRef.current++;
    };
  }, [loadShifts]);

  const handleCardPress = async (item: Shift) => {
    if (getSessionGeneration() !== sessionGeneration) return;
    const generation = ++handoffGeneration.current;
    if (!user || (viewerEligibility && item.canApply !== true)) { setSelectedShift(item); return; }
    const isCurrent = () => generation === handoffGeneration.current && accountScopeRef.current === accountScope
      && getSessionGeneration() === sessionGeneration;
    const route = await resolvePublicShiftHandoffRoute({ user, shiftId: item.id,
      isHydrated: !workspaceLoading, selectedPharmacyId, hasCapability, isCurrent });
    if (!isCurrent()) return;
    if (route) { router.push(route as any); return; }
    const token = (item as any).share_token ?? (item as any).shareToken;
    if (typeof token === 'string' && token) {
      // The public board is anonymous data. Resolve a manager's current target
      // authority through the canonical authenticated shared-link request.
      router.push({ pathname: '/shifts/link', params: { token } });
    } else setSelectedShift(item);
  };

  const explorerSheetMessage = viewerEligibility && selectedShift && selectedShift.canApply !== true
    ? selectedShift.canApply === false ? EXPLORER_ROLE_HINT : EXPLORER_ELIGIBILITY_UNKNOWN
    : null;
  const sheetAuthParams = buildReferralAuthParams({
    referral_code: referralCode,
    referral_event_id: referralEventId,
    referral_shift_id: selectedShift?.id ? String(selectedShift.id) : referralShiftId,
  });

  const guestActions = !user ? (
    <View style={[styles.sheetButtonStack, largeText && styles.sheetFooterActions]}>
      <Button haptic="medium" icon={<UserPlus />} label="Create account" onPress={() => { setSelectedShift(null); router.push({ pathname: '/register', params: sheetAuthParams }); }} variant="primary" />
      <Button icon={<LogIn />} label="Sign in" onPress={() => { setSelectedShift(null); router.push({ pathname: '/login', params: sheetAuthParams }); }} variant="outlined" />
    </View>
  ) : null;

  const renderShiftItem = ({ item }: { item: Shift }) => (
    <View style={styles.cardContainer}>
      <ShiftSummary
        footer={
          <View style={styles.cardFooter}>
            {viewerEligibility && item.canApply === false ? <Text style={styles.sheetMessage}>{EXPLORER_ROLE_HINT}</Text> : null}
            <Button haptic="medium" label={user ? 'View shift' : 'Apply for shift'} onPress={() => handleCardPress(item)} variant="primary" />
          </View>
        }
        onPress={() => handleCardPress(item)}
        shift={item}
        reflowDetails={reflowDetails}
      />
    </View>
  );

  const filterControls = (
      <View style={styles.filterSection}>
        <View style={styles.searchRow}>
          <Search color={colors.textMuted} size={18} style={styles.searchIcon} />
          <TextInput accessibilityLabel="Search shifts" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" onChangeText={(value) => updateFilters(value, selectedRole)} placeholder="Search suburb, city, or pharmacy..." placeholderTextColor={colors.textMuted} style={styles.searchInput} value={search} />
          {search ? (
            <ScalePressable accessibilityLabel="Clear search" accessibilityRole="button" onPress={() => updateFilters('', selectedRole)} style={styles.clearSearchButton}>
              <X color={colors.textMuted} size={16} />
            </ScalePressable>
          ) : null}
        </View>
        <ResponsiveSegmentedButtons
          value={selectedRole}
          onValueChange={(role) => updateFilters(search, role)}
          buttons={ROLE_OPTIONS.map((option) => ({ value: option.key, label: option.label }))}
        />
      </View>
  );

  const boardTitle = (
    <View style={largeText ? styles.titleColumnLargeText : styles.titleColumn}>
      <Text accessibilityRole="header" numberOfLines={reflowDetails ? undefined : 1} style={styles.topBarTitle}>Public Shift Board</Text>
      <Text numberOfLines={reflowDetails ? undefined : 1} style={styles.topBarSubtitle}>Open pharmacy shifts across Australia</Text>
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={[styles.topBar, reflowDetails ? styles.topBarReflow : styles.topBarSingleRow, largeText && styles.topBarLargeText]}>
        <ScalePressable accessibilityLabel="Back" accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
          <ArrowLeft color={colors.accentStrong} size={20} />
        </ScalePressable>
        {largeText ? null : boardTitle}
        {!user ? (
          <ScalePressable accessibilityLabel="Sign in" accessibilityRole="button" onPress={() => router.push({ pathname: '/login', params: sheetAuthParams })} style={styles.signInButton}>
            <Text style={styles.signInButtonText}>Sign in</Text>
          </ScalePressable>
        ) : <View style={styles.backButton} />}
        {largeText ? boardTitle : null}
      </View>

        <FlatList
          ListHeaderComponent={filterControls}
          contentContainerStyle={[styles.listContainer, compact ? styles.listContainerCompact : null, { paddingBottom: insets.bottom + space['2xl'] }]}
          data={searching || error ? [] : shifts}
          keyExtractor={(item) => String(item.id)}
          onRefresh={() => void loadShifts(true)}
          refreshing={refreshing}
          renderItem={renderShiftItem}
          onEndReached={() => { if (!loadMoreError) void loadMoreShifts(); }}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={searching ? (
            <View style={styles.centerBox}><ActivityIndicator color={colors.primary} size="large" /><Text style={styles.loadingText}>Searching available shifts...</Text></View>
          ) : error ? (
            <View style={styles.contentWrap}><ContentState actionLabel="Try again" description={error} kind="error" onAction={() => void loadShifts(false)} title="Could not load shifts" /></View>
          ) : (
            <View style={styles.contentWrap}>
              {hasFilters ? (
                <ContentState actionLabel="Clear filters" description="Clear your search and role filters to see more shifts." kind="empty" onAction={() => updateFilters('', 'ALL')} title="No shifts match your filters" />
              ) : (
                <ContentState actionLabel="Refresh" description="Refresh to check if any new shifts have been posted." icon={<Inbox />} kind="empty" onAction={() => void loadShifts(false)} title={validOrganizationId ? 'No open shifts here right now' : 'No open shifts right now'} />
              )}
            </View>
          )}
          ListFooterComponent={hasCurrentResults && !error && shifts.length > 0 ? (
            loadingMore ? (
              <View style={styles.footerLoading}>
                <ActivityIndicator color={colors.primary} size="small" />
                <Text style={styles.footerLoadingText}>Loading more shifts...</Text>
              </View>
            ) : nextPage ? (
              <View style={styles.loadMoreWrap}>
                {loadMoreError ? (
                  <Text accessibilityRole="alert" style={styles.footerLoadingText}>{loadMoreError}</Text>
                ) : null}
                <Button label={loadMoreError ? 'Retry loading shifts' : 'Load more shifts'} onPress={() => void loadMoreShifts()} variant="outlined" />
              </View>
            ) : undefined
          ) : undefined}
        />

      <BottomSheet
        footer={largeText ? guestActions : null}
        onClose={() => setSelectedShift(null)}
        open={selectedShift !== null}
        subtitle={selectedShift ? [selectedShift.roleNeeded || selectedShift.roleLabel, selectedShift.uiLocationCity].filter(Boolean).join(' · ') : undefined}
        title={explorerSheetMessage ? 'View shift' : user ? 'Shared opportunity' : 'Apply for this shift'}
      >
        <View style={styles.sheetContent}>
          <Text style={styles.sheetMessage}>{explorerSheetMessage ?? (user ? 'This shared opportunity has no current management link for this account. Refresh the board to check the latest availability.' : 'Create an account or sign in to submit your availability, counter-offer on rates, and connect directly with the pharmacy.')}</Text>
          {explorerSheetMessage === EXPLORER_ELIGIBILITY_UNKNOWN && (
            <Button label="Refresh shifts" onPress={() => { setSelectedShift(null); void loadShifts(true); }} variant="outlined" />
          )}
          {largeText ? null : guestActions}
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.pageBg },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surfaceBg },
  topBarSingleRow: { height: 56 },
  topBarReflow: { minHeight: 56, paddingVertical: space.sm },
  topBarLargeText: { flexWrap: 'wrap', rowGap: space.xs },
  titleColumnLargeText: { width: '100%' },
  titleColumn: { flex: 1, paddingHorizontal: space.sm },
  topBarTitle: { fontFamily: font.outfit.semiBold, fontSize: type.titleMedium.fontSize, lineHeight: type.titleMedium.lineHeight, color: colors.textPrimary },
  topBarSubtitle: { fontFamily: font.inter.regular, fontSize: 12, lineHeight: 16, color: colors.textSecondary },
  backButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: radius.pill },
  signInButton: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceBg, minHeight: 36, justifyContent: 'center', alignItems: 'center' },
  signInButtonText: { fontFamily: font.inter.semiBold, fontSize: type.labelMedium.fontSize, color: colors.primary },
  filterSection: { backgroundColor: colors.surfaceBg, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: space.sm },
  searchRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.subtleBg, borderRadius: radius.control, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.md, height: 44 },
  searchIcon: { marginRight: space.sm },
  searchInput: { flex: 1, fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, color: colors.textPrimary, height: 44 },
  clearSearchButton: { width: 28, height: 28, justifyContent: 'center', alignItems: 'center' },
  listContainer: { padding: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' },
  listContainerCompact: { padding: space.md, gap: space.md },
  cardContainer: { backgroundColor: colors.surfaceBg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, padding: space.md, borderCurve: 'continuous' },
  cardFooter: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.md },
  loadingText: { fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, color: colors.textSecondary },
  contentWrap: { flex: 1, padding: space.xl, justifyContent: 'center' },
  sheetContent: { padding: space.lg, gap: space.lg },
  sheetMessage: { fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight, color: colors.textSecondary },
  sheetButtonStack: { gap: space.md, marginTop: space.sm },
  sheetFooterActions: { marginTop: 0 },
  footerLoading: { paddingVertical: space.md, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  footerLoadingText: { fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, color: colors.textSecondary },
  loadMoreWrap: { paddingVertical: space.md, alignItems: 'center' },
});
