import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cancelSubscriptionRenewal, previewSubscriptionCancellation, type SubscriptionCancellationPreview, type SubscriptionCancellationResult, type SubscriptionCancellationScope } from '@chemisttasker/shared-core';
import { GuardedModal } from '@/components/security/GuardedModal';
import { getSessionGeneration } from '@/utils/authSession';
import { useAuth } from '@/context/AuthContext';

const requestKey = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16);
});
type Intent = { requestKey: string; scope: SubscriptionCancellationScope; previewToken: string };
export default function SubscriptionCancellationDialog({ scope, pharmacyId, onClose, onComplete }: {
  scope: SubscriptionCancellationScope; pharmacyId?: number; onClose: () => void; onComplete: (message: string) => void;
}) {
  const theme = useTheme();
  const { user } = useAuth();
  const userId = useRef(user?.id);
  const [preview, setPreview] = useState<SubscriptionCancellationPreview | null>(null);
  const [result, setResult] = useState<SubscriptionCancellationResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const session = useRef(getSessionGeneration()), alive = useRef(true), running = useRef(false), loadId = useRef(0);
  const intent = useRef<Intent | null>(null);
  const current = () => alive.current && session.current === getSessionGeneration() && userId.current === user?.id;
  const load = async () => {
    if (!current()) return;
    const id = ++loadId.current;
    setLoading(true); setError(''); setResult(null); setPreview(null); intent.current = null;
    try {
      const data = await previewSubscriptionCancellation(pharmacyId);
      if (!current() || id !== loadId.current) return;
      setPreview(data); intent.current = data.pendingRequest ?? null;
    } catch (failure) {
      if (current() && id === loadId.current) setError(failure instanceof Error ? failure.message : 'Could not load the current renewal dates.');
    } finally { if (current() && id === loadId.current) setLoading(false); }
  };
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; loadId.current++; }; }, []);
  const confirm = async () => {
    if (!current() || running.current || !preview) return;
    intent.current ??= { requestKey: requestKey(), scope, previewToken: preview.token };
    running.current = true; setBusy(true); setError('');
    try {
      const response = await cancelSubscriptionRenewal({ ...intent.current, ...(pharmacyId ? { pharmacyId } : {}) });
      if (!current()) return;
      setResult(response);
      if (response.status === 'confirmed') { onComplete(response.message); onClose(); }
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'The result is unknown. Retry to check this request.');
    } finally { running.current = false; if (current()) setBusy(false); }
  };
  if (!current()) return null;
  const chosen = intent.current?.scope ?? scope;
  const components = preview?.components.filter(row => chosen === 'subscription' || row.component === 'extra_seats') ?? [];
  const alreadyScheduled = components.length > 0 && components.every(row => row.scheduled || row.ended);
  return <GuardedModal visible animationType="slide" onRequestClose={() => { if (current() && !busy) onClose(); }}>
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text variant="headlineSmall">Review cancellation at renewal</Text>
        {loading ? <Text>Loading renewal dates...</Text> : <>
          <Text>{chosen === 'subscription'
            ? 'This stops the base subscription and its extra-seat add-on at their own renewal dates.'
            : 'This stops the extra-seat add-on at its renewal date. The base subscription continues.'}</Text>
          {components.map(row => <Text key={row.component}>{row.component === 'base' ? 'Base subscription' : 'Extra seats'}: {row.ended ? 'Already ended' : row.endsAt ? new Date(row.endsAt).toLocaleString() : 'Date unavailable'}{row.scheduled && !row.ended ? ' · cancellation scheduled' : ''}</Text>)}
          <Text>Your paid access continues through its paid period. Outstanding invoices and any existing seven-day payment deadline still apply.</Text>
          {alreadyScheduled && !intent.current && <Text>Renewal cancellation is already scheduled.</Text>}
        </>}
        {!!error && <Text accessibilityRole="alert" style={{ color: theme.colors.error }}>{error}</Text>}
        {result && <Text accessibilityLiveRegion="polite">{result.message}</Text>}
        <View style={{ gap: 12 }}>
          <Button mode="contained" disabled={busy || loading || !preview || result?.status === 'blocked' || (alreadyScheduled && !intent.current)}
            onPress={() => void confirm()}>{busy ? 'Checking…' : intent.current ? 'Retry or check cancellation' : 'Confirm cancellation at renewal'}</Button>
          {!loading && (error || result?.status === 'blocked') && <Button disabled={busy} onPress={() => void load()}>Review current dates</Button>}
          <Button disabled={busy} onPress={() => { if (current()) onClose(); }}>{intent.current ? 'Close' : 'Keep subscription'}</Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  </GuardedModal>;
}
