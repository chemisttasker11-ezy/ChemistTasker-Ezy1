import AhpraStatus from '../../components/AhpraStatus';
import { useAhpra } from '../../context/AhpraContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, Chip, HelperText, IconButton, Menu, Text, TextInput } from 'react-native-paper';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useUnsavedChangesGuard } from '../shared/forms/useUnsavedChangesGuard';
import { AHPRA_CONSENT_TEXT } from '../../constants/ahpraConsent';
import { OwnerProfileReadBoundary, type OwnerProfileRead } from './OwnerProfileReadBoundary';
import { colors, themed } from '@/constants/tokens';

type OwnerRole = 'MANAGER' | 'PHARMACIST';

type OwnerFormData = {
  username: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  gender: string;
  role: OwnerRole;
  chain_pharmacy: boolean;
  number_of_pharmacies: number;
  ahpra_number: string;
  ahpra_years_since_first_registration?: number | null;
  ahpra_verified?: boolean | null;
  ahpra_verification_note?: string | null;
  profile_photo_url?: string | null;
};

type Props = {
  standalone?: boolean;
  onSuccessPath?: string;
  onCancelPath?: string;
};

const ROLE_OPTIONS: Array<{ value: OwnerRole; label: string }> = [
  { value: 'MANAGER', label: 'Pharmacy Manager' },
  { value: 'PHARMACIST', label: 'Pharmacist' },
];

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
] as const;

const LIGHT_PAGE_BG = themed('#F4F7FB', colors.pageBg);
const LIGHT_SURFACE = colors.surfaceBg;
const LIGHT_BORDER = themed('#D9E2F2', colors.border);

const inputTheme = {
  colors: {
    background: LIGHT_SURFACE,
    surface: LIGHT_SURFACE,
    onSurface: colors.textStrong,
    onSurfaceVariant: themed('#64748B', colors.textMuted),
    primary: colors.accent,
    outline: LIGHT_BORDER,
  },
};

export default function OwnerProfileDetailScreen(props: Props) {
  return <OwnerProfileReadBoundary detail>
    {(data, isCurrent) => <OwnerProfileDetailForm {...props} data={data} isCurrent={isCurrent} />}
  </OwnerProfileReadBoundary>;
}

