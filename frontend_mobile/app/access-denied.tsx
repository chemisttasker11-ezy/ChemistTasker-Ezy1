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
  const reason = authDomain.accessDeniedReason(params.reason);
  const copy = authDomain.accessDeniedCopy(reason, { path: requested.path, role: user?.role });
  const accountDetails = user?.role === 'PHARMACIST' ? '/pharmacist/profile-basic-info' : '/otherstaff/profile-regulatory';
  return <View style={styles.root}>
    <RootPageHeader title={copy.title} signedOutFallback="/login" />
    <View style={styles.content}>
      <Text variant="headlineSmall" accessibilityRole="header">{copy.title}</Text>
      <Text>{copy.message}</Text>
      {reason === 'account'
        ? <Button mode="contained" onPress={() => router.replace(accountDetails as any)}>Go to Account Details</Button>
        : <Button mode="contained" onPress={() => router.replace(getRoleHome(user?.role) as any)}>Back to my dashboard</Button>}
      {copy.contactSupport
        ? <Button mode="outlined" onPress={() => router.push({ pathname: '/contact', params: { request: 'access', path: requested.path || '' } })}>Contact support</Button>
        : null}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.xl, gap: space.lg },
});
