import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Checkbox, HelperText, Text, TextInput } from 'react-native-paper';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import { roleKey } from './shared';
import { useUnsavedChangesGuard } from '../../shared/forms/useUnsavedChangesGuard';
import { ProfileReadBoundary } from '../../shared/profile/ProfileReadBoundary';
import { colors } from '@/constants/tokens';

type RatePref = {
  weekday: string;
  saturday: string;
  sunday: string;
  public_holiday: string;
  early_morning: string;
  late_night: string;
  early_morning_same_as_day?: boolean;
  late_night_same_as_day?: boolean;
};

const emptyRates: RatePref = {
  weekday: '',
  saturday: '',
  sunday: '',
  public_holiday: '',
  early_morning: '',
  late_night: '',
  early_morning_same_as_day: false,
  late_night_same_as_day: false,
};

type ApiData = { rate_preference?: Partial<RatePref> };

export default function PharmacistRateScreen() {
  return (
    <ProfileReadBoundary<ApiData> role={roleKey} page="rate" sectionLabel="your rates">
      {(data, isCurrent) => <RateForm initial={data} isCurrent={isCurrent} />}
    </ProfileReadBoundary>
  );
}

function RateForm({ initial, isCurrent }: { initial: ApiData; isCurrent: () => boolean }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [rates, setRates] = useState<RatePref>(() => ({ ...emptyRates, ...initial.rate_preference }));
  const unsaved = useUnsavedChangesGuard(rates, { onSave: () => save(), saving });

  useEffect(() => {
    unsaved.markClean(rates);
    // The account-keyed boundary mounts this form only after the saved read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setField = (k: keyof RatePref, v: string) => {
    setRates((p) => ({ ...p, [k]: v.replace(/[^\d.]/g, '') }));
  };
  const setBool = (k: keyof RatePref, v: boolean) => setRates((p) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!isCurrent() || saving) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'rate');
      fd.append('rate_preference', JSON.stringify(rates));
      const res: any = await updateOnboardingForm(roleKey, fd as any);
      if (!isCurrent()) return false;
      const nextRates = { ...emptyRates, ...(res?.rate_preference || {}) };
      setRates(nextRates);
      unsaved.markClean(nextRates);
      Alert.alert('Saved', 'Rates saved.');
    } catch (err: any) {
      if (!isCurrent()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save rates.');
      }
      return false;
    } finally {
      if (isCurrent()) setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Rate</Text>
        <TextInput mode="outlined" label="Weekday" accessibilityLabel="Weekday" value={rates.weekday || ''} onChangeText={(v) => setField('weekday', v)} left={<TextInput.Affix text="$" />} />
        <TextInput mode="outlined" label="Saturday" accessibilityLabel="Saturday" value={rates.saturday || ''} onChangeText={(v) => setField('saturday', v)} left={<TextInput.Affix text="$" />} />
        <TextInput mode="outlined" label="Sunday" accessibilityLabel="Sunday" value={rates.sunday || ''} onChangeText={(v) => setField('sunday', v)} left={<TextInput.Affix text="$" />} />
        <TextInput mode="outlined" label="Public Holiday" accessibilityLabel="Public Holiday" value={rates.public_holiday || ''} onChangeText={(v) => setField('public_holiday', v)} left={<TextInput.Affix text="$" />} />

        <TextInput
          mode="outlined"
          label="Early Morning (< 8 am)" accessibilityLabel="Early Morning (< 8 am)"
          value={rates.early_morning || ''}
          onChangeText={(v) => setField('early_morning', v)}
          left={<TextInput.Affix text="$" />}
          disabled={Boolean(rates.early_morning_same_as_day)}
        />
        <View style={styles.checkboxRow}>
          <Checkbox status={rates.early_morning_same_as_day ? 'checked' : 'unchecked'} onPress={() => setBool('early_morning_same_as_day', !rates.early_morning_same_as_day)} />
          <Text>Early Morning: same as day</Text>
        </View>

        <TextInput
          mode="outlined"
          label="Late Night (> 7 pm)" accessibilityLabel="Late Night (> 7 pm)"
          value={rates.late_night || ''}
          onChangeText={(v) => setField('late_night', v)}
          left={<TextInput.Affix text="$" />}
          disabled={Boolean(rates.late_night_same_as_day)}
        />
        <View style={styles.checkboxRow}>
          <Checkbox status={rates.late_night_same_as_day ? 'checked' : 'unchecked'} onPress={() => setBool('late_night_same_as_day', !rates.late_night_same_as_day)} />
          <Text>Late Night: same as day</Text>
        </View>

        {error ? <HelperText type="error">{error}</HelperText> : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving}>Save Rates</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', marginTop: -6 },
});
