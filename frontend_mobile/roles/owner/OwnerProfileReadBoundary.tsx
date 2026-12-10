import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getOnboarding, type OnboardingApi } from '@chemisttasker/shared-core';
import { BrandLoader, ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { colors } from '@/constants/tokens';

export type OwnerProfileRead = OnboardingApi & {
  username: string | null;
  first_name: string;
  last_name: string;
  email?: string;
  role?: string;
  profile_photo?: string | null;
  profile_photo_url?: string | null;
};

type Read =
  | { state: 'loading' | 'retry' | 'unavailable' | 'sign-in' }
  | { state: 'ready'; data: OwnerProfileRead };

type Props = {
  detail?: boolean;
  children: (data: OwnerProfileRead, isCurrent: () => boolean) => React.ReactNode;
};

export function confirmedOwnerProfile(data: unknown): data is OwnerProfileRead {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const record = data as Record<string, unknown>;
  // Names are always strings, even for an empty profile; sign-up never sets a username, so it may be null.
  return (record.username === null || typeof record.username === 'string')
    && ['first_name', 'last_name'].every(key => typeof record[key] === 'string');
}

export function OwnerProfileReadBoundary({ detail = false, children }: Props) {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const contextualBack = () => router.replace(detail ? '/owner/profile' : '/owner/dashboard');
  const signIn = () => router.replace('/login');
  if (isLoading || (user && identityGeneration !== generation)) return <Loading />;
  if (!user) return <Recovery title="Sign in to see your profile" action="Sign in" onAction={signIn} />;
  if (user.role !== 'OWNER' || typeof user.id !== 'number') {
    return <Recovery title="Owner profile unavailable" action="Go to dashboard" onAction={() => router.replace('/')} />;
  }

  return <ScopedRead key={JSON.stringify([user.id, generation, detail])} generation={generation}
    detail={detail} contextualBack={contextualBack} signIn={signIn}>{children}</ScopedRead>;
}

function ScopedRead({ detail, children, generation, contextualBack, signIn }: Props & {
  generation: number; contextualBack: () => void; signIn: () => void;
}) {
  const [read, setRead] = useState<Read>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retrying = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isCurrent = () => mounted.current && generation === getSessionGeneration();

  useEffect(() => {
    let active = true;
    const current = () => active && generation === getSessionGeneration();
    (async () => {
      if (!current()) return;
      try {
        const data = await getOnboarding('owner');
        if (current()) setRead(confirmedOwnerProfile(data) ? { state: 'ready', data } : { state: 'retry' });
      } catch (error) {
        if (!current()) return;
        const status = error && typeof error === 'object' && 'status' in error ? error.status : null;
        setRead({ state: status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry' });
      } finally {
        if (current()) retrying.current = false;
      }
    })();
    return () => { active = false; };
  }, [attempt, generation]);

  if (read.state === 'ready') return <>{children(read.data, isCurrent)}</>;
  if (read.state === 'loading') return <Loading />;
  if (read.state === 'sign-in') return <Recovery title="Sign in to see your profile" action="Sign in" onAction={signIn} />;
  const backLabel = detail ? 'Back to profile' : 'Back to dashboard';
  if (read.state === 'unavailable') {
    return <Recovery title="Owner profile unavailable" action={backLabel} onAction={contextualBack} />;
  }
  return <Recovery
    title={detail ? 'Couldn’t load your profile details' : 'Couldn’t load your profile'}
    action="Try again"
    onAction={() => {
      if (retrying.current || !isCurrent()) return;
      retrying.current = true;
      setRead({ state: 'loading' });
      setAttempt(value => value + 1);
    }}
    backLabel={backLabel}
    onBack={contextualBack}
  />;
}

function Loading() {
  return <SafeAreaView style={styles.page} edges={['left', 'right']}>
    <View style={styles.center}><BrandLoader size={44} accessibilityLabel="Loading profile…" /></View>
  </SafeAreaView>;
}

function Recovery({ title, action, onAction, backLabel, onBack }: {
  title: string; action: string; onAction: () => void; backLabel?: string; onBack?: () => void;
}) {
  return <SafeAreaView style={styles.page} edges={['left', 'right']}>
    <ScrollView contentContainerStyle={styles.content}>
      <ContentState
        compact kind={onBack ? 'error' : 'forbidden'}
        title={title}
        description={onBack ? 'Your saved details haven’t changed.' : action === 'Sign in'
          ? 'Open the saved details for your account.' : 'This section is not available to your account.'}
        actionLabel={action}
        onAction={onAction}
        secondaryAction={backLabel && onBack ? { label: backLabel, onAction: onBack } : undefined}
      />
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surfaceMuted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16 },
});
