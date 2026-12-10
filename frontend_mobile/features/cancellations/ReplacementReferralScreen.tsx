import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text } from 'react-native-paper';
import { bookingCancellations, cancellationErrorMessage, type CancellationReferral } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { shiftPersonaFromRole, shiftRoute } from '@/roles/shared/shifts/shiftSurface';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';

export const validReferralToken = (value: unknown): value is string => typeof value === 'string'
  && value.length <= 1800 && /^[A-Za-z0-9_.-]+:[A-Za-z0-9]+:[A-Za-z0-9_-]+$/.test(value);

type InvitationIssue = 'offline' | 'retry' | 'unavailable' | 'sign-in' | 'invalid';
const readIssueFor = (failure: unknown): InvitationIssue => {
  const status = (failure as { status?: number } | null)?.status;
  return status === 401 ? 'sign-in' : status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retry';
};

function InvitationNotice({ issue, onReload, online = true }: {
  issue: InvitationIssue; onReload?: () => void; online?: boolean;
}) {
  const router = useRouter();
  const recoverable = issue === 'offline' || issue === 'retry';
  const title = issue === 'offline' ? 'You’re offline' : issue === 'retry' ? 'Couldn’t load invitation'
    : issue === 'sign-in' ? 'Sign in to continue' : 'Invitation unavailable';
  const description = issue === 'offline' ? 'Reconnect, then refresh this invitation.'
    : issue === 'retry' ? 'Refresh to open the same invitation.'
    : issue === 'invalid' ? 'This replacement invitation is invalid or incomplete.'
    : issue === 'sign-in' ? 'Sign in to review the replacement invitation.'
    : 'This replacement invitation has expired or isn’t available to your account. If you think this is a mistake, contact the pharmacy’s owner or admin.';
  return <Card mode="outlined" style={styles.notice}>
    <Card.Content style={styles.section} accessibilityLiveRegion="polite">
      <Text accessibilityRole="header" variant="titleLarge" style={styles.sectionTitle}>{title}</Text>
      <Text variant="bodyMedium" style={styles.description}>{description}</Text>
      {recoverable ? <Button mode="outlined" contentStyle={styles.touch} disabled={!online} onPress={onReload}>Refresh invitation</Button>
        : <Button mode="outlined" contentStyle={styles.touch} onPress={() => router.replace(issue === 'sign-in' ? '/login' : '/booking-cancellations')}>
          {issue === 'sign-in' ? 'Sign in' : 'Open my bookings'}
        </Button>}
    </Card.Content>
  </Card>;
}

