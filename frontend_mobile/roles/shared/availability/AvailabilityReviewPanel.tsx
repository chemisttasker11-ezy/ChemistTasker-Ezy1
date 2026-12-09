import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, RadioButton, Surface, Text } from 'react-native-paper';
import { useFocusEffect } from 'expo-router';
import { idempotencyKey } from '@/features/parity/utils';
import { confirmAvailabilityReview, getAvailabilityReview, type AvailabilityReviewInput, type AvailabilityReviewState } from '@chemisttasker/shared-core';
import { useAuth } from '../../../context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

export default function AvailabilityReviewPanel({ revision, onAddDates }: { revision: string; onAddDates: () => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return <Review key={`${user.id}:${getSessionGeneration()}:${revision}`} accountId={Number(user.id)} onAddDates={onAddDates} />;
}

function Review({ accountId, onAddDates }: { accountId: number; onAddDates: () => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<AvailabilityReviewState | null>(null);
  const [days, setDays] = useState<7 | 30 | 60 | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const focused = useRef(false);
  const sequence = useRef(0);
  const flight = useRef(false);
  const pending = useRef<AvailabilityReviewInput | null>(null);
  const session = useRef(getSessionGeneration()).current;
  const current = () => focused.current && session === getSessionGeneration();
  const load = useCallback(async () => {
    const request = ++sequence.current;
    if (!focused.current || session !== getSessionGeneration()) return;
    setBusy(true); setError(''); setData(null);
    try {
      const result = await getAvailabilityReview();
      if (!focused.current || request !== sequence.current || session !== getSessionGeneration()) return;
      if (result.account_id !== accountId) throw new Error('Account mismatch');
      pending.current = null; setData(result);
    } catch { if (focused.current && request === sequence.current && session === getSessionGeneration()) setError('Could not load your review. Please refresh.'); }
    finally { if (focused.current && request === sequence.current && session === getSessionGeneration()) setBusy(false); }
  }, [accountId, session]);
  useFocusEffect(useCallback(() => {
    focused.current = true; if (open) void load();
    return () => { focused.current = false; sequence.current++; };
  }, [open, load]));
  const save = async () => {
    if (!current() || !data || flight.current) return;
    flight.current = true; setBusy(true); setError('');
    const request = ++sequence.current;
    pending.current ??= { version: data.version, fingerprint: data.fingerprint,
      remind_after_days: days, client_request_id: idempotencyKey() };
    try {
      const result = await confirmAvailabilityReview(pending.current);
      if (!current() || request !== sequence.current) return;
      if (result.account_id !== accountId) throw new Error('Account mismatch');
      pending.current = null; setData(result);
    } catch (failure: any) {
      if (!current() || request !== sequence.current) return;
      if ([401, 403, 409].includes(failure?.status)) { setData(null); pending.current = null; }
      setError(failure?.status === 409 ? 'Your availability changed. Refresh before confirming.' : 'Review was not confirmed. Retry or refresh; your availability dates are unchanged.');
    } finally { flight.current = false; if (current() && request === sequence.current) setBusy(false); }
  };
  return <Surface style={{ padding: 16, marginBottom: 20 }} elevation={0}>
    <Button disabled={busy} onPress={() => setOpen(value => !value)}>{open ? 'Hide last updated' : 'Last updated and reminders'}</Button>
    {open && <View style={{ gap: 12 }}>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {data && <>
        <Text>Dates last changed: {data.last_changed_at ? new Date(data.last_changed_at).toLocaleString('en-AU') : 'No saved availability'}</Text>
        <Text>Last confirmed: {data.confirmed_at ? new Date(data.confirmed_at).toLocaleString('en-AU') : 'Not yet confirmed'}{data.confirmed_at && !data.is_current ? ' · dates changed since then' : ''}</Text>
        {data.remind_at ? <Text>Reminder requested for {new Date(data.remind_at).toLocaleString('en-AU')}</Text> : null}
        {data.count === 0 ? <View style={{ gap: 8 }}>
          <Text>Add availability dates before confirming they’re up to date.</Text>
          <Button mode="contained" onPress={onAddDates} contentStyle={{ minHeight: 48 }}>Add dates</Button>
        </View> : <>
          <Text>Remind me after this review</Text>
          <RadioButton.Group value={String(days ?? 0)} onValueChange={value => { if (!busy && !pending.current) setDays((Number(value) || null) as 7 | 30 | 60 | null); }}>
            {[0, 7, 30, 60].map(value => <RadioButton.Item key={value} label={value ? `${value} days` : 'No reminder'} value={String(value)} disabled={busy || Boolean(pending.current)} />)}
          </RadioButton.Group>
          <Button disabled={busy || !data.count} onPress={() => void save()}>Confirm my availability is current</Button>
        </>}
      </>}
      <Button disabled={busy} onPress={() => void load()}>Refresh review</Button>
      <Text variant="bodySmall">This review keeps your saved dates and public Talent post unchanged. Reminders follow your notification preferences.</Text>
    </View>}
  </Surface>;
}
