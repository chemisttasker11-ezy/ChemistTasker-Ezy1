import AccountLifecyclePanel from '../shared/AccountLifecyclePanel';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { View, StyleSheet, ScrollView, Alert, Pressable } from 'react-native';
import { initialsOf } from '@/components/ui/InitialsAvatar';
import { openWebPage } from '@/features/explore/webLinks';
import { Card, Text, Button, Divider, Avatar, IconButton, List, Surface, Switch } from 'react-native-paper';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { updateOnboardingForm } from '@chemisttasker/shared-core';
import { ProfileVerificationCard } from '../shared/skills/ProfileVerificationCard';
import { ContentState } from '@/components/ui/ContentState';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { colors, themed } from '@/constants/tokens';

export default function PharmacistProfileScreen() {
  const { user, identityGeneration, isLoading } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || !user || user.role !== 'PHARMACIST' || identityGeneration !== generation) {
    return <ContentState kind="loading" title="Loading your profile…" />;
  }
  return <ScopedProfile key={`${generation}:${user.id ?? user.username}`} generation={generation} />;
}

function ScopedProfile({ generation }: { generation: number }) {
  const { user, refreshUser, updateUserProfilePhoto } = useAuth();
  const router = useRouter();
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
      const updated: any = await updateOnboardingForm('pharmacist', formData);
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

  const menuItems = [
    { title: 'Profile QR', description: 'Share your profile with a pharmacy or scan its code', icon: 'qrcode-scan', route: '/profile/network' },
    { title: 'Location attendance', description: 'Optional clock-in and clock-out for confirmed locum shifts', icon: 'map-marker-check-outline', route: '/attendance/location' },
    { title: 'Attendance PIN', description: 'Set a terminal PIN for each pharmacy', icon: 'dialpad', route: '/attendance-pin' },
    { title: 'My Hours', description: 'Review captured and approved hours', icon: 'clock-outline', route: '/my-hours' },
    { title: 'My Roster', description: 'View assigned shifts and request cover', icon: 'calendar-week', route: '/my-roster' },
    { title: 'My Leave', description: 'Request full or partial-day leave', icon: 'calendar-clock', route: '/my-leave' },
    {
      title: 'Basic Info',
      description: 'Name, phone, address, and AHPRA details',
      icon: 'account-edit-outline',
      route: '/pharmacist/profile-basic-info',
    },
    {
      title: 'Photo ID',
      description: 'Optional · earns the Photo ID badge',
      icon: 'card-account-details-outline',
      route: '/pharmacist/profile-identity',
    },
    {
      title: 'Skills',
      description: 'Clinical services, software and certificates',
      icon: 'star-outline',
      route: '/pharmacist/profile-skills',
    },
    {
      title: 'How you get paid',
      description: 'ABN or TFN, bank account and super',
      icon: 'cash-multiple',
      route: '/pharmacist/profile-payment',
    },
    {
      title: 'References',
      description: 'Optional · earns the References badge',
      icon: 'account-group-outline',
      route: '/pharmacist/profile-referees',
    },
    {
      title: 'Rate',
      description: 'Set weekday, weekend and special rates',
      icon: 'calculator-variant-outline',
      route: '/pharmacist/profile-rate',
    },
    {
      title: 'Bio',
      description: 'Short bio and resume',
      icon: 'file-account-outline',
      route: '/pharmacist/profile-bio',
    },
  ];

  const preferencesItems = [
    {
      title: 'Notifications',
      icon: 'bell-outline',
      onPress: () => router.push('/notifications' as any),
    },
    {
      title: 'App preferences',
      icon: 'cog',
      onPress: () => router.push('/app-preferences' as any),
    },
  ];

  const supportItems = [
    {
      title: 'Contact Us',
      icon: 'message-text-outline',
      onPress: () => router.push('/contact' as any),
    },
    {
      title: 'Terms of Service',
      icon: 'file-document',
      onPress: () => {
        openWebPage('/terms-of-service').catch(() => Alert.alert('Website unavailable', 'Please try again.'));
      },
    },
    {
      title: 'Privacy Policy',
      icon: 'shield-check',
      onPress: () => {
        openWebPage('/privacy-policy').catch(() => Alert.alert('Website unavailable', 'Please try again.'));
      },
    },
  ];


  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={styles.header}>
          <Text variant="headlineMedium" style={styles.headerTitle}>Profile</Text>
        </View>

        <Card style={styles.profileCard}>
          <LinearGradient
            colors={[colors.persona.pharmacist.softBg, colors.persona.owner.softBg, colors.persona.pharmacist.softBg]}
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
            <Text variant="headlineSmall" style={styles.userName}>{displayName || 'Pharmacist'}</Text>
            <Text variant="bodyMedium" style={styles.userEmail}>{user?.email || 'email@example.com'}</Text>
            <View style={styles.roleChip}>
              <Text variant="labelSmall" style={styles.roleText}>{(user?.role || 'PHARMACIST').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())}</Text>
            </View>
          </LinearGradient>
        </Card>

        <Button mode="outlined" icon="qrcode" accessibilityLabel="Show my public worker QR" onPress={() => router.push('/share/worker' as any)} style={{ marginHorizontal: 16, marginVertical: 8 }}>
          Public worker QR
        </Button>
        <Text style={{ marginHorizontal: 16, marginBottom: 16, color: colors.textSecondary }}>Share a public worker code for a pharmacy to scan.</Text>
        <ProfileVerificationCard roleKey="pharmacist" role="PHARMACIST" routes={{ mobile: '/mobile-verify?source=profile', ahpra: '/pharmacist/profile-basic-info', gov_id: '/pharmacist/profile-identity', referees: '/pharmacist/profile-referees' }} />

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

        <View style={styles.sectionBlock}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Preferences</Text>
          <Surface style={styles.listSurface} elevation={0}>
            {preferencesItems.map((item, idx) => (
              <List.Item
                key={`${item.title}-${idx}`}
                title={item.title}
                left={(props) => <List.Icon {...props} icon={item.icon} />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                onPress={item.onPress}
              />
            ))}
          </Surface>
        </View>

        <View style={styles.sectionBlock}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Support</Text>
          <Surface style={styles.listSurface} elevation={0}>
            {supportItems.map((item, idx) => (
              <List.Item
                key={`${item.title}-${idx}`}
                title={item.title}
                left={(props) => <List.Icon {...props} icon={item.icon} />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                onPress={item.onPress}
              />
            ))}
          </Surface>
        </View>

        <AccountLifecyclePanel />
        <Text variant="bodySmall" style={styles.versionText}>
          Version {appVersion || 'N/A'}
        </Text>

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
  },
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
    bottom: -12,
    right: -16,
    margin: 0,
    borderWidth: 1,
    borderColor: themed('#CBD5E1', colors.border),
  },
  userName: {
    color: themed('#0F172A', colors.textPrimary),
    fontWeight: 'bold',
    marginTop: 12,
  },
  userEmail: {
    color: themed('#475569', colors.textSecondary),
    marginTop: 4,
  },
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
  menuContainer: {
    paddingHorizontal: 20,
    gap: 12,
  },
  menuCard: {
    backgroundColor: colors.surfaceBg,
    borderRadius: 16,
    elevation: 0,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  menuContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 8,
  },
  menuIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: colors.accentSoftBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuTitle: {
    fontWeight: '600',
    color: colors.textStrong,
  },
  menuDesc: {
    color: colors.textSubtle,
    marginTop: 2,
  },
  sectionBlock: {
    paddingHorizontal: 20,
    marginTop: 16,
  },
  sectionTitle: {
    color: colors.textSubtle,
    marginBottom: 8,
    fontWeight: '600',
  },
  listSurface: {
    backgroundColor: colors.surfaceBg,
    borderRadius: 12,
    overflow: 'hidden',
  },
  logoutButton: {
    marginHorizontal: 20,
    marginTop: 32,
    borderColor: themed('#FCA5A5', colors.border),
    borderRadius: 12,
    backgroundColor: colors.dangerSoftBg,
  },
  deleteDescription: {
    marginHorizontal: 20,
    marginTop: 8,
    color: colors.textFaint,
  },
  versionText: {
    textAlign: 'center',
    color: colors.textFaint,
    marginTop: 8,
    marginBottom: 4,
  },
});
