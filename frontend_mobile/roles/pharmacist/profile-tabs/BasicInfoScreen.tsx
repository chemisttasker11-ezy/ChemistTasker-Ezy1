import AhpraStatus from '../../../components/AhpraStatus';
import { useAhpra } from '../../../context/AhpraContext';
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, HelperText, Menu, Text, TextInput } from 'react-native-paper';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import { BrandLoader, ContentState } from '@/components/ui';
import { colors, font, space, touch } from '@/constants/tokens';
import ProfileBasicActions from '../../shared/profile/ProfileBasicActions';
import { formatOnboardingErrors } from '../../shared/forms/formatOnboardingErrors';
import { roleKey, boolChipProps } from './shared';
import GooglePlacesInput from '../../shared/pharmacies/GooglePlacesInput';
import { useWorkerBasicInfo, useWorkerBasicInfoScope } from '../../shared/profile/useWorkerBasicInfo';
import { AHPRA_CONSENT_TEXT } from '../../../constants/ahpraConsent';
import { useAuth } from '../../../context/AuthContext';
import { WorkRightsMenu } from '../../shared/forms/WorkRightsMenu';

type ApiData = {
  username?: string;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
  ahpra_number?: string;
  date_of_birth?: string | null;
  work_rights?: string | null;
  gender?: string | null;
  emergency_contact_number?: string | null;
  emergency_contact_relation?: string | null;
  street_address?: string | null;
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
  google_place_id?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
  ahpra_verified?: boolean | null;
  ahpra_verification_note?: string | null;
  ahpra_years_since_first_registration?: number | null;
};

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
] as const;

export default function PharmacistBasicInfoScreen() {
  const scope = useWorkerBasicInfoScope('PHARMACIST');
  return scope ? <PharmacistBasicInfoForm key={scope.key} generation={scope.generation} /> : null;
}