function OwnerProfileDetailForm({
  data,
  isCurrent,
  standalone = false,
  onSuccessPath,
  onCancelPath,
}: Props & { data: OwnerProfileRead; isCurrent: () => boolean }) {
  const router = useRouter();
  const ahpra = useAhpra();
  const { user, refreshUser } = useAuth();
  const imageMediaTypes = (ImagePicker as any).MediaType?.Images ?? ImagePicker.MediaTypeOptions.Images;

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [roleMenuVisible, setRoleMenuVisible] = useState(false);
  const [genderMenuVisible, setGenderMenuVisible] = useState(false);
  const buildFormFromResponse = (data: any): OwnerFormData => ({
    username: data?.username || '',
    first_name: data?.first_name || '',
    last_name: data?.last_name || '',
    phone_number: data?.phone_number || user?.mobile_number || '',
    gender: data?.gender || '',
    role: (data?.role as OwnerRole) || 'MANAGER',
    chain_pharmacy: Boolean(data?.chain_pharmacy),
    number_of_pharmacies: Math.max(1, Number(data?.number_of_pharmacies) || 1),
    ahpra_number: data?.ahpra_number || '',
    ahpra_years_since_first_registration: data?.ahpra_years_since_first_registration ?? null,
    ahpra_verified: typeof data?.ahpra_verified === 'boolean' ? data.ahpra_verified : null,
    ahpra_verification_note: data?.ahpra_verification_note || null,
    profile_photo_url: data?.profile_photo_url || data?.profile_photo || null,
  });

  const [form, setForm] = useState<OwnerFormData>(() => buildFormFromResponse(data));
  const lockedNames = { first: Boolean(data.first_name), last: Boolean(data.last_name) };
  const [profilePhotoPreview, setProfilePhotoPreview] = useState<string | null>(form.profile_photo_url || null);
  const [profilePhotoAsset, setProfilePhotoAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const saveRef = useRef<(() => Promise<boolean | void>) | null>(null);

  const isMobileVerified = Boolean(user?.is_mobile_verified);

  const unsaved = useUnsavedChangesGuard(
    {
      form,
      profilePhotoPreview,
      profilePhotoUri: profilePhotoAsset?.uri ?? null,
    },
    {
      onSave: () => saveRef.current?.(),
      saving,
    }
  );

  const roleLabel = useMemo(
    () => ROLE_OPTIONS.find((option) => option.value === form.role)?.label || 'Owner',
    [form.role]
  );
  const genderLabel = useMemo(
    () => GENDER_OPTIONS.find((option) => option.value === form.gender)?.label || 'Select gender',
    [form.gender]
  );
  const displayName = useMemo(() => {
    const name = [form.first_name, form.last_name].filter(Boolean).join(' ').trim();
    return name || form.username || 'Owner setup';
  }, [form.first_name, form.last_name, form.username]);
  const showAhpra = form.role === 'PHARMACIST' || Boolean(form.ahpra_number);
  const isAhpraVerified = form.ahpra_verified === true && (!ahpra.summary || ahpra.summary.state === 'ok');

  useEffect(() => {
    unsaved.markClean({ form, profilePhotoPreview, profilePhotoUri: null });
    // The owning read boundary remounts this form for each verified identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickImage = async () => {
    if (!isCurrent()) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!isCurrent()) return;
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Photo library access is required to upload a profile photo.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: imageMediaTypes,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (isCurrent() && !result.canceled && result.assets[0]) {
      setProfilePhotoAsset(result.assets[0]);
      setProfilePhotoPreview(result.assets[0].uri);
    }
  };

  // Saves only; the unsaved-changes dialog calls this and the guard does the navigating.
  const persist = async () => {
    if (!isCurrent()) return false;
    setError('');
    if (!form.first_name || !form.last_name || !form.username || !form.phone_number) {
      setError('Please complete first name, last name, username, and phone number.');
      return false;
    }
    if (form.role === 'PHARMACIST' && !form.ahpra_number) {
      setError('AHPRA number is required for Pharmacist role.');
      return false;
    }

    const payload = new FormData();
    payload.append('first_name', form.first_name);
    payload.append('last_name', form.last_name);
    payload.append('username', form.username);
    payload.append('phone_number', form.phone_number);
    payload.append('gender', form.gender);
    payload.append('role', form.role);
    payload.append('chain_pharmacy', String(form.chain_pharmacy));
    payload.append('number_of_pharmacies', String(form.chain_pharmacy ? Math.max(1, form.number_of_pharmacies) : 1));
    payload.append('ahpra_number', showAhpra ? form.ahpra_number : '');
    if (!isAhpraVerified) {
      payload.append('submitted_for_verification', 'true');
    }
    if (profilePhotoAsset?.uri) {
      payload.append('profile_photo', {
        uri: profilePhotoAsset.uri,
        name: profilePhotoAsset.fileName || `owner-profile-${Date.now()}.jpg`,
        type: profilePhotoAsset.mimeType || 'image/jpeg',
      } as any);
    }

    setSaving(true);
    try {
      await updateOnboardingForm('owner', payload);
      if (!isCurrent()) return false;
      setProfilePhotoAsset(null);
      // The save is done; a failed refresh must not report it as failed.
      try {
        await ahpra.refresh();
        if (isCurrent()) await refreshUser();
      } catch {}
      if (!isCurrent()) return false;
      // Last, right before the caller navigates: marking clean releases the save lock, so nothing may leave earlier.
      unsaved.markClean({
        form,
        profilePhotoPreview,
        profilePhotoUri: null,
      });
      return true;
    } catch (err: any) {
      if (isCurrent()) setError(err?.response?.data?.detail || err?.message || 'Failed to save owner profile detail.');
      return false;
    } finally {
      if (isCurrent()) setSaving(false);
    }
  };

  const leaveDetail = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/owner/profile');
  };

  const submit = async () => {
    if (!(await persist()) || !isCurrent()) return;
    if (standalone && onSuccessPath) {
      router.replace(onSuccessPath as any);
    } else {
      Alert.alert('Saved', 'Owner profile detail updated.');
      leaveDetail();
    }
  };

  useEffect(() => {
    saveRef.current = persist;
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {error ? <HelperText type="error">{error}</HelperText> : null}

        <Card style={styles.heroCard} mode="contained">
          <LinearGradient
            colors={colors.profileHero}
            locations={[0, 0.58, 1]}
            start={{ x: 0, y: 0.1 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradientHeader}
          >
            <View style={styles.heroContent}>
              <View style={styles.avatarWrapper}>
                {profilePhotoPreview ? (
                  <Avatar.Image size={76} source={{ uri: profilePhotoPreview }} style={styles.avatar} />
                ) : (
                  <Avatar.Text
                    size={76}
                    label={`${form.first_name?.[0] || ''}${form.last_name?.[0] || ''}`.toUpperCase() || 'Y'}
                    style={styles.avatar}
                    color={colors.accentText}
                  />
                )}
                <IconButton
                  icon="camera"
                  size={18}
                  style={styles.cameraButton}
                  iconColor={colors.accentText}
                  containerColor={colors.surfaceBg}
                  onPress={pickImage}
                />
              </View>
              <Text variant="headlineSmall" style={styles.name}>
                {displayName}
              </Text>
              <Text variant="bodyMedium" style={styles.email}>
                {user?.email}
              </Text>
              <View style={styles.roleBadge}>
                <Text variant="labelSmall" style={styles.roleText}>
                  {roleLabel.replace('_', ' ')}
                </Text>
              </View>
            </View>
          </LinearGradient>
        </Card>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text variant="headlineSmall" style={styles.title}>Complete Owner Setup</Text>
            <Text variant="bodyMedium" style={styles.subtitle}>
              Finish your owner profile before adding your pharmacy workspace.
            </Text>
          </View>

          <TextInput
            mode="outlined"
            label="First Name"
            accessibilityLabel="First Name"
            value={form.first_name}
            onChangeText={(value) => setForm((prev) => ({ ...prev, first_name: value }))}
            editable={!lockedNames.first}
            right={lockedNames.first ? <TextInput.Icon icon="lock-outline" /> : undefined}
            theme={inputTheme}
            style={styles.input}
          />
          {lockedNames.first ? <HelperText type="info">Locked after initial registration.</HelperText> : null}

          <TextInput
            mode="outlined"
            label="Last Name"
            accessibilityLabel="Last Name"
            value={form.last_name}
            onChangeText={(value) => setForm((prev) => ({ ...prev, last_name: value }))}
            editable={!lockedNames.last}
            right={lockedNames.last ? <TextInput.Icon icon="lock-outline" /> : undefined}
            theme={inputTheme}
            style={styles.input}
          />
          {lockedNames.last ? <HelperText type="info">Locked after initial registration.</HelperText> : null}

          <TextInput
            mode="outlined"
            label="Username"
            accessibilityLabel="Username"
            value={form.username}
            onChangeText={(value) => setForm((prev) => ({ ...prev, username: value }))}
            theme={inputTheme}
            style={styles.input}
          />

          <TextInput
            mode="outlined"
            label="Phone Number"
            accessibilityLabel="Phone Number"
            value={form.phone_number}
            onChangeText={(value) => setForm((prev) => ({ ...prev, phone_number: value }))}
            editable={!isMobileVerified}
            theme={inputTheme}
            style={styles.input}
          />
          <Chip
            mode="outlined"
            icon={isMobileVerified ? 'check-circle-outline' : 'clock-outline'}
            style={[
              styles.statusChipBase,
              isMobileVerified ? styles.successChip : styles.pendingChip,
            ]}
            textStyle={
              isMobileVerified ? styles.successChipText : styles.pendingChipText
            }
          >
            {isMobileVerified ? 'Mobile Verified' : 'Mobile Not Verified'}
          </Chip>

          <Menu
            visible={genderMenuVisible}
            onDismiss={() => setGenderMenuVisible(false)}
            anchor={
              <Button mode="outlined" onPress={() => setGenderMenuVisible(true)} style={styles.menuButton} textColor={colors.textStrong}>
                {genderLabel}
              </Button>
            }
          >
            {GENDER_OPTIONS.map((option) => (
              <Menu.Item
                key={option.value}
                title={option.label}
                onPress={() => {
                  setForm((prev) => ({ ...prev, gender: option.value }));
                  setGenderMenuVisible(false);
                }}
              />
            ))}
          </Menu>

          <View style={styles.switchRow}>
            <Text variant="bodyMedium" style={styles.switchLabel}>Do you have more than one pharmacy?</Text>
            <View style={{ flexDirection: 'row' }}>
              <Button
                mode={form.chain_pharmacy ? 'contained' : 'outlined'}
                onPress={() => setForm((prev) => ({ ...prev, chain_pharmacy: true }))}
                style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0, minWidth: 64 }}
                buttonColor={form.chain_pharmacy ? '#16a34a' : LIGHT_SURFACE}
                textColor={form.chain_pharmacy ? '#FFFFFF' : colors.textStrong}
                compact
              >
                Yes
              </Button>
              <Button
                mode={!form.chain_pharmacy ? 'contained' : 'outlined'}
                onPress={() => {
                  setForm((prev) => ({
                    ...prev,
                    chain_pharmacy: false,
                    number_of_pharmacies: 1,
                  }));
                }}
                style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, marginLeft: -1, minWidth: 64 }}
                buttonColor={!form.chain_pharmacy ? '#dc2626' : LIGHT_SURFACE}
                textColor={!form.chain_pharmacy ? '#FFFFFF' : colors.textStrong}
                compact
              >
                No
              </Button>
            </View>
          </View>

          {form.chain_pharmacy ? (
            <TextInput
              mode="outlined"
              label="Number of Pharmacies"
              accessibilityLabel="Number of Pharmacies"
              value={String(form.number_of_pharmacies || 1)}
              onChangeText={(value) => {
                const digits = value.replace(/\D/g, '');
                setForm((prev) => ({
                  ...prev,
                  number_of_pharmacies: Math.max(1, Number(digits || '1')),
                }));
              }}
              keyboardType="number-pad"
              theme={inputTheme}
              style={styles.input}
            />
          ) : null}

          <Menu
            visible={roleMenuVisible}
            onDismiss={() => setRoleMenuVisible(false)}
            anchor={
              <Button mode="outlined" onPress={() => setRoleMenuVisible(true)} style={styles.menuButton} textColor={colors.textStrong}>
                {roleLabel}
              </Button>
            }
          >
            {ROLE_OPTIONS.map((option) => (
              <Menu.Item
                key={option.value}
                title={option.label}
                onPress={() => {
                  setForm((prev) => ({ ...prev, role: option.value }));
                  setRoleMenuVisible(false);
                }}
              />
            ))}
          </Menu>

          <AhpraStatus submitLabel="Submit" />
          {showAhpra ? (
            <>
              <TextInput
                mode="outlined"
                label="AHPRA Number"
                accessibilityLabel="AHPRA Number"
                value={form.ahpra_number}
                onChangeText={(value) => setForm((prev) => ({ ...prev, ahpra_number: value }))}
                editable={!isAhpraVerified}
                theme={inputTheme}
                style={styles.input}
              />
              <HelperText type="info">{isAhpraVerified ? 'AHPRA number is locked after verification.' : AHPRA_CONSENT_TEXT}</HelperText>

              <TextInput
                mode="outlined"
                label="Years Since First Registration"
                accessibilityLabel="Years Since First Registration"
                value={form.ahpra_years_since_first_registration != null ? String(form.ahpra_years_since_first_registration) : ''}
                editable={false}
                theme={inputTheme}
                style={styles.input}
              />

              {!ahpra.summary && <Chip
                mode="outlined"
                icon={form.ahpra_verified === true ? 'check-circle-outline' : form.ahpra_verified === false ? 'close-circle-outline' : 'clock-outline'}
                style={[
                  styles.statusChipBase,
                  form.ahpra_verified === true ? styles.successChip : form.ahpra_verified === false ? styles.errorChip : styles.pendingChip
                ]}
                textStyle={
                  form.ahpra_verified === true ? styles.successChipText : form.ahpra_verified === false ? styles.errorChipText : styles.pendingChipText
                }
              >
                {form.ahpra_verified === true ? 'AHPRA Verified' : form.ahpra_verified === false ? 'AHPRA Not Verified' : 'AHPRA Pending'}
              </Chip>}
              {!ahpra.summary && form.ahpra_verification_note ? <HelperText type="info">{form.ahpra_verification_note}</HelperText> : null}
            </>
          ) : null}

          <View style={styles.actions}>
            <Button
              mode="outlined"
              onPress={() => {
                unsaved.confirmDiscard(() => {
                  if (standalone && onCancelPath) {
                    router.replace(onCancelPath as any);
                    return;
                  }
                  leaveDetail();
                });
              }}
              disabled={saving}
              textColor={colors.textStrong}
            >
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={() => void submit()}
              loading={saving}
              disabled={saving}
              buttonColor="#7C8CF8"
              textColor="#FFFFFF"
            >
              {saving ? 'Saving...' : standalone ? 'Continue' : 'Submit'}
            </Button>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: LIGHT_PAGE_BG,
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: LIGHT_PAGE_BG,
  },
  topBar: {
    backgroundColor: colors.surfaceBg,
    borderBottomWidth: 1,
    borderBottomColor: themed('#E5EAF3', colors.border),
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  logo: {
    width: 150,
    height: 36,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  heroCard: {
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 16,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: themed('#D6DCEF', colors.border),
    elevation: 0,
  },
  gradientHeader: {
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  heroContent: {
    alignItems: 'center',
    gap: 4,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatar: {
    backgroundColor: colors.surfaceBg,
    marginBottom: 6,
    borderWidth: 3,
    borderColor: colors.heroRing,
  },
  cameraButton: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    borderWidth: 1,
    borderColor: themed('#CBD5E1', colors.border),
  },
  name: {
    fontWeight: 'bold',
    color: themed('#0F172A', colors.textPrimary),
    marginBottom: 2,
    marginTop: 0,
  },
  email: {
    color: themed('#475569', colors.textSecondary),
    marginBottom: 6,
  },
  roleBadge: {
    backgroundColor: colors.heroGlass,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: 'rgba(109, 40, 217, 0.22)',
  },
  roleText: {
    color: themed('#5B21B6', colors.tone.violet.fg),
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: LIGHT_SURFACE,
    borderWidth: 1,
    borderColor: LIGHT_BORDER,
    borderRadius: 20,
    padding: 18,
    shadowColor: colors.accent,
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 3,
  },
  cardHeader: {
    marginBottom: 16,
  },
  title: {
    color: colors.textStrong,
    fontWeight: '800',
  },
  subtitle: {
    color: themed('#64748B', colors.textMuted),
    marginTop: 4,
  },
  input: {
    backgroundColor: LIGHT_SURFACE,
    marginBottom: 10,
  },
  statusChipBase: {
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  successChip: {
    borderColor: themed('#86EFAC', colors.border),
    backgroundColor: themed('#F0FDF4', colors.status.green.bg),
  },
  successChipText: {
    color: themed('#166534', colors.status.green.fg),
  },
  errorChip: {
    borderColor: themed('#FCA5A5', colors.border),
    backgroundColor: colors.dangerSoftBg,
  },
  errorChipText: {
    color: colors.dangerText,
  },
  pendingChip: {
    borderColor: themed('#FDBA74', colors.border),
    backgroundColor: themed('#FFF7ED', colors.status.amber.bg),
  },
  pendingChipText: {
    color: themed('#B45309', colors.status.amber.fg),
  },
  menuButton: {
    justifyContent: 'space-between',
    borderColor: LIGHT_BORDER,
    borderRadius: 12,
    backgroundColor: LIGHT_SURFACE,
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  switchLabel: {
    color: colors.textStrong,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
});
