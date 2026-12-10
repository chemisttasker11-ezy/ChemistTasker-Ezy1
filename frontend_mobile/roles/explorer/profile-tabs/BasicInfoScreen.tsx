import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, HelperText, Menu, Text, TextInput } from 'react-native-paper';
import { NEWCOMER_TYPES, getOnboarding, updateOnboarding } from '@chemisttasker/shared-core';
import GooglePlacesInput from '../../shared/pharmacies/GooglePlacesInput';
import { useUnsavedChangesGuard } from '../../shared/forms/useUnsavedChangesGuard';
import { useAuth } from '../../../context/AuthContext';
import { WorkRightsMenu } from '../../shared/forms/WorkRightsMenu';
import { BrandLoader, ContentState } from '@/components/ui';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

type ExplorerRole = typeof NEWCOMER_TYPES[number]['value'] | '';
type ApiData = {
  username?: string;
  first_name?: string | null;
  last_name?: string | null;
  phone_number?: string;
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
  role_type?: ExplorerRole | string | null;
};

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
] as const;

const roleKey = 'explorer';

type LoadState = 'loading' | 'ready' | 'unavailable' | 'failed';

export default function ExplorerBasicInfoScreen() {
  const { user, identityGeneration } = useAuth();
  if (user?.role !== 'EXPLORER' || identityGeneration == null) return null;
  // An account change must replace the form, including its unsaved draft and name locks.
  return <ExplorerBasicInfoForm key={`${identityGeneration}:${user.id}`} generation={identityGeneration} />;
}

