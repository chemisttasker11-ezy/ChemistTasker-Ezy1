import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, HelperText, Surface, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { LOCUM_SUBSCRIBER_BOOKING_FEE_TEXT, LOCUM_BOOKING_HISTORY_TEXT, getCurrentSubscription, type BillingSubscriptionSnapshot, type SubscriptionCancellationScope } from '@chemisttasker/shared-core';
import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { useAuth } from '@/context/AuthContext';
import { publicWebOrigin } from '@/features/explore/webLinks';
import { colors, radius, space, touch } from '@/constants/tokens';
import SubscriptionCancellationDialog from './SubscriptionCancellationDialog';

function subscriptionWebsiteUrl(pharmacyId?: number) {
  const origin = publicWebOrigin();
  return pharmacyId === undefined
    ? `${origin}/dashboard/owner/overview?view=billing`
    : `${origin}/dashboard/organization/overview?billing=1&pharmacy_id=${encodeURIComponent(String(pharmacyId))}`;
}

function validSubscription(data: BillingSubscriptionSnapshot) {
  return data && typeof data.active === 'boolean' && typeof data.status === 'string' && data.status.trim()
    && Number.isSafeInteger(data.staffCount) && data.staffCount >= 0
    && Number.isSafeInteger(data.extraSeatCount) && data.extraSeatCount >= 0;
}

const ownerSubscriptionPath = '/owner/subscription-seats';

