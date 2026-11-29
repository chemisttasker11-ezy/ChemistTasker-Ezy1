import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openPublicHubWebsite } from './webLinks';
import { colors, space } from '@/constants/tokens';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';

export default function PublicHubBrowserHandoff({ hub, postId, onBack }: {
  hub?: unknown; postId?: unknown; onBack?: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const session = getSessionGeneration();
  const account = user?.id;
  const opened = useRef<unknown[]>([]);
  const inFlight = useRef(0);
  const sequence = useRef(0);
  const mounted = useRef(true);
  // Committed route identity fences old callbacks; the session counter also
  // rejects them immediately on sign-out, before React cleanup runs.
  const current = useRef({ hub, postId, session, account });
  useLayoutEffect(() => { current.current = { hub, postId, session, account }; }, [hub, postId, session, account]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [launched, setLaunched] = useState(false);
  const open = useCallback(async () => {
    const isCurrent = () => mounted.current && session === getSessionGeneration() &&
      current.current.hub === hub && current.current.postId === postId && current.current.account === account;
    if (!isCurrent() || inFlight.current) return;
    const ticket = ++sequence.current;
    inFlight.current = ticket;
    setBusy(true);
    setError('');
    setLaunched(false);
    const ownsResult = () => isCurrent() && sequence.current === ticket;
    try { await openPublicHubWebsite(hub, postId); if (ownsResult()) setLaunched(true); }
    catch { if (ownsResult()) setError('The community website could not be opened. Check the link and retry.'); }
    finally { if (ownsResult()) { inFlight.current = 0; setBusy(false); } }
  }, [hub, postId, session, account]);
  useEffect(() => {
    mounted.current = true;
    const target = [hub, postId, session, account];
    if (target.some((value, index) => value !== opened.current[index]) || !opened.current.length) {
      opened.current = target;
      inFlight.current = 0;
      void open();
    }
    return () => { mounted.current = false; };
  }, [open, hub, postId, session, account]);
  return <SafeAreaView style={styles.page} edges={['left', 'right', 'bottom']}>
    <View style={styles.content}>
      <Text variant="headlineSmall">Community hubs</Text>
      <Text>Community discussions open in your phone browser. Sign in there to participate. Internal pharmacy and team hubs remain in the app.</Text>
      <Button mode="contained" icon="open-in-new" loading={busy} disabled={busy} onPress={() => void open()}>Open community website</Button>
      {launched ? <Text accessibilityLiveRegion="polite">Community opened in your browser. You can return to the app at any time.</Text> : null}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.status.red.fg }}>{error}</Text> : null}
      <Button mode="text" onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace('/explore' as any))}>Back to app</Button>
    </View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.md },
});