function Referral({ token, generation, role }: { token: string; generation: number; role: string }) {
  const router = useRouter();
  const [data, setData] = useState<CancellationReferral | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [online, setOnline] = useState(true), [consent, setConsent] = useState(false);
  const [issue, setIssue] = useState<InvitationIssue | null>(null);
  const terminalIssue = useRef(false);
  const [error, setError] = useState(''), [success, setSuccess] = useState('');
  const alive = useRef(false), pending = useRef(false), connected = useRef(true), requestKey = useRef<string | null>(null);
  const current = () => alive.current && generation === getSessionGeneration();
  const read = async () => {
    if (!current() || pending.current || terminalIssue.current) return;
    if (!connected.current) { setLoading(false); setIssue('offline'); return; }
    pending.current = true; setLoading(true); setIssue(null); setError(''); setData(null); setConsent(false);
    try {
      const next = await bookingCancellations.referral(token);
      if (!next || !Number.isSafeInteger(next.shift_id) || next.shift_id <= 0
        || typeof next.applied !== 'boolean' || typeof next.can_consent !== 'boolean' || typeof next.already_suggested !== 'boolean') throw new Error();
      if (current()) setData(next);
    } catch (failure) {
      if (current()) {
        const result = readIssueFor(failure);
        terminalIssue.current = result === 'unavailable' || result === 'sign-in';
        setIssue(result);
      }
    }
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
    if (!current() || pending.current || !connected.current || !consent || !data?.can_consent || !data.applied || data.already_suggested) return;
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
      if (current()) {
        const result = readIssueFor(failure);
        if (result === 'unavailable' || result === 'sign-in') {
          terminalIssue.current = true;
          setIssue(result); setData(null); setConsent(false);
        } else setError(cancellationErrorMessage(failure));
      }
    } finally { pending.current = false; if (current()) setBusy(false); }
  };
  const reviewShift = () => {
    if (!current() || !data || !Number.isSafeInteger(data.shift_id) || data.shift_id <= 0) return;
    const persona = shiftPersonaFromRole(role);
    if (persona !== 'pharmacist' && persona !== 'otherstaff') { setError('This opportunity is unavailable to your current account.'); return; }
    router.push(shiftRoute(persona, { shiftId: data.shift_id }) as any);
  };
  const displayedIssue = issue ?? (!online && !data ? 'offline' : null);
  return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.intro}>
        <Button mode="text" contentStyle={styles.touch} style={styles.back}
          onPress={() => router.canGoBack?.() ? router.back() : router.replace('/booking-cancellations')}>Back</Button>
        <Text variant="labelLarge" style={styles.eyebrow}>SHIFT COVER</Text>
        <Text accessibilityRole="header" variant="headlineMedium" style={styles.title}>Replacement invitation</Text>
        <Text variant="bodyMedium" style={styles.description}>Review the shift before applying. Letting the pharmacy consider you as a replacement does not confirm a booking.</Text>
      </View>
      {loading ? <BrandActivityIndicator accessibilityLabel="Loading invitation" /> : null}
      {!loading && displayedIssue ? <InvitationNotice issue={displayedIssue} onReload={() => void read()} online={online} /> : null}
      {!online && data ? <Text accessibilityRole="alert">You’re offline. Reconnect to continue.</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.feedback}>{error}</Text> : null}
      {success ? <Text accessibilityRole="alert" style={styles.feedback}>{success}</Text> : null}
      {data ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.section}>
        <Text accessibilityRole="header" variant="titleLarge" style={styles.sectionTitle}>{data.already_suggested ? 'Suggestion sent' : data.applied ? 'Application on file' : '1. Review the shift'}</Text>
        <Button mode={data.applied ? "outlined" : "contained"} contentStyle={styles.touch} disabled={busy || !online} onPress={reviewShift}>Review shift</Button>
        {!data.applied ? <Text variant="bodyMedium" style={styles.description}>After applying, return here and refresh the invitation.</Text> : null}
        {data.already_suggested ? <Text style={styles.description}>The pharmacy already has your replacement suggestion.</Text> : data.applied && data.can_consent ? <>
          <Text accessibilityRole="header" variant="titleMedium" style={styles.sectionTitle}>2. Give your consent</Text>
          <Pressable
            accessibilityRole="checkbox" accessibilityLabel="I agree to be considered as a replacement"
            accessibilityState={{ checked: consent, disabled: busy || !online }} aria-checked={consent}
            disabled={busy || !online} style={({ pressed }) => [styles.consentRow, pressed && styles.consentRowPressed]}
            onPress={() => setConsent(value => !value)}
          >
            <View accessible={false} accessibilityElementsHidden style={[styles.check, consent && styles.checkSelected]}>
              {consent ? <Text accessible={false} style={styles.checkMark}>✓</Text> : null}
            </View>
            <Text variant="bodyMedium" style={styles.checkLabel}>I agree to be considered as a replacement</Text>
          </Pressable>
          <Button mode="contained" contentStyle={styles.touch} disabled={busy || !online || !consent} onPress={() => void submit()}>Confirm consent</Button>
        </> : data.applied ? <Text style={styles.description}>The pharmacy is reviewing another replacement or this invitation is no longer open.</Text> : null}
        <Button contentStyle={styles.touch} disabled={loading || busy || !online} onPress={() => void read()}>Refresh invitation</Button>
      </Card.Content></Card> : null}
    </ScrollView>
  </SafeAreaView>;
}

export default function ReplacementReferralScreen() {
  const { user, isLoading } = useAuth();
  const { token } = useLocalSearchParams<{ token?: string }>();
  if (isLoading || !user?.id || !validReferralToken(token)) return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.content}>
      {isLoading ? <BrandActivityIndicator accessibilityLabel="Checking sign-in" />
        : <InvitationNotice issue={user?.id ? 'invalid' : 'sign-in'} />}
    </ScrollView>
  </SafeAreaView>;
  const generation = getSessionGeneration();
  return <Referral key={JSON.stringify([user.id, user.role, generation, token])} token={token} generation={generation} role={user.role}/>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  intro: { gap: space.md, paddingBottom: space.md },
  eyebrow: { color: colors.accentStrong, letterSpacing: 1.2 },
  title: { color: colors.textPrimary, fontFamily: font.outfit.semiBold },
  sectionTitle: { color: colors.textPrimary, fontFamily: font.outfit.semiBold },
  description: { color: colors.textSecondary },
  touch: { minHeight: touch.min },
  consentRow: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderRadius: radius.nested },
  consentRowPressed: { backgroundColor: colors.subtleBg },
  check: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: colors.textSecondary, alignItems: 'center', justifyContent: 'center' },
  checkSelected: { backgroundColor: colors.accentStrong, borderColor: colors.accentStrong },
  checkMark: { color: colors.surfaceBg, fontSize: 16, lineHeight: 18, includeFontPadding: false },
  checkLabel: { color: colors.textPrimary, flex: 1 },
  back: { alignSelf: 'flex-start' },
  section: { gap: space.md },
  notice: { backgroundColor: colors.subtleBg, borderColor: colors.border, borderRadius: radius.card },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  feedback: { backgroundColor: colors.subtleBg, color: colors.textPrimary, padding: space.md, borderRadius: radius.nested },
});
