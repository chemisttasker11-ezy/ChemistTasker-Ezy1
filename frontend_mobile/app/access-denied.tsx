import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authDomain } from '@chemisttasker/shared-core';
import { useAuth } from '../context/AuthContext';
import { RootPageHeader } from '@/components/RootPageHeader';
import { getRoleHome } from '@/utils/mobilePersona';
import { colors, space } from '@/constants/tokens';

export default function AccessDeniedScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ page?: string; reason?: string }>();
  const { user } = useAuth();
  const requested = authDomain.accessRequestContext(params.page);
  return <View style={styles.root}>
    <RootPageHeader title="Access unavailable" signedOutFallback="/login" />
    <View style={styles.content}>
      <Text variant="headlineSmall" accessibilityRole="header">Access unavailable</Text>
      <Text>{params.reason === 'permission'
        ? 'Your current workspace does not have the permission needed for this page. Ask the pharmacy owner or an authorised manager to review your access.'
        : 'Your current workspace does not have access to this page. You can return to your workspace or ask the ChemistTasker team to review your access.'}</Text>
      <Text>Requesting access sends a message for review. Your permissions stay the same until an authorised person changes them.</Text>
      <Button mode="contained" onPress={() => router.push({ pathname: '/contact', params: { request: 'access', path: requested.path || '' } })}>Request access</Button>
      <Button mode="outlined" onPress={() => router.replace(getRoleHome(user?.role) as any)}>Return to my workspace</Button>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.xl, gap: space.lg },
});