function PharmacistBasicInfoForm({ generation }: { generation: number }) {
  const router = useRouter();
  const ahpra = useAhpra();

  const { loadState, form, setForm, retry, saving, beginSave, finishSave, saveRef, isCurrent, markClean } =
    useWorkerBasicInfo<ApiData>(roleKey, generation);
  const [error, setError] = useState('');
  const [genderMenuVisible, setGenderMenuVisible] = useState(false);
  const { user, refreshUser } = useAuth();
  const isMobileVerified = Boolean(user?.is_mobile_verified);
  const lockedNames = { first: isMobileVerified, last: isMobileVerified };

  const isAhpraVerified = form.ahpra_verified === true && (!ahpra.summary || ahpra.summary.state === 'ok');
  const canSubmit = useMemo(() => Boolean(form.ahpra_number) && !isAhpraVerified, [form.ahpra_number, isAhpraVerified]);
  const ahpraChip = boolChipProps(form.ahpra_verified);
  const genderLabel = GENDER_OPTIONS.find((g) => g.value === form.gender)?.label || 'Select gender';

  const setField = (k: keyof ApiData, v: any) => setForm((p) => ({ ...p, [k]: v }));
  const handlePlaceSelect = (place: {
    address: string;
    place_id?: string;
    street_address: string;
    suburb: string;
    state: string;
    postcode: string;
    latitude?: number;
    longitude?: number;
  }) => {
    setForm((prev) => ({
      ...prev,
      street_address: place.street_address || place.address || prev.street_address || '',
      suburb: place.suburb || prev.suburb || '',
      state: place.state || prev.state || '',
      postcode: place.postcode || prev.postcode || '',
      google_place_id: place.place_id || prev.google_place_id || '',
      latitude: place.latitude ?? prev.latitude ?? null,
      longitude: place.longitude ?? prev.longitude ?? null,
    }));
  };

  const save = async (submitForVerification: boolean) => {
    if (!beginSave()) return false;
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'basic');
      if (submitForVerification && !isAhpraVerified) fd.append('submitted_for_verification', 'true');
      if (form.username != null) fd.append('username', String(form.username));
      if (form.first_name != null) fd.append('first_name', String(form.first_name));
      if (form.last_name != null) fd.append('last_name', String(form.last_name));
      if (form.phone_number != null) fd.append('phone_number', String(form.phone_number));
      if (form.ahpra_number != null) fd.append('ahpra_number', String(form.ahpra_number));
      if (form.date_of_birth != null) fd.append('date_of_birth', String(form.date_of_birth));
      if (form.work_rights != null) fd.append('work_rights', String(form.work_rights));
      if (form.gender != null) fd.append('gender', String(form.gender));
      if (form.emergency_contact_number != null) fd.append('emergency_contact_number', String(form.emergency_contact_number));
      if (form.emergency_contact_relation != null) fd.append('emergency_contact_relation', String(form.emergency_contact_relation));
      (
        [
          'street_address',
          'suburb',
          'state',
          'postcode',
          'google_place_id',
          'latitude',
          'longitude',
        ] as const
      ).forEach((k) => {
        const v = form[k];
        if (v != null && v !== '') fd.append(k, String(v));
      });

      const res: any = await updateOnboardingForm(roleKey, fd as any);
      if (!isCurrent()) return false;
      setForm(res || {});
      void ahpra.refresh().catch(() => {});
      await refreshUser();
      if (!isCurrent()) return false;
      markClean(res || {});
      Alert.alert('Saved', submitForVerification ? 'Submitted for verification.' : 'Basic info saved.');
    } catch (err: any) {
      if (!isCurrent()) return false;
      const resp = err?.response?.data;
      setError(formatOnboardingErrors(resp, err?.message || 'Failed to save basic info.'));
      return false;
    } finally {
      finishSave();
    }
  };

  useEffect(() => {
    saveRef.current = () => save(false);
  });

  if (loadState === 'loading') {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.loader}>
          <BrandLoader size={44} accessibilityLabel="Loading basic info…" />
        </View>
      </SafeAreaView>
    );
  }

  if (loadState !== 'ready') {
    const goToProfile = () => router.replace('/pharmacist/profile');
    return <SafeAreaView style={styles.container} edges={['left', 'right']}>
      {loadState === 'unavailable' ? (
        <ContentState kind="forbidden" title="Basic info unavailable" description="You can go back to your profile."
          actionLabel="Back to profile" onAction={goToProfile} />
      ) : (
        <ContentState kind="error" title="Could not load basic info" description="Try again to open your saved details."
          actionLabel="Try again" onAction={retry} secondaryAction={{ label: 'Back to profile', onAction: goToProfile }} />
      )}
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Basic Info</Text>
        <ProfileBasicActions persona="pharmacist" verified={isMobileVerified} phone={form.phone_number || ''} />

        <TextInput mode="outlined" label="First legal name" value={form.first_name || ''} onChangeText={(v) => setField('first_name', v)} editable={!lockedNames.first} />
        <TextInput mode="outlined" label="Last legal name" value={form.last_name || ''} onChangeText={(v) => setField('last_name', v)} editable={!lockedNames.last} />
        <TextInput mode="outlined" label="Username" value={form.username || ''} onChangeText={(v) => setField('username', v)} />
        <TextInput mode="outlined" label="Phone number" value={form.phone_number || ''} onChangeText={(v) => setField('phone_number', v)} editable={!isMobileVerified} keyboardType="phone-pad" />
        <TextInput mode="outlined" label="Date of birth" value={form.date_of_birth || ''} onChangeText={(v) => setField('date_of_birth', v)} placeholder="YYYY-MM-DD" />
        <WorkRightsMenu value={form.work_rights} onChange={(v) => setField('work_rights', v)} />
        <Text>Gender</Text>
        <Menu
          visible={genderMenuVisible}
          onDismiss={() => setGenderMenuVisible(false)}
          anchor={<Button mode="outlined" icon="chevron-down" style={{ borderColor: colors.border }} onPress={() => setGenderMenuVisible(true)}>{genderLabel}</Button>}
        >
          {GENDER_OPTIONS.map((opt) => (
            <Menu.Item key={opt.value} title={opt.label} onPress={() => { setField('gender', opt.value); setGenderMenuVisible(false); }} />
          ))}
        </Menu>

        <Text variant="titleSmall" style={styles.sectionTitle}>Emergency Contact</Text>
        <TextInput
          mode="outlined"
          label="Emergency Contact Number"
          value={form.emergency_contact_number || ''}
          onChangeText={(v) => setField('emergency_contact_number', v)}
          keyboardType="phone-pad"
        />
        <TextInput
          mode="outlined"
          label="Relation to You"
          value={form.emergency_contact_relation || ''}
          onChangeText={(v) => setField('emergency_contact_relation', v)}
        />

        <Text variant="titleSmall" style={styles.sectionTitle}>Address</Text>
        <View style={{ minHeight: 56, zIndex: 10 }}>
          <GooglePlacesInput
            label="Search Address"
            value={form.street_address || ''}
            onPlaceSelected={handlePlaceSelect}
          />
        </View>
        <TextInput mode="outlined" label="Street Address" value={form.street_address || ''} onChangeText={(v) => setField('street_address', v)} />
        <TextInput mode="outlined" label="Suburb" value={form.suburb || ''} onChangeText={(v) => setField('suburb', v)} />
        <View style={styles.row}>
          <TextInput style={styles.flex} mode="outlined" label="State" value={form.state || ''} onChangeText={(v) => setField('state', v)} />
          <TextInput style={styles.flex} mode="outlined" label="Postcode" value={form.postcode || ''} onChangeText={(v) => setField('postcode', v)} />
        </View>

        <AhpraStatus submitLabel="Submit & Verify Basic" />
        <TextInput
          mode="outlined"
          label="AHPRA Number"
          value={form.ahpra_number || ''}
          onChangeText={(v) => setField('ahpra_number', v)}
          editable={!isAhpraVerified}
        />
        <HelperText type="info">{isAhpraVerified ? 'AHPRA number is locked after verification.' : AHPRA_CONSENT_TEXT}</HelperText>
        <TextInput
          mode="outlined"
          label="Years Since First Registration"
          value={form.ahpra_years_since_first_registration != null ? String(form.ahpra_years_since_first_registration) : ''}
          editable={false}
        />
        {!ahpra.summary && <Chip mode="outlined" icon={ahpraChip.icon} textStyle={{ color: ahpraChip.color }}>
          AHPRA {ahpraChip.text}
        </Chip>}
        {!ahpra.summary && form.ahpra_verification_note ? <HelperText type="info">{form.ahpra_verification_note}</HelperText> : null}
        {error ? <HelperText type="error">{error}</HelperText> : null}

        <View style={styles.actions}>
          <Button mode="outlined" onPress={() => save(false)} loading={saving} disabled={saving}>Save</Button>
          <Button mode="contained" onPress={() => save(true)} loading={saving} disabled={saving || !canSubmit}>
            Submit & Verify Basic
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.pageBg },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: space.lg, gap: space.md, paddingBottom: space['3xl'] },
  title: { fontFamily: font.outfit.medium, color: colors.textPrimary },
  sectionTitle: { marginTop: space.sm, color: colors.textPrimary, fontFamily: font.inter.semiBold },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  actions: { marginTop: space.sm, flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'space-between', minHeight: touch.min },
});
