import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import { useNetInfo } from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useOfflineActions } from '../features/nextShift/useOfflineActions';
import { colors, themed } from '@/constants/tokens';

export default function OfflineBanner() {
  const netInfo = useNetInfo();
  const { top } = useSafeAreaInsets();
  const { drafts, error } = useOfflineActions(true);
  const isOffline = netInfo.isConnected === false || netInfo.isInternetReachable === false;

  if (!isOffline && !drafts.length && !error) return null;

  return (
    <View style={[styles.banner, { paddingTop: top + 10 }]} accessibilityRole="alert">
      <Icon source={isOffline ? 'wifi-off' : 'cloud-upload-outline'} size={20} color={themed('#7C2D12', colors.status.amber.fg)} />
      <Text style={styles.text}>{isOffline ? 'You are offline. Saved drafts will sync when your connection returns.' : error || `${drafts.length} saved changes on this phone.`}</Text>
      {drafts.length || error ? <Button compact onPress={() => router.push('/offline-changes')}>Review</Button> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: themed('#FEF3C7', colors.status.amber.bg),
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    flex: 1,
    color: themed('#92400E', colors.status.amber.fg),
    fontSize: 13,
    fontWeight: '700',
  },
});
