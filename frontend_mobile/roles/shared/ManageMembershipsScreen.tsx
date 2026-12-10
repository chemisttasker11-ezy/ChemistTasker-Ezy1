import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, Icon, Modal, Portal, Snackbar, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePathname, useRouter, type Href } from 'expo-router';
import {
  getMyMemberships,
  respondToMyMembership,
  getPendingPharmacyAdminInvitations,
  respondToPharmacyAdminInvitation,
  getMembershipErrorMessage,
} from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useAhpra } from '@/context/AhpraContext';
import { colors, radius, space, themed } from '@/constants/tokens';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';

type AdminInvitation = {
  id: number;
  membership_id: number;
  pharmacy_name: string;
  admin_level: string;
  job_title?: string;
  membership_status: string;
};

type Membership = {
  id: number;
  role: string;
  employment_type: string;
  job_title?: string;
  is_pharmacy_owner?: boolean;
  is_pharmacy_admin?: boolean;
  admin_level_label?: string | null;
  admin_capabilities?: string[];
  capabilities?: string[];
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'LEFT';
  expired_invite_application_token?: string | null;
  explorer_upgrade?: { target_account_role: string; notice: string; token: string | null; requires_consent: boolean } | null;
  pharmacy_detail?: {
    name?: string;
    suburb?: string | null;
    state?: string | null;
    postcode?: string | null;
  };
  invited_by_details?: {
    first_name?: string;
    last_name?: string;
    email?: string;
  } | null;
};

function label(value?: string | null) {
  return value ? value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : 'Not set';
}

function invitedBy(membership: Membership) {
  const user = membership.invited_by_details;
  const fullName = `${user?.first_name || ''} ${user?.last_name || ''}`.trim();
  return fullName || user?.email || 'Pharmacy admin';
}

function adminCapabilitiesText(membership: Membership) {
  const capabilities = membership.admin_capabilities || membership.capabilities || [];
  if (!capabilities.length) return '';
  return `Capabilities: ${capabilities.map((capability) => capability.replace(/_/g, ' ').toLowerCase()).join(', ')}`;
}

type Recovery = 'retry' | 'profile' | 'login';
const httpStatus = (error: unknown) => error && typeof error === 'object' && 'status' in error ? error.status : undefined;
const roleProfiles = {
  EXPLORER: '/explorer/profile', OTHER_STAFF: '/otherstaff/profile', PHARMACIST: '/pharmacist/profile',
  OWNER: '/owner/profile', ORGANIZATION: '/organization/profile', ORG_ADMIN: '/organization/profile',
  ORG_OWNER: '/organization/profile', ORG_STAFF: '/organization/profile', CHIEF_ADMIN: '/organization/profile',
  REGION_ADMIN: '/organization/profile',
} as const;

export default function ManageMembershipsScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const theme = useTheme();
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const returnTo = /^\/(explorer|otherstaff|pharmacist)\/memberships$/.test(pathname) ? pathname : '/admin-invitations';
  const signIn = () => router.replace({ pathname: '/login', params: { returnTo, sessionEnded: '1' } });
  const role = user?.role ?? '';
  const profile = Object.prototype.hasOwnProperty.call(roleProfiles, role) ? roleProfiles[role as keyof typeof roleProfiles] : undefined;
  const back = () => router.replace(profile || '/');
  const backLabel = profile ? 'Back to profile' : 'Back to dashboard';
  const account = user?.id;
  const waiting = isLoading || Boolean(user && generation !== identityGeneration);
  if (waiting || typeof account !== 'number') {
    return <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['left', 'right']}>
      <View style={styles.content}>
        <MembershipHeading />
        {waiting ? <MembershipLoading /> : <View style={styles.errorPanel}>
          <Text style={styles.error}>Sign in to see your pharmacy memberships.</Text>
          <Button mode="outlined" contentStyle={styles.recoveryButton}
            onPress={() => router.replace({ pathname: '/login', params: { returnTo: '/admin-invitations' } })}>Sign in</Button>
        </View>}
      </View>
    </SafeAreaView>;
  }
  return <ScopedMemberships key={JSON.stringify([generation, account])}
    account={account} session={generation} signIn={signIn} back={back} backLabel={backLabel} />;
}

