import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { attendance } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { ActionButtons, DataRow, EmptyState, Field, InfoNote, ParityPage, ScreenLink, Section } from '../parity/ParityUI';
import { replaceUnderscore } from '../parity/utils';
import { captureForegroundLocation, LocationCaptureError, locationErrorMessage } from './locationCapture';
import { pharmacyTime } from './displayTime';

type LocationStatus = Awaited<ReturnType<typeof attendance.getLocationStatus>>;
type ClockRequest = Parameters<typeof attendance.clockByLocation>[0];

export default function LocationAttendanceScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ assignment_id?: string | string[] }>();
  const raw = params.assignment_id;
  const valid = raw === undefined || (typeof raw === 'string' && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)));
  const assignmentId = typeof raw === 'string' && valid ? Number(raw) : undefined;
  if (!user?.id || !['PHARMACIST', 'OTHER_STAFF'].includes(String(user.role))) {
    return <ParityPage title="Location attendance"><InfoNote title="Worker account required">Open your eligible worker account to record attendance for a confirmed shift.</InfoNote></ParityPage>;
  }
  if (Platform.OS === 'web' || !valid) {
    return <ParityPage title="Location attendance"><InfoNote title={valid ? 'Use the mobile app' : 'Booking unavailable'}>
      {valid ? 'Location attendance is available in the installed Android or iPhone app.' : 'This booking link is invalid. Open it again from your confirmed shifts.'}
    </InfoNote>{!valid ? <ScreenLink title="Open my next shifts" onPress={() => router.push('/next-shifts')} /> : null}</ParityPage>;
  }
  return <LocationAttendanceContent key={`${user.id}:${getSessionGeneration()}:${assignmentId ?? 'all'}`} assignmentId={assignmentId} />;
}

