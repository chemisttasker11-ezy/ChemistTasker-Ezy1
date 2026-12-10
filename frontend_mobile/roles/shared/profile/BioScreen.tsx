import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { getOnboardingDetail, updateOnboardingForm } from '@chemisttasker/shared-core';
import { API_BASE_URL } from '@/constants/api';
import { BrandLoader, ContentState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { useUnsavedChangesGuard } from '../forms/useUnsavedChangesGuard';
import { colors } from '@/constants/tokens';

type Role = 'explorer' | 'pharmacist' | 'otherstaff';
type BioData = { short_bio?: string | null; resume?: string | null };
type ReadState = 'loading' | 'ready' | 'retry' | 'unavailable' | 'sign-in';
type BioDraft = { shortBio: string; resumeExistingUrl: string; resumePending: DocumentPicker.DocumentPickerAsset | null };
const emptyDraft: BioDraft = { shortBio: '', resumeExistingUrl: '', resumePending: null };
const accountRoles = { explorer: 'EXPLORER', pharmacist: 'PHARMACIST', otherstaff: 'OTHER_STAFF' } as const;

const isBioData = (data: unknown): data is BioData =>
  Boolean(data && typeof data === 'object' && !Array.isArray(data)
    && ((data as BioData).short_bio == null || typeof (data as BioData).short_bio === 'string')
    && ((data as BioData).resume == null || typeof (data as BioData).resume === 'string'));
const errorStatus = (error: unknown) => error && typeof error === 'object' && 'status' in error
  ? error.status : undefined;
const resolveDraft = (data: BioData): BioDraft => ({
  shortBio: data.short_bio || '',
  resumeExistingUrl: !data.resume ? '' : data.resume.startsWith('http') ? data.resume : `${API_BASE_URL}${data.resume}`,
  resumePending: null,
});

export default function BioScreen({ role, children }: { role: Role; children?: React.ReactNode }) {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const router = useRouter();
  const signIn = () => router.replace({ pathname: '/login', params: { returnTo: `/${role}/profile-bio` } });
  const goToProfile = () => router.replace(`/${role}/profile`);
  if (isLoading || (user && identityGeneration !== generation)) return <BioLoading />;
  if (!user || user.role !== accountRoles[role]) {
    return <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ContentState kind="forbidden" title="Bio unavailable"
          description={user ? 'This bio is not available to your account.' : 'Sign in to open your saved bio.'}
          actionLabel={user ? 'Go to dashboard' : 'Sign in'}
          onAction={user ? () => router.replace('/') : signIn} />
      </ScrollView>
    </SafeAreaView>;
  }
  // Discard private draft, existing resume and any nested cover inputs before a new account mounts.
  return <ScopedBio key={JSON.stringify([generation, user.id, role])}
    role={role} generation={generation} signIn={signIn} goToProfile={goToProfile}>
    {children}
  </ScopedBio>;
}

function BioLoading() {
  return <SafeAreaView style={styles.container} edges={['left', 'right']}>
    <View style={styles.loader}><BrandLoader size={44} accessibilityLabel="Loading bio…" /></View>
  </SafeAreaView>;
}

function ScopedBio({ role, generation, children, signIn, goToProfile }: {
  role: Role; generation: number; children?: React.ReactNode; signIn: () => void; goToProfile: () => void;
}) {
  const [read, setRead] = useState<ReadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<BioDraft>(emptyDraft);
  const mounted = useRef(false);
  const retrying = useRef(false);
  const picking = useRef(false);
  const submitting = useRef(false);
  const unsaved = useUnsavedChangesGuard(draft, { enabled: read === 'ready', onSave: () => save(), saving });
  const markClean = useRef(unsaved.markClean);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => { markClean.current = unsaved.markClean; }, [unsaved.markClean]);

  const owns = () => mounted.current && getSessionGeneration() === generation;
  useEffect(() => {
    let active = true;
    const current = () => active && getSessionGeneration() === generation;
    async function load() {
      if (!current()) return;
      try {
        const data = await getOnboardingDetail(role);
        if (!current()) return;
        if (!isBioData(data)) {
          setRead('retry');
          return;
        }
        const verified = resolveDraft(data);
        setDraft(verified);
        markClean.current(verified);
        setRead('ready');
      } catch (error) {
        if (!current()) return;
        const status = errorStatus(error);
        setRead(status === 401 ? 'sign-in' : status === 403 || status === 404 ? 'unavailable' : 'retry');
      } finally {
        if (current()) retrying.current = false;
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt, generation, role]);

  const retry = () => {
    if (read !== 'retry' || retrying.current || !owns()) return;
    retrying.current = true;
    setRead('loading');
    setAttempt(previous => previous + 1);
  };

  const pickResume = async () => {
    if (!owns() || read !== 'ready' || picking.current || submitting.current) return;
    picking.current = true;
    try {
      const result = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true, type: '*/*' });
      if (owns() && !result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        setDraft(previous => ({ ...previous, resumePending: asset }));
      }
    } catch {
      if (owns()) setError('Could not open files. Try again.');
    } finally {
      picking.current = false;
    }
  };

  async function save() {
    if (read !== 'ready' || submitting.current || picking.current || !owns()) return false;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'profile');
      fd.append('short_bio', draft.shortBio);
      if (draft.resumePending?.uri) fd.append('resume', {
        uri: draft.resumePending.uri,
        name: draft.resumePending.name || `file-${Date.now()}`,
        type: draft.resumePending.mimeType || 'application/octet-stream',
      } as any);
      const data = await updateOnboardingForm(role, fd);
      if (!owns()) return false;
      if (!isBioData(data)) {
        setError('Could not confirm the save. Your edits are still here.');
        return false;
      }
      const saved = resolveDraft(data);
      setDraft(saved);
      markClean.current(saved);
      Alert.alert('Saved', 'Profile saved.');
    } catch (error) {
      if (!owns()) return false;
      const status = errorStatus(error);
      if (status === 401 || status === 403 || status === 404) {
        setDraft(emptyDraft);
        setRead(status === 401 ? 'sign-in' : 'unavailable');
      } else {
        setError('Could not save your bio. Check your details and try again.');
      }
      return false;
    } finally {
      submitting.current = false;
      if (owns()) setSaving(false);
    }
  }

  if (read === 'loading') return <BioLoading />;
  if (read !== 'ready') {
    const recoverable = read === 'retry';
    const signedOut = read === 'sign-in';
    return <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ContentState kind={recoverable ? 'error' : 'forbidden'}
          title={recoverable ? 'Could not load your bio' : 'Bio unavailable'}
          description={recoverable ? 'Try again to open your saved bio.'
            : signedOut ? 'Sign in again to open your saved bio.' : 'You can go back to your profile.'}
          actionLabel={recoverable ? 'Try again' : signedOut ? 'Sign in' : 'Back to profile'}
          onAction={recoverable ? retry : signedOut ? signIn : goToProfile}
          secondaryAction={recoverable ? { label: 'Back to profile', onAction: goToProfile } : undefined} />
      </ScrollView>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Bio</Text>
        <TextInput
          mode="outlined"
          label="Short note"
          value={draft.shortBio}
          onChangeText={shortBio => setDraft(previous => ({ ...previous, shortBio }))}
          multiline
          numberOfLines={5}
          placeholder="Add a short note about you..."
        />
        <Button mode="outlined" onPress={pickResume}>
          {draft.resumePending ? 'Change resume' : 'Upload resume'}
        </Button>
        {draft.resumePending ? <Text variant="bodySmall">{draft.resumePending.name}</Text> : null}
        {draft.resumeExistingUrl && !draft.resumePending ? (
          <Button mode="text" onPress={() => { if (owns()) void Linking.openURL(draft.resumeExistingUrl); }}>
            View current resume
          </Button>
        ) : null}

        {children}
        {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving}>Save Profile</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong },
});
