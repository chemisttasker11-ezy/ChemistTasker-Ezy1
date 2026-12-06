import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, findNodeHandle, Platform, StyleSheet, Text as NativeText, View, type TextInstance } from 'react-native';
import { Text, TextInput } from 'react-native-paper';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { Button } from '@/components/ui/Button';
import { colors, font, radius, space, type } from '@/constants/tokens';
import { useRouter } from 'expo-router';
import { deleteAccount, getAccountLifecycle, updateAccountLifecycle, type AccountLifecycleStatus } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, readStoredSession } from '@/utils/authSession';

type Action = Parameters<typeof updateAccountLifecycle>[0] | 'delete';

function focusHeading(heading: TextInstance | null) {
  if (!heading) return;
  if (Platform.OS === 'web') heading.focus();
  else {
    const handle = findNodeHandle(heading);
    if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
  }
}

export default function AccountLifecyclePanel() {
  const { user, logout } = useAuth();
  const router = useRouter();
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
  const needsReview = useRef(true);
  const panelHeading = useRef<TextInstance>(null);
  const bookingHeading = useRef<TextInstance>(null);
  const focusBookingHeading = useRef(false);
  const bookings = status?.booking_obligations.filter(row => row.kind === 'BOOKING') ?? [];
  const hasBookings = bookings.length > 0;
  const scope = useRef(user?.id);
  if (scope.current !== user?.id) { scope.current = user?.id; generation.current++; }
  const load = async () => {
    if (busyRef.current || user?.id == null || scope.current !== user?.id) return;
    needsReview.current = true;
    const current = ++generation.current;
    setLoading(true); setError('');
    try {
      const result = await getAccountLifecycle();
      if (current === generation.current) {
        if (result.booking_obligations.some(row => row.kind === 'BOOKING')) setConfirmation('');
        setStatus(result); needsReview.current = false;
      }
    } catch (err: any) {
      if (current === generation.current) {
        const payload = err?.payload ?? err?.response?.data;
        const statusCode = err?.status ?? err?.response?.status;
        setError(payload?.detail || (statusCode ? null : err?.message) || 'Could not check your account.');
      }
    } finally {
      if (current === generation.current) { setLoading(false); setLoadedFor(user?.id ?? null); }
    }
  };
  useEffect(() => {
    needsReview.current = true;
    focusBookingHeading.current = false;
    setStatus(null); setReason(''); setConfirmation(''); setDeleting(false); setSuccess(''); setBusy(false); busyRef.current = false;
    if (user?.id != null) void load();
    return () => { generation.current++; };
  }, [user?.id]);

  useEffect(() => {
    if (!focusBookingHeading.current || !bookingHeading.current) return;
    focusBookingHeading.current = false;
    focusHeading(bookingHeading.current);
  }, [hasBookings]);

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
  const renderedGeneration = generation.current;
  const run = async (action: Action) => {
    if (busyRef.current || needsReview.current || renderedGeneration !== generation.current
        || user?.id == null || scope.current !== user?.id || !status || status.state === 'DELETED') return;
    if (action === 'delete' && (hasBookings || !deleting || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE')) return;
    const current = generation.current;
    busyRef.current = true; setBusy(true); setError(''); setSuccess('');
    let bookingRejected = false;
    try {
      const next = action === 'delete' ? await deleteAccount({ reason: reason.trim(), pauseOffered: true }) : await updateAccountLifecycle(action);
      if (current !== generation.current) return;
      setStatus(next); setReason(''); setConfirmation(''); setDeleting(false);
      if (action === 'pause' || action === 'delete') await signedOut(next);
      else setSuccess(next.state === 'ACTIVE' ? 'Your account is active again.' : next.cleanup_pending ? '' : 'Your interests and offers are closed. Your deletion date has not changed.');
    } catch (err: any) {
      if (current !== generation.current) return;
      const payload = err?.payload ?? err?.response?.data;
      const errorStatus = err?.status ?? err?.response?.status;
      // This exact conflict is a definitive rejection with work to resolve,
      // not an uncertain write that needs a status read first.
      const confirmedBookings = action === 'delete' && errorStatus === 409 && payload?.code === 'account_bookings_outstanding'
        && Array.isArray(payload.booking_obligations)
        ? (payload.booking_obligations as AccountLifecycleStatus['booking_obligations']).filter(row => row?.kind === 'BOOKING')
        : [];
      if (confirmedBookings.length) {
        bookingRejected = true;
        // Keep the reason in this mounted account only. A fresh read and a
        // fresh confirmation are required after the booking is resolved.
        setConfirmation('');
        focusBookingHeading.current = true;
        setStatus(old => old ? { ...old, booking_obligations: [
          ...old.booking_obligations.filter(row => row.kind === 'INTERNAL_ROSTER'),
          ...confirmedBookings,
        ] } : old);
      } else {
        if (errorStatus !== 400 && errorStatus !== 422) needsReview.current = true;
        setError(payload?.detail || (errorStatus ? null : err?.message) || 'The change could not be confirmed.');
      }
    } finally {
      if (current === generation.current) {
        // Invalidate the old submit callback as soon as the server rejects it.
        if (bookingRejected) generation.current++;
        busyRef.current = false; setBusy(false);
      }
    }
  };

  if (user?.id == null) return null;
  const roster = status?.booking_obligations.filter(row => row.kind === 'INTERNAL_ROSTER') ?? [];
  const checking = loading || loadedFor !== user.id;
  const accountNames = { ACTIVE: 'Account active', PAUSED: 'Account paused', DELETION_PENDING: 'Deletion pending', DELETED: 'Account deleted' };
  const resolvedStatus = !checking && !needsReview.current ? status : null;
  return <View style={styles.card}>
    <View style={styles.header}>
      <NativeText ref={panelHeading} accessibilityRole="header"
        {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
        style={styles.panelHeading}>Pause or delete your account</NativeText>
      {resolvedStatus && <View style={[styles.badge, resolvedStatus.state !== 'ACTIVE' && styles.badgeAttention]}>
        <Text variant="labelMedium" style={[styles.badgeLabel, resolvedStatus.state !== 'ACTIVE' && styles.badgeAttentionLabel]}>
          {accountNames[resolvedStatus.state]}
        </Text>
      </View>}
    </View>
    {checking ? <View style={styles.progress}>
      <BrandActivityIndicator size="small" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <Text accessibilityLiveRegion="polite" variant="bodyMedium" style={styles.progressText}>Checking account options…</Text>
    </View> : <>
      {!!error && <View style={[styles.notice, needsReview.current && styles.errorNotice]}>
        <Text accessibilityRole="alert" variant="bodyMedium" style={styles.title}>{error}</Text>
        {needsReview.current && <Text variant="bodyMedium" style={styles.message}>Check your current account status before making another change. Checking does not change your account.</Text>}
        <Button variant="outlined" label="Check account status" disabled={busy} onPress={load} />
      </View>}
      {!!success && <View style={[styles.notice, styles.successNotice]}>
        <Text accessibilityRole="alert" variant="bodyMedium" style={styles.title}>{success}</Text>
      </View>}
      {!resolvedStatus ? null : resolvedStatus.state === 'DELETED' ?
        <Text variant="bodyMedium" style={styles.message}>This account has been deleted.</Text> : resolvedStatus.state === 'DELETION_PENDING' ? <>
        <View style={styles.section}>
          <Text accessibilityRole="header" variant="titleMedium" style={styles.title}>Your deletion request is saved</Text>
          <Text variant="bodyMedium" style={styles.message}>The 30-day waiting period ends {resolvedStatus.deletion_due_at ? new Date(resolvedStatus.deletion_due_at).toLocaleString() : 'on the date in your confirmation'}.</Text>
          <Text variant="bodyMedium" style={styles.message}>You can cancel before personal data is erased. New work and connections remain paused.</Text>
        </View>
        {resolvedStatus.cleanup_pending && <View style={[styles.notice, styles.warningNotice]}>
          <Text accessibilityRole="alert" variant="bodyMedium" style={styles.title}>Closing interests and offers is still pending.</Text>
          <Button variant="outlined" label="Retry closing interests and offers" disabled={busy} onPress={() => run('retry_cleanup')} />
        </View>}
        <Button label="Cancel deletion" disabled={busy} onPress={() => run('cancel_deletion')} />
      </> : <>
        {hasBookings && <View style={[styles.notice, styles.warningNotice]}>
          <NativeText ref={bookingHeading} accessibilityRole="header"
            {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
            style={styles.bookingHeading}>Resolve confirmed bookings first</NativeText>
          <Text variant="bodyMedium" style={styles.message}>
            You have {bookings.length} confirmed booking{bookings.length === 1 ? '' : 's'} to resolve before requesting deletion.
          </Text>
          <View style={styles.recoveryActions}>
            <Button label="Review cancellations" disabled={busy} onPress={() => {
              if (!busyRef.current && !needsReview.current && renderedGeneration === generation.current) router.push('/booking-cancellations');
            }} />
            <Button variant="outlined" label="Check if I can request deletion" disabled={busy} onPress={() => {
              if (busyRef.current || needsReview.current || renderedGeneration !== generation.current) return;
              // Keep the deliberate recheck anchored while its button is replaced by progress.
              focusHeading(panelHeading.current);
              void load();
            }} />
          </View>
          <Text variant="bodyMedium" style={styles.message}>
            Deletion has a 30-day waiting period. Required invoices and financial records remain for seven years.
          </Text>
        </View>}
        <View style={styles.section}>
          <Text accessibilityRole="header" variant="titleMedium" style={styles.title}>{resolvedStatus.state === 'PAUSED' ? 'Return to ChemistTasker' : 'Take a break'}</Text>
          <Text variant="bodyMedium" style={styles.message}>{resolvedStatus.state === 'PAUSED'
            ? 'Resume when you’re ready to accept new work and connections again. Your profile and history are still here.'
            : 'A pause keeps your profile and history and stops new work and connections. Existing work and financial obligations stay in place. Sign in and choose to resume when you’re ready.'}</Text>
          <Button variant={hasBookings ? 'outlined' : 'primary'} label={resolvedStatus.state === 'PAUSED' ? 'Resume account' : 'Pause account'} disabled={busy}
            onPress={() => run(resolvedStatus.state === 'PAUSED' ? 'resume' : 'pause')} />
        </View>
        {!hasBookings && <View style={[styles.section, styles.deleteSection]}>
          <Text accessibilityRole="header" variant="titleMedium" style={styles.title}>Account deletion</Text>
          {!deleting ? <>
            <Text variant="bodyMedium" style={styles.message}>If you no longer need ChemistTasker, you can request deletion instead.</Text>
            <Button variant="outlined" label="I prefer to delete my account" disabled={busy} onPress={() => setDeleting(true)} />
          </> : <>
            <Text variant="bodyMedium" style={styles.message}>Tell us why you’re leaving. Confirmed bookings must be resolved first. Interests and offers close when your request is accepted.</Text>
            <TextInput mode="outlined" label="Reason for leaving" accessibilityLabel="Reason for leaving" value={reason} onChangeText={setReason} disabled={busy}
              multiline maxLength={1000} style={styles.input} />
            <View style={styles.notice}>
              <Text variant="titleSmall" style={styles.title}>Before requesting deletion</Text>
              <Text variant="bodyMedium" style={styles.message}>Personal details are erased after 30 days. Required invoices and financial records remain for seven years. You can sign in and cancel the request during the waiting period.</Text>
            </View>
            <TextInput mode="outlined" label="Type DELETE to request deletion" accessibilityLabel="Type DELETE to request deletion" value={confirmation} onChangeText={setConfirmation}
              disabled={busy} autoCapitalize="characters" autoCorrect={false} style={styles.input} />
            <Button variant="outlined" label="Keep my account" disabled={busy} onPress={() => { setDeleting(false); setReason(''); setConfirmation(''); }} />
            <Button variant="destructive" label="Request deletion" disabled={busy || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE'}
              onPress={() => run('delete')} />
          </>}
        </View>}
      </>}
      {resolvedStatus && resolvedStatus.state !== 'DELETED' && roster.length > 0 && <Text variant="bodySmall" style={styles.message}>
        You have {roster.length} internal roster assignment{roster.length === 1 ? '' : 's'}. Tell your pharmacy about your plans. These employment assignments remain in your work history.
      </Text>}
      {busy && <View style={styles.progress}>
        <BrandActivityIndicator size="small" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text accessibilityLiveRegion="polite" variant="bodyMedium" style={styles.progressText}>Saving your account choice…</Text>
      </View>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceBg, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card,
    padding: space.lg, gap: space.lg,
  },
  header: { gap: space.sm },
  section: { gap: space.md },
  deleteSection: { paddingTop: space.lg, borderTopWidth: 1, borderColor: colors.border },
  title: { fontFamily: font.outfit.medium, color: colors.textPrimary },
  message: { color: colors.textSecondary },
  badge: { alignSelf: 'flex-start', maxWidth: '100%', borderRadius: radius.pill, backgroundColor: colors.status.green.bg, paddingHorizontal: space.md, paddingVertical: space.xs },
  badgeLabel: { color: colors.status.green.fg, fontFamily: font.inter.semiBold },
  badgeAttention: { backgroundColor: colors.tone.violet.bg },
  badgeAttentionLabel: { color: colors.tone.violet.fg },
  notice: { gap: space.sm, padding: space.md, borderRadius: radius.nested, backgroundColor: colors.subtleBg },
  panelHeading: { ...type.titleLarge, fontFamily: font.outfit.medium, color: colors.textPrimary },
  bookingHeading: { ...type.titleSmall, fontFamily: font.outfit.semiBold, color: colors.status.amber.fg },
  recoveryActions: { gap: space.sm },
  warningNotice: { backgroundColor: colors.status.amber.bg },
  errorNotice: { backgroundColor: colors.status.red.bg },
  successNotice: { backgroundColor: colors.status.green.bg },
  input: { backgroundColor: colors.surfaceBg },
  progress: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  progressText: { flex: 1, minWidth: 0, color: colors.textSecondary },
});
