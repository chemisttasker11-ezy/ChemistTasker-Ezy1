import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getOnboardingDetail } from '@chemisttasker/shared-core';
import { BrandLoader, ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';

const accountRoles = { explorer: 'EXPLORER', otherstaff: 'OTHER_STAFF', pharmacist: 'PHARMACIST' } as const;
type Role = keyof typeof accountRoles;
type Read<T> = { state: 'loading' | 'retry' | 'unavailable' | 'sign-in' } | { state: 'ready'; data: T };
type Props<T> = {
  role: Role;
  page: 'identity' | 'interests' | 'referees' | 'skills' | 'payment' | 'regulatory' | 'rate';
  sectionLabel?: string;
  children: (data: T, isCurrent: () => boolean) => React.ReactNode;
};

export function ProfileReadBoundary<T extends object>({ role, page, sectionLabel = page, children }: Props<T>) {
  const router = useRouter();
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const signIn = () => router.replace({ pathname: '/login', params: { returnTo: `/${role}/profile-${page}` } });
  const goToProfile = () => router.replace(`/${role}/profile`);
  if (isLoading || (user && identityGeneration !== generation)) return <ProfileLoading label={sectionLabel} />;
  if (!user || typeof user.id !== 'number' || user.role !== accountRoles[role]) {
    return <Recovery title={user ? 'Profile section unavailable' : 'Sign in to see your profile'}
      action={user ? 'Go to dashboard' : 'Sign in'} onAction={user ? () => router.replace('/') : signIn} />;
  }
  return <ScopedProfileRead key={JSON.stringify([generation, user.id, role, page])}
    role={role} page={page} sectionLabel={sectionLabel} generation={generation} goToProfile={goToProfile} signIn={signIn}>
    {children}
  </ScopedProfileRead>;
}

function ScopedProfileRead<T extends object>({ role, page, sectionLabel = page, generation, children, goToProfile, signIn }: Props<T> & {
  generation: number; goToProfile: () => void; signIn: () => void;
}) {
  const [read, setRead] = useState<Read<T>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isCurrent = () => mounted.current && generation === getSessionGeneration();

  useEffect(() => {
    let active = true;
    const current = () => active && generation === getSessionGeneration();
    async function load() {
      if (!current()) return;
      try {
        const data: unknown = await getOnboardingDetail(role);
        if (!current()) return;
        // All three onboarding serializers provide a username key, even for an otherwise empty profile.
        if (data && typeof data === 'object' && !Array.isArray(data) && 'username' in data) {
          setRead({ state: 'ready', data: data as T });
        } else setRead({ state: 'retry' });
      } catch (error) {
        if (!current()) return;
        const status = error && typeof error === 'object' && 'status' in error ? error.status : null;
        setRead({ state: status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry' });
      } finally {
        if (current()) inFlight.current = false;
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt, generation, role]);

  if (read.state === 'loading') return <ProfileLoading label={sectionLabel} />;
  if (read.state === 'retry') return <Recovery
    title={`Couldn’t load ${sectionLabel}`} description="Your saved details haven’t changed."
    action="Try again" onAction={() => {
      if (inFlight.current || !isCurrent()) return;
      inFlight.current = true;
      setRead({ state: 'loading' });
      setAttempt(n => n + 1);
    }} goToProfile={goToProfile} />;
  if (read.state === 'sign-in') return <Recovery title="Sign in to see your profile"
    action="Sign in" onAction={signIn} />;
  if (read.state === 'unavailable') return <Recovery title="Profile section unavailable"
    action="Back to profile" onAction={goToProfile} />;
  if (read.state === 'ready') return <>{children(read.data, isCurrent)}</>;
  return null;
}

function ProfileLoading({ label }: { label: string }) {
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <View style={styles.loader}><BrandLoader size={44} accessibilityLabel={`Loading ${label}…`} /></View>
    </SafeAreaView>
  );
}

function Recovery({ title, description, action, onAction, goToProfile }: {
  title: string; description?: string; action: string; onAction: () => void; goToProfile?: () => void;
}) {
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ContentState kind={goToProfile ? 'error' : 'forbidden'} compact title={title} description={description ??
          (action === 'Sign in' ? 'Open the saved details for your account.' : 'This section is not available to your account.')}
          actionLabel={action} onAction={onAction}
          secondaryAction={goToProfile ? { label: 'Back to profile', onAction: goToProfile } : undefined} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16 },
});
