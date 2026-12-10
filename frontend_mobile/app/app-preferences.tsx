import React, { useCallback, useRef, useState } from 'react';
import { AppState, Linking, ScrollView, StyleSheet, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Card, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { colors, radius, space, touch } from '@/constants/tokens';
import { RootPageHeader } from '@/components/RootPageHeader';

/** Device permission is not a server-side communications preference. Never simulate a mute toggle. */
export default function AppPreferencesScreen() {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readFailed, setReadFailed] = useState(false);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const focused = useRef(false);
  const focusScope = useRef(0);
  const readSequence = useRef(0);
  const readPending = useRef(false);
  const refresh = useCallback(async () => {
    if (!focused.current || readPending.current) return;
    readPending.current = true;
    const sequence = ++readSequence.current;
    const current = () => focused.current && readSequence.current === sequence;
    setLoading(true);
    setReadFailed(false);
    try {
      const permission = await Notifications.getPermissionsAsync();
      if (!current()) return;
      setStatus(permission.granted ? 'Allowed' : permission.canAskAgain ? 'Not enabled' : 'Blocked by device settings');
    } catch {
      if (!current()) return;
      setReadFailed(true);
      setStatus(null);
    } finally {
      if (current()) { readPending.current = false; setLoading(false); }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    focusScope.current += 1;
    let wasAway = false;
    void refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'inactive' || state === 'background') {
        wasAway = true;
      } else if (state === 'active' && wasAway) {
        wasAway = false;
        readPending.current = false;
        void refresh();
      }
    });
    return () => {
      focused.current = false;
      focusScope.current += 1;
      readSequence.current += 1;
      readPending.current = false;
      sub.remove();
    };
  }, [refresh]));

  const openDeviceSettings = async () => {
    const scope = focusScope.current;
    if (!focused.current) return;
    setSettingsFailed(false);
    try { await Linking.openSettings(); }
    catch {
      if (focused.current && focusScope.current === scope) setSettingsFailed(true);
    }
  };

  return (
    <>
      <RootPageHeader title="App preferences" />
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" variant="headlineSmall" style={styles.title}>Notifications on this device</Text>
        <Text style={styles.subtitle}>Check whether this device allows push notifications. This does not change your in-app alerts.</Text>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.cardContent}>
          <Text variant="titleMedium">Push notifications</Text>
          <Text style={styles.subtitle}>Delivery is controlled by device permissions. This setting is separate from email and in-app messages.</Text>
          <View style={styles.permission}>
            <Text style={styles.statusLabel}>Device permission</Text>
            <Text accessibilityLiveRegion="polite" style={styles.status}>{loading ? 'Checking…' : status ?? 'Not confirmed'}</Text>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {readFailed ? <Text accessibilityRole="alert" style={styles.error}>
            Couldn’t check your device permission. Try refreshing the status.
          </Text> : null}
          {settingsFailed ? <Text accessibilityRole="alert" style={styles.error}>
            Open ChemistTasker from your device’s Settings app, then choose Notifications.
          </Text> : null}
          <Button mode={status === 'Not enabled' || status === 'Blocked by device settings' ? "contained" : "outlined"} icon="cog" onPress={() => void openDeviceSettings()} contentStyle={styles.action}>Device settings</Button>
          <Button mode="outlined" disabled={loading} contentStyle={styles.action} onPress={() => void refresh()}>Refresh status</Button>
        </Card.Content></Card>
        <Card mode="outlined" style={styles.card}><Card.Content style={styles.cardContent}>
          <Text variant="titleMedium">In-app messages and alerts</Text>
          <Text style={styles.subtitle}>Review shift, booking and other in-app notifications. Device notification permission does not delete or silence your in-app notification history.</Text>
          <Button mode="outlined" icon="bell-outline" onPress={() => router.push('/notifications' as any)} contentStyle={styles.action}>Open alerts</Button>
          <Button mode="outlined" icon="message-text-outline" onPress={() => router.push('/contact' as any)} contentStyle={styles.action}>Contact support</Button>
        </Card.Content></Card>
      </ScrollView>
    </>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, paddingBottom: space['3xl'], gap: space.lg },
  title: { color: colors.textPrimary, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, lineHeight: 21 },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  cardContent: { gap: space.md },
  permission: { alignItems: 'flex-start', gap: space.xs },
  statusLabel: { color: colors.textSecondary },
  status: { fontWeight: '700', color: colors.textPrimary },
  error: { color: colors.status.red.fg },
  action: { minHeight: touch.min },
});
