import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Checkbox, RadioButton, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { getRefereeRequest, refereeRejectByToken, submitRefereeResponse, type RefereeRequestContext, type RefereeResponseInput } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { refereeDestination, refereeToken, refereeUsesAccount } from '@/utils/authReturnRoute';
import { colors, space, touch, themed } from '@/constants/tokens';
import { emptyRefereeDraft, refereeFailureStatus, refereeFields, refereeValidationErrors, reviewRefereeDraft, type RefereeDraft, type RefereeTextField } from './model';

type Mode = 'questionnaire' | 'decline';
type Phase = 'loading' | 'open' | 'error' | 'unavailable' | 'denied' | 'session' | 'submitted' | 'declined';
const ratingOptions = ['Excellent', 'Good', 'Satisfactory', 'Needs Improvement'];

export function RefereeRequestContent({ token, mode, generation }: { token: string; mode: Mode; generation: number }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const mounted = useRef(true), focused = useRef(false), request = useRef(0), busyRef = useRef(false), onlineRef = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touched = useRef(false), pending = useRef<{ kind: Mode; payload?: RefereeResponseInput } | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [context, setContext] = useState<RefereeRequestContext | null>(null);
  const [draft, setDraft] = useState<RefereeDraft>(() => emptyRefereeDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [online, setOnline] = useState(true), [busy, setBusy] = useState(false), [slow, setSlow] = useState(false);
  const [confirmation, setConfirmation] = useState<Mode | null>(null), [uncertain, setUncertain] = useState(false), [recordedNow, setRecordedNow] = useState(false);
  const current = () => mounted.current && focused.current && generation === getSessionGeneration();
  const eraseDraft = () => { pending.current = null; touched.current = false; setDraft(emptyRefereeDraft()); setConfirmation(null); setUncertain(false); };
  const start = () => {
    const id = ++request.current;
    busyRef.current = true; setBusy(true); setMessage(''); setSlow(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { if (current() && request.current === id) setSlow(true); }, 5000);
    return id;
  };
  const finish = (id: number) => {
    if (request.current !== id) return;
    clearTimeout(timer.current); timer.current = undefined;
    busyRef.current = false;
    if (current()) { setBusy(false); setSlow(false); }
  };
  const terminal = (state: RefereeRequestContext['state']) => {
    if (state === 'OPEN') return false;
    eraseDraft(); setPhase(state === 'SUBMITTED' ? 'submitted' : 'declined'); return true;
  };
  const denied = (failure: unknown) => {
    const status = refereeFailureStatus(failure);
    if (status !== 401 && status !== 403 && status !== 404 && status !== 410) return false;
    const accountRequest = refereeUsesAccount(token);
    const unavailable = status === 404 || status === 410 || !accountRequest;
    setContext(null); eraseDraft(); setErrors({});
    setPhase(unavailable ? 'unavailable' : status === 401 ? 'session' : 'denied');
    setMessage(unavailable
      ? 'This reference link is no longer available. Ask the person who requested the reference for a new invitation.'
      : status === 401 ? 'Sign in again to continue with this reference request.'
      : 'This request is not available to the current account. Open the original invitation or use the account that received it.');
    return true;
  };

  const load = useCallback(async () => {
    if (!current() || busyRef.current) return;
    if (!onlineRef.current) { setBusy(false); setSlow(false); setPhase('error'); setMessage('Reconnect to load the reference request.'); return; }
    const id = start(); setPhase('loading'); setContext(null);
    try {
      const result = await getRefereeRequest(token);
      if (!current() || request.current !== id) return;
      setContext(result);
      if (!terminal(result.state)) {
        if (!touched.current) setDraft(emptyRefereeDraft(result.referee_name));
        // An OPEN read cannot prove a previously sent write will not arrive
        // later. Keep its exact payload frozen until a terminal read or a
        // definitive validation refusal; retrying may only replay that write.
        if (pending.current) {
          setUncertain(true); setConfirmation(pending.current.kind);
          setMessage('The request is still open, but the previous response may still be arriving. Retry the same response, or refresh its status again.');
        } else { setUncertain(false); setConfirmation(null); }
        setPhase('open');
      }
    } catch (failure) {
      if (!current() || request.current !== id) return;
      if (!denied(failure)) { setPhase('error'); setMessage('The reference request could not be loaded. Your draft stays on this screen while you retry.'); }
    } finally { finish(id); }
  }, [token, generation]);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = NetInfo.addEventListener(state => {
      const connected = state.isConnected !== false && state.isInternetReachable !== false;
      onlineRef.current = connected;
      if (mounted.current && generation === getSessionGeneration()) setOnline(connected);
    });
    return () => { mounted.current = false; request.current++; clearTimeout(timer.current); pending.current = null; unsubscribe(); };
  }, []);
  useFocusEffect(useCallback(() => {
    focused.current = true; void load();
    return () => { focused.current = false; request.current++; busyRef.current = false; clearTimeout(timer.current); };
  }, [load]));

  const update = (key: RefereeTextField, value: string) => {
    if (!current() || busyRef.current || pending.current) return;
    touched.current = true; setDraft(previous => ({ ...previous, [key]: value })); setConfirmation(null); setErrors({}); setMessage('');
  };
  const review = () => {
    if (!current() || busyRef.current || !onlineRef.current || phase !== 'open') return;
    const result = reviewRefereeDraft(draft); setErrors(result.errors);
    if (result.payload) { setConfirmation('questionnaire'); setMessage(''); }
  };
  const submit = async () => {
    if (!current() || busyRef.current || !onlineRef.current || !context || phase !== 'open' || !confirmation) return;
    let attempt = pending.current;
    if (!attempt) {
      const result = confirmation === 'questionnaire' ? reviewRefereeDraft(draft) : null;
      if (result && !result.payload) { setErrors(result.errors); setConfirmation(null); return; }
      attempt = { kind: confirmation, ...(result?.payload ? { payload: result.payload } : {}) };
      pending.current = attempt;
    }
    const id = start();
    try {
      const result = attempt.kind === 'decline' ? await refereeRejectByToken(token)
        : await submitRefereeResponse(token, attempt.payload!);
      if (!current() || request.current !== id) return;
      setRecordedNow(result.state === (attempt.kind === 'decline' ? 'DECLINED' : 'SUBMITTED'));
      setContext(result); terminal(result.state);
    } catch (failure) {
      if (!current() || request.current !== id) return;
      if (!denied(failure)) {
        if (refereeFailureStatus(failure) === 400) {
          pending.current = null; setUncertain(false); setConfirmation(null);
          const validation = refereeValidationErrors(failure); setErrors(validation);
          setMessage(Object.keys(validation).length ? 'Review the highlighted response fields.' : 'This response could not be accepted. Refresh the request to check whether it was already answered.');
        } else {
          setUncertain(true); setMessage(refereeFailureStatus(failure) === 409
            ? 'This request changed or is busy. Refresh its status, or retry the same response.'
            : 'Your response could not be confirmed. Retry the same response, or refresh to check whether it was recorded.');
        }
      }
    } finally { finish(id); }
  };
  const disabled = busy || !online || uncertain;
  const input = (key: RefereeTextField) => {
    const field = refereeFields.find(row => row.key === key)!;
    return <View key={key} style={styles.field}><TextInput label={field.label} accessibilityLabel={field.label} value={draft[key]}
      onChangeText={value => update(key, value)} mode="outlined" disabled={disabled} error={!!errors[key]}
      maxLength={field.maxLength} multiline={!field.maxLength} textAlignVertical="top" />
      {errors[key] ? <Text accessibilityRole="alert" style={styles.error}>{errors[key]}</Text> : null}</View>;
  };
  const choices = (key: RefereeTextField, title: string, options: readonly string[]) => <View style={styles.group}>
    <Text variant="titleMedium" accessibilityRole="header">{title}</Text>
    <RadioButton.Group value={draft[key]} onValueChange={value => update(key, value)}>
      {options.map(value => <RadioButton.Item key={value} label={value === 'with reservations' ? 'With reservations' : value[0].toUpperCase() + value.slice(1)}
        value={value} accessibilityLabel={`${title}: ${value}`} disabled={disabled} />)}
    </RadioButton.Group>
    {errors[key] ? <Text accessibilityRole="alert" style={styles.error}>{errors[key]}</Text> : null}
  </View>;
  const signin = () => { if (current()) router.push({ pathname: '/login', params: { returnTo: refereeDestination(token, mode)! } }); };
  const signOutForRequest = async () => {
    if (!current() || busyRef.current) return;
    const id = start();
    try {
      // Canonical logout revokes/queues revocation and clears private account
      // state. The root gate then restores this exact UUID request through login.
      await logout();
    } catch { if (current()) setMessage('Sign-out could not be completed. Retry before changing accounts.'); }
    finally { finish(id); }
  };

  return <SafeAreaView style={styles.page}><KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Text variant="headlineSmall" accessibilityRole="header" testID={refereeUsesAccount(token) ? `referee-${mode}-${token}` : undefined}>{mode === 'decline' ? 'Decline reference request' : 'Reference questionnaire'}</Text>
      {!online ? <Text accessibilityRole="alert">You are offline. Reconnect before loading or sending a reference. Nothing is queued for automatic submission.</Text> : null}
      {busy ? <><ActivityIndicator accessibilityLabel="Reference request in progress" /><Text accessibilityLiveRegion="polite">{phase === 'loading' ? 'Loading the current request…' : 'Recording your response…'}</Text></> : null}
      {slow ? <Text accessibilityLiveRegion="polite">This is taking longer than expected. Please wait; do not send a second response.</Text> : null}
      {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
      {phase === 'session' ? <Button mode="contained" disabled={busy} onPress={user ? () => void signOutForRequest() : signin}>{user ? 'Sign out and sign in again' : 'Sign in to continue'}</Button> : null}
      {phase === 'denied' && refereeUsesAccount(token) ? <Button disabled={busy} onPress={user ? () => void signOutForRequest() : signin}>{user ? 'Sign out and use invited account' : 'Use the invited account'}</Button> : null}
      {phase === 'error' ? <Button contentStyle={styles.recoveryAction} disabled={busy || !online} onPress={() => void load()}>Retry request</Button> : null}
      {phase === 'unavailable' || phase === 'denied' ? <Button mode="outlined" contentStyle={styles.recoveryAction} disabled={busy} onPress={() => {
        if (current() && !busyRef.current) router.replace('/contact');
      }}>Contact support</Button> : null}
      {phase === 'submitted' || phase === 'declined' ? <>
        <Text variant="titleLarge" accessibilityRole="header">{phase === 'submitted' ? 'Reference submitted' : 'Reference declined'}</Text>
        <Text accessibilityLiveRegion="polite">{recordedNow ? 'Your response has been recorded. Thank you.' : 'This request has already been answered. No further response is needed.'}</Text>
      </> : null}
      {phase === 'open' && context ? <>
        <View style={styles.group}><Text variant="titleLarge">{context.candidate_name || 'Candidate'}</Text>
          <Text>{context.position_applied_for || 'ChemistTasker role'}</Text>
          <Text>Your response is sent to ChemistTasker and updates the candidate's reference status. Do not include unrelated personal or patient information.</Text></View>
        {mode === 'questionnaire' ? <>
          <Text variant="titleLarge" accessibilityRole="header">About your work together</Text>
          {(['referee_name', 'referee_position', 'relationship_to_candidate', 'association_period', 'contact_details', 'role_and_responsibilities'] as const).map(input)}
          {choices('reliability_rating', 'Reliability and punctuality', ratingOptions)}{input('professionalism_notes')}
          {choices('skills_rating', 'Technical knowledge and skills', ratingOptions)}{input('skills_strengths_weaknesses')}
          {input('teamwork_communication_notes')}{input('feedback_conflict_notes')}
          <Checkbox.Item label="I have conduct concerns to explain" status={draft.conduct_concerns ? 'checked' : 'unchecked'} disabled={disabled}
            onPress={() => { if (current() && !busyRef.current && !pending.current) { touched.current = true; setDraft(previous => ({ ...previous, conduct_concerns: !previous.conduct_concerns,
              conduct_explanation: previous.conduct_concerns ? '' : previous.conduct_explanation })); setConfirmation(null); } }} />
          {draft.conduct_concerns ? input('conduct_explanation') : null}
          {choices('compliance_adherence', 'Safety and regulatory adherence', ['Yes', 'No', 'Unsure'])}{input('compliance_incidents')}
          {choices('would_rehire', 'Would you re-employ or recommend this candidate? (required)', ['yes', 'no', 'with reservations'])}
          {input('rehire_explanation')}{input('additional_comments')}
          {!confirmation ? <Button mode="contained" disabled={disabled} onPress={review}>Review response</Button> : null}
        </> : null}
        {!confirmation ? <Button mode={mode === 'decline' ? 'contained' : 'outlined'} disabled={disabled}
          onPress={() => { if (current() && !busyRef.current && onlineRef.current) setConfirmation('decline'); }}>Decline to provide a reference</Button> : null}
        {confirmation ? <View style={styles.confirmation}>
          <Text variant="titleMedium" accessibilityRole="header">{confirmation === 'decline' ? 'Confirm your decision' : 'Confirm your reference'}</Text>
          <Text>{confirmation === 'decline' ? 'Declining records that you will not provide this reference. The candidate will be notified.'
            : `Recommendation: ${draft.would_rehire}. Review the answers above before sending. A recorded response cannot be replaced from this form.`}</Text>
          <Button mode="contained" disabled={busy || !online} onPress={() => void submit()}>{uncertain ? 'Retry same response' : confirmation === 'decline' ? 'Confirm decline' : 'Send reference'}</Button>
          {!uncertain ? <Button disabled={busy} onPress={() => { if (current() && !busyRef.current) setConfirmation(null); }}>Keep reviewing</Button> : null}
        </View> : null}
        <Button disabled={busy || !online} onPress={() => void load()}>Refresh request status</Button>
        {mode === 'decline' ? <Button disabled={busy || uncertain} onPress={() => { if (current() && !busyRef.current && !pending.current) router.replace({ pathname: '/referee/questionnaire/[token]', params: { token } }); }}>Open questionnaire instead</Button> : null}
      </> : null}
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}

