import { accessDeniedRoute } from '@/features/support/accessDeniedRoute';
import RatingNotificationGate from '@/features/ratings/RatingNotificationGate';
import PersonalCalendarSyncGate from '@/features/personalCalendar/PersonalCalendarSyncGate';
import { resolveVerifiedAccountNotificationRoute } from '@/utils/notificationNavigation';
import { useAhpra } from '../context/AhpraContext';
import AhpraStatus from '../components/AhpraStatus';
import { BrandLoader } from '../components/ui/BrandLoader';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DarkTheme, Stack, ThemeProvider, useGlobalSearchParams, useLocalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { Button, PaperProvider, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import * as Updates from 'expo-updates';
import * as Notifications from 'expo-notifications';
import AppLockGate from '@/components/security/AppLockGate';
import { useAppLockState } from '@/utils/appLock';
import { SharedMoreFooterProvider } from '@/components/shell/SharedMoreFooter';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { WorkspaceProvider, useWorkspace } from '../context/WorkspaceContext';
import { theme } from '../constants/theme';
import { colors, font, isDark, radius, space, touch } from '../constants/tokens';
import OfflineBanner from '../components/OfflineBanner';
import '../config/api'; // Configure shared-core on app load
import { en, registerTranslation } from 'react-native-paper-dates';
import { getOwnerSetupStatus, ownerSetupPaths } from '../utils/ownerSetup';
import { refereeEntry, sanitizeReturnTo, updateSessionReturnRoute } from '@/utils/authReturnRoute';
import { initializeMobileSslPinning } from '../utils/sslPinning';
import { evaluateRouteDecision, isPublicShiftRoute } from '../roles/shared/shifts/publicShiftRoute';
import { UnsavedChangesDialogProvider } from '../roles/shared/forms/UnsavedChangesDialogProvider';
import { UnsavedChangesRegistryProvider, useGuardedNavigation } from '../roles/shared/forms/UnsavedChangesRegistryProvider';
import { decideAppUpdate, fetchMobileAppConfig, getInstalledAppVersion } from '../utils/appUpdates';
import {
  getAssignmentPharmacyId,
  getSelectedAdminAssignment,
  hasOrganizationAccess,
  readPersonaSelection,
  resolveInitialWorkspace,
} from '../utils/mobilePersona';

// Date pickers show real labels ("Save", "Type in date") instead of their translation keys.
registerTranslation('en', en);

function getCrashlytics() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-firebase/crashlytics');
    return typeof mod?.default === 'function' ? mod.default() : null;
  } catch {
    return null;
  }
}

function hasAdminAccess(user: any) {
  return Array.isArray(user?.admin_assignments) && user.admin_assignments.length > 0;
}

// Same public address as the contact page. No account, draft or exception data belongs in this hand-off.
const crashSupportEmail = 'info@chemisttasker.com';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; supportUnavailable: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, supportUnavailable: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true, supportUnavailable: false };
  }

  componentDidCatch(error: unknown, info: unknown) {
    console.error('Unhandled error', error, info);
    try {
      const err = error instanceof Error ? error : new Error(String(error));
      const stack = (info as { componentStack?: string })?.componentStack;
      const cl = getCrashlytics();
      if (cl) {
        cl.recordError(err);
        if (stack) {
          cl.setAttribute('componentStack', stack);
        }
      }
    } catch {
      // ignore crash reporting errors
    }
  }

  openSupport = async () => {
    this.setState({ supportUnavailable: false });
    try {
      await Linking.openURL(`mailto:${crashSupportEmail}`);
    } catch {
      this.setState({ supportUnavailable: true });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <SafeAreaProvider>
          <SafeAreaView style={crashRecoveryStyles.root} edges={['top', 'bottom', 'left', 'right']}>
            <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
            <ScrollView contentContainerStyle={crashRecoveryStyles.content}>
              <View style={crashRecoveryStyles.card}>
                <Text accessibilityRole="header" style={crashRecoveryStyles.heading}>This screen didn’t open</Text>
                <Text style={crashRecoveryStyles.description}>
                  Try again. If it keeps happening, email us.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Try opening the app again"
                  onPress={() => this.setState({ hasError: false, supportUnavailable: false })}
                  style={crashRecoveryStyles.button}
                >
                  <Text style={crashRecoveryStyles.buttonText}>Try again</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Email ChemistTasker support"
                  onPress={this.openSupport}
                  style={[crashRecoveryStyles.button, crashRecoveryStyles.secondaryButton]}
                >
                  <Text style={[crashRecoveryStyles.buttonText, crashRecoveryStyles.secondaryText]}>Email support</Text>
                </Pressable>
                <Text selectable style={crashRecoveryStyles.description}>{crashSupportEmail}</Text>
                {this.state.supportUnavailable && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={crashRecoveryStyles.description}>
                    Couldn’t open an email app. Use the address above to email us.
                  </Text>
                )}
              </View>
            </ScrollView>
          </SafeAreaView>
        </SafeAreaProvider>
      );
    }
    return this.props.children;
  }
}