export default function OwnerSubscriptionSeatsScreen({ pharmacyId, returnPath = ownerSubscriptionPath, isBillingScopeCurrent }: {
  pharmacyId?: number; returnPath?: string; isBillingScopeCurrent?: () => boolean;
} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams<{ checkout?: string | string[] }>();
  const { checkout } = params;
  const { user, isLoading, identityGeneration } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const waitingForIdentity = isLoading || (user?.id != null && identityGeneration !== session);
  const validSite = pharmacyId === undefined || (Number.isSafeInteger(pharmacyId) && pharmacyId > 0);
  const available = !waitingForIdentity && user?.id != null && validSite && (isBillingScopeCurrent?.() ?? true);
  const identity = JSON.stringify([user?.id, user?.role, session, pharmacyId, available]);
  const epoch = useRef({ identity, version: 0 });
  if (epoch.current.identity !== identity) epoch.current = { identity, version: epoch.current.version + 1 };
  const scope = JSON.stringify([identity, epoch.current.version]);
  const liveScope = useRef<string | null>(null);
  liveScope.current = available ? scope : null;
  const mounted = useRef(false);
  const loadGeneration = useRef(0);
  const activeRead = useRef<{ scope: string; request: number } | null>(null);
  const automaticReadScope = useRef<string | null>(null);
  const consumedCheckout = useRef<{ scope: string; value: string } | null>(null);
  const openingRequest = useRef<object | null>(null);
  const current = useCallback(() => available && mounted.current && liveScope.current === scope
    && session === getSessionGeneration() && (isBillingScopeCurrent?.() ?? true), [available, isBillingScopeCurrent, scope, session]);
  const [result, setResult] = useState<{ scope: string; subscription: BillingSubscriptionSnapshot } | null>(null);
  const authoritative = useRef<BillingSubscriptionSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState({ scope, message: '' });
  const error = failure.scope === scope ? failure.message : '';
  const setError = useCallback((message: string) => setFailure({ scope, message }), [scope]);
  const [cancellation, setCancellation] = useState<{ scope: string; selection: SubscriptionCancellationScope } | null>(null);
  const subscription = available && result?.scope === scope ? result.subscription : null;
  const canAct = () => current() && subscription != null && authoritative.current === subscription;

  useEffect(() => {
    mounted.current = true;
    // A true unmount permanently retires this instance. React's development
    // effect replay can reattach the same instance to its existing status read.
    return () => { mounted.current = false; openingRequest.current = null; };
  }, []);

  const loadSubscription = useCallback(async () => {
    if (!current()) return;
    const request = ++loadGeneration.current;
    activeRead.current = { scope, request };
    const owns = () => current() && request === loadGeneration.current;
    authoritative.current = null;
    setResult(null);
    setLoading(true);
    setError('');
    try {
      const data = await getCurrentSubscription(pharmacyId);
      if (!owns()) return;
      if (!validSubscription(data)) throw new Error('Invalid subscription status');
      authoritative.current = data;
      setResult({ scope, subscription: data });
    } catch {
      if (owns()) setError('Could not load your subscription. Check your connection and try again.');
    } finally {
      if (activeRead.current?.request === request) activeRead.current = null;
      if (owns()) setLoading(false);
    }
  }, [current, pharmacyId, scope, setError]);

  useEffect(() => {
    if (!current()) return;
    const firstRead = automaticReadScope.current !== scope;
    if (firstRead) {
      automaticReadScope.current = scope;
      openingRequest.current = null;
      setOpening(false);
      setCancellation(null);
    }
    const returnValue = checkout ? JSON.stringify(checkout) : null;
    if (!returnValue) consumedCheckout.current = null;
    const newReturn = returnValue !== null && (consumedCheckout.current?.scope !== scope || consumedCheckout.current.value !== returnValue);
    if (newReturn) consumedCheckout.current = { scope, value: returnValue };
    const refreshForReturn = newReturn && (checkout === 'success' || checkout === 'seat_success');
    if (refreshForReturn) {
      Alert.alert(checkout === 'success' ? 'Subscription' : 'Extra seats', 'Checking your current subscription status.');
    } else if (newReturn && (checkout === 'cancel' || checkout === 'seat_cancel')) {
      Alert.alert(checkout === 'cancel' ? 'Subscription' : 'Extra seats', 'Checkout was cancelled.');
    }
    // A return that mounts the screen is already covered by its first read.
    // A later return is a distinct observation and supersedes a pre-return read.
    if (firstRead || refreshForReturn) void loadSubscription();
    if (newReturn) {
      if (pathname === ownerSubscriptionPath && returnPath === ownerSubscriptionPath) {
        // REPLACE on a native stack creates a fresh route key. This static
        // route has no path parameters; clear its return query without remounting.
        router.setParams(Object.fromEntries(Object.keys(params).map(key => [key, undefined])));
      } else router.replace(returnPath as any);
    }
  }, [checkout, current, loadSubscription, params, pathname, router, returnPath, scope]);

  const openSubscriptionWebsite = async () => {
    if (!canAct() || openingRequest.current) return;
    const request = {};
    openingRequest.current = request;
    setOpening(true);
    setError('');
    try {
      // Normal browser and first-party Vite route; no native session or checkout data is transferred.
      await Linking.openURL(subscriptionWebsiteUrl(pharmacyId));
    } catch {
      if (current() && openingRequest.current === request) setError('Could not open the website. Try again.');
    } finally {
      if (current() && openingRequest.current === request) {
        openingRequest.current = null;
        setOpening(false);
      }
    }
  };

  if (waitingForIdentity || (available && (loading || automaticReadScope.current !== scope) && !subscription)) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.center}>
          <ActivityIndicator accessibilityLabel="Loading subscription" />
          <Text style={styles.loadingText}>Loading subscription…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const periodText = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString('en-AU')
    : 'Not available yet';
  const seatChangesPaused = Object.values(subscription?.cancellation ?? {}).some(details => details?.scheduled || details?.pendingRequestKey);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {error ? <HelperText type="error" accessibilityRole="alert">{error}</HelperText> : null}
        {!available ? <Text accessibilityRole="alert">This subscription is not available for your current account or pharmacy.</Text> : null}
        {subscription?.cancellation && <Card style={styles.card}><Card.Content>
          {Object.entries(subscription.cancellation).map(([component, details]) => details?.scheduled && <Text key={component}>
            {component === 'base' ? 'Base subscription' : 'Extra seats'} renewal cancellation is scheduled{details.endsAt ? ` for ${new Date(details.endsAt).toLocaleString()}` : ''}.
          </Text>)}
          {subscription.cancellation.base && (!subscription.cancellation.base.scheduled || subscription.cancellation.base.pendingRequestKey) && <Button onPress={() => {
            if (canAct()) setCancellation({ scope, selection: 'subscription' });
          }}>Cancel subscription at renewal</Button>}
          {subscription.cancellation.extra_seats && (!subscription.cancellation.extra_seats.scheduled || subscription.cancellation.extra_seats.pendingRequestKey) && <Button onPress={() => {
            if (canAct()) setCancellation({ scope, selection: 'extra_seats' });
          }}>Cancel extra seats at renewal</Button>}
        </Card.Content></Card>}
        {subscription?.renewalPayments?.map(payment => <Card key={payment.component} style={styles.card}>
          <Card.Content>
            <Text accessibilityRole="alert">{payment.component === 'extra_seats' ? 'Extra-seat' : 'Subscription'} renewal payment is overdue. The seven-day grace deadline is {new Date(payment.graceUntil).toLocaleString()}. Affected benefits end at that time if payment remains unpaid.</Text>
            {payment.paymentUrl && <Button onPress={() => {
              if (!canAct()) return;
              void Linking.openURL(payment.paymentUrl!).catch(() => {
                if (canAct()) setError('Could not open the renewal invoice. Try again.');
              });
            }}>Pay renewal on the website</Button>}
          </Card.Content>
        </Card>)}

        <Card style={styles.card}>
          <Card.Content style={styles.group}>
            <Text variant="titleLarge" accessibilityRole="header">Subscription and seats</Text>
            <Text variant="bodyMedium" style={styles.sectionCopy}>View your plan and seat counts here. To subscribe or change seats, open the ChemistTasker website.</Text>
          </Card.Content>
        </Card>

        {subscription && <>
          {(subscription.active || subscription.exists) && <Surface style={styles.summary}>
            <Text variant="labelLarge" style={styles.summaryLabel}>Status</Text>
            <Text variant="titleMedium" style={styles.summaryValue}>{subscription.status.replace(/_/g, ' ')}</Text>
            <Text variant="bodySmall" style={styles.summaryMeta}>Billing account: {subscription.accountName || (pharmacyId === undefined ? 'Owner account' : 'Organization account')}</Text>
            <Text variant="bodySmall" style={styles.summaryMeta}>Current seats: {subscription.staffCount}</Text>
            <Text variant="bodySmall" style={styles.summaryMeta}>Extra seats: {subscription.extraSeatCount}</Text>
            <Text variant="bodySmall" style={styles.summaryMeta}>Next period end: {periodText}</Text>
          </Surface>}
          <Card style={styles.card}>
            <Card.Content style={styles.group}>
              {!subscription.active && <Text variant="titleMedium">No active subscription</Text>}
              <Text variant="bodySmall" style={styles.sectionCopy}>The base plan includes 5 seats for AUD $30 a month. Extra seats are AUD $5 each a month.</Text>
              {seatChangesPaused && <Text variant="bodySmall">Seat changes are paused while renewal cancellation is scheduled or awaiting confirmation.</Text>}
              <Button mode="contained" contentStyle={styles.action} onPress={() => void openSubscriptionWebsite()} loading={opening} disabled={opening}>
                Open subscription on the website
              </Button>
              <Text variant="bodySmall" style={styles.sectionCopy}>Sign in with your ChemistTasker account. After making changes, return here and refresh your status.</Text>
            </Card.Content>
          </Card>
        </>}

        {available && <Button mode="outlined" contentStyle={styles.action} onPress={() => {
          if (activeRead.current?.scope !== scope) void loadSubscription();
        }}>Refresh status</Button>}
        <Text variant="titleMedium">Locum booking fees</Text>
        <Card style={styles.card}>
          <Card.Content style={styles.group}>
            <Text variant="bodySmall" style={styles.sectionCopy}>{LOCUM_SUBSCRIBER_BOOKING_FEE_TEXT}</Text>
            <Text variant="bodySmall" style={styles.sectionCopy}>{LOCUM_BOOKING_HISTORY_TEXT}</Text>
            <View style={styles.feeRow}><Text style={{ flex: 1 }}>Permanent recruitment, eligible subscription</Text><Text>AUD $40</Text></View>
            <View style={styles.feeRow}><Text style={{ flex: 1 }}>Permanent recruitment, standard</Text><Text>AUD $80</Text></View>
            <Text variant="bodySmall" style={styles.sectionCopy}>Upfront per advertised vacancy. Includes 30 days from first publication and no later successful-hire platform fee. Internal staff-only recruitment is free.</Text>
          </Card.Content>
        </Card>
      </ScrollView>
      {subscription && cancellation?.scope === scope && <SubscriptionCancellationDialog key={`${scope}:${cancellation.selection}`} scope={cancellation.selection} pharmacyId={pharmacyId}
        onClose={() => { if (current()) setCancellation(null); }} onComplete={message => {
          if (current()) { Alert.alert('Subscription', message); void loadSubscription(); }
        }} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: space.md, color: colors.textSecondary },
  card: { borderRadius: radius.card, backgroundColor: colors.surfaceBg },
  group: { gap: space.sm },
  feeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  sectionCopy: { color: colors.textSecondary },
  action: { minHeight: touch.min },
  summary: { borderRadius: radius.card, padding: space.lg, backgroundColor: colors.surfaceBg, elevation: 0 },
  summaryLabel: { color: colors.textSecondary, marginBottom: space.xs },
  summaryValue: { color: colors.primary, fontWeight: '700', marginBottom: space.sm },
  summaryMeta: { color: colors.textSecondary, marginBottom: space.xs },
});
