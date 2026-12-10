import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { fetchReceivedRatingsService, type ReceivedRatingsPage } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { RootPageHeader } from '@/components/RootPageHeader';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { getSessionGeneration } from '@/utils/authSession';
import { getRoleHome } from '@/utils/mobilePersona';
import { colors, space } from '@/constants/tokens';

export default function ReceivedRatingsScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ pharmacy_id?: string | string[] }>();
  const raw = params.pharmacy_id;
  const valid = raw === undefined || (typeof raw === 'string' && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)));
  const pharmacyId = typeof raw === 'string' ? Number(raw) : undefined;
  const authority = JSON.stringify([user?.role, user?.memberships, user?.admin_assignments]);
  if (!valid) return <View style={styles.root}><RootPageHeader title="Ratings received" /><Text accessibilityRole="alert" style={styles.content}>Choose a valid pharmacy rating inbox.</Text></View>;
  if (!user) return null;
  return <RatingsContent key={`${user.id}:${pharmacyId ?? 'self'}:${getSessionGeneration()}:${authority}`} accountId={Number(user.id)} pharmacyId={pharmacyId} />;
}

function RatingsContent({ accountId, pharmacyId }: { accountId: number; pharmacyId?: number }) {
  const router = useRouter();
  const { user } = useAuth();
  const [data, setData] = useState<ReceivedRatingsPage | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [pageUnavailable, setPageUnavailable] = useState(false);
  const blockedPage = useRef<number | null>(null);
  const pendingPage = useRef<number | null>(null);
  const transferKeyboardFocus = useRef(false);
  const recoveryRegion = useRef<React.ComponentRef<typeof View>>(null);
  const focusHeading = useRef<React.ComponentRef<typeof View>>(null);
  const generation = useRef(0);
  const focused = useRef(false);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async () => {
    if (!focused.current || session !== getSessionGeneration() || pendingPage.current === page || blockedPage.current === page) return;
    const request = ++generation.current;
    const current = () => focused.current && request === generation.current && session === getSessionGeneration();
    pendingPage.current = page;
    setLoading(true); setData(null); setError(''); setDenied(false); setPageUnavailable(false);
    try {
      const result = await fetchReceivedRatingsService({ pharmacyId, page });
      if (!current()) return;
      if (result.targetType !== (pharmacyId ? 'pharmacy' : 'worker') || result.targetId !== (pharmacyId ?? accountId)) {
        throw new Error('The rating inbox could not be verified.');
      }
      if (page === 1) blockedPage.current = null;
      setData(result);
    } catch (failure: any) {
      if (!current()) return;
      if (failure?.status === 403) setDenied(true);
      // Django reauthorizes before pagination. Only DRF’s exact invalid-page response
      // means the requested page disappeared. An arbitrary 404 can still be retried.
      else if (page > 1 && failure?.status === 404 && failure.payload?.detail === 'Invalid page.') {
        blockedPage.current = page;
        setPageUnavailable(true);
      } else setError('Ratings could not be loaded. Please try again.');
    } finally { if (current()) { pendingPage.current = null; setLoading(false); } }
  }, [accountId, pharmacyId, page, session]);
  useFocusEffect(useCallback(() => {
    focused.current = true; void load();
    return () => { focused.current = false; generation.current++; pendingPage.current = null; setData(null); };
  }, [load]));
  useEffect(() => {
    if (loading || !transferKeyboardFocus.current) return;
    transferKeyboardFocus.current = false;
    // An async result must not pull focus away from a control the reader chose meanwhile.
    if (Platform.OS !== 'web' || document.activeElement !== document.body) return;
    if (pageUnavailable || error || denied) {
      // On React Native Web this View is the DOM host for the Paper action.
      const region = recoveryRegion.current as unknown as HTMLElement | null;
      region?.querySelector<HTMLElement>('button, [role="button"]')?.focus();
    } else focusHeading.current?.focus();
  }, [loading, pageUnavailable, error, denied]);
  const trackKeyboardFocus = () => {
    transferKeyboardFocus.current = Platform.OS === 'web' && !!document.activeElement?.matches(':focus-visible');
  };
  const moveToPage = (target: number) => {
    if (!focused.current || session !== getSessionGeneration() || loading || target === page) return;
    trackKeyboardFocus();
    setPage(target);
  };
  const refresh = () => { trackKeyboardFocus(); void load(); };
  return <View style={styles.root}><RootPageHeader title="Ratings received" />
    <ScrollView contentContainerStyle={styles.content}>
      <View ref={focusHeading} {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}>
        <Text variant="headlineSmall" accessibilityRole="header">{pharmacyId ? 'Pharmacy ratings received' : 'My ratings received'}</Text>
      </View>
      <Text>{pharmacyId ? 'Feedback received for this pharmacy. Access is checked whenever you open or refresh this page.' : 'Feedback received for your work, including updates to earlier reviews.'}</Text>
      {pageUnavailable || error || denied ? null : <Button disabled={loading} onPress={refresh}>Refresh</Button>}
      {loading && <ActivityIndicator accessibilityLabel="Loading ratings" />}
      {denied || error || pageUnavailable ? <View ref={recoveryRegion}>
      {denied ? <Card><Card.Content><Text accessibilityRole="alert">Your account cannot view this pharmacy rating inbox. If you think this is a mistake, contact the pharmacy’s owner or admin.</Text><Button onPress={() => router.replace(getRoleHome(user?.role) as any)}>Back to my dashboard</Button></Card.Content></Card> : null}
      {error ? <Card><Card.Content><Text accessibilityRole="alert">{error}</Text><Button onPress={refresh}>Retry</Button></Card.Content></Card> : null}
      {pageUnavailable ? <Card><Card.Content style={styles.recovery}>
        <Text accessibilityRole="alert" variant="titleMedium">That ratings page is no longer available.</Text>
        <Button mode="contained" contentStyle={styles.recoveryTarget} onPress={() => moveToPage(1)}>Back to first page</Button>
      </Card.Content></Card> : null}
      </View> : null}
      {data ? <>
        <Card><Card.Content><Text variant="titleLarge">{data.summary.count ? `${data.summary.average.toFixed(1)} out of 5` : 'No ratings yet'}</Text>
          <Text>{data.summary.count} {data.summary.count === 1 ? 'review' : 'reviews'}</Text>
          {(data.summary.wouldWorkAgainYes != null || data.summary.wouldWorkAgainNo != null) && <Text>Would work together again: {data.summary.wouldWorkAgainYes ?? 0} yes · {data.summary.wouldWorkAgainNo ?? 0} no</Text>}
        </Card.Content></Card>
        {!pharmacyId && data.summary.reliability ? <Card><Card.Content>
          <Text variant="titleLarge" accessibilityRole="header">Public booking reliability</Text>
          <Text>{data.summary.reliability.completedBookings} completed {data.summary.reliability.completedBookings === 1 ? 'shift' : 'shifts'} from job posts.</Text>
          <Text>{data.summary.reliability.qualifyingIncidents} {data.summary.reliability.qualifyingIncidents === 1 ? 'incident' : 'incidents'} confirmed after review in the past 6 months.</Text>
          <Text>{data.summary.reliability.warningActive ? 'A reliability warning is active.' : 'No active reliability warning.'} Reliability is separate from star ratings and repeat-work feedback.</Text>
        </Card.Content></Card> : null}
        {data.results.length === 0 ? <Text>No feedback is available on this page.</Text> : null}
        {data.results.map(row => <Card key={row.id}><Card.Content>
          <Text variant="titleMedium">{row.stars} out of 5</Text>
          <Text>{row.comment || 'No written comment.'}</Text>
          <Text variant="bodySmall">Updated {new Date(row.updatedAt).toLocaleDateString('en-AU')}</Text>
        </Card.Content></Card>)}
        <View style={styles.pages}><Button disabled={!data.previous || loading} onPress={() => moveToPage(Math.max(1, page - 1))}>Previous</Button>
          <Text>Page {page}</Text><Button disabled={!data.next || loading} onPress={() => moveToPage(page + 1)}>Next</Button></View>
      </> : null}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.pageBg }, content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] }, pages: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, recovery: { gap: space.lg }, recoveryTarget: { minHeight: 48 } });
