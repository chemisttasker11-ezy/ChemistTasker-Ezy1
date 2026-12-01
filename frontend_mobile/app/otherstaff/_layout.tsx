import { accessDeniedRoute } from '@/features/support/accessDeniedRoute';
import React, { useCallback, useEffect, useMemo } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useGuardedNavigation, useUnsavedChangesRegistry } from '../../roles/shared/forms/UnsavedChangesRegistryProvider';
import { View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAuth } from '../../context/AuthContext';
import { resolveVerifiedAccountNotificationRoute, resolveRatingNotificationRoute, resolveCalendarNotificationRoute, resolveChatNotificationRoomId, resolveShiftNotificationRoute, resolveWorkforceNotificationRoute } from '@/utils/notificationNavigation';
import { getMessageDetailRoute } from '@/utils/chatRoutes';
import { shiftPersonaFromPath } from '@/roles/shared/shifts/shiftSurface';
import { useAdminCan } from '@/context/AdminWorkspaceContext';
import { colors } from '@/constants/tokens';
import { BrandLoader } from '@/components/ui';
import { PersonaShell, useWorkerShell } from '@/components/shell';

const titles: Record<string, string> = {
  index: 'Home',
  dashboard: 'Home',
  'shifts/index': 'Shifts',
  'shifts/[id]': 'Shift',
  roster: 'My roster',
  chat: 'Chat',
  'messages/[id]': 'Chat',
  hub: 'Hub',
  invoice: 'Invoices',
  invoices: 'Invoices',
  'invoice/new': 'New invoice',
  'invoice/[id]': 'Invoice',
  calendar: 'Calendar',
  'talent-board': 'Talent Board',
  availability: 'Availability',
  'publish-availability': 'Publish availability',
  memberships: 'Memberships',
  learning: 'Learning',
  interests: 'Talent Board',
  notifications: 'Notifications',
  profile: 'Profile',
  'profile-basic-info': 'Profile',
  'profile-identity': 'Profile',
  'profile-regulatory': 'Profile',
  'profile-skills': 'Profile',
  'profile-payment': 'Profile',
  'profile-referees': 'Profile',
  'profile-bio': 'Profile',
  more: 'More',
};

export default function OtherStaffTabs() {
  const { user, isLoading, hasCapability } = useAuth();
  const router = useRouter();
  const unsavedRegistry = useUnsavedChangesRegistry();
  const guardedNavigation = useGuardedNavigation();
  const pathname = usePathname();
  // Push taps open in the active shell (a delegated admin in /admin stays there), not the base role's.
  const persona = shiftPersonaFromPath(pathname) ?? 'otherstaff';
  const adminCan = useAdminCan();
  const { tabs, more, account } = useWorkerShell('otherstaff');

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data: any = response?.notification?.request?.content?.data || {};
      // The root listener verifies private alert destinations across every workspace.
      if (resolveVerifiedAccountNotificationRoute({ actionUrl: data.action_url ?? data.actionUrl ?? null, payload: data }) !== undefined) return;
      if (resolveRatingNotificationRoute({ actionUrl: data.action_url ?? data.actionUrl ?? null, payload: data }) !== undefined) return;
      const roomId = resolveChatNotificationRoomId({
        actionUrl: data.action_url ?? data.actionUrl ?? null,
        payload: data,
      });
      if (roomId) {
        guardedNavigation(() => router.push(getMessageDetailRoute(user?.role, roomId, persona) as any));
        return;
      }
      const workforceRoute = resolveWorkforceNotificationRoute({
        actionUrl: data.action_url ?? data.actionUrl ?? null,
        payload: data,
        canManageRoster: (pharmacyId) => hasCapability('MANAGE_ROSTER', pharmacyId),
      });
      if (workforceRoute !== undefined) {
        if (workforceRoute) guardedNavigation(() => router.push(workforceRoute as any));
        return;
      }
      const calendarRoute = resolveCalendarNotificationRoute({
        actionUrl: data.action_url ?? data.actionUrl ?? null,
        payload: data,
        userRole: user?.role ?? null,
        persona,
        adminCan,
      });
      if (calendarRoute) {
        guardedNavigation(() => router.push(calendarRoute as any));
        return;
      }
      const route = resolveShiftNotificationRoute({
        actionUrl: data.action_url ?? data.actionUrl ?? null,
        payload: data,
        userRole: user?.role ?? null,
        persona,
        adminCan,
      });
      if (route) {
        guardedNavigation(() => router.push(route as any));
      }
    });
    return () => sub.remove();
  }, [adminCan, guardedNavigation, hasCapability, persona, router, user?.role]);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (user.role !== 'OTHER_STAFF') {
      router.replace(accessDeniedRoute(pathname) as any);
    }
  }, [user, isLoading, router, pathname]);

  const backTarget = useMemo(() => {
    if (!pathname) return null;
    const segments = pathname.split('/').filter(Boolean);
    const isProfileSubPage =
      segments[0] === 'otherstaff' &&
      ['profile-basic-info', 'profile-identity', 'profile-regulatory', 'profile-skills', 'profile-payment', 'profile-referees', 'profile-bio'].includes(segments[1] ?? '');
    if (segments[1] === 'messages') return '/otherstaff/chat';
    if (isProfileSubPage) return '/otherstaff/profile';
    if (segments.length > 2) return `/${segments.slice(0, -1).join('/')}`;
    return null;
  }, [pathname]);

  const navigate = useCallback(
    (route: string) => {
      const go = () => router.push(route as any);
      if (unsavedRegistry) void unsavedRegistry.requestNavigation(go);
      else go();
    },
    [router, unsavedRegistry]
  );

  const onBack = useCallback(() => {
    const go = () => {
      if (backTarget) router.push(backTarget as any);
      else if (router.canGoBack()) router.back();
      else router.push('/otherstaff/dashboard' as any);
    };
    if (unsavedRegistry) void unsavedRegistry.requestNavigation(go);
    else go();
  }, [backTarget, router, unsavedRegistry]);

  if (isLoading || !user || user.role !== 'OTHER_STAFF') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <BrandLoader size={44} accessibilityLabel="Loading workspace" />
      </View>
    );
  }

  return (
    <PersonaShell
      tabs={tabs}
      titles={titles}
      fallbackTitle="Pharmacy team"
      more={more}
      account={account}
      navigate={navigate}
      onBack={onBack}
      profileRoute="/otherstaff/profile"
      notificationsRoute="/otherstaff/notifications"
      workspace={{ kind: 'role', personaRole: 'OTHER_STAFF', scopeRole: 'OTHER_STAFF' }}
    />
  );
}
