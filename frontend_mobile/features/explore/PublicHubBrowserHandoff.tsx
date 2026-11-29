import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openPublicHubWebsite } from './webLinks';
import { colors, space } from '@/constants/tokens';

export default function PublicHubBrowserHandoff({ hub, postId, onBack }: {
  hub?: unknown; postId?: unknown; onBack?: () => void;
}) {
  const router = useRouter();
  const opened = useRef(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await openPublicHubWebsite(hub, postId); }
    catch { if (mounted.current) setError('The community website could not be opened. Check the link and retry.'); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }, [hub, postId]);
  useEffect(() => {
    mounted.current = true;
    if (!opened.current) { opened.current = true; void open(); }
    return () => { mounted.current = false; };
  }, [open]);
  return <SafeAreaView style={styles.page} edges={['left', 'right', 'bottom']}>
    <View style={styles.content}>
      <Text variant="headlineSmall">Community hubs</Text>
      <Text>Community discussions open in your phone browser. Sign in there to participate. Internal pharmacy and team hubs remain in the app.</Text>
      <Button mode="contained" icon="open-in-new" loading={busy} disabled={busy} onPress={() => void open()}>Open community website</Button>
      {error ? <Text accessibilityRole="alert" style={{ color: colors.status.red.fg }}>{error}</Text> : null}
      <Button mode="text" onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace('/explore' as any))}>Back to app</Button>
    </View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.md },
});
