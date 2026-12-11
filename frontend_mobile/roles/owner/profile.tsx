import AccountLifecyclePanel from '../shared/AccountLifecyclePanel';
import { createFriendPillReferralService } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';
import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Alert, Share } from 'react-native';
import { openWebPage } from '@/features/explore/webLinks';
import { ScalePressable } from '@/components/ui';
import { Text, Avatar, List, Button, Surface, Divider, Icon, IconButton, Card } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useAuth } from '../../context/AuthContext';
import { getOnboarding, updateOnboardingForm, getCurrentSubscription } from '@chemisttasker/shared-core';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { OwnerProfileReadBoundary, confirmedOwnerProfile, type OwnerProfileRead } from './OwnerProfileReadBoundary';
import { colors, themed } from '@/constants/tokens';

export default function OwnerProfileScreen() {
  return <OwnerProfileReadBoundary>
    {(data, isCurrent) => <OwnerProfileContent initialProfile={data} isCurrent={isCurrent} />}
  </OwnerProfileReadBoundary>;
}

function OwnerProfileContent({ initialProfile, isCurrent }: { initialProfile: OwnerProfileRead; isCurrent: () => boolean }) {
  const router = useRouter();
  const { user, refreshUser, updateUserProfilePhoto } = useAuth();
  const [profile, setProfile] = useState(initialProfile);
  const [profilePhoto, setProfilePhoto] = useState(initialProfile.profile_photo_url || initialProfile.profile_photo || null);
  const [uploading, setUploading] = useState(false);
  const [referralLoading, setReferralLoading] = useState(false);
  const referralLifetime = useRef(0);
  useEffect(() => () => { referralLifetime.current += 1; }, []);
  const [subscriptionSummary, setSubscriptionSummary] = useState<{
    active: boolean;
    status: string;
    staffCount: number;
    extraSeatCount: number;
  } | null>(null);
  const appVersion = typeof Constants?.expoConfig?.version === 'string' ? Constants.expoConfig.version : '';
  const webBaseUrl = 'https://www.chemisttasker.com.au';
  const imageMediaTypes = (ImagePicker as any).MediaType?.Images ?? ImagePicker.MediaTypeOptions.Images;
  const menuItems = [
    { title: 'Profile QR', description: 'Share your pharmacies or invite a worker by QR', icon: 'qrcode-scan', route: '/profile/network' },
    {
      title: 'Owner details',
      description: 'Update your owner details',
      icon: 'account-edit-outline',
      route: '/owner/profile-detail',
    }
  ];

  useEffect(() => {
    let active = true;
    getCurrentSubscription()
      .then((data) => {
        if (!active || !isCurrent()) return;
        setSubscriptionSummary({
          active: !!data?.active,
          status: data?.status || 'inactive',
          staffCount: data?.staffCount ?? 5,
          extraSeatCount: data?.extraSeatCount ?? 0,
        });
      })
      .catch(() => { if (active && isCurrent()) setSubscriptionSummary(null); });
    return () => { active = false; };
    // The read boundary remounts this content on every account/session change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadProfilePhoto = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset?.uri || !isCurrent()) return;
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
      const updated: any = await updateOnboardingForm('owner', formData);
      if (!isCurrent()) return;
      const newUrl = updated?.profile_photo_url || updated?.profile_photo || null;
      if (newUrl) {
        setProfilePhoto(newUrl);
        await updateUserProfilePhoto(newUrl);
      }
      if (!isCurrent()) return;
      await refreshUser();
      if (!isCurrent()) return;
      const fresh = await getOnboarding('owner').catch(() => null);
      if (isCurrent() && confirmedOwnerProfile(fresh)) {
        setProfile(fresh);
        setProfilePhoto(fresh.profile_photo_url || fresh.profile_photo || null);
      }
    } catch (err: any) {
      if (isCurrent()) Alert.alert('Upload failed', err?.message || 'Failed to upload profile photo.');
    } finally {
      if (isCurrent()) setUploading(false);
    }
  };

  const pickImage = async () => {
    if (!isCurrent() || uploading) return;
    Alert.alert('Update Profile Photo', 'Choose an option', [
      {
        text: 'Take Photo',
        onPress: async () => {
          const { status } = await ImagePicker.requestCameraPermissionsAsync();
          if (!isCurrent()) return;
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
          if (isCurrent() && !result.canceled && result.assets[0]) {
            setProfilePhoto(result.assets[0].uri);
            await uploadProfilePhoto(result.assets[0]);
          }
        },
      },
      {
        text: 'Choose from Library',
        onPress: async () => {
          const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!isCurrent()) return;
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
          if (isCurrent() && !result.canceled && result.assets[0]) {
            setProfilePhoto(result.assets[0].uri);
            await uploadProfilePhoto(result.assets[0]);
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const shareFriendReferral = async () => {
    const lifetime = referralLifetime.current;
    const sessionGeneration = getSessionGeneration();
    const current = () => referralLifetime.current === lifetime && sessionGeneration === getSessionGeneration();
    setReferralLoading(true);
    try {
      const data = await createFriendPillReferralService({});
      if (!current()) return;
      const code = data?.referral_code;
      if (!code) throw new Error('Referral code was not returned.');
      const baseUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim() || webBaseUrl;
      const url = `${baseUrl.replace(/\/+$/, '')}/register?referral_code=${encodeURIComponent(code)}`;
      await Share.share({ message: url, url });
    } catch (err: any) {
      if (current()) Alert.alert('Referral failed', err?.response?.data?.detail || err?.message || 'Failed to create referral link.');
    } finally {
      if (current()) setReferralLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView style={styles.scrollView}>
        {/* Header Profile Section */}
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
                {profilePhoto ? (
                  <Avatar.Image size={76} source={{ uri: profilePhoto }} style={styles.avatar} />
                ) : (
                  <Avatar.Text
                    size={76}
                    label={`${profile?.first_name?.[0] || ''}${profile?.last_name?.[0] || ''}`}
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
                {profile?.first_name} {profile?.last_name}
              </Text>
              <Text variant="bodyMedium" style={styles.email}>
                {profile.email ?? user?.email}
              </Text>
              <View style={styles.roleBadge}>
                <Text variant="labelSmall" style={styles.roleText}>
                  {profile?.role?.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())}
                </Text>
              </View>
            </View>
          </LinearGradient>
        </Card>

        <View style={styles.menuContainer}>
          {menuItems.map(item => (
            <ScalePressable
              key={item.route}
              static
              accessibilityLabel={item.title}
              accessibilityHint={item.description}
              onPress={() => router.push(item.route as any)}
            >
              <Card style={styles.menuCard}>
                <Card.Content style={styles.menuContent}>
                  <View style={styles.menuIcon} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Icon source={item.icon} size={24} color={colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleMedium" style={styles.menuTitle}>{item.title}</Text>
                    <Text variant="bodySmall" style={styles.menuDesc}>{item.description}</Text>
                  </View>
                  <View style={styles.menuChevron} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Icon source="chevron-right" size={24} color={colors.textFaint} />
                  </View>
                </Card.Content>
              </Card>
            </ScalePressable>
          ))}
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Preferences</Text>
          <Surface style={styles.listSurface} elevation={0}>
            <List.Item
              title="Notifications"
              left={props => <List.Icon {...props} icon="bell" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/notifications' as any)}
            />
            <Divider />
            <List.Item
              title="App preferences"
              left={props => <List.Icon {...props} icon="cog" />}
              right={props => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/app-preferences' as any)}
            />
          </Surface>
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Support</Text>
          <Surface style={styles.listSurface} elevation={0}>
            <List.Item
              title="Contact Us"
              left={props => <List.Icon {...props} icon="message-text-outline" />}
              right={props => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/contact' as any)}
            />
            <Divider />
            <List.Item
              title="Terms of Service"
              titleNumberOfLines={2}
              left={props => <List.Icon {...props} icon="file-document" />}
              right={props => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => {
                openWebPage('/terms-of-service').catch(() => Alert.alert('Website unavailable', 'Please try again.'));
              }}
            />
            <Divider />
            <List.Item
              title="Privacy Policy"
              titleNumberOfLines={2}
              left={props => <List.Icon {...props} icon="shield-check" />}
              right={props => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => {
                openWebPage('/privacy-policy').catch(() => Alert.alert('Website unavailable', 'Please try again.'));
              }}
            />
          </Surface>
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Rewards</Text>
          <Card style={styles.menuCard} onPress={shareFriendReferral}>
            <Card.Content style={styles.menuContent}>
              <View style={styles.menuIcon}>
                <IconButton icon="account-plus-outline" size={24} iconColor={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="titleMedium" style={styles.menuTitle}>Refer a colleague </Text>
                <Text variant="bodySmall" style={styles.menuDesc}>
                  Share a referral link and earn pills when they register.
                </Text>
              </View>
              <IconButton icon={referralLoading ? 'progress-clock' : 'share-variant'} size={24} iconColor={colors.textFaint} />
            </Card.Content>
          </Card>
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Billing</Text>
          <Card style={styles.menuCard} onPress={() => router.push('/owner/subscription-seats' as any)}>
            <Card.Content style={styles.menuContent}>
              <View style={styles.menuIcon}>
                <IconButton icon="credit-card-outline" size={24} iconColor={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="titleMedium" style={styles.menuTitle}>Subscription and seats</Text>
                <Text variant="bodySmall" style={styles.menuDesc}>
                  {subscriptionSummary?.active
                    ? `Active with ${subscriptionSummary.staffCount} seats (${subscriptionSummary.extraSeatCount} extra).`
                    : subscriptionSummary ? 'Open subscription first, then manage extra seats here.' : 'View subscription and seats.'}
                </Text>
              </View>
              <IconButton icon="chevron-right" size={24} iconColor={colors.textFaint} />
            </Card.Content>
          </Card>
        </View>

        <View style={styles.logoutContainer}>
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
  container: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollView: {
    flex: 1,
  },
  heroCard: {
    marginHorizontal: 16,
    marginTop: 10,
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
  },
  section: {
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  sectionTitle: {
    color: colors.textSubtle,
    marginBottom: 8,
    marginLeft: 4,
    fontWeight: '600',
  },
  menuContainer: {
    paddingHorizontal: 16,
    gap: 12,
    marginBottom: 24,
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
  menuChevron: { width: 52, alignItems: 'center' },
  menuTitle: {
    fontWeight: '600',
    color: colors.textStrong,
  },
  menuDesc: {
    color: colors.textSubtle,
    marginTop: 2,
  },
  listSurface: {
    backgroundColor: colors.surfaceBg,
    borderRadius: 12,
    overflow: 'hidden',
  },
  logoutContainer: {
    padding: 16,
    paddingBottom: 40,
    alignItems: 'center',
  },
  logoutButton: {
    borderColor: themed('#FEE2E2', colors.border),
    backgroundColor: colors.dangerSoftBg,
    width: '100%',
    marginBottom: 16,
  },
  deleteDescription: {
    color: colors.textFaint,
    marginBottom: 12,
    textAlign: 'center',
  },
  versionText: {
    color: colors.textFaint,
  },
});
