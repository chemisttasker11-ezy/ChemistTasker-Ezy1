import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, HelperText, Surface, Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { LOCUM_SUBSCRIBER_BOOKING_FEE_TEXT, LOCUM_BOOKING_HISTORY_TEXT, createSubscriptionCheckout, getCurrentSubscription, updateSubscriptionSeats, type BillingSubscriptionSnapshot, type SubscriptionCancellationScope } from '@chemisttasker/shared-core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getSessionGeneration } from '@/utils/authSession';
import SubscriptionCancellationDialog from './SubscriptionCancellationDialog';

type SubscriptionState = {
  active: boolean;
  status: string;
  staffCount: number;
  extraSeatCount: number;
  accountName?: string;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: string | null;
  renewalPayments?: BillingSubscriptionSnapshot['renewalPayments'];
  cancellation?: BillingSubscriptionSnapshot['cancellation'];
};

const defaultSubscription: SubscriptionState = {
  active: false,
  status: 'inactive',
  staffCount: 5,
  extraSeatCount: 0,
  accountName: '',
  stripeSubscriptionId: null,
  currentPeriodEnd: null,
};

export default function OwnerSubscriptionSeatsScreen({ pharmacyId, returnPath = '/owner/subscription-seats' }: { pharmacyId?: number; returnPath?: string } = {}) {
  const router = useRouter();
  const { checkout } = useLocalSearchParams<{ checkout?: string }>();
  const [subscription, setSubscription] = useState<SubscriptionState>(defaultSubscription);
  const [targetStaffCount, setTargetStaffCount] = useState('5');
  const [targetExtraSeats, setTargetExtraSeats] = useState('0');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cancellationScope, setCancellationScope] = useState<SubscriptionCancellationScope | null>(null);
  const loadGeneration = useRef(0);
  const accountGeneration = useRef(getSessionGeneration());
  useEffect(() => () => { loadGeneration.current++; }, []);

  const loadSubscription = useCallback(async () => {
    const request = ++loadGeneration.current;
    const session = getSessionGeneration();
    const current = () => request === loadGeneration.current && session === getSessionGeneration();
    setLoading(true);
    setError('');
    try {
      const data = await getCurrentSubscription(pharmacyId);
      if (!current()) return;
      accountGeneration.current = session;
      const nextState: SubscriptionState = {
        active: !!data?.active,
        status: data?.status || 'inactive',
        staffCount: data?.staffCount ?? 5,
        extraSeatCount: data?.extraSeatCount ?? 0,
        accountName: data?.accountName ?? '',
        stripeSubscriptionId: data?.stripeSubscriptionId ?? null,
        currentPeriodEnd: data?.currentPeriodEnd ?? null,
        renewalPayments: data?.renewalPayments,
        cancellation: data?.cancellation,
      };
      setSubscription(nextState);
      setTargetStaffCount(String(Math.max(nextState.staffCount, 5)));
      setTargetExtraSeats(String(Math.max(nextState.extraSeatCount, 0)));
    } catch (err: any) {
      if (current()) setError(err?.response?.data?.detail || err?.message || 'Failed to load subscription.');
    } finally {
      if (current()) setLoading(false);
    }
  }, [pharmacyId]);

  useEffect(() => {
    void loadSubscription();
  }, [loadSubscription]);

  useEffect(() => {
    if (!checkout) return;

    if (checkout === 'success') {
      Alert.alert('Subscription', 'Stripe checkout completed. Refreshing your subscription now.');
      void loadSubscription();
    } else if (checkout === 'cancel') {
      Alert.alert('Subscription', 'Stripe checkout was cancelled.');
    } else if (checkout === 'seat_success') {
      Alert.alert('Extra seats', 'Stripe checkout completed. Refreshing your subscription now.');
      void loadSubscription();
    } else if (checkout === 'seat_cancel') {
      Alert.alert('Extra seats', 'Stripe checkout was cancelled.');
    }

    router.replace(returnPath as any);
  }, [checkout, loadSubscription, router, returnPath]);

  const parsedTarget = Math.max(parseInt(targetStaffCount || '5', 10) || 5, 5);
  const parsedExtraSeats = Math.max(parseInt(targetExtraSeats || '0', 10) || 0, 0);
  const monthlyTotal = useMemo(
    () => 30 + (subscription.active ? parsedExtraSeats : 0) * 5,
    [parsedExtraSeats, parsedTarget, subscription.active],
  );
  const periodText = subscription.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
    : 'Not available yet';
  const seatChangesPaused = Object.values(subscription.cancellation ?? {}).some(details => details?.scheduled || details?.pendingRequestKey);

  const handleStartSubscription = async () => {
    if (accountGeneration.current !== getSessionGeneration()) return;
    const request = loadGeneration.current, session = getSessionGeneration();
    const current = () => request === loadGeneration.current && session === getSessionGeneration();
    setSaving(true);
    try {
      const res: any = await createSubscriptionCheckout({
        staffCount: 5,
        paymentMethod: 'card',
        platform: 'mobile',
        ...(pharmacyId ? { pharmacyId } : {}),
      });
      if (!current()) return;
      if (res?.url) {
        await Linking.openURL(res.url);
      } else if (res?.message) {
        Alert.alert('Subscription', res.message);
        await loadSubscription();
      } else {
        Alert.alert('Error', 'Unexpected response from server.');
      }
    } catch (err: any) {
      if (current()) Alert.alert('Error', err?.message || 'Failed to start subscription.');
    } finally {
      if (current()) setSaving(false);
    }
  };

  const handleUpdateSeats = async () => {
    if (accountGeneration.current !== getSessionGeneration()) return;
    if (seatChangesPaused) return;
    const request = loadGeneration.current, session = getSessionGeneration();
    const current = () => request === loadGeneration.current && session === getSessionGeneration();
    const desiredStaffCount = 5 + parsedExtraSeats;
    if (desiredStaffCount === subscription.staffCount) {
      Alert.alert('No changes', 'No seat change detected.');
      return;
    }
    setSaving(true);
    try {
      const data = await updateSubscriptionSeats({ staffCount: desiredStaffCount, platform: 'mobile', ...(pharmacyId ? { pharmacyId } : {}) });
      if (!current()) return;
      if (data?.url) {
        await Linking.openURL(data.url);
      } else {
        Alert.alert('Updated', data?.message || 'Redirecting to Stripe checkout.');
      }
    } catch (err: any) {
      if (current()) Alert.alert('Error', err?.response?.data?.detail || err?.message || 'Failed to update seats.');
    } finally {
      if (current()) setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.loadingText}>Loading subscription...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {error ? <HelperText type="error">{error}</HelperText> : null}
        {subscription.cancellation && <Card style={styles.card}><Card.Content>
          {Object.entries(subscription.cancellation).map(([component, details]) => details?.scheduled && <Text key={component}>
            {component === 'base' ? 'Base subscription' : 'Extra seats'} renewal cancellation is scheduled{details.endsAt ? ` for ${new Date(details.endsAt).toLocaleString()}` : ''}.
          </Text>)}
          {subscription.cancellation.base && (!subscription.cancellation.base.scheduled || subscription.cancellation.base.pendingRequestKey) && <Button onPress={() => {
            if (accountGeneration.current === getSessionGeneration()) setCancellationScope('subscription');
          }}>Cancel subscription at renewal</Button>}
          {subscription.cancellation.extra_seats && (!subscription.cancellation.extra_seats.scheduled || subscription.cancellation.extra_seats.pendingRequestKey) && <Button onPress={() => {
            if (accountGeneration.current === getSessionGeneration()) setCancellationScope('extra_seats');
          }}>Cancel extra seats at renewal</Button>}
        </Card.Content></Card>}
        {subscription.renewalPayments?.map(payment => <Card key={payment.component} style={styles.card}>
          <Card.Content>
            <Text accessibilityRole="alert">{payment.component === 'extra_seats' ? 'Extra-seat' : 'Subscription'} renewal payment is overdue. The seven-day grace deadline is {new Date(payment.graceUntil).toLocaleString()}. Affected benefits end at that time if payment remains unpaid.</Text>
            {payment.paymentUrl && <Button onPress={() => {
              if (accountGeneration.current !== getSessionGeneration()) return;
              void Linking.openURL(payment.paymentUrl!).catch(() => {
                if (accountGeneration.current === getSessionGeneration()) setError('Could not open the renewal invoice. Try again.');
              });
            }}>Pay renewal on the website</Button>}
          </Card.Content>
        </Card>)}

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleLarge" style={styles.title}>
              Subscription and seats
            </Text>
            <Text variant="bodyMedium" style={styles.subtitle}>
              {subscription.active
                ? 'Your owner subscription is active. Add or reduce extra seats below.'
                : 'You do not have an active owner subscription yet. Start the subscription first, then manage extra seats here.'}
            </Text>
          </Card.Content>
        </Card>

        {subscription.active ? (
          <>
            <Surface style={styles.summary}>
              <Text variant="labelLarge" style={styles.summaryLabel}>Status</Text>
              <Text variant="titleMedium" style={styles.summaryValue}>{subscription.status}</Text>
              <Text variant="bodySmall" style={styles.summaryMeta}>Billing account: {subscription.accountName || 'Owner account'}</Text>
              <Text variant="bodySmall" style={styles.summaryMeta}>Current seats: {subscription.staffCount}</Text>
              <Text variant="bodySmall" style={styles.summaryMeta}>Extra seats: {subscription.extraSeatCount}</Text>
              <Text variant="bodySmall" style={styles.summaryMeta}>Next period end: {periodText}</Text>
            </Surface>

            <Card style={styles.card}>
              <Card.Content>
                <Text variant="titleMedium" style={styles.sectionTitle}>Add seats</Text>
                <Text variant="bodySmall" style={styles.sectionCopy}>
                  Base subscription includes 5 seats. Each extra seat is billed at $5 per month.
                </Text>
                <TextInput
                  mode="outlined"
                  label="Extra seats"
                  keyboardType="numeric"
                  value={targetExtraSeats}
                  disabled={seatChangesPaused}
                  onChangeText={setTargetExtraSeats}
                  style={styles.input}
                />
                <Text variant="bodyMedium" style={styles.totalText}>New monthly total: ${monthlyTotal} AUD</Text>
                {seatChangesPaused && <Text variant="bodySmall">Seat changes are paused while renewal cancellation is scheduled or awaiting confirmation.</Text>}
                <Button mode="contained" onPress={handleUpdateSeats} loading={saving} disabled={saving || seatChangesPaused || parsedExtraSeats < 1}>
                  Buy extra seats
                </Button>
                <Button mode="text" onPress={() => void loadSubscription()} disabled={saving}>
                  Refresh status
                </Button>
              </Card.Content>
            </Card>
          </>
        ) : (
          <Card style={styles.card}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.sectionTitle}>Start subscription</Text>
              <Text variant="bodySmall" style={styles.sectionCopy}>
                Start the fixed owner subscription first. It includes 5 seats for $30/month. Extra seats are purchased later as a separate add-on.
              </Text>
              <Text variant="bodyMedium" style={styles.totalText}>Monthly total: ${monthlyTotal} AUD</Text>
              <Button mode="contained" onPress={handleStartSubscription} loading={saving} disabled={saving}>
                Subscribe with card
              </Button>
            </Card.Content>
          </Card>
        )}
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>Locum booking fees</Text>
            <Text variant="bodySmall" style={styles.sectionCopy}>{LOCUM_SUBSCRIBER_BOOKING_FEE_TEXT}</Text>
            <Text variant="bodySmall" style={styles.sectionCopy}>{LOCUM_BOOKING_HISTORY_TEXT}</Text>
            <Text variant="bodySmall" style={styles.sectionCopy}>Permanent recruitment: AUD40 upfront per advertised vacancy with an eligible subscription (AUD80 standard). Includes 30 days from first publication and no later successful-hire platform fee. Internal staff-only recruitment is free.</Text>
          </Card.Content>
        </Card>
      </ScrollView>
      {cancellationScope && <SubscriptionCancellationDialog key={`${pharmacyId ?? 'owner'}:${cancellationScope}`} scope={cancellationScope} pharmacyId={pharmacyId}
        onClose={() => setCancellationScope(null)} onComplete={message => { Alert.alert('Subscription', message); void loadSubscription(); }} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, color: '#6B7280' },
  card: { borderRadius: 16, backgroundColor: '#FFFFFF' },
  title: { fontWeight: '700', color: '#111827' },
  subtitle: { color: '#6B7280', marginTop: 8 },
  sectionTitle: { fontWeight: '700', color: '#111827', marginBottom: 8 },
  sectionCopy: { color: '#6B7280', marginBottom: 16 },
  input: { marginBottom: 16 },
  totalText: { color: '#111827', fontWeight: '700', marginBottom: 16 },
  summary: { borderRadius: 16, padding: 16, backgroundColor: '#FFFFFF', elevation: 0 },
  summaryLabel: { color: '#6B7280', marginBottom: 4 },
  summaryValue: { color: '#4F46E5', fontWeight: '700', marginBottom: 8 },
  summaryMeta: { color: '#4B5563', marginBottom: 4 },
});
