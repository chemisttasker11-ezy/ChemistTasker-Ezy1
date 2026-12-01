import { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Card, Divider, Text, TextInput, useTheme } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { deleteAccount, getAccountLifecycle, updateAccountLifecycle, type AccountLifecycleStatus } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, readStoredSession } from '@/utils/authSession';

type Action = Parameters<typeof updateAccountLifecycle>[0] | 'delete';

export default function AccountLifecyclePanel() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const theme = useTheme();
  const [status, setStatus] = useState<AccountLifecycleStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loadedFor, setLoadedFor] = useState<number | string | null>(null);
  const generation = useRef(0);
  const busyRef = useRef(false);
  const scope = useRef(user?.id);
  if (scope.current !== user?.id) { scope.current = user?.id; generation.current++; }
  const load = async () => {
    const current = ++generation.current;
    setLoading(true); setError('');
    try {
      const result = await getAccountLifecycle();
      if (current === generation.current) setStatus(result);
    } catch (err: any) {
      if (current === generation.current) setError(err?.message || 'Could not check your account. Please retry.');
    } finally {
      if (current === generation.current) { setLoading(false); setLoadedFor(user?.id ?? null); }
    }
  };
  useEffect(() => {
    setStatus(null); setReason(''); setConfirmation(''); setDeleting(false); setSuccess(''); setBusy(false); busyRef.current = false;
    if (user?.id != null) void load();
    return () => { generation.current++; };
  }, [user?.id]);

  const signedOut = async (next: Pick<AccountLifecycleStatus, 'state' | 'deletion_due_at' | 'cleanup_pending'>) => {
    Alert.alert(next.state === 'PAUSED' ? 'Account paused' : 'Deletion request saved', next.state === 'PAUSED'
      ? 'Sign in normally and open your profile whenever you want to resume.'
      : `Your 30-day waiting period${next.deletion_due_at ? ` ends ${new Date(next.deletion_due_at).toLocaleString()}` : ' has started'}. ${next.cleanup_pending ? 'Closing interests and offers is still pending. Sign in to your profile to retry. ' : ''}You can sign in and cancel the request before personal data is erased.`);
    await logout();
    const signedOutGeneration = getSessionGeneration();
    const remaining = await readStoredSession();
    // Canonical logout may finish after another account signs in. Its screen
    // and navigation belong to that new session, even after this panel unmounts.
    if (!remaining?.user && signedOutGeneration === getSessionGeneration()) router.replace('/login');
  };
  const run = async (action: Action) => {
    if (busyRef.current || user?.id == null) return;
    if (action === 'delete' && (!deleting || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE')) return;
    const current = generation.current;
    busyRef.current = true; setBusy(true); setError(''); setSuccess('');
    try {
      const next = action === 'delete' ? await deleteAccount({ reason: reason.trim(), pauseOffered: true }) : await updateAccountLifecycle(action);
      if (current !== generation.current) return;
      setStatus(next); setReason(''); setConfirmation(''); setDeleting(false);
      if (action === 'pause' || action === 'delete') await signedOut(next);
      else setSuccess(next.state === 'ACTIVE' ? 'Your account is active again.' : next.cleanup_pending ? '' : 'Your interests and offers are closed. Your deletion date has not changed.');
    } catch (err: any) {
      if (current !== generation.current) return;
      const payload = err?.payload ?? err?.response?.data;
      setError(payload?.detail || err?.message || 'The change could not be confirmed. Check your account and retry.');
      if (Array.isArray(payload?.booking_obligations)) setStatus(old => old ? { ...old, booking_obligations: payload.booking_obligations } : old);
    } finally {
      if (current === generation.current) { busyRef.current = false; setBusy(false); }
    }
  };

  if (user?.id == null) return null;
  const bookings = status?.booking_obligations.filter(row => row.kind === 'BOOKING') ?? [];
  const roster = status?.booking_obligations.filter(row => row.kind === 'INTERNAL_ROSTER') ?? [];
  return <Card mode="outlined"><Card.Content style={{ gap: 14 }}>
    <Text variant="titleLarge">Pause or delete your account</Text>
    {(loading || loadedFor !== user.id) ? <Text accessibilityRole="text">Checking account options…</Text> : <>
      {!!error && <View accessibilityRole="alert"><Text style={{ color: theme.colors.error }}>{error}</Text><Button disabled={busy} onPress={load}>Check again</Button></View>}
      {!!success && <Text accessibilityRole="alert">{success}</Text>}
      {!status ? <Button onPress={load}>Try again</Button> : status.state === 'DELETION_PENDING' ? <>
        <Text>Your deletion request is saved. The 30-day waiting period ends {status.deletion_due_at ? new Date(status.deletion_due_at).toLocaleString() : 'on the date in your confirmation'}.</Text>
        <Text>You can cancel before personal data is erased. New work and connections remain paused.</Text>
        {status.cleanup_pending && <><Text accessibilityRole="alert">Closing interests and offers is still pending.</Text><Button disabled={busy} onPress={() => run('retry_cleanup')}>Retry closing interests and offers</Button></>}
        <Button mode="contained" disabled={busy} onPress={() => run('cancel_deletion')}>Cancel deletion</Button>
      </> : <>
        <Text>A pause keeps your profile and history and stops new work and connections. Existing work and financial obligations remain in place. Sign in normally and choose to resume when you are ready.</Text>
        <Button mode="contained" disabled={busy} onPress={() => run(status.state === 'PAUSED' ? 'resume' : 'pause')}>{status.state === 'PAUSED' ? 'Resume account' : 'Pause account'}</Button>
        {!deleting ? <Button textColor={theme.colors.error} disabled={busy} onPress={() => setDeleting(true)}>I prefer to delete my account</Button> : <>
          <Divider />
          <Text>Tell us why you are leaving. Confirmed bookings must be resolved through the normal cancellation rules first. Interests and offers close when your request is accepted.</Text>
          <TextInput label="Reason for leaving" value={reason} onChangeText={setReason} disabled={busy} multiline maxLength={1000} />
          <Text>Personal details are erased after 30 days. Required invoices and financial records remain for seven years. You can sign in and cancel the request during the waiting period.</Text>
          <TextInput label="Type DELETE to request deletion" value={confirmation} onChangeText={setConfirmation} disabled={busy} autoCapitalize="characters" autoCorrect={false} />
          <Button disabled={busy} onPress={() => { setDeleting(false); setReason(''); setConfirmation(''); }}>Keep my account</Button>
          <Button mode="contained" buttonColor={theme.colors.error} disabled={busy || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE' || bookings.length > 0} onPress={() => run('delete')}>Request deletion</Button>
        </>}
      </>}
      {bookings.length > 0 && <View><Text accessibilityRole="alert">Resolve {bookings.length} confirmed booking{bookings.length === 1 ? '' : 's'} before requesting deletion.</Text><Button disabled={busy} onPress={() => router.push('/booking-cancellations' as never)}>Review cancellations</Button></View>}
      {roster.length > 0 && <Text>You have {roster.length} internal roster assignment{roster.length === 1 ? '' : 's'}. Tell your pharmacy about your plans. These employment assignments remain in your work history.</Text>}
      {busy && <Text accessibilityRole="text">Saving your account choice…</Text>}
    </>}
  </Card.Content></Card>;
}
