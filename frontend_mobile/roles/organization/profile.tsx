import AccountLifecyclePanel from '../shared/AccountLifecyclePanel';
import { createFriendPillReferralService, fetchPillBalanceService, getOrganizationMembership } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, ScrollView, Share, StyleSheet, View } from 'react-native';
import { openWebPage } from '@/features/explore/webLinks';
import {
  Avatar,
  Button,
  Card,
  Divider,
  IconButton,
  List,
  Surface,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { orgCapabilities } from '@/roles/shared/dashboard/ManagerHome';
import OrganizationBillingScreen from './billing';
import RegionalEscalationPolicy from '../shared/pharmacies/RegionalEscalationPolicy';
import { colors, themed } from '@/constants/tokens';

const webBaseUrl = 'https://www.chemisttasker.com.au';

type PillSummary =
  | { key: string; status: 'loading' | 'unavailable' }
  | { key: string; status: 'ready'; balance: number; postingCost: number };

const getOrganizationName = (user: any) => {
  const memberships = Array.isArray(user?.memberships) ? user.memberships : [];
  const orgMembership = memberships.find((membership: any) => membership?.organization_name || membership?.organizationName);
  return (
    orgMembership?.organization_name ||
    orgMembership?.organizationName ||
    user?.organization_name ||
    user?.organizationName ||
    user?.username ||
    'Organization'
  );
};

export default function OrganizationProfileScreen() {
  const router = useRouter();
  const { billing } = useLocalSearchParams<{ billing?: string }>();
  const { user, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const can = orgCapabilities(user);
  const membership = getOrganizationMembership(user);
  const canManageBilling = membership?.role === 'ORG_ADMIN';
  const pillKey = billing !== '1' && user?.id != null && membership && generation === identityGeneration
    ? JSON.stringify([generation, user.id, membership.organization_id, membership.role])
    : null;
  const activePillKey = useRef(pillKey);
  activePillKey.current = pillKey;
  const [referralLoading, setReferralLoading] = useState(false);
  const referralLifetime = useRef(0);
  useEffect(() => () => { referralLifetime.current += 1; }, []);
  const [pillRead, setPillRead] = useState<PillSummary | null>(null);
  const [pillAttempt, setPillAttempt] = useState(0);
  const pillSummary = pillKey && pillRead?.key === pillKey ? pillRead : null;
  const pillStatus = pillSummary?.status ?? (pillKey ? 'loading' : 'unavailable');

  const appVersion = typeof Constants?.expoConfig?.version === 'string' ? Constants.expoConfig.version : '';
  const organizationName = useMemo(() => getOrganizationName(user), [user]);
  const profilePhoto =
    (user as any)?.profile_photo ||
    (user as any)?.profile_photo_url ||
    (user as any)?.profilePhoto ||
    null;
  const displayEmail = user?.email || '';
  const initials = organizationName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join('')
    .toUpperCase() || 'O';

  useEffect(() => {
    if (!pillKey) return;
    let mounted = true;
    const current = () => mounted && activePillKey.current === pillKey && getSessionGeneration() === generation;
    setPillRead({ key: pillKey, status: 'loading' });
    fetchPillBalanceService()
      .then((data) => {
        if (!current()) return;
        if (Number.isFinite(data?.balance) && Number.isFinite(data?.shift_post_cost)) {
          setPillRead({ key: pillKey, status: 'ready', balance: data.balance, postingCost: data.shift_post_cost });
        } else {
          setPillRead({ key: pillKey, status: 'unavailable' });
        }
      })
      .catch(() => {
        if (current()) setPillRead({ key: pillKey, status: 'unavailable' });
      });
    return () => { mounted = false; };
  }, [generation, pillAttempt, pillKey]);

  const retryPills = () => {
    if (!pillKey || activePillKey.current !== pillKey || getSessionGeneration() !== generation) return;
    setPillRead({ key: pillKey, status: 'loading' });
    setPillAttempt((attempt) => attempt + 1);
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

  const menuItems = [
    { title: 'Profile QR', description: 'Connect workers with pharmacies you can manage', icon: 'qrcode-scan', route: '/profile/network', visible: can.pharmacies },
    {
      title: 'Invite Staff',
      description: 'Manage organization members, roles, and pharmacy access',
      icon: 'account-plus-outline',
      route: '/organization/invite',
      visible: can.invite,
    },
    {
      title: 'Manage Pharmacies',
      description: 'Open organization pharmacies and store-level teams',
      icon: 'store-outline',
      route: '/organization/pharmacies',
      visible: can.pharmacies,
    },
    {
      title: 'Pill Rewards',
      description: pillSummary?.status === 'ready' ? `${pillSummary.balance} pills available`
        : pillStatus === 'loading' ? 'Checking pill balance…' : 'Pill balance unavailable',
      icon: 'pill',
      route: '/organization/pills',
      visible: true,
    },
  ].filter((item) => item.visible);

  if (billing === '1') return <OrganizationBillingScreen />;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView style={styles.scrollView}>
        {getOrganizationMembership(user)?.organization_id && ['ORG_ADMIN', 'CHIEF_ADMIN'].includes(getOrganizationMembership(user)?.role || '') &&
          <RegionalEscalationPolicy key={`${user?.id}:${getOrganizationMembership(user)?.organization_id}`} organizationId={Number(getOrganizationMembership(user)?.organization_id)} />}
        <Card style={styles.heroCard} mode="contained">
          <LinearGradient
            colors={colors.profileHero}
            locations={[0, 0.58, 1]}
            start={{ x: 0, y: 0.1 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradientHeader}
          >
            <View style={styles.heroContent}>
              {profilePhoto ? (
                <Avatar.Image size={76} source={{ uri: profilePhoto as string }} style={styles.avatar} />
              ) : (
                <Avatar.Text size={76} label={initials} style={styles.avatar} labelStyle={styles.avatarLabel} />
              )}
              <Text variant="headlineSmall" style={styles.name}>
                {organizationName}
              </Text>
              {displayEmail ? (
                <Text variant="bodyMedium" style={styles.email}>
                  {displayEmail}
                </Text>
              ) : null}
              <View style={styles.roleBadge}>
                <Text variant="labelSmall" style={styles.roleText}>
                  ORGANIZATION
                </Text>
              </View>
            </View>
          </LinearGradient>
        </Card>

        <View style={styles.menuContainer}>
          {menuItems.map((item) => (
            <Card key={item.route} style={styles.menuCard} onPress={() => router.push(item.route as any)}>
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
          {pillKey && pillStatus === 'unavailable' ? (
            <Button mode="outlined" contentStyle={styles.pillRetryContent} onPress={retryPills}>Retry pill balance</Button>
          ) : null}
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Preferences</Text>
          <Surface style={styles.listSurface} elevation={0}>
            <List.Item
              title="Notifications"
              left={(props) => <List.Icon {...props} icon="bell" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/notifications' as any)}
            />
            <Divider />
            <List.Item
              title="App Settings"
              left={(props) => <List.Icon {...props} icon="cog" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/app-preferences' as any)}
            />
          </Surface>
        </View>

        <View style={styles.section}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Support</Text>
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
          {canManageBilling && <Button mode="outlined" onPress={() => router.push('/organization/profile?billing=1' as any)}>
            Billing &amp; subscription
          </Button>}
          <Card style={styles.menuCard} onPress={() => router.push('/organization/pills' as any)}>
            <Card.Content style={styles.menuContent}>
              <View style={styles.menuIcon}>
                <IconButton icon="credit-card-outline" size={24} iconColor={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="titleMedium" style={styles.menuTitle}>Organization pills</Text>
                <Text variant="bodySmall" style={styles.menuDesc}>
                  {pillSummary?.status === 'ready' ? `${pillSummary.postingCost} pills per shift post.`
                    : pillStatus === 'loading' ? 'Checking shift posting cost…' : 'Shift posting cost unavailable'}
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
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  scrollView: { flex: 1 },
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
  heroContent: { alignItems: 'center', gap: 4 },
  avatar: {
    backgroundColor: colors.surfaceBg,
    marginBottom: 6,
    borderWidth: 3,
    borderColor: colors.heroRing,
  },
  avatarLabel: {
    color: colors.accentText,
    fontWeight: '800',
  },
  name: {
    fontWeight: 'bold',
    color: colors.textStrong,
    marginBottom: 4,
    marginTop: 2,
    textAlign: 'center',
  },
  email: {
    color: themed('#475569', colors.textSecondary),
    marginBottom: 6,
    textAlign: 'center',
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
  menuContainer: {
    paddingHorizontal: 16,
    gap: 12,
    marginBottom: 24,
  },
  pillRetryContent: { minHeight: 44 },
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
