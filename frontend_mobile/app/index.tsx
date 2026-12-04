import React, { useEffect } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import WelcomeScreen from './welcome';
import { BrandLoader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { getOwnerSetupStatus } from '../utils/ownerSetup';
import { resolveInitialWorkspace } from '../utils/mobilePersona';
import { colors, space } from '../constants/tokens';
import { durations } from '../constants/motion';

export default function HomeScreen() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { user, isLoading, expiredSession } = useAuth();

  useEffect(() => {
    // AuthGate owns the return after the authenticated navigation tree remounts.
    if (isLoading || !user || expiredSession?.returnTo) return;
    let active = true;
    const routeUser = async () => {
      if (!user.is_mobile_verified && !user.mobile_check_skipped) {
        router.replace('/mobile-verify' as any);
        return;
      }
      if (String(user.role || '').toUpperCase() === 'OWNER') {
        const setupStatus = await getOwnerSetupStatus(user);
        if (!active) return;
        if (setupStatus.nextPath) { router.replace(setupStatus.nextPath as any); return; }
      }
      const workspaceRoute = await resolveInitialWorkspace(user);
      if (active) router.replace(workspaceRoute as any);
    };
    void routeUser();
    return () => {
      active = false;
    };
  }, [isLoading, user, router, expiredSession]);

  // Signed out: the one landing (same screen as /welcome).
  if (!isLoading && !user) return <WelcomeScreen />;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      {/* Delayed fade: a fast session restore never flashes the status line. */}
      {/* Not on Android: the entering animation can overlap router.replace and crash Fabric (removeViewAt, D90). */}
      <Animated.View entering={reduceMotion || Platform.OS === 'android' ? undefined : FadeIn.duration(durations.fast).delay(durations.slow)} style={styles.boot}>
        <BrandLoader size={56} accessibilityLabel="Loading your workspace" />
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.pageBg },
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
});