// Dark only: in light the navigators keep their stock theme so light mode renders exactly as before.
const navigationTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: colors.primary, background: colors.pageBg, card: colors.surfaceBg, text: colors.textPrimary, border: colors.border } };

const rootStack = <Stack screenOptions={{ headerShown: false, gestureEnabled: true, animation: 'slide_from_right' }} />;

const crashRecoveryStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.pageBg,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: space.lg,
  },
  card: {
    backgroundColor: colors.surfaceBg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space.xl,
    gap: space.lg,
  },
  heading: {
    color: colors.textPrimary,
    fontFamily: font.outfit.medium,
    fontSize: 22,
    lineHeight: 28,
  },
  description: {
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: 16,
    lineHeight: 24,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    minHeight: touch.min,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
  },
  buttonText: {
    color: colors.surfaceBg,
    fontFamily: font.inter.semiBold,
    fontSize: 16,
    textAlign: 'center',
  },
  secondaryButton: {
    backgroundColor: colors.surfaceBg,
    borderColor: colors.primary,
    borderWidth: 1,
  },
  secondaryText: {
    color: colors.primary,
  },
});

function UpdatePrompt() {
  const [mode, setMode] = useState<'none' | 'store-required' | 'store-optional' | 'ota'>('none');
  const [visible, setVisible] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [storeUrl, setStoreUrl] = useState('');
  const dismissedForSessionRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__) {
      return;
    }

    let active = true;

    const checkForUpdate = async () => {
      try {
        const installedVersion = getInstalledAppVersion();
        const appConfig = await fetchMobileAppConfig();
        const nextDecision = decideAppUpdate(appConfig, installedVersion);

        if (!active) return;

        if (nextDecision.type === 'store-required') {
          setMode('store-required');
          setStoreUrl(nextDecision.storeUrl);
          setVisible(true);
          return;
        }

        if (!Updates.isEnabled || dismissedForSessionRef.current) {
          if (nextDecision.type === 'store-optional' && !dismissedForSessionRef.current) {
            setMode('store-optional');
            setStoreUrl(nextDecision.storeUrl);
            setVisible(true);
            return;
          }
        } else {
          const result = await Updates.checkForUpdateAsync();
          if (result.isAvailable) {
            setMode('ota');
            setStoreUrl('');
            setVisible(true);
            return;
          }
        }

        if (nextDecision.type === 'store-optional' && !dismissedForSessionRef.current) {
          setMode('store-optional');
          setStoreUrl(nextDecision.storeUrl);
          setVisible(true);
          return;
        }

        setVisible(false);
        setMode('none');
      } catch (error) {
        console.warn('Failed to check for app updates', error);
      }
    };

    void checkForUpdate();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkForUpdate();
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const applyUpdate = async () => {
    if (mode === 'store-required' || mode === 'store-optional') {
      if (!storeUrl) return;
      const canOpen = await Linking.canOpenURL(storeUrl);
      if (canOpen) {
        await Linking.openURL(storeUrl);
      }
      return;
    }

    setIsApplying(true);
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (error) {
      console.warn('Failed to apply OTA update', error);
      setIsApplying(false);
    }
  };

  if (Platform.OS === 'web' || !visible) {
    return null;
  }

  return (
    <Portal>
      <Dialog
        dismissable={mode !== 'store-required' && !isApplying}
        visible={visible}
        onDismiss={() => mode !== 'store-required' && !isApplying && setVisible(false)}
      >
        <Dialog.Title>{mode === 'store-required' ? 'Update required' : 'Update available'}</Dialog.Title>
        <Dialog.Content>
          <Text>
            {mode === 'store-required'
              ? 'A newer version of the app is required to continue. Press Update to open the latest store version.'
              : mode === 'store-optional'
                ? 'A newer app build is available in the store. Press Update to install the latest version.'
                : 'A new update is available. Press Update to get the latest version.'}
          </Text>
        </Dialog.Content>
        <Dialog.Actions>
          {mode !== 'store-required' ? (
            <Button
              disabled={isApplying}
              onPress={() => {
                dismissedForSessionRef.current = true;
                setVisible(false);
              }}
            >
              Later
            </Button>
          ) : null}
          <Button loading={isApplying && mode === 'ota'} mode="contained" onPress={applyUpdate}>
            Update
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

function AuthGate() {
  const router = useRouter();
  const pathname = usePathname();
  const localParams = useLocalSearchParams();
  const globalParams = useGlobalSearchParams();
  const segments = useSegments();
  // Typed Expo routes can infer a narrow tuple; deep-link matching needs a read-only path array.
  const routeSegments: readonly string[] = segments;
  const onUnmatchedRoute = routeSegments[0] === '+not-found';
  const { user, isLoading, hasCapability, expiredSession, clearExpiredSession } = useAuth();
  const routedExpiry = useRef<typeof expiredSession>(null);
  useLayoutEffect(() => {
    updateSessionReturnRoute(pathname, globalParams, routeSegments);
  }, [pathname, globalParams, routeSegments]);
  const { selectedPharmacyId } = useWorkspace();
  const { summary: ahpraSummary, loading: ahpraLoading, refusal: ahpraRefusal, clearRefusal } = useAhpra();
  const ahpraPath = user?.role === 'PHARMACIST' ? '/pharmacist/profile-basic-info' : '/otherstaff/profile-regulatory';
  const onAhpraStep = `/${segments.join('/')}` === ahpraPath;
  const onAlertInbox = pathname === '/notifications'
    || (user?.role === 'PHARMACIST' && pathname === '/pharmacist/notifications')
    || (user?.role === 'OTHER_STAFF' && pathname === '/otherstaff/notifications');
  const onExistingWorkTools = routeSegments[0] === 'personal-calendar' || (routeSegments[0] === 'booking-cancellations' && routeSegments[1] !== 'referral');
  const expiryDestinationPath = expiredSession?.returnTo?.split('?')[0];
  // A delegated stack can remount on its dashboard before Expo applies the queued return.
  const awaitingExpiryReturn = Boolean(expiryDestinationPath && expiryDestinationPath !== pathname
    && ['/', '/welcome', '/login', '/mobile-verify', '/owner/dashboard', '/organization/dashboard', '/admin'].includes(pathname));
  useEffect(() => {
    if (user && expiredSession && !awaitingExpiryReturn && !['/', '/welcome', '/login', '/mobile-verify'].includes(pathname)) {
      clearExpiredSession();
    }
  }, [user, expiredSession, awaitingExpiryReturn, pathname, clearExpiredSession]);
  const reference = onUnmatchedRoute ? null : refereeEntry(pathname);
  // Invitations are never blocked by AHPRA.
  const onInvitePage = ['/pharmacist/memberships', '/otherstaff/memberships', '/admin-invitations'].includes(`/${segments.join('/')}`)
    || (routeSegments[0] === 'profile' && routeSegments[1] === 'network')
    || (routeSegments[0] === 'membership' && routeSegments[1] === 'apply' && Boolean(routeSegments[2]));
  // The paused notice and support form carry no work data; explain the pause there instead of redirecting silently.
  const onPauseNotice = routeSegments[0] === 'access-denied' || routeSegments[0] === 'contact';
  // One list for both the redirect and the status overlay: the only pages a paused account may see.
  const pausedAccountMayStay = onPauseNotice || onAhpraStep || onInvitePage || onAlertInbox || onExistingWorkTools || Boolean(reference);

  useEffect(() => {
    if (!user && expiredSession && routedExpiry.current !== expiredSession && (!reference || reference.requiresAccount)) {
      routedExpiry.current = expiredSession;
      const returnTo = expiredSession.returnTo;
      const validReturn = returnTo && (!onUnmatchedRoute || returnTo.split('?')[0] !== pathname);
      if (pathname !== '/login' || localParams.sessionEnded !== '1') {
        router.replace({ pathname: '/login', params: {
          sessionEnded: '1', ...(validReturn ? { returnTo } : {}),
        } });
      }
      return;
    }
    if (isLoading || (ahpraLoading && !reference)) return;
    if (user && user.role !== 'OWNER' && ahpraSummary?.state !== 'review' && (ahpraSummary?.frozen || ahpraRefusal)) {
      if (onPauseNotice) return;
      if (!pausedAccountMayStay) router.replace(accessDeniedRoute(pathname, 'account') as any);
      else if (ahpraRefusal) clearRefusal();
      return;
    }
    const top = segments[0];
    const segmentList = segments as readonly string[];
    const second = segmentList[1];
    const third = segmentList[2];
    const publicRoutes = new Set(['login', 'register', 'welcome', 'verify-otp', 'forgot-password', 'reset-password', 'mobile-verify', 'index', 'contact']);
    const isExploreRoute = top === 'explore';
    const isMembershipApply = top === 'membership' && second === 'apply' && Boolean(third);
    const isPublic = isExploreRoute || publicRoutes.has(top ?? '') || isMembershipApply;

    // `kiosk-link` is intentionally reachable only by an explicit deep link.
    // It is never included in normal startup or navigation menus.
    const allowAuthenticatedAccess = new Set(['contact', 'access-denied', 'ratings', 'reset-password', 'notifications', 'alert-settings', 'app-preferences', 'invoices', 'kiosk-link', 'attendance-pin', 'my-hours', 'my-roster', 'team-cover', 'my-leave', 'workforce-timesheets', 'workforce-settings', 'admin-invitations', 'offer-requirements', 'booking-cancellations', 'personal-calendar']);
    const sharedProductPrefixes = new Set(['workforce', 'manager', 'attendance', 'finance', 'marketplace', 'profile', 'rewards', 'settings', 'share', 'next-shifts', 'offline-changes']);
    const isSharedAuthenticatedRoute = allowAuthenticatedAccess.has(top ?? '') || sharedProductPrefixes.has(top ?? '');
    const isOwnerSetupRoute = top === 'setup' && second === 'owner';
    const expectedTopByRole: Record<string, string> = {
      OWNER: 'owner',
      PHARMACIST: 'pharmacist',
      OTHER_STAFF: 'otherstaff',
      EXPLORER: 'explorer',
      ORGANIZATION: 'organization',
      ORG_ADMIN: 'organization',
      ORG_OWNER: 'organization',
      ORG_STAFF: 'organization',
      CHIEF_ADMIN: 'organization',
      REGION_ADMIN: 'organization',
      PHARMACY_MANAGER: 'admin',
    };

    let active = true;
    const runGate = async () => {
      const normalizedRole = String(user?.role || '').toUpperCase();

      // Providing a reference does not start work or confer a pharmacy role.
      // Email capabilities are public; an app request uses the invited account.
      if (reference) {
        if (reference.requiresAccount && !user?.id) router.replace({ pathname: '/login', params: { returnTo: reference.path } });
        return;
      }

      if (top === 'shifts') {
        const ownerNextPath = normalizedRole === 'OWNER' ? (await getOwnerSetupStatus(user)).nextPath : null;
        if (!active) return;
        const decision = evaluateRouteDecision({
          user,
          segments,
          ahpra: { frozen: ahpraSummary?.frozen, refusal: Boolean(ahpraRefusal), state: ahpraSummary?.state },
          ownerNextPath,
        });
        if (decision.type === 'redirect') {
          router.replace(decision.path as any);
          return;
        }
        if (decision.type === 'allow') {
          return;
        }
      }
      const loginReturn = top === 'login' ? sanitizeReturnTo(localParams.returnTo,
        localParams.sessionEnded === '1' || expiredSession ? 'session' : undefined) ?? expiredSession?.returnTo
        : awaitingExpiryReturn ? expiredSession?.returnTo : null;
      if (user && !user.is_mobile_verified && !user.mobile_check_skipped) {
        if (top !== 'mobile-verify') {
          router.replace((loginReturn ? { pathname: '/mobile-verify', params: { returnTo: loginReturn } } : '/mobile-verify') as any);
        }
        return;
      }

      // A router-confirmed unmatched route has no protected content. Keep the
      // expiry, AHPRA and phone-verification gates above, and owner setup here.
      // The fallback itself offers an explicit return through the canonical root.
      if (onUnmatchedRoute) {
        if (normalizedRole === 'OWNER') {
          const status = await getOwnerSetupStatus(user);
          if (active && status.nextPath) router.replace(status.nextPath as any);
        }
        return;
      }

      if (user && isMembershipApply) {
        return;
      }

      if (user && (isPublic || awaitingExpiryReturn) && !isSharedAuthenticatedRoute && !isExploreRoute) {
        if (top === 'mobile-verify' && (localParams.source === 'profile' ||
          (normalizedRole === 'EXPLORER' && !user.is_mobile_verified && user.mobile_check_skipped))) return;
        if (normalizedRole === 'OWNER') {
          const status = await getOwnerSetupStatus(user);
          if (!active) return;
          if (status.nextPath) { router.replace(status.nextPath as any); return; }
        }

        const returnTo = loginReturn ?? (top === 'mobile-verify' ? sanitizeReturnTo(localParams.returnTo, 'session') : null);
        if (returnTo) { router.replace(returnTo as any); return; }
        const workspaceRoute = await resolveInitialWorkspace(user);
        if (active) router.replace(workspaceRoute as any);
        return;
      }

      if (user && top) {
        if (isSharedAuthenticatedRoute) {
          const normalizedSharedRole = String(user.role || '').toUpperCase();
          if (top === 'next-shifts' && !['PHARMACIST', 'OTHER_STAFF'].includes(normalizedSharedRole)) {
            router.replace(accessDeniedRoute(pathname, 'role') as any);
            return;
          }
          const ownerAccess = normalizedSharedRole === 'OWNER';
          const storedPersona = await readPersonaSelection(user);
          const activeAdminAssignment = storedPersona?.startsWith('ADMIN:')
            ? await getSelectedAdminAssignment(user)
            : null;
          if (!active) return;
          const capabilityPharmacyId = getAssignmentPharmacyId(activeAdminAssignment) ?? selectedPharmacyId;
          const rosterCapability = ownerAccess || hasCapability('MANAGE_ROSTER', capabilityPharmacyId);
          const workforceCapability = ownerAccess || rosterCapability || hasCapability('MANAGE_STAFF', capabilityPharmacyId);

          const isManagerRoute = top === 'manager';
          const isManagerLeaveRoute = top === 'workforce' && second === 'leave-requests';
          const isRosterWorkforceRoute = top === 'workforce-timesheets' || (top === 'workforce' && second === 'payroll-export');
          const isStaffWorkforceRoute = top === 'workforce-settings' || (top === 'workforce' && second !== 'payroll-export' && second !== 'leave-requests');
          const isAttendanceReviewRoute = top === 'attendance' && second === 'reviews';

          if ((isManagerRoute || isManagerLeaveRoute || isAttendanceReviewRoute || isRosterWorkforceRoute) && !rosterCapability) {
            router.replace(accessDeniedRoute(pathname, 'permission') as any);
            return;
          }

          if (isStaffWorkforceRoute && !workforceCapability) {
            router.replace(accessDeniedRoute(pathname, 'permission') as any);
            return;
          }

          return;
        }

        const normalizedRole = String(user.role || '').toUpperCase();

        if (top === 'admin' && hasAdminAccess(user)) {
          const activeAssignment = await getSelectedAdminAssignment(user);
          if (!active) return;
          const adminPharmacyId = getAssignmentPharmacyId(activeAssignment);
          const canManageStaff = hasCapability('MANAGE_STAFF', adminPharmacyId);
          const canManageRoster = hasCapability('MANAGE_ROSTER', adminPharmacyId);
          const canManageCommunications = hasCapability('MANAGE_COMMUNICATIONS', adminPharmacyId) || canManageStaff || canManageRoster;
          const isAdminPharmacyManagement = second === 'pharmacies';
          const isAdminCommunications = second === 'hub' || second === 'calendar';
          const isAdminRosterManagement = second === 'shifts' || second === 'post-shift' || (second != null && /^\d+$/.test(second) && third === 'post-shift');

          if (isAdminPharmacyManagement && !canManageStaff) {
            router.replace(accessDeniedRoute(pathname, 'permission') as any);
            return;
          }
          if (isAdminRosterManagement && !canManageRoster) {
            router.replace(accessDeniedRoute(pathname, 'permission') as any);
            return;
          }
          if (isAdminCommunications && !canManageCommunications) {
            router.replace(accessDeniedRoute(pathname, 'permission') as any);
            return;
          }
          return;
        }

        if (hasOrganizationAccess(user)) {
          if (top === 'organization' || isExploreRoute) return;
          if (isPublicShiftRoute(segments)) return;
          if (!['OWNER', 'PHARMACIST', 'OTHER_STAFF', 'EXPLORER'].includes(normalizedRole)) {
            router.replace(accessDeniedRoute(pathname) as any);
            return;
          }
        }

        if (normalizedRole === 'OWNER') {
          const status = await getOwnerSetupStatus(user);
          if (!active) return;

          if (isOwnerSetupRoute) {
            if (status.nextPath && status.nextPath !== `/${segments.join('/')}`) {
              router.replace(status.nextPath as any);
              return;
            }
            if (!status.nextPath) {
              router.replace(ownerSetupPaths.dashboard as any);
            }
            return;
          }

          if (status.nextPath) {
            router.replace(status.nextPath as any);
            return;
          }

          if (isPublicShiftRoute(segments) || isExploreRoute) {
            return;
          }

          if (top !== 'owner') {
            router.replace(accessDeniedRoute(pathname) as any);
            return;
          }

          return;
        }

        if (top === 'setup') {
          router.replace(accessDeniedRoute(pathname, 'role') as any);
          return;
        }

        if (isPublicShiftRoute(segments) || isExploreRoute) {
            return;
          }

        const expectedTop = expectedTopByRole[normalizedRole];
        if (expectedTop && top !== expectedTop) {
          router.replace(accessDeniedRoute(pathname) as any);
          return;
        }
      }

      // `/` has no segments; it is the landing (app/index.tsx), which also routes a signed-in user itself.
      if (!user && !isPublic && !isPublicShiftRoute(segments) && top !== undefined) {
        const query = new URLSearchParams();
        for (const [k, v] of Object.entries(localParams)) {
          if (typeof v === 'string' && v) query.set(k, v);
        }
        const qs = query.toString();
        const fullCandidate = qs ? `${pathname}?${qs}` : pathname;
        const returnTo = sanitizeReturnTo(fullCandidate);
        if (returnTo) {
          router.replace({ pathname: '/login', params: { returnTo } } as any);
        } else {
          router.replace('/login');
        }
      }
    };

    void runGate();
    return () => {
      active = false;
    };
  }, [hasCapability, isLoading, router, segments, selectedPharmacyId, user, ahpraLoading, ahpraSummary?.frozen, ahpraSummary?.state, ahpraRefusal, clearRefusal, ahpraPath, onPauseNotice, pausedAccountMayStay, pathname, localParams, expiredSession, awaitingExpiryReturn, reference?.path, reference?.requiresAccount]);

  if (user && !reference && (ahpraLoading || (user.role !== 'OWNER' && ahpraSummary?.state !== 'review' && (ahpraSummary?.frozen || ahpraRefusal) && !pausedAccountMayStay))) {
    return <View style={{ position: 'absolute', inset: 0, zIndex: 10000, backgroundColor: colors.surfaceBg, padding: 24, justifyContent: 'center' }}>
      {ahpraLoading ? <BrandLoader size={56} accessibilityLabel="Checking registration status" /> : <AhpraStatus />}
    </View>;
  }
  return null;
}

function KioskLinkNotificationGate() {
  const router = useRouter();
  const guardedNavigation = useGuardedNavigation();

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data: any = response?.notification?.request?.content?.data || {};
      if (resolveVerifiedAccountNotificationRoute({ actionUrl: data.action_url ?? data.actionUrl ?? null, payload: data }) !== undefined) return;
      const route = String(data.kiosk_link_route || '');
      if (/^\/kiosk-link\?source=kiosk&authorization_id=\d+$/.test(route) || route === '/attendance-pin?show_setup_code=1') {
        guardedNavigation(() => router.push(route as any));
      }
    });
    return () => subscription.remove();
  }, [guardedNavigation, router]);

  return null;
}