export default function RefereeScreen({ mode = 'questionnaire' }: { mode?: Mode }) {
  const { token: raw } = useLocalSearchParams<{ token?: string | string[] }>();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const token = refereeToken(raw), generation = getSessionGeneration();
  if (isLoading) return <SafeAreaView style={styles.content}><ActivityIndicator /><Text>Checking the current account…</Text></SafeAreaView>;
  if (!token) return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="headlineSmall" accessibilityRole="header">Reference link unavailable</Text>
      <Text accessibilityRole="alert">{raw == null ? 'Open the complete link from your email or app notification.' : 'This reference link is invalid. Open the complete original invitation.'}</Text>
      <Button mode="outlined" contentStyle={styles.recoveryAction} onPress={() => {
        if (generation === getSessionGeneration()) router.replace('/contact');
      }}>Contact support</Button>
    </ScrollView>
  </SafeAreaView>;
  if (refereeUsesAccount(token) && !user?.id) return <SafeAreaView style={styles.content}>
    <Text>Sign in with the account that received this reference request.</Text>
    <Button mode="contained" onPress={() => { if (generation === getSessionGeneration()) router.push({ pathname: '/login', params: { returnTo: refereeDestination(token, mode)! } }); }}>Sign in to continue</Button>
  </SafeAreaView>;
  return <RefereeRequestContent key={`${user?.id ?? 'anonymous'}:${user?.email ?? ''}:${generation}:${token}:${mode}`} token={token} mode={mode} generation={generation} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, paddingBottom: space['3xl'], gap: space.lg, maxWidth: 760, width: '100%', alignSelf: 'center' },
  recoveryAction: { minHeight: touch.min },
  group: { gap: space.sm }, field: { gap: space.xs },
  confirmation: { gap: space.md, padding: space.md, borderWidth: 1, borderColor: themed('#CBD5E1', colors.border), borderRadius: 12 },
  error: { color: colors.status.red.fg },
});