function MembershipHeading() {
  const theme = useTheme();
  return <View style={styles.header}>
    <Text variant="headlineSmall" style={[styles.title, { color: theme.colors.onSurface }]}>Manage Memberships</Text>
    <Text variant="bodyMedium" style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>Review pharmacy invitations and manage the pharmacies you belong to.</Text>
  </View>;
}

function MembershipLoading() {
  return <View style={{ paddingVertical: 24, alignItems: 'center' }}>
    <BrandActivityIndicator size="small" accessibilityLabel="Loading memberships…" />
    <Text style={[styles.emptyText, { marginTop: 8 }]}>Loading memberships...</Text>
  </View>;
}

function ScopedMemberships({ account, session, signIn, back, backLabel }: {
  account: number; session: number; signIn: () => void; back: () => void; backLabel: string;
}) {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const mounted = useRef(false);
  const readPending = useRef(false);
  const actionBusyRef = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = useCallback(() => mounted.current && getSessionGeneration() === session, [session]);
  const { refresh: refreshAhpra } = useAhpra();
  const theme = useTheme();
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [adminInvitations, setAdminInvitations] = useState<AdminInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [readAccount, setReadAccount] = useState<number | null>(null);
  const [invitationScope, setInvitationScope] = useState<'checking' | 'ready' | 'unavailable'>('checking');
  const sameAccount = readAccount === account;
  const invitationDecisionsReady = sameAccount && invitationScope === 'ready';
  const [refreshing, setRefreshing] = useState(false);
  const [actingKey, setActingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<Recovery>('retry');
  const [quitTarget, setQuitTarget] = useState<Membership | null>(null);
  const [upgradeTarget, setUpgradeTarget] = useState<Membership | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useUnsavedChangesGuard(null, {
    enabled: false,
    saving: Boolean(actingKey),
  });

  const loadMemberships = useCallback(async () => {
    if (!current() || readPending.current) return;
    readPending.current = true;
    setError(null);
    // A pending membership can belong to an admin invitation. Don't offer a
    // decision until both reads agree for the same account.
    setInvitationScope('checking');
    setUpgradeTarget(null);
    setQuitTarget(null);
    try {
      const [membershipsResult, invitationsResult] = await Promise.allSettled([
        getMyMemberships(),
        getPendingPharmacyAdminInvitations(),
      ]);
      if (!current()) return;
      if (membershipsResult.status === 'rejected') throw membershipsResult.reason;
      if (invitationsResult.status === 'rejected' && httpStatus(invitationsResult.reason) === 401) throw invitationsResult.reason;
      const payload = membershipsResult.value;
      const rows = Array.isArray(payload) ? payload : payload?.results;
      if (!Array.isArray(rows)) throw new Error('Unconfirmed memberships response');
      setMemberships(rows as unknown as Membership[]);
      if (invitationsResult.status === 'fulfilled' && Array.isArray(invitationsResult.value)) {
        setAdminInvitations(invitationsResult.value);
        setInvitationScope('ready');
        setError(null);
      } else {
        setAdminInvitations([]);
        setInvitationScope('unavailable');
        const status = invitationsResult.status === 'rejected' ? httpStatus(invitationsResult.reason) : undefined;
        const denied = status === 403 || status === 404;
        setRecovery(denied ? 'profile' : 'retry');
        setError(denied ? 'You can’t open these invitations from this account.' : 'We couldn’t confirm your invitation details. Retry before responding.');
      }
    } catch (err: any) {
      if (current()) {
        setMemberships([]);
        setAdminInvitations([]);
        setInvitationScope('unavailable');
        const status = httpStatus(err);
        const denied = status === 403 || status === 404;
        setRecovery(status === 401 ? 'login' : denied ? 'profile' : 'retry');
        setError(status === 401 ? 'Sign in again to see your pharmacy memberships.'
          : denied ? 'Your pharmacy memberships aren’t available to this account.'
          : 'Could not load your memberships. Try again to see your pharmacies.');
      }
    } finally {
      readPending.current = false;
      if (current()) {
        setReadAccount(account);
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [account, current]);

  useEffect(() => { void loadMemberships(); }, [loadMemberships]);

  const runAction = async (membership: Membership, action: 'accept' | 'reject' | 'quit', consent = false) => {
    if (actionBusyRef.current || readPending.current || !current() || !sameAccount) return;
    const upgrade = membership.explorer_upgrade;
    if (action === 'accept' && upgrade?.requires_consent && !consent) { setUpgradeTarget(membership); return; }
    actionBusyRef.current = true;
    setActingKey(`membership-${membership.id}`);
    try {
      await respondToMyMembership(membership.id, action, consent && upgrade?.token
        ? { acceptUpgrade: true, consentToken: upgrade.token } : undefined);
      if (!current()) return;
      if (consent && action === 'accept') {
        await refreshUser();
        if (!current()) return;
        router.replace((upgrade?.target_account_role === 'PHARMACIST' ? '/pharmacist/profile' : '/otherstaff/profile') as Href);
        return;
      }
      await Promise.all([loadMemberships(), refreshUser(), refreshAhpra()]);
      if (!current()) return;
      setQuitTarget(null);
      setUpgradeTarget(null);
      setToast(
        action === 'quit'
          ? 'Membership left.'
          : action === 'accept'
            ? 'Invitation accepted.'
            : 'Invitation rejected.'
      );
    } catch (err: any) {
      if (current()) {
        Alert.alert('Membership update failed', getMembershipErrorMessage(err, `Unable to ${action} membership.`));
      }
    } finally {
      if (current()) {
        actionBusyRef.current = false;
        setActingKey(null);
      }
    }
  };

  const respondToAdmin = async (invitation: AdminInvitation, accept: boolean) => {
    if (actionBusyRef.current || readPending.current || !current() || !sameAccount) return;
    actionBusyRef.current = true;
    setActingKey(`admin-${invitation.id}`);
    try {
      await respondToPharmacyAdminInvitation(invitation.id, accept);
      if (!current()) return;
      await Promise.all([loadMemberships(), refreshUser(), refreshAhpra()]);
      if (current()) {
        setToast(accept ? 'Admin access accepted.' : 'Admin invitation declined.');
      }
    } catch (err: any) {
      if (current()) {
        setRecovery('retry');
        setError(getMembershipErrorMessage(err, 'Unable to respond to this admin invitation.'));
      }
    } finally {
      if (current()) {
        actionBusyRef.current = false;
        setActingKey(null);
      }
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={error && recovery !== 'retry' ? undefined : <RefreshControl refreshing={refreshing} onRefresh={() => {
          if (!current() || readPending.current) return;
          setRefreshing(true); void loadMemberships();
        }} tintColor={theme.colors.primary} colors={[theme.colors.primary]} />}
      >
        <MembershipHeading />

        {sameAccount && error ? <View style={styles.errorPanel}>
          <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
          <Button mode="outlined" contentStyle={styles.recoveryButton}
            onPress={recovery === 'login' ? signIn : recovery === 'profile' ? back : () => void loadMemberships()}>
            {recovery === 'login' ? 'Sign in' : recovery === 'profile' ? backLabel : 'Retry'}
          </Button>
        </View> : null}
        {invitationDecisionsReady && adminInvitations.length ? <Text variant="titleSmall" style={styles.sectionTitle}>Admin invitations</Text> : null}
        {invitationDecisionsReady && adminInvitations.map((invitation) => (
          <Card key={`admin-${invitation.id}`} style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.cardTitle}>{invitation.pharmacy_name}</Text>
              <Text style={styles.muted}>{label(invitation.admin_level)} admin invitation{invitation.job_title ? ` · ${invitation.job_title}` : ''}</Text>
              <Text style={styles.detail}>{invitation.membership_status === 'ACCEPTED' ? 'Your current pharmacy membership stays active while you decide.' : 'Accepting grants both pharmacy membership and admin access.'}</Text>
              <View style={styles.actions}>
                <Button mode="contained" loading={actingKey === `admin-${invitation.id}`} disabled={Boolean(actingKey)} onPress={() => respondToAdmin(invitation, true)}>Accept admin access</Button>
                <Button mode="outlined" disabled={Boolean(actingKey)} onPress={() => respondToAdmin(invitation, false)}>Decline</Button>
              </View>
            </Card.Content>
          </Card>
        ))}
        {loading || !sameAccount ? <MembershipLoading /> : null}
        {!loading && invitationDecisionsReady && !error && memberships.length === 0 && adminInvitations.length === 0 ? (
          <Card style={[styles.emptyCard, { backgroundColor: theme.colors.surface }]}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.cardTitle}>No memberships yet</Text>
              <Text style={styles.muted}>Pharmacy invitations will appear here when an owner or admin invites you.</Text>
            </Card.Content>
          </Card>
        ) : null}

        {sameAccount && memberships.map((membership) => {
          const pharmacy = membership.pharmacy_detail;
          const pending = membership.status === 'PENDING';
          const accepted = membership.status === 'ACCEPTED';
          const applicationToken = membership.expired_invite_application_token;
          const hasAdminInvitation = adminInvitations.some((invitation) => invitation.membership_id === membership.id);
          const capabilitiesText = adminCapabilitiesText(membership);
          return (
            <Card key={membership.id} style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
              <Card.Content>
                <View style={styles.cardHeader}>
                  <View style={[styles.iconWrap, { backgroundColor: theme.colors.primaryContainer }]}>
                    <Icon source="store-outline" size={22} color={theme.colors.primary} />
                  </View>
                  <View style={styles.cardHeaderText}>
                    <Text variant="titleMedium" style={styles.cardTitle}>{pharmacy?.name || 'Pharmacy'}</Text>
                    <Text style={styles.muted}>
                      {membership.is_pharmacy_admin
                        ? `Admin · ${membership.admin_level_label || 'Admin'}`
                        : `${label(membership.role)} · ${label(membership.employment_type)}`}
                      {membership.job_title ? ` · ${membership.job_title}` : ''}
                    </Text>
                  </View>
                  <Chip compact style={[styles.chip, pending ? styles.pendingChip : accepted ? styles.acceptedChip : styles.neutralChip]}>
                    {applicationToken ? 'Expired' : label(membership.status)}
                  </Chip>
                </View>
                <Text style={styles.detail}>{[pharmacy?.suburb, pharmacy?.state, pharmacy?.postcode].filter(Boolean).join(', ') || 'Address details not provided'}</Text>
                {membership.is_pharmacy_admin && capabilitiesText ? (
                  <Text style={styles.detail}>{capabilitiesText}</Text>
                ) : null}
                <Text style={styles.detail}>Invited by {invitedBy(membership)}</Text>
                <View style={styles.actions}>
                  {applicationToken ? (
                    <Button mode="contained" style={styles.primaryButton} onPress={() => router.push(
                      `/membership/apply/${encodeURIComponent(applicationToken)}` as Href
                    )}>Apply to join</Button>
                  ) : null}
                  {pending && !applicationToken && invitationDecisionsReady && !hasAdminInvitation ? (
                    <>
                      <Button mode="contained" icon="check-circle-outline" loading={actingKey === `membership-${membership.id}`} disabled={Boolean(actingKey)} onPress={() => runAction(membership, 'accept')} style={styles.primaryButton}>Accept</Button>
                      <Button mode="outlined" icon="close-circle-outline" disabled={Boolean(actingKey)} onPress={() => runAction(membership, 'reject')} textColor={theme.colors.error} style={styles.dangerOutline}>Reject</Button>
                    </>
                  ) : null}
                  {pending && invitationDecisionsReady && hasAdminInvitation ? <Text style={styles.detail}>Respond to the admin invitation above.</Text> : null}
                  {pending && !applicationToken && !invitationDecisionsReady ? (
                    <Text style={styles.detail}>{invitationScope === 'checking' ? 'Checking invitation details…' : 'You can respond once we’ve checked your invitation.'}</Text>
                  ) : null}
                  {accepted && !membership.is_pharmacy_owner && membership.role !== 'OWNER' ? (
                    <Button mode="outlined" icon="logout" disabled={Boolean(actingKey)} onPress={() => setQuitTarget(membership)} textColor={theme.colors.error} style={styles.dangerOutline}>Quit membership</Button>
                  ) : null}
                </View>
              </Card.Content>
            </Card>
          );
        })}
      </ScrollView>
      <Portal>
        <Modal visible={invitationDecisionsReady && Boolean(upgradeTarget)} onDismiss={() => { if (!actingKey) setUpgradeTarget(null); }}
          contentContainerStyle={[styles.modal, { backgroundColor: theme.colors.surface }]}>
          <Text variant="titleLarge" style={styles.modalTitle}>Upgrade and join this pharmacy?</Text>
          <Text style={styles.modalBody}>{upgradeTarget?.explorer_upgrade?.notice}</Text>
          <View style={styles.modalActions}>
            <Button disabled={Boolean(actingKey)} onPress={() => setUpgradeTarget(null)}>Keep current account</Button>
            <Button mode="contained" loading={Boolean(actingKey)} disabled={Boolean(actingKey) || !upgradeTarget?.explorer_upgrade?.token}
              onPress={() => upgradeTarget && runAction(upgradeTarget, 'accept', true)}>Agree, upgrade and join</Button>
          </View>
        </Modal>
        <Modal
          visible={sameAccount && Boolean(quitTarget)}
          onDismiss={() => {
            if (!actingKey) setQuitTarget(null);
          }}
          contentContainerStyle={[styles.modal, { backgroundColor: theme.colors.surface }]}
        >
          <Text variant="titleLarge" style={styles.modalTitle}>Quit membership?</Text>
          <Text style={styles.modalBody}>
            This action cannot be undone. If you want to join this pharmacy again, the owner or admin will need to invite you all over again.
          </Text>
          <View style={styles.modalActions}>
            <Button mode="outlined" disabled={Boolean(actingKey)} onPress={() => setQuitTarget(null)} style={styles.modalButton}>
              Cancel
            </Button>
            <Button
              mode="contained"
              buttonColor={theme.colors.error}
              loading={actingKey === `membership-${quitTarget?.id}`}
              disabled={!quitTarget || Boolean(actingKey)}
              onPress={() => quitTarget && runAction(quitTarget, 'quit')}
              style={styles.modalButton}
            >
              Quit membership
            </Button>
          </View>
        </Modal>
      </Portal>
      <Snackbar visible={sameAccount && Boolean(toast)} onDismiss={() => setToast(null)} duration={3500}>
        {toast}
      </Snackbar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: space.xl, paddingBottom: space['3xl'] },
  header: { marginBottom: 18 },
  title: { color: colors.textPrimary, fontWeight: '600' },
  subtitle: { marginTop: 6, lineHeight: 20 },
  sectionTitle: { marginBottom: 10, fontWeight: '800' },
  error: { color: colors.status.red.fg, marginBottom: space.sm, fontWeight: '600' },
  errorPanel: { padding: space.md, borderRadius: radius.nested, borderWidth: 1, borderColor: colors.status.red.fg, marginBottom: space.md },
  recoveryButton: { minHeight: 44 },
  emptyText: { color: colors.textSecondary, textAlign: 'center', marginTop: 20 },
  emptyCard: { borderRadius: radius.card, backgroundColor: colors.surfaceBg },
  card: { borderRadius: radius.card, marginBottom: space.md, borderWidth: 1 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardHeaderText: { flex: 1 },
  cardTitle: { color: colors.textPrimary, fontWeight: '600' },
  muted: { color: colors.textSecondary, marginTop: 2 },
  detail: { color: colors.textSecondary, marginTop: 8, fontSize: 13, lineHeight: 18 },
  chip: { alignSelf: 'flex-start' },
  pendingChip: { backgroundColor: colors.status.amber.bg },
  acceptedChip: { backgroundColor: colors.status.green.bg },
  neutralChip: { backgroundColor: colors.subtleBg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  primaryButton: { borderRadius: 12 },
  dangerOutline: { borderRadius: 12, borderColor: themed('#FCA5A5', colors.border) },
  modal: { margin: 20, padding: 20, borderRadius: 16 },
  modalTitle: { color: colors.textPrimary, fontWeight: '600', marginBottom: 8 },
  modalBody: { color: colors.textSecondary, lineHeight: 20 },
  modalActions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end', marginTop: 18 },
  modalButton: { borderRadius: 12 },
});