function GuardedRootContent({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const coordinator = useAppLockState();
  const isLocked = Platform.OS !== 'web' && (coordinator.isLocked || (user?.id != null && coordinator.activeUserId !== user.id));
  return (
    <View style={[{ flex: 1 }, isLocked && { opacity: 0 }]} pointerEvents={isLocked ? 'none' : 'auto'} accessibilityElementsHidden={isLocked} importantForAccessibility={isLocked ? 'no-hide-descendants' : 'auto'}>
      <Portal.Host>{children}</Portal.Host>
    </View>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void initializeMobileSslPinning();
  }, []);

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.surfaceBg }} edges={['left', 'right']}>
          <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
          <PaperProvider theme={theme}>
            <AuthProvider>
              <UnsavedChangesDialogProvider>
                <UnsavedChangesRegistryProvider>
                  <WorkspaceProvider>
                    <GuardedRootContent>
                      <KioskLinkNotificationGate />
                      <RatingNotificationGate />
                      <PersonalCalendarSyncGate />
                      <UpdatePrompt />
                      <OfflineBanner />
                      <SharedMoreFooterProvider>
                        {isDark ? <ThemeProvider value={navigationTheme}>{rootStack}</ThemeProvider> : rootStack}
                        <AuthGate />
                      </SharedMoreFooterProvider>
                    </GuardedRootContent>
                    <AppLockGate />
                  </WorkspaceProvider>
                </UnsavedChangesRegistryProvider>
              </UnsavedChangesDialogProvider>
            </AuthProvider>
          </PaperProvider>
        </SafeAreaView>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

