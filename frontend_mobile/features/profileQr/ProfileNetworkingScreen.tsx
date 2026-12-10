import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { resolveProfileQr, type ProfileQrResolution } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, radius, space } from '@/constants/tokens';
import { ParityPage, Section } from '../parity/ParityUI';
import { ContentState } from '@/components/ui';
import { getRoleHome } from '@/utils/mobilePersona';
import { parseProfileQr, profileQrError } from './code';
import OwnProfileQr from './OwnProfileQr';
import ProfileQrConnection from './ProfileQrConnection';
import { loadPendingProfileQr, ProfileQrStorageError, type PendingProfileQr } from './pending';

export default function ProfileNetworkingScreen() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  if (isLoading) return <ParityPage title="Profile QR" loading>{null}</ParityPage>;
  if (!user?.id || user.role === 'EXPLORER' || Platform.OS === 'web') {
    const role = user?.role;
    const profile = role === 'PHARMACIST' ? '/pharmacist/profile'
      : role === 'OTHER_STAFF' ? '/otherstaff/profile'
      : role === 'EXPLORER' ? '/explorer/profile'
      : role === 'OWNER' ? '/owner/profile'
      : getRoleHome(role) === '/organization/dashboard' ? '/organization/profile' : null;
    const actionLabel = !user?.id ? 'Sign in' : profile ? 'Back to my profile' : 'Go to my dashboard';
    return <ParityPage title="Profile QR"><ContentState kind="empty" compact
      title="Profile QR is available in the mobile app"
      description={role === 'EXPLORER'
        ? 'Your Explorer profile can’t send or receive profile QR requests.'
        : 'Eligible pharmacy workers and pharmacy teams can use Profile QR in the Android or iPhone app.'}
      actionLabel={actionLabel}
      onAction={() => router.replace(!user?.id ? '/login' : (profile ?? getRoleHome(role)) as any)}
    /></ParityPage>;
  }
  return <ProfileNetworkingContent key={`${user.id}:${getSessionGeneration()}:${String(token ?? '')}`} accountId={user.id} initialToken={token} />;
}