function ExplorerBasicInfoForm({ generation }: { generation: number }) {
  const router = useRouter();
  const { refreshUser, user } = useAuth();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [roleMenuVisible, setRoleMenuVisible] = useState(false);
  const [genderMenuVisible, setGenderMenuVisible] = useState(false);
  const [form, setForm] = useState<ApiData>({});
  const [lockedNames, setLockedNames] = useState({ first: false, last: false });
  const retrying = useRef(false);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const saveRef = useRef<(() => Promise<boolean | void>) | null>(null);
  const unsaved = useUnsavedChangesGuard(form, { enabled: loadState === 'ready', onSave: () => saveRef.current?.(), saving });
  const markClean = useRef(unsaved.markClean);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    markClean.current = unsaved.markClean;
  }, [unsaved.markClean]);

  useEffect(() => {
    let active = true;
    const current = () => active && getSessionGeneration() === generation;
    const load = async () => {
      if (!current()) return;
      try {
        const data = await getOnboarding(roleKey);
        if (!current()) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          setLoadState('failed');
          return;
        }
        setForm(data);
        setLockedNames({
          first: Boolean(data.first_name),
          last: Boolean(data.last_name),
        });
        markClean.current(data);
        setLoadState('ready');
      } catch (err) {
        if (!current()) return;
        const status = err && typeof err === 'object' && 'status' in err ? err.status : null;
        setLoadState(status === 401 || status === 403 || status === 404 ? 'unavailable' : 'failed');
      } finally {
        if (current()) retrying.current = false;
      }
    };
    void load();
    return () => { active = false; };
  }, [attempt, generation]);

  const retry = () => {
    if (loadState !== 'failed' || retrying.current || getSessionGeneration() !== generation) return;
    retrying.current = true;
    setLoadState('loading');
    setAttempt((value) => value + 1);
  };

  const setField = (k: keyof ApiData, v: any) => setForm((p) => ({ ...p, [k]: v }));
  const roleLabel = NEWCOMER_TYPES.find((r) => r.value === form.role_type)?.label || 'Which describes you?';
  const genderLabel = GENDER_OPTIONS.find((g) => g.value === form.gender)?.label || 'Select gender';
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
    const current = () => mounted.current && getSessionGeneration() === generation;
    if (loadState !== 'ready' || submitting.current || !current()) return false;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'basic');
      if (submitForVerification) fd.append('submitted_for_verification', 'true');
      if (form.username != null) fd.append('username', String(form.username));
      if (form.first_name != null) fd.append('first_name', String(form.first_name));
      if (form.last_name != null) fd.append('last_name', String(form.last_name));
      if (form.role_type != null) fd.append('role_type', String(form.role_type));
      if (form.phone_number != null) fd.append('phone_number', String(form.phone_number));
      if (form.work_rights != null) fd.append('work_rights', String(form.work_rights));
      if (form.gender != null) fd.append('gender', String(form.gender));
      if (form.emergency_contact_number != null) fd.append('emergency_contact_number', String(form.emergency_contact_number));
      if (form.emergency_contact_relation != null) fd.append('emergency_contact_relation', String(form.emergency_contact_relation));
      (
        ['street_address', 'suburb', 'state', 'postcode', 'google_place_id', 'latitude', 'longitude'] as const
      ).forEach((k) => {
        const v = form[k];
        if (v != null && v !== '') fd.append(k, String(v));
      });
      const res: any = await updateOnboarding(roleKey, fd);
      if (!current()) return false;
      setForm(res || {});
      setLockedNames({
        first: Boolean(res?.first_name),
        last: Boolean(res?.last_name),
      });
      await refreshUser();
      if (!current()) return false;
      unsaved.markClean(res || {});
      Alert.alert('Saved', submitForVerification ? 'Submitted for verification.' : 'Basic info saved.');
    } catch (err: any) {
      if (!current()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${(v as any[]).join(', ')}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save basic info.');
      }
      return false;
    } finally {
      submitting.current = false;
      if (current()) setSaving(false);
    }
  };

  useEffect(() => {
    saveRef.current = () => save(false);
  });

  if (loadState === 'loading') {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <View style={styles.loader}><BrandLoader size={44} accessibilityLabel="Loading basic info…" /></View>
      </SafeAreaView>
    );
  }

  if (loadState !== 'ready') {
    const unavailable = loadState === 'unavailable';
    const goToProfile = () => router.replace('/explorer/profile');
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ContentState
            kind={unavailable ? 'forbidden' : 'error'}
            title={unavailable ? 'Basic info unavailable' : 'Could not load basic info'}
            description={unavailable
              ? 'You can go back to your profile.'
              : 'Try again to open your saved details.'}
            actionLabel={unavailable ? 'Back to profile' : 'Try again'}
            onAction={unavailable ? goToProfile : retry}
            secondaryAction={unavailable ? undefined : { label: 'Back to profile', onAction: goToProfile }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Basic Info</Text>
        <TextInput mode="outlined" label="First Legal Name" value={form.first_name || ''} onChangeText={(v) => setField('first_name', v)} editable={!lockedNames.first} />
        <TextInput mode="outlined" label="Last Legal Name" value={form.last_name || ''} onChangeText={(v) => setField('last_name', v)} editable={!lockedNames.last} />
        <TextInput mode="outlined" label="Username" value={form.username || ''} onChangeText={(v) => setField('username', v)} />
        <TextInput mode="outlined" label="Phone Number" value={form.phone_number || ''} onChangeText={(v) => setField('phone_number', v)} />
        <Menu visible={roleMenuVisible} onDismiss={() => setRoleMenuVisible(false)} anchor={<Button mode="outlined" onPress={() => setRoleMenuVisible(true)}>{roleLabel}</Button>}>
          {NEWCOMER_TYPES.map((opt) => (
            <Menu.Item key={opt.value} title={opt.label} onPress={() => { setField('role_type', opt.value); setRoleMenuVisible(false); }} />
          ))}
        </Menu>
        {form.role_type === 'OVERSEAS' && user?.mobile_check_skipped ? <HelperText type="info">Changing this means verifying an Australian mobile.</HelperText> : null}
        <TextInput mode="outlined" label="Date of birth (set when you signed up)" value={form.date_of_birth || ''} editable={false} />
        <WorkRightsMenu value={form.work_rights} onChange={(v) => setField('work_rights', v)} />
        <Menu
          visible={genderMenuVisible}
          onDismiss={() => setGenderMenuVisible(false)}
          anchor={<Button mode="outlined" onPress={() => setGenderMenuVisible(true)}>{genderLabel}</Button>}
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
        {error ? <HelperText type="error">{error}</HelperText> : null}
        <View style={styles.actions}>
          <Button mode="outlined" onPress={() => save(false)} loading={saving} disabled={saving}>Save</Button>
          <Button mode="contained" onPress={() => save(true)} loading={saving} disabled={saving}>Submit & Verify Basic</Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong },
  sectionTitle: { marginTop: 4, color: themed('#374151', colors.textSecondary), fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  actions: { marginTop: 4, flexDirection: 'row', justifyContent: 'space-between' },
});
