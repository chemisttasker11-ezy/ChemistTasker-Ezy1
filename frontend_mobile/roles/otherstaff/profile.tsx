import AccountLifecyclePanel from '../shared/AccountLifecyclePanel';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View, Alert, Pressable } from 'react-native';
import { initialsOf } from '@/components/ui/InitialsAvatar';
import { openWebPage } from '@/features/explore/webLinks';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Avatar,
  Button,
  Card,
  Divider,
  List,
  Surface,
  Text,
  IconButton,
} from 'react-native-paper';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useAuth } from '../../context/AuthContext';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { ProfileVerificationCard } from '../shared/skills/ProfileVerificationCard';
import { ContentState } from '@/components/ui/ContentState';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

export default function OtherStaffProfileScreen() {
  const { user, identityGeneration, isLoading } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || !user || user.role !== 'OTHER_STAFF' || identityGeneration !== generation) {
    return <ContentState kind="loading" title="Loading your profile…" />;
  }
  return <ScopedProfile key={`${generation}:${user.id ?? user.username}`} generation={generation} />;
}

function ScopedProfile({ generation }: { generation: number }) {
  const router = useRouter();
  const { user, refreshUser, updateUserProfilePhoto } = useAuth();
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const profilePhoto = previewPhoto || user?.profile_photo || user?.profile_photo_url || (user as any)?.profilePhoto;
  // Same name the header avatar uses; seeded and invited accounts often have no username.
  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const ownsScope = () => mounted.current && getSessionGeneration() === generation;
  const [uploading, setUploading] = useState(false);
  const appVersion = typeof Constants?.expoConfig?.version === 'string' ? Constants.expoConfig.version : '';
  const imageMediaTypes = (ImagePicker as any).MediaType?.Images ?? ImagePicker.MediaTypeOptions.Images;
  const menuItems = [
    { title: 'Profile QR', description: 'Share your profile or scan a pharmacy code', icon: 'qrcode-scan', route: '/profile/network' },
    { title: 'Location attendance', description: 'Optional clock-in and clock-out for eligible confirmed shifts', icon: 'map-marker-check-outline', route: '/attendance/location' },
    { title: 'Attendance PIN', description: 'Set a terminal PIN for each pharmacy', icon: 'dialpad', route: '/attendance-pin' },
    { title: 'My Hours', description: 'Review captured and approved hours', icon: 'clock-outline', route: '/my-hours' },
    { title: 'My Roster', description: 'View assigned shifts and request cover', icon: 'calendar-week', route: '/my-roster' },
    { title: 'My Leave', description: 'Request full or partial-day leave', icon: 'calendar-clock', route: '/my-leave' },
    { title: 'Basic Info', description: 'Personal and contact details', icon: 'account-edit-outline', route: '/otherstaff/profile-basic-info' },
    { title: 'Photo ID', description: 'Optional · earns the Photo ID badge', icon: 'card-account-details-outline', route: '/otherstaff/profile-identity' },
    { title: 'Role & qualifications', description: 'Your role, award level and optional certificates', icon: 'file-certificate-outline', route: '/otherstaff/profile-regulatory' },
    { title: 'Skills & software', description: 'What you have done on the job', icon: 'star-outline', route: '/otherstaff/profile-skills' },
    { title: 'How you get paid', description: 'ABN or TFN, bank account and super', icon: 'cash-multiple', route: '/otherstaff/profile-payment' },
    { title: 'References', description: 'Optional · earns the References badge', icon: 'account-group-outline', route: '/otherstaff/profile-referees' },
    { title: 'Bio', description: 'Short bio and resume', icon: 'file-account-outline', route: '/otherstaff/profile-bio' },
    { title: 'App preferences', description: 'Notifications and communication settings', icon: 'cog-outline', route: '/app-preferences' },
  ];

  const uploadProfilePhoto = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset?.uri || !ownsScope()) return;
    const filename = asset.fileName || `profile-photo-${Date.now()}.jpg`;
    const type = asset.mimeType || 'image/jpeg';
    const formData = new FormData();
    formData.append('profile_photo', {
      uri: asset.uri,
      name: filename,
      type,
    } as any);

    setUploading(true);
    try {
      const updated: any = await updateOnboardingForm('other_staff', formData);
      if (!ownsScope()) return;
      const newUrl = updated?.profile_photo_url || updated?.profile_photo || null;
      if (newUrl) await updateUserProfilePhoto(newUrl);
      if (ownsScope()) await refreshUser();
    } catch {
      if (ownsScope()) Alert.alert('Upload failed', 'We couldn’t update your photo. Try again.');
    } finally {
      if (ownsScope()) {
        setPreviewPhoto(null);
        setUploading(false);
      }
    }
  };

  const pickImage = async () => {
    if (!ownsScope() || uploading) return;
    Alert.alert(
      'Update Profile Photo',
      'Choose an option',
      [
        {
          text: 'Take Photo',
          onPress: async () => {
            if (!ownsScope()) return;
            const { status } = await ImagePicker.requestCameraPermissionsAsync();
            if (!ownsScope()) return;
            if (status !== 'granted') {
              Alert.alert('Permission needed', 'Camera access is required');
              return;
            }
            const result = await ImagePicker.launchCameraAsync({
              mediaTypes: imageMediaTypes,
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.8,
            });
            if (ownsScope() && !result.canceled && result.assets[0]) {
              setPreviewPhoto(result.assets[0].uri);
              await uploadProfilePhoto(result.assets[0]);
            }
          },
        },
        {
          text: 'Choose from Library',
          onPress: async () => {
            if (!ownsScope()) return;
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!ownsScope()) return;
            if (status !== 'granted') {
              Alert.alert('Permission needed', 'Photo library access is required');
              return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: imageMediaTypes,
              allowsEditing: true,
              aspect: [1, 1],
              quality: 0.8,
            });
            if (ownsScope() && !result.canceled && result.assets[0]) {
              setPreviewPhoto(result.assets[0].uri);
              await uploadProfilePhoto(result.assets[0]);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };


  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={styles.header}>
          <Text variant="headlineMedium" style={styles.headerTitle}>Profile</Text>
        </View>

        <Card style={styles.profileCard}>
          <LinearGradient
            colors={colors.profileHero}
            locations={[0, 0.58, 1]}
            start={{ x: 0, y: 0.1 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradientHeader}
          >
            {/* The whole avatar opens the picker: the camera badge alone is too small to hit. */}
            <Pressable onPress={pickImage} disabled={uploading} accessible={false} style={styles.avatarContainer}>
              {profilePhoto ? (
                <Avatar.Image size={72} source={{ uri: profilePhoto }} style={styles.avatar} />
              ) : (
                <Avatar.Text
                  size={72}
                  label={initialsOf(displayName || user?.email || '')}
                  style={styles.avatar}
                  color={colors.accentText}
                />
              )}
              <IconButton
                icon="camera"
                size={18}
                iconColor={colors.accentText}
                containerColor={colors.surfaceBg}
                style={styles.cameraButton}
                accessibilityLabel="Change profile photo"
                onPress={pickImage}
                disabled={uploading}
              />
            </Pressable>
            <Text variant="headlineSmall" style={styles.name}>
              {displayName || 'Pharmacy team member'}
            </Text>
            <Text variant="bodyMedium" style={styles.email}>
              {user?.email || ''}
            </Text>
            <View style={styles.roleChip}>
              <Text variant="labelSmall" style={styles.roleText}>PHARMACY TEAM</Text>
            </View>
          </LinearGradient>
        </Card>

        <Button mode="outlined" icon="qrcode" accessibilityLabel="Show my public worker QR" onPress={() => router.push('/share/worker' as any)} style={{ marginHorizontal: 16, marginVertical: 8 }}>
          Public worker QR
        </Button>
        <ProfileVerificationCard roleKey="otherstaff" routes={{ mobile: '/mobile-verify?source=profile', ahpra: '/otherstaff/profile-regulatory', role: '/otherstaff/profile-regulatory', gov_id: '/otherstaff/profile-identity', referees: '/otherstaff/profile-referees' }} />

        <View style={styles.menuContainer}>
          {menuItems.map((item, index) => (
            <Card key={index} style={styles.menuCard} onPress={() => router.push(item.route as any)}>
              <Card.Content style={styles.menuContent}>
                <View style={styles.menuIcon}>
                  <IconButton icon={item.icon} size={24} iconColor={colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium" style={styles.menuTitle}>{item.title}</Text>
                  <Text variant="bodySmall" style={styles.menuDesc}>{item.description}</Text>
                </View>
                <IconButton icon="chevron-right" size={24} iconColor={colors.textFaint} />
              </Card.Content>
            </Card>
          ))}
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>
            Support
          </Text>
          <Surface style={styles.listSurface} elevation={0}>
            <List.Item
              title="Contact Us"
              left={(props) => <List.Icon {...props} icon="message-text-outline" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/contact' as any)}
            />
            <Divider />
            <List.Item
              title="Terms of Service"
              left={(props) => <List.Icon {...props} icon="file-document" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => openWebPage('/terms-of-service').catch(() => Alert.alert('Website unavailable', 'Please try again.'))}
            />
            <Divider />
            <List.Item
              title="Privacy Policy"
              left={(props) => <List.Icon {...props} icon="shield-check" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => openWebPage('/privacy-policy').catch(() => Alert.alert('Website unavailable', 'Please try again.'))}
            />
          </Surface>
        </View>

        <View style={styles.deleteContainer}>
          <AccountLifecyclePanel />
          <Text variant="bodySmall" style={styles.versionText}>
            Version {appVersion || 'N/A'}
          </Text>
        </View>
      </ScrollView>


    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  headerTitle: {
    fontWeight: 'bold',
    color: colors.textStrong,
  },
  profileCard: {
    marginHorizontal: 20,
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: themed('#D6DCEF', colors.border),
    elevation: 0,
  },
  gradientHeader: {
    paddingVertical: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  avatarContainer: {
    position: 'relative',
  },
  avatar: {
    backgroundColor: colors.surfaceBg,
    borderWidth: 3,
    borderColor: colors.heroRing,
  },
  cameraButton: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    margin: 0,
    borderWidth: 1,
    borderColor: themed('#CBD5E1', colors.border),
  },
  name: { color: themed('#0F172A', colors.textPrimary), fontWeight: 'bold', marginTop: 12 },
  email: { color: themed('#475569', colors.textSecondary), marginTop: 4 },
  roleChip: {
    backgroundColor: colors.heroGlass,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: 'rgba(109, 40, 217, 0.22)',
  },
  roleText: {
    color: themed('#5B21B6', colors.tone.violet.fg),
    fontWeight: '600',
  },
  section: { paddingHorizontal: 16, marginTop: 16 },
  menuContainer: { paddingHorizontal: 16, gap: 10, marginTop: 8 },
  menuCard: { backgroundColor: colors.surfaceBg, borderRadius: 16, elevation: 0, borderWidth: 1, borderColor: colors.divider },
  menuContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8, gap: 8 },
  menuIcon: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.accentSoftBg, justifyContent: 'center', alignItems: 'center' },
  menuTitle: { fontWeight: '600', color: colors.textStrong },
  menuDesc: { color: colors.textSubtle, marginTop: 2 },
  sectionTitle: {
    color: colors.textSubtle,
    marginBottom: 8,
    marginLeft: 4,
    fontWeight: '600',
  },
  listSurface: {
    backgroundColor: colors.surfaceBg,
    borderRadius: 12,
    overflow: 'hidden',
  },
  deleteContainer: {
    paddingHorizontal: 16,
    marginTop: 24,
  },
  deleteButton: {
    borderColor: themed('#FEE2E2', colors.border),
    backgroundColor: colors.dangerSoftBg,
  },
  deleteDescription: {
    color: colors.textFaint,
    marginBottom: 12,
    textAlign: 'center',
  },
  versionText: {
    textAlign: 'center',
    color: colors.textFaint,
    marginTop: 8,
  },
});