function LocationAttendanceContent({ assignmentId }: { assignmentId?: number }) {
  const router = useRouter();
  const generation = useRef(getSessionGeneration());
  const alive = useRef(true);
  const focused = useRef(false);
  const focusEpoch = useRef(0);
  const backgroundEpoch = useRef(0);
  const sequence = useRef(0);
  const sending = useRef(false);
  const request = useRef<ClockRequest | null>(null);
  const canCancelConfirmation = useRef(false);
  const [status, setStatus] = useState<LocationStatus | null>(null);
  const [selected, setSelected] = useState<number | undefined>(assignmentId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const current = useCallback(() => alive.current && generation.current === getSessionGeneration(), []);
  const load = useCallback(async () => {
    const token = ++sequence.current;
    try {
      const value = await attendance.getLocationStatus(assignmentId);
      if (!current() || token !== sequence.current) return;
      setStatus(value);
      setSelected(previous => previous ?? value.active_session?.assignment_id ?? (value.assignments.length === 1 ? value.assignments[0].assignment_id : undefined));
    } catch (cause) {
      if (current() && token === sequence.current) {
        const statusCode = (cause as { status?: number } | null)?.status;
        setError(statusCode === undefined || statusCode >= 500
          ? 'We couldn’t check location attendance for this booking. Check your connection and try again.'
          : locationErrorMessage(cause));
      }
    }
    finally { if (current() && token === sequence.current) setLoading(false); }
  }, [assignmentId, current]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; sequence.current++; request.current = null; };
  }, []);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    focusEpoch.current++;
    if (!request.current && !sending.current) void load();
    return () => { focused.current = false; focusEpoch.current++; sequence.current++; };
  }, [load]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      // iOS foreground permission sheets briefly use `inactive`; only an actual
      // background transition cancels preparation until another explicit tap.
      if (state === 'background') backgroundEpoch.current++;
    });
    return () => subscription.remove();
  }, []);

  const active = status?.active_session?.has_active_session === true;
  const booking = status?.assignments.find(row => row.assignment_id === selected);
  const action = active ? 'CLOCK_OUT' : 'CLOCK_IN';
  const wrongSession = active && status?.active_session?.assignment_id !== selected;

  const submit = async (confirmed = false) => {
    if (sending.current || !current() || !focused.current || AppState.currentState !== 'active' || !status?.policy || !status.enabled || !booking || (!pending && (!booking.available || wrongSession))) return;
    if (confirmed && (!request.current || !canCancelConfirmation.current)) return;
    const epoch = focusEpoch.current;
    const background = backgroundEpoch.current;
    const preparing = () => current() && focused.current && epoch === focusEpoch.current
      && background === backgroundEpoch.current && AppState.currentState === 'active';
    const guardPreparation = () => {
      if (!preparing()) throw new LocationCaptureError('SCOPE_CHANGED', 'This screen changed before attendance was sent. Open the booking and try again.');
    };
    // Once confirmation is dispatched its result may be unknown. Cancellation
    // must no longer discard the request, including from a retained callback.
    if (confirmed) { canCancelConfirmation.current = false; setConfirm(false); }
    sending.current = true; setBusy(true); setError(''); setMessage('');
    try {
      if (!request.current) {
        setMessage('Checking your current location…');
        const fix = await captureForegroundLocation(status.policy, preparing);
        guardPreparation();
        const challenge = await attendance.createLocationChallenge({ assignment_id: booking.assignment_id, action,
          ...(active && status.active_session?.session_id ? { observed_session_id: status.active_session.session_id } : {}) });
        guardPreparation();
        request.current = { request_id: randomUUID(), assignment_id: booking.assignment_id, action, challenge: challenge.challenge,
          ...fix, ...(challenge.observed_session_id != null ? { observed_session_id: challenge.observed_session_id } : {}),
          ...(action === 'CLOCK_OUT' ? { note } : {}) };
        setPending(true);
      }
      if (confirmed) request.current = { ...request.current!, confirm_opposite: true };
      setMessage('Recording attendance…');
      const submitted = request.current!;
      const result = await attendance.clockByLocation(submitted);
      if (!current()) return;
      if (!result || result.status !== (submitted.action === 'CLOCK_IN' ? 'CLOCKED_IN' : 'CLOCKED_OUT')
        || result.pharmacy_id !== booking.pharmacy_id || !Number.isSafeInteger(result.event_id) || result.event_id <= 0
        || !Number.isSafeInteger(result.session_id) || result.session_id <= 0 || typeof result.replayed !== 'boolean'
        || (submitted.action === 'CLOCK_OUT' && submitted.observed_session_id != null && result.session_id !== submitted.observed_session_id)) {
        throw new Error('The attendance response could not be verified.');
      }
      request.current = null; canCancelConfirmation.current = false; setPending(false); setConfirm(false); setNote('');
      setMessage(result.status === 'CLOCKED_IN' ? 'Clock-in recorded. Your attendance session is active.' : 'Clock-out recorded. Your attendance history has been updated.');
      await load();
    } catch (cause: any) {
      if (!current()) return;
      setMessage('');
      if (cause?.payload?.code === 'CONFIRM_OPPOSITE_ACTION') {
        canCancelConfirmation.current = true;
        setConfirm(true);
        setError('You recently recorded the opposite clock action. Review your session before confirming.');
      } else {
        const rejected = cause instanceof LocationCaptureError || (cause?.status >= 400 && cause?.status < 500 && cause?.status !== 408 && cause?.status !== 429);
        if (rejected) { request.current = null; canCancelConfirmation.current = false; setPending(false); setConfirm(false); }
        setError(locationErrorMessage(cause));
      }
    } finally { sending.current = false; if (current()) setBusy(false); }
  };

  return <ParityPage title="Location attendance" subtitle="An optional way to clock in or out for your confirmed locum shift."
    loading={loading} error={status ? '' : error} onRetry={() => { if (!pending) { setError(''); void load(); } }} backDisabled={busy}>
    <InfoNote title="Your choice">Kiosk PIN and QR clocking remain available. Location attendance is optional and does not make attendance a condition of invoicing. Your location is checked only when you tap a clock action.</InfoNote>
    {status && !status.enabled ? <InfoNote title="Location clocking unavailable" tone="warning">{locationErrorMessage({ payload: { code: status.code ?? 'LOCATION_NOT_CONFIGURED' } })}</InfoNote> : null}
    <Section title="Confirmed booking">
      {status?.assignments.map(row => <Button key={row.assignment_id} mode={selected === row.assignment_id ? 'contained-tonal' : 'outlined'}
        accessibilityRole="radio" accessibilityState={{ checked: selected === row.assignment_id }} disabled={busy || pending}
        onPress={() => { setSelected(row.assignment_id); setError(''); setMessage(''); }}>
        {row.pharmacy_name} · {pharmacyTime(row.starts_at, row.timezone)}
      </Button>)}
      {status && !status.assignments.length ? <>
        <EmptyState title="No eligible confirmed shift" body="A cancelled or unrelated booking cannot be used for location attendance." />
        <ScreenLink title="Open my next shifts" onPress={() => router.push('/next-shifts')} />
      </> : null}
      {booking ? <DataRow title={booking.pharmacy_name} subtitle={`${pharmacyTime(booking.starts_at, booking.timezone)} – ${pharmacyTime(booking.ends_at, booking.timezone)}`} /> : null}
      {booking && !booking.available ? <InfoNote title="Booking cannot use location attendance" tone="warning">{locationErrorMessage({ payload: { code: booking.code ?? 'LOCATION_UNAVAILABLE' } })}</InfoNote> : null}
      {wrongSession ? <InfoNote title="Another session is active" tone="warning">Choose the booking for your active session or open Kiosk QR and breaks to review it.</InfoNote> : null}
    </Section>
    {active ? <Section title="Active attendance"><DataRow title={status?.active_session?.pharmacy_name || 'Current pharmacy'}
      subtitle={`Clocked in ${pharmacyTime(status?.active_session?.started_at, status?.history.find(row => row.session_id === status.active_session?.session_id)?.timezone ?? booking?.timezone)}`} status={status?.active_session?.is_on_break ? 'On break' : 'Working'} />
      <Field label="Clock-out note (optional)" value={note} onChangeText={value => setNote(value.slice(0, 1000))} disabled={busy || pending} multiline />
    </Section> : null}
    <Section title={pending ? 'Confirm the existing request' : active ? 'Clock out with location' : 'Clock in with location'}>
      {error || message ? <Text testID="location-clock-outcome" selectable accessibilityRole="alert">{error || message}</Text> : null}
      {pending && !confirm ? <InfoNote title="Request awaiting confirmation">Retry sends the same request. Review attendance before using another clocking method.</InfoNote> : null}
      {confirm ? <ActionButtons>
        <Button testID="location-clock-confirm" mode="contained" disabled={busy} loading={busy} onPress={() => void submit(true)}>Confirm clock action</Button>
        <Button disabled={busy} onPress={() => {
          if (sending.current || !current() || !focused.current || !canCancelConfirmation.current) return;
          canCancelConfirmation.current = false; request.current = null; setPending(false); setConfirm(false); setError(''); void load();
        }}>Cancel action</Button>
      </ActionButtons> : <Button testID="location-clock-submit" mode="contained" icon="map-marker-check-outline" loading={busy}
        disabled={busy || !status?.enabled || !booking || (!pending && (!booking.available || wrongSession))} onPress={() => void submit()}>
        {pending ? 'Retry attendance request' : active ? 'Clock out with location' : 'Clock in with location'}
      </Button>}
      <Button mode="text" disabled={busy} onPress={() => void Linking.openSettings()}>Open device settings</Button>
      <Button mode="outlined" disabled={busy || pending} onPress={() => { setError(''); void load(); }}>Refresh attendance</Button>
    </Section>
    <Section title="Attendance options">
      <ScreenLink title="Kiosk QR and breaks" subtitle="Use the pharmacy QR or manage breaks in your current session." onPress={() => router.push('/attendance/clock' as any)} />
      <ScreenLink title="Kiosk PIN" subtitle="Manage the PIN for your pharmacy's terminal." onPress={() => router.push('/attendance-pin' as any)} />
      <ScreenLink title="My hours and corrections" subtitle="Review your hours or request an attendance correction." onPress={() => router.push('/my-hours' as any)} />
    </Section>
    <Section title="Attendance history">
      {status?.history.map(session => <View key={session.session_id} testID={`location-history-${session.session_id}`}>
        <DataRow title={`Session ${session.session_id}`} subtitle={`${pharmacyTime(session.started_at, session.timezone)} · ${session.ended_at ? 'Completed' : 'Active'}`} />
        {session.timeline.map(event => <DataRow key={event.event_id} title={replaceUnderscore(event.event_type)}
          subtitle={`${pharmacyTime(event.effective_timestamp, session.timezone)}${event.is_corrected ? ' · Corrected' : ''}`} />)}
      </View>)}
      {status && !status.history.length ? <EmptyState title="No recorded attendance" body="Attendance for this selection will appear after a successful clock action." /> : null}
    </Section>
  </ParityPage>;
}
