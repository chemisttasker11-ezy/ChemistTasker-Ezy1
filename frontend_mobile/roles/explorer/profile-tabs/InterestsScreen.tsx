import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Checkbox, HelperText, Text } from 'react-native-paper';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import { useUnsavedChangesGuard } from '../../shared/forms/useUnsavedChangesGuard';
import { ProfileReadBoundary } from '../../shared/profile/ProfileReadBoundary';
import { colors } from '@/constants/tokens';

const INTEREST_CHOICES: Array<{ value: string; label: string }> = [
  { value: 'SHADOWING', label: 'Shadowing' },
  { value: 'VOLUNTEERING', label: 'Volunteering' },
  { value: 'PLACEMENT', label: 'Placement' },
  { value: 'JUNIOR_ASSIST', label: 'Junior assistant role' },
];

const roleKey = 'explorer';

type ApiData = { interests?: string[] | null };

export default function ExplorerInterestsScreen() {
  return (
    <ProfileReadBoundary<ApiData> role={roleKey} page="interests">
      {(data, isCurrent) => <InterestsForm initial={data} isCurrent={isCurrent} />}
    </ProfileReadBoundary>
  );
}

function InterestsForm({ initial, isCurrent }: { initial: ApiData; isCurrent: () => boolean }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>(initial.interests || []);
  const unsaved = useUnsavedChangesGuard(selected, { onSave: () => save(), saving });

  useEffect(() => {
    unsaved.markClean(selected);
    // The keyed read boundary mounts this form once per successful account-scoped read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (code: string) => {
    setSelected((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...new Set([...prev, code])]));
  };

  const save = async () => {
    if (!isCurrent() || saving) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'interests');
      fd.append('interests', JSON.stringify(selected));
      const res: any = await updateOnboardingForm(roleKey, fd as any);
      if (!isCurrent()) return false;
      setSelected(res?.interests || []);
      unsaved.markClean(res?.interests || []);
      Alert.alert('Saved', 'Interests saved.');
    } catch (err: any) {
      if (!isCurrent()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save interests.');
      }
      return false;
    } finally {
      if (isCurrent()) setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Interests</Text>
        {INTEREST_CHOICES.map((opt) => {
          const checked = selected.includes(opt.value);
          const webKeys: Pick<React.ComponentProps<typeof Pressable>, 'onKeyDown'> = Platform.OS === 'web' ? {
            onKeyDown: event => {
              // React Native Web handles Enter but not Space for the checkbox role.
              if (event.nativeEvent.key !== ' ') return;
              event.preventDefault();
              if (!event.nativeEvent.repeat) toggle(opt.value);
            },
          } : {};
          return (
            <Pressable key={opt.value} accessibilityLabel={opt.label} accessibilityRole="checkbox"
              accessibilityState={{ checked }} aria-checked={checked} onPress={() => toggle(opt.value)} style={styles.row}
              {...webKeys}>
              <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Checkbox status={checked ? 'checked' : 'unchecked'} />
              </View>
              <Text style={styles.rowText}>{opt.label}</Text>
            </Pressable>
          );
        })}
        {error ? <HelperText type="error">{error}</HelperText> : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving}>Save</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 16, gap: 8, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  rowText: { color: colors.textStrong },
});
