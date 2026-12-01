import React, { useEffect, useRef, useState } from 'react';
import { AppState, ScrollView } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Checkbox, Text } from 'react-native-paper';
import { bookingCancellations, cancellationErrorMessage, type CancellationReferral } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { shiftPersonaFromRole, shiftRoute } from '@/roles/shared/shifts/shiftSurface';

export const validReferralToken = (value: unknown): value is string => typeof value === 'string'
  && value.length <= 1800 && /^[A-Za-z0-9_.-]+:[A-Za-z0-9]+:[A-Za-z0-9_-]+$/.test(value);

function Referral({ token, generation, role }: { token: string; generation: number; role: string }) {
  const router = useRouter();
  const [data, setData] = useState<CancellationReferral | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [online, setOnline] = useState(true), [consent, setConsent] = useState(false);
  const [error, setError] = useState(''), [success, setSuccess] = useState('');
  const alive = useRef(false), pending = useRef(false), connected = useRef(true), requestKey = useRef<string | null>(null);
  const current = () => alive.current && generation === getSessionGeneration();
  const read = async () => {
    if (!current() || pending.current) return;
    if (!connected.current) { setLoading(false); setError('You are offline. Reconnect to review this invitation.'); return; }
    pending.current = true; setLoading(true); setError(''); setData(null); setConsent(false);
    try { const next = await bookingCancellations.referral(token); if (current()) setData(next); }
    catch (failure) { if (current()) setError(cancellationErrorMessage(failure)); }
    finally { pending.current = false; if (current()) setLoading(false); }
  };
  useEffect(() => {
    alive.current = true;
    const network = NetInfo.addEventListener(state => { connected.current = state.isConnected !== false && state.isInternetReachable !== false; if (current()) setOnline(connected.current); });
    // Returning from the ordinary application screen rechecks whether consent is now available.
    const app = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
    void read();
    return () => { alive.current = false; network(); app.remove(); };
  }, [token, generation]);
  const submit = async () => {
    if (!current() || pending.current || !connected.current || !consent || !data?.can_consent) return;
    pending.current = true; setBusy(true); setError(''); setSuccess('');
    requestKey.current ||= randomUUID();
    const expectedShift = data.shift_id;
    try {
      const next = await bookingCancellations.consent(token, requestKey.current);
      if (!current()) return;
      if (next.shift_id !== expectedShift) throw new Error('The returned opportunity could not be verified.');
      setData(next); setConsent(false); requestKey.current = null;
      setSuccess('Your consent is recorded. The pharmacy will review the suggestion through its normal booking process.');
    } catch (failure) {
      if (current()) { setError(cancellationErrorMessage(failure)); if ([401, 403, 404].includes((failure as {status?: number}).status || 0)) setData(null); }
    } finally { pending.current = false; if (current()) setBusy(false); }
  };
  const reviewShift = () => {
    if (!current() || !data || !Number.isSafeInteger(data.shift_id) || data.shift_id <= 0) return;
    const persona = shiftPersonaFromRole(role);
    if (persona !== 'pharmacist' && persona !== 'otherstaff') { setError('This opportunity is unavailable to your current account.'); return; }
    router.push(shiftRoute(persona, { shiftId: data.shift_id }) as any);
  };
  return <SafeAreaView style={{ flex: 1 }}><ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
    <Button onPress={() => router.back()}>Back</Button><Text variant="headlineMedium">Replacement invitation</Text>
    <Text>Review the work and apply through the ordinary shift process. Then choose whether the pharmacy may consider you as the suggested replacement. Consent does not confirm a booking.</Text>
    {!online ? <Text accessibilityRole="alert">You are offline.</Text> : null}
    {loading ? <Text>Loading the current invitation…</Text> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {success ? <Text accessibilityRole="alert">{success}</Text> : null}
    <Button disabled={loading || busy || !online} onPress={() => void read()}>Refresh invitation</Button>
    {data ? <><Button mode="outlined" disabled={busy || !online} onPress={reviewShift}>Review shift and apply</Button>
      {!data.applied ? <Text>After applying, return here and refresh to review the consent.</Text> : null}
      {data.already_suggested ? <Text>The pharmacy already has your replacement suggestion.</Text> : data.can_consent ? <>
        <Checkbox.Item label="I consent to the pharmacy considering me as the suggested replacement" status={consent ? 'checked' : 'unchecked'} disabled={busy || !online} onPress={() => setConsent(value => !value)}/>
        <Button mode="contained" disabled={busy || !online || !consent} onPress={() => void submit()}>Confirm replacement consent</Button>
      </> : data.applied ? <Text>The pharmacy is reviewing another replacement or this invitation is no longer open.</Text> : null}</> : null}
  </ScrollView></SafeAreaView>;
}

export default function ReplacementReferralScreen() {
  const { user } = useAuth();
  const { token } = useLocalSearchParams<{ token?: string }>();
  if (!user?.id) return <SafeAreaView><Text>Sign in to review the replacement invitation.</Text></SafeAreaView>;
  if (!validReferralToken(token)) return <SafeAreaView><Text accessibilityRole="alert">This replacement invitation is invalid or incomplete.</Text></SafeAreaView>;
  const generation = getSessionGeneration();
  return <Referral key={`${user.id}:${generation}:${token}`} token={token} generation={generation} role={user.role}/>;
}
