import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { getAlertById } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useUnsavedChangesRegistry } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import { getSessionGeneration } from '@/utils/authSession';
import { canVerifyWorkerFinanceInvoicePush, verifiedAccountNotificationFamily, resolveVerifiedAccountNotificationRoute, resolveRatingNotificationRoute } from '@/utils/notificationNavigation';

const alertDestination = (actionUrl: string | null | undefined, payload: Record<string, any> | null | undefined, userRole?: string) => {
  const marketplace = resolveVerifiedAccountNotificationRoute({ actionUrl, payload, userRole });
  return marketplace !== undefined
    ? { family: verifiedAccountNotificationFamily(payload), route: marketplace }
    : { family: 'rating', route: resolveRatingNotificationRoute({ actionUrl, payload }) };
};

/** Verified private account, rating and marketplace alerts also work on delegated-admin and non-persona screens. */
export default function RatingNotificationGate() {
  const { user } = useAuth();
  const router = useRouter();
  const registry = useUnsavedChangesRegistry();
  const pending = useRef(new Set<string>());
  const handled = useRef(new Set<string>());
  const account = useRef(user);
  account.current = user;
  const session = getSessionGeneration();
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const current = () => active && account.current === user && session === getSessionGeneration();
    const receive = async (response: Notifications.NotificationResponse | null) => {
      if (!response || !current()) return;
      const data = response?.notification?.request?.content?.data || {};
      const actionUrl = typeof data.action_url === 'string' ? data.action_url : typeof data.actionUrl === 'string' ? data.actionUrl : null;
      const intent = alertDestination(actionUrl, data, user.role);
      if (!intent.route && !canVerifyWorkerFinanceInvoicePush({ actionUrl, payload: data, userRole: user.role })) return;
      const rawId = data.notification_id;
      const id = typeof rawId === 'number' || (typeof rawId === 'string' && /^[1-9]\d*$/.test(rawId)) ? Number(rawId) : NaN;
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const key = `${session}:${user.id}:${id}`;
      if (pending.current.has(key) || handled.current.has(key)) return;
      pending.current.add(key);
      try {
        // A retained response may belong to the account that previously used this
        // device. Only the authenticated user's own alert can restore a route.
        const alert = await getAlertById(id);
        if (!current() || alert.id !== id) return;
        const verified = alertDestination(alert.action_url, alert.payload, user.role);
        if (verified.family !== intent.family || !verified.route) return;
        const navigate = () => {
          if (!current()) return;
          handled.current.add(key);
          router.push(verified.route as any);
          try {
            const last = Notifications.getLastNotificationResponse();
            if (Number(last?.notification.request.content.data?.notification_id) === id) Notifications.clearLastNotificationResponse();
          } catch { /* The native retained-response API is unavailable on web. */ }
        };
        if (registry) await registry.requestNavigation(navigate);
        else navigate();
      } catch { /* Unavailable/foreign alerts remain accessible only through the current user's inbox. */ }
      finally { pending.current.delete(key); }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(response => { void receive(response); });
    // Register first, then replay the cold-start response. The same alert ID is
    // suppressed while verification/navigation is pending and after navigation.
    try { void receive(Notifications.getLastNotificationResponse()); }
    catch { /* No native retained-response API on web. */ }
    return () => { active = false; subscription.remove(); };
  }, [user, session, registry, router]);
  return null;
}