function ProfileNetworkingContent({ accountId, initialToken }: { accountId: number; initialToken?: string | string[] }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [scanGeneration, setScanGeneration] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [busy, setBusy] = useState(false);
  const [connectionPending, setConnectionPending] = useState(false);
  const [recovering, setRecovering] = useState(true);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const [recovery, setRecovery] = useState<PendingProfileQr | null>(null);
  const [error, setError] = useState('');
  const [resolved, setResolved] = useState<{ token: string; profile: ProfileQrResolution } | null>(null);
  const alive = useRef(true);
  const focused = useRef(false);
  const initialHandled = useRef(false);
  const locked = useRef(false);
  const scanCounter = useRef(0);
  const activeScan = useRef<number | null>(null);
  const sequence = useRef(0);
  const generation = useRef(getSessionGeneration());
  const current = useCallback(() => alive.current && generation.current === getSessionGeneration(), []);
  const canInteract = useCallback(() => current() && focused.current && AppState.currentState === 'active', [current]);
  const closeScanner = useCallback(() => { activeScan.current = null; setScanning(false); }, []);
  const recover = useCallback(async () => {
    setRecovering(true); setRecoveryBlocked(false); setError('');
    try {
      const saved = await loadPendingProfileQr(accountId, current);
      if (!current()) return;
      setRecovery(saved); setConnectionPending(!!saved);
    } catch (cause) {
      if (!current()) return;
      setRecoveryBlocked(true);
      setError(cause instanceof ProfileQrStorageError ? cause.message : 'Your saved request could not be checked. Retry before starting another connection.');
    } finally { if (current()) setRecovering(false); }
  }, [accountId, current]);
  const resolve = useCallback(async (value: string) => {
    if (!canInteract() || locked.current) return;
    locked.current = true;
    setBusy(true); closeScanner(); setResolved(null); setError('');
    const attempt = ++sequence.current;
    const token = parseProfileQr(value);
    if (!token) { setError('This is not a ChemistTasker profile QR. Ask the person to open Profile QR in their app.'); setBusy(false); locked.current = false; return; }
    try {
      const profile = await resolveProfileQr(token);
      if (canInteract() && attempt === sequence.current) setResolved({ token, profile });
    } catch (cause) { if (canInteract() && attempt === sequence.current) setError(profileQrError(cause)); }
    finally { if (current() && attempt === sequence.current) { locked.current = false; setBusy(false); } }
  }, [current, canInteract, closeScanner]);
  useEffect(() => {
    alive.current = true;
    void recover();
    return () => { alive.current = false; sequence.current++; locked.current = false; activeScan.current = null; };
  }, [recover]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setIsFocused(true);
    return () => {
      focused.current = false; sequence.current++; locked.current = false;
      setIsFocused(false); closeScanner(); setBusy(false);
    };
  }, [closeScanner]));
  useEffect(() => {
    // An OS link can focus the route before the native app becomes active.
    // Consume it only when resolution can actually begin; foregrounding then
    // retries this read-only preview, never a saved connection mutation.
    if (!isFocused || appState !== 'active' || !canInteract() || recovering || recoveryBlocked) return;
    if (recovery) initialHandled.current = true;
    if (!recovery && initialToken !== undefined && !initialHandled.current) {
      initialHandled.current = true;
      if (typeof initialToken === 'string') void resolve(initialToken);
      else setError('This profile link is invalid. Scan the person’s current code again.');
    }
  }, [initialToken, resolve, recovering, recoveryBlocked, recovery, isFocused, appState, canInteract]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      setAppState(state);
      if (state !== 'active') closeScanner();
      if (state === 'background') { sequence.current++; locked.current = false; setBusy(false); }
    });
    // Reconcile an activation that occurred between render and subscription.
    setAppState(AppState.currentState);
    return () => subscription.remove();
  }, [closeScanner]);

  const openScanner = async () => {
    if (locked.current || connectionPending || recovering || recoveryBlocked || !canInteract()) return;
    const attempt = ++sequence.current;
    locked.current = true; setError(''); setResolved(null); setRecovery(null);
    try {
      const allowed = permission?.granted ? permission : await requestPermission();
      if (!canInteract() || attempt !== sequence.current) return;
      if (!allowed.granted) { setError('Camera permission is required to scan a profile QR. Allow access in device settings and try again.'); return; }
      const scan = ++scanCounter.current;
      activeScan.current = scan; setScanGeneration(scan); setScanning(true);
    } catch { if (canInteract() && attempt === sequence.current) setError('The camera could not be opened. Check permission in device settings and try again.'); }
    finally { if (current() && attempt === sequence.current) locked.current = false; }
  };
  const scanned = ({ data }: BarcodeScanningResult, scan: number) => {
    if (activeScan.current === scan && canInteract() && !locked.current) void resolve(data);
  };
  return <ParityPage title="Profile QR" subtitle="Connect directly with pharmacy workers and owners." error={error} backDisabled={busy || connectionPending}>
    <OwnProfileQr canInteract={canInteract} />
    {recovering ? <Text>Checking saved connection requests…</Text> : null}
    {recoveryBlocked ? <Button onPress={() => void recover()}>Retry saved request check</Button> : null}
    <Section title="Scan a profile QR" description="Scanning opens a profile preview. You choose the pharmacy and confirm the invitation or application.">
      {scanning ? <>
        <View style={styles.camera}>
          <CameraView accessibilityLabel="Profile QR camera" style={StyleSheet.absoluteFill} facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={busy ? undefined : event => scanned(event, scanGeneration)} />
        </View>
        <Button onPress={closeScanner}>Close scanner</Button>
      </> : <Button mode="contained" icon="qrcode-scan" disabled={busy || connectionPending || recovering || recoveryBlocked} loading={busy} onPress={() => void openScanner()}>
        {busy ? 'Checking profile…' : 'Scan profile QR'}
      </Button>}
      {permission?.status === 'denied' ? <Button onPress={() => void Linking.openSettings()}>Open camera settings</Button> : null}
      <Text>Owners invite the scanned worker. Workers apply to the owner’s selected pharmacy. Existing Manage Pharmacy options remain available.</Text>
    </Section>
    {recovery ? <ProfileQrConnection key={recovery.request.request_id} accountId={accountId} recovery={recovery} isCurrent={current} canInteract={canInteract} onPendingChange={setConnectionPending} />
      : resolved ? <ProfileQrConnection key={`${resolved.token}:${generation.current}`} accountId={accountId} token={resolved.token} profile={resolved.profile} isCurrent={current} canInteract={canInteract} onPendingChange={setConnectionPending} /> : null}
  </ParityPage>;
}

const styles = StyleSheet.create({
  camera: { height: 320, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.textPrimary, marginVertical: space.sm },
});
