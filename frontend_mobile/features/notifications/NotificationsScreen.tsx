import React, { useRef, useState, useCallback, useEffect, useSyncExternalStore } from 'react';
import { View, StyleSheet, FlatList, Pressable, RefreshControl, DeviceEventEmitter, AppState, Platform } from 'react-native';
import { Text, Surface, Icon, IconButton, Button, Switch } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getAlerts, getAlertById, markAlertsRead, getAlertPreferences, updateAlertEventPreference, updateAlertPreferences, getOrganizationMembership } from '@chemisttasker/shared-core';
import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useAdminCan } from '@/context/AdminWorkspaceContext';
import {
  resolveCalendarNotificationRoute,
  resolveBillingNotificationRoute,
  resolveRatingNotificationRoute,
  resolveVerifiedAccountNotificationRoute,
  verifiedAccountNotificationFamily,
  resolveChatNotificationRoomId,
  resolveHubNotificationRoute,
  resolveMembershipNotificationRoute,
  resolveShiftNotificationRoute,
  resolveWorkforceNotificationRoute,
} from '@/utils/notificationNavigation';
import { getMessageDetailRoute } from '@/utils/chatRoutes';
import { shiftPersonaFromPath } from '@/roles/shared/shifts/shiftSurface';
import { NOTIFICATIONS_READ_EVENT } from './events';
import { fetchWsTicket } from '@/utils/apiClient';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { useUnsavedChangesRegistry } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import { colors, font, radius, space, touch } from '@/constants/tokens';

type Notification = {
  id: number;
  title: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
  type: string;
  actionUrl?: string | null;
  payload?: Record<string, any>;
};

type ReadTarget = number | 'all';
type AlertCheckFailure = { kind: 'retryable' | 'unavailable'; id: number; scope: string };
type NotificationAction = { kind: 'verified' } | { kind: 'route'; route: string } | { kind: 'read' };
const notificationFocusId = (id: number) => `inbox-notification-${id}`;
type WebReadFocus = { control: Element; row: HTMLElement };
const focusedReadControl = (id: number): WebReadFocus | null => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const control = document.activeElement;
  const row = document.getElementById(notificationFocusId(id));
  // Pointer use must not move focus; keyboard users should continue at their row.
  return control?.matches(':focus-visible') && row?.contains(control) ? { control, row } : null;
};

export default function NotificationsScreen() {
  const router = useRouter();
  const { user, hasCapability, identityGeneration, isLoading } = useAuth();
  const notificationSession = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const pendingIdentity = isLoading || (user != null && identityGeneration !== notificationSession);
  const readyIdentity = !pendingIdentity && user?.id != null;
  const notificationMounted = useRef(true);
  useEffect(() => { notificationMounted.current = true; return () => { notificationMounted.current = false; }; }, []);
  // /admin/notifications opens admin routes even though a delegated admin's role is PHARMACIST, OWNER etc.
  const pathname = usePathname();
  const navigationScope = useRef({ user, pathname });
  navigationScope.current = { user, pathname };
  const pendingMarketplace = useRef(new Set<string>());
  const navigationRegistry = useUnsavedChangesRegistry();
  const settingsView = pathname === '/alert-settings';
  const persona = shiftPersonaFromPath(pathname);
  const adminCan = useAdminCan();
  const accountId = String(user?.id ?? 'signed-out');
  const inboxScope = `${accountId}:${notificationSession}:${pendingIdentity ? 'pending' : 'committed'}`;
  const visibleInboxScope = useRef(inboxScope);
  const preferenceScope = settingsView && readyIdentity ? inboxScope : null;
  const renderedPreferenceScope = useRef(preferenceScope);
  renderedPreferenceScope.current = preferenceScope;
  const currentPreferenceScope = useCallback(
    () => preferenceScope !== null && renderedPreferenceScope.current === preferenceScope
      && notificationSession === getSessionGeneration(),
    [preferenceScope, notificationSession],
  );
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [failedRead, setFailedRead] = useState<ReadTarget | null>(null);
  const [pendingReads, setPendingReads] = useState<ReadonlySet<ReadTarget>>(() => new Set());
  const readRequests = useRef(new Set<ReadTarget>());
  const alertCheckScope = JSON.stringify([inboxScope, pathname, user?.role]);
  const [alertCheckFailure, setAlertCheckFailure] = useState<AlertCheckFailure | null>(null);
  const activeAlertCheckFailure = alertCheckFailure?.scope === alertCheckScope ? alertCheckFailure : null;
  const [olderError, setOlderError] = useState(false);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const moreLoadingRef = useRef(false);
  const activeRetry = useRef<{ scope: string } | null>(null);
  const locallyReadIds = useRef(new Set<number>());
  const readFocus = useRef<(WebReadFocus & { id: number; scope: string; path: string }) | null>(null);

  // Only the newest list response may set rows: an older one would restore rows from before a mark-read.
  const generation = useRef(0);
  const refreshGeneration = useRef(0);
  const renderedInboxScope = useRef(inboxScope);
  if (renderedInboxScope.current !== inboxScope) {
    renderedInboxScope.current = inboxScope;
    generation.current += 1;
    refreshGeneration.current += 1;
  }
  const currentAccount = () => readyIdentity && notificationMounted.current && visibleInboxScope.current === inboxScope
    && renderedInboxScope.current === inboxScope && notificationSession === getSessionGeneration();

  // Load on every focus (including initial entry) without marking alerts read.
  useFocusEffect(
    useCallback(() => {
      // A focus change is not an identity change. Keep previously loaded rows
      // and confirmed local receipts if only this same account returns.
      const changedAccount = visibleInboxScope.current !== inboxScope;
      generation.current += 1;
      refreshGeneration.current += 1;
      if (changedAccount) {
        visibleInboxScope.current = inboxScope;
        locallyReadIds.current.clear();
        setNotifications([]);
        setNextPage(null);
        readRequests.current = new Set();
        setFailedRead(null);
        setPendingReads(new Set());
        setAlertCheckFailure(null);
        setLoadError(false);
        setOlderError(false);
      }
      moreLoadingRef.current = false;
      setLoadingMore(false);
      setRefreshing(false);
      if (readyIdentity) void fetchNotifications();
      else { setNotifications([]); setLoading(pendingIdentity); }
      return () => {
        generation.current += 1;
        refreshGeneration.current += 1;
        activeRetry.current = null;
        moreLoadingRef.current = false;
        setLoadingMore(false);
        setRefreshing(false);
      };
    }, [inboxScope])
  );

  const normalizeNotification = (raw: any): Notification => ({
    id: raw.id,
    title: raw.title,
    body: raw.body,
    createdAt: raw.created_at ?? raw.createdAt ?? '',
    readAt: raw.read_at ?? raw.readAt ?? null,
    type: raw.type || 'system',
    actionUrl: raw.action_url ?? raw.actionUrl ?? null,
    payload: raw.payload ?? {},
  });

  const fetchNotifications = async (page = 1) => {
    const first = page === 1;
    if (!first && moreLoadingRef.current) return;
    const request = first ? ++generation.current : generation.current;
    if (first) {
      setLoading(true);
      setLoadError(false);
      setOlderError(false);
      // Keep existing page and next-page information until a successful refresh;
      // only a real account change may invalidate those cached rows.
      moreLoadingRef.current = false;
      setLoadingMore(false);
    } else {
      moreLoadingRef.current = true;
      setLoadingMore(true);
      setOlderError(false);
    }
    try {
      const response = await getAlerts(page);
      if (request !== generation.current || !currentAccount()) return;
      if (!Array.isArray(response) && !Array.isArray((response as any)?.results)) {
        throw new Error('Unexpected notifications response.');
      }
      const rows = Array.isArray(response) ? response : response.results;
      const normalized = rows.map(normalizeNotification).map((n: Notification) =>
        locallyReadIds.current.has(n.id) ? { ...n, readAt: n.readAt || new Date().toISOString() } : n
      );
      setNotifications(previous => first ? normalized : [
        ...previous,
        ...normalized.filter((n: Notification) => !previous.some(row => row.id === n.id)),
      ]);
      setNextPage(!Array.isArray(response) && response.next ? page + 1 : null);
    } catch {
      if (request !== generation.current || !currentAccount()) return;
      if (first) setLoadError(true);
      else setOlderError(true);
    } finally {
      if (request === generation.current && currentAccount()) {
        if (first) setLoading(false);
        else { setLoadingMore(false); moreLoadingRef.current = false; }
      }
    }
  };

  const retryInbox = async () => {
    if (!currentAccount() || activeRetry.current?.scope === inboxScope) return;
    const ticket = { scope: inboxScope };
    activeRetry.current = ticket;
    try { await fetchNotifications(); }
    finally {
      if (activeRetry.current === ticket) activeRetry.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      const ticket = await fetchWsTicket();
      if (!active) return;
      if (!ticket) { retry = setTimeout(connect, 15000); return; }
      const base = process.env.EXPO_PUBLIC_WS_URL || process.env.EXPO_PUBLIC_API_URL || '';
      const wsBase = (base.endsWith('/api') ? base.slice(0, -4) : base).replace(/^http/, 'ws').replace(/\/$/, '');
      try {
        socket = new WebSocket(`${wsBase}/ws/notifications/?ticket=${encodeURIComponent(ticket)}`);
        socket.onopen = () => { if (active) void fetchNotifications(); };
        socket.onmessage = event => {
          try {
            const data = JSON.parse(event.data);
            if (active && ['notification.created', 'notification.updated', 'notification.counter'].includes(data.type)) void fetchNotifications();
          } catch { /* Ignore malformed transport events. */ }
        };
        socket.onclose = () => { if (active) retry = setTimeout(connect, 5000); };
      } catch { if (active) retry = setTimeout(connect, 15000); }
    };
    if (readyIdentity) void connect();
    return () => { active = false; if (retry) clearTimeout(retry); socket?.close(); };
  }, [inboxScope]);

  // Refresh while visible, and immediately on resume. Push or socket delivery is
  // advisory; durable server state remains authoritative.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && currentAccount()) void fetchNotifications();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && currentAccount()) void fetchNotifications();
    }, 15000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [inboxScope]);

  const submitRead = async (target: ReadTarget, focusSource?: WebReadFocus | null) => {
    const requests = readRequests.current;
    if (!currentAccount() || requests.has(target)) return;
    requests.add(target);
    setPendingReads(new Set(requests));
    const isCurrentRead = () => currentAccount() && readRequests.current === requests;
    try {
      await markAlertsRead(target === 'all' ? undefined : [target]);
      if (!isCurrentRead()) return;
      if (target !== 'all') {
        if (focusSource?.control.isConnected && typeof document !== 'undefined' && document.activeElement === focusSource.control) {
          readFocus.current = { ...focusSource, id: target, scope: inboxScope, path: pathname };
        }
        locallyReadIds.current.add(target);
        setNotifications(previous => previous.map(row =>
          row.id === target ? { ...row, readAt: row.readAt || new Date().toISOString() } : row
        ));
      } else {
        void fetchNotifications();
      }
      setFailedRead(previous => target === 'all' || previous === target ? null : previous);
      DeviceEventEmitter.emit(NOTIFICATIONS_READ_EVENT);
    } catch {
      if (isCurrentRead()) setFailedRead(target);
    } finally {
      if (isCurrentRead()) {
        requests.delete(target);
        setPendingReads(new Set(requests));
      }
    }
  };
  useEffect(() => {
    const pending = readFocus.current;
    if (!pending) return;
    readFocus.current = null;
    if (!currentAccount() || pending.scope !== inboxScope || pending.path !== pathname
      || pending.control.isConnected || !pending.row.isConnected || typeof document === 'undefined'
      || document.activeElement !== document.body || !notifications.some(row => row.id === pending.id && row.readAt)) return;
    pending.row.focus();
  }, [notifications, inboxScope, pathname]);
  const onRefresh = async () => {
    const token = ++refreshGeneration.current;
    const owner = accountId;
    setRefreshing(true);
    await fetchNotifications();
    if (currentAccount() && owner === accountId && token === refreshGeneration.current) {
      setRefreshing(false);
    }
  };

  const loadOlder = () => {
    if (!currentAccount() || nextPage == null || moreLoadingRef.current || loading || refreshing) return;
    void fetchNotifications(nextPage);
  };

  const getIconForType = (type: string) => {
    switch (type) {
      case 'shift_application':
        return 'briefcase-check';
      case 'message':
        return 'message-text';
      case 'system':
        return 'information';
      default:
        return 'bell';
    }
  };

  // Use the same authorized destination decision for the row semantics and
  // activation. A missing action URL alone does not make a payload-only alert passive.
  const notificationAction = (item: Notification): NotificationAction | null => {
    if (activeAlertCheckFailure?.kind === 'unavailable' && activeAlertCheckFailure.id === item.id) return null;
    const marketplaceRoute = resolveVerifiedAccountNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload, userRole: user?.role });
    if (marketplaceRoute !== undefined) {
      // A denied sensitive receipt must not fall into another route or a row
      // activation. The separate explicit unread check remains available.
      return marketplaceRoute && user?.id && Number.isSafeInteger(item.id) && item.id > 0 ? { kind: 'verified' } : null;
    }
    const readOnly = item.readAt ? null : { kind: 'read' } as const;
    const ratingRoute = resolveRatingNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload, userRole: user?.role });
    if (ratingRoute !== undefined) {
      return ratingRoute ? { kind: 'route', route: ratingRoute } : readOnly;
    }
    const billingRoute = resolveBillingNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload,
      userRole: user?.role, organizationRole: getOrganizationMembership(user)?.role });
    if (billingRoute !== undefined) {
      return billingRoute ? { kind: 'route', route: billingRoute } : readOnly;
    }
    if (item.payload?.kind === 'roster_published' || item.payload?.kind === 'roster_republished') {
      return { kind: 'route', route: '/my-roster' };
    }
    const kioskRoute = String(item.actionUrl || '');
    if (kioskRoute === '/kiosk-link?source=kiosk' || /^\/kiosk-link\?source=kiosk&authorization_id=\d+$/.test(kioskRoute) || kioskRoute === '/attendance-pin?show_setup_code=1') {
      return { kind: 'route', route: kioskRoute };
    }
    const roomId = resolveChatNotificationRoomId({
      actionUrl: item.actionUrl,
      payload: item.payload,
    });
    if (roomId) {
      return { kind: 'route', route: getMessageDetailRoute(user?.role, roomId, persona) };
    }
    const route = resolveShiftNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (route) {
      return { kind: 'route', route };
    }
    const workforceRoute = resolveWorkforceNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      canManageRoster: (pharmacyId) => hasCapability('MANAGE_ROSTER', pharmacyId),
    });
    if (workforceRoute !== undefined) {
      return workforceRoute ? { kind: 'route', route: workforceRoute } : readOnly;
    }
    const calendarRoute = resolveCalendarNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (calendarRoute) {
      return { kind: 'route', route: calendarRoute };
    }
    const hubRoute = resolveHubNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (hubRoute) {
      return { kind: 'route', route: hubRoute };
    }
    const membershipRoute = resolveMembershipNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (membershipRoute) {
      return { kind: 'route', route: membershipRoute };
    }
    return readOnly;
  };

  const handleNotificationPress = (item: Notification, retrying = false) => {
    if (!notificationMounted.current || !currentAccount() || notificationSession !== getSessionGeneration()) return;
    const action = notificationAction(item);
    if (!action) return;
    if (action.kind === 'verified') {
      const listRequest = generation.current;
      const current = () => notificationMounted.current && currentAccount() && notificationSession === getSessionGeneration()
        && listRequest === generation.current && navigationScope.current.user === user && navigationScope.current.pathname === pathname;
      const key = `${notificationSession}:${accountId}:${item.id}`;
      if (!current() || pendingMarketplace.current.has(key)) return;
      pendingMarketplace.current.add(key);
      if (!retrying) setAlertCheckFailure(null);
      const fail = (kind: AlertCheckFailure['kind']) => setAlertCheckFailure({ kind, id: item.id, scope: alertCheckScope });
      void (async () => {
        try {
          const alert = await getAlertById(item.id);
          if (!current()) return;
          if (alert?.id !== item.id) { fail('unavailable'); return; }
          const destination = resolveVerifiedAccountNotificationRoute({ actionUrl: alert.action_url, payload: alert.payload, userRole: user?.role });
          const sameFamily = verifiedAccountNotificationFamily(item.payload) === verifiedAccountNotificationFamily(alert.payload);
          if (!destination || !sameFamily) { fail('unavailable'); return; }
          setAlertCheckFailure(null);
          const navigate = () => {
            if (!current()) return;
            if (!item.readAt) void submitRead(item.id);
            router.push(destination as any);
          };
          if (navigationRegistry) await navigationRegistry.requestNavigation(navigate);
          else navigate();
        } catch (error) {
          if (!current()) return;
          const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
          fail(status === 401 || status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retryable');
        }
        finally { pendingMarketplace.current.delete(key); }
      })();
      return;
    }
    if (!item.readAt) void submitRead(item.id, action.kind === 'read' ? focusedReadControl(item.id) : null);
    if (action.kind === 'route') router.push(action.route as any);
  };

  const shownNotifications = currentAccount() ? notifications : [];
  const retryableAlert = activeAlertCheckFailure?.kind === 'retryable'
    ? shownNotifications.find(item => item.id === activeAlertCheckFailure.id && notificationAction(item)?.kind === 'verified')
    : undefined;
  const canReturnFromSettings = settingsView && router.canGoBack();
  const renderItem = ({ item }: { item: Notification }) => {
    const unread = !item.readAt;
    const pendingRead = pendingReads.has(item.id);
    const webPendingRead = Platform.OS === 'web' && pendingRead;
    const important = item.payload?.important === true;
    const date = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '';
    const description = [unread && 'Unread', important && 'Important', item.title, item.body, date].filter(Boolean).join('. ');
    const action = notificationAction(item);
    const contents = <>
      <View style={styles.iconSurface} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon source={getIconForType(item.type)} size={20} color={colors.primary} />
      </View>
      <View style={styles.contentContainer}>
        {(unread || important) ? <Text variant="labelSmall" style={styles.eyebrow}>
          {unread && important ? 'Unread · Important' : unread ? 'Unread' : 'Important'}
        </Text> : null}
        <Text variant="titleSmall" style={styles.title}>{item.title}</Text>
        <Text variant="bodyMedium" style={styles.message}>{item.body}</Text>
        {date ? <Text variant="bodySmall" style={styles.time}>{date}</Text> : null}
      </View>
    </>;
    return (
      <Surface nativeID={notificationFocusId(item.id)} tabIndex={Platform.OS === 'web' ? -1 : undefined}
        style={[styles.notificationItem, unread && styles.unreadItem]} elevation={0}>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={description}
            style={({ pressed }) => [styles.notificationContent, pressed && styles.actionPressed]}
            onPress={() => handleNotificationPress(item)}
          >
            {contents}
          </Pressable>
        ) : <View style={styles.notificationContent}>{contents}</View>}

        {unread ? (
          <IconButton
            icon="check"
            size={20}
            style={styles.markRead}
            // Native keeps its disabled pending control. On Web a disabled
            // button drops keyboard focus; busy plus submitRead's pending guard
            // prevents duplicate commands without losing the active element.
            disabled={pendingRead && !webPendingRead}
            {...(webPendingRead ? { loading: true, accessibilityState: { busy: true } } : {})}
            onPress={() => void submitRead(item.id, focusedReadControl(item.id))}
            iconColor={colors.textSecondary}
            accessibilityLabel="Mark notification as read"
            accessibilityHint={item.title}
            accessibilityRole="button"
          />
        ) : null}
      </Surface>
    );
  };

  if (!pendingIdentity && !readyIdentity) {
    return <SafeAreaView style={styles.container}>
      <View style={styles.centerContainer}>
        <Text accessibilityRole="header" variant="titleLarge" style={styles.emptyTitle}>Sign in to see your alerts</Text>
        <Button mode="contained" contentStyle={styles.retryTouch} onPress={() => router.replace({
          pathname: '/login', params: { returnTo: '/notifications' },
        })}>Sign in</Button>
      </View>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.container}>
      {!currentAccount() || (!settingsView && loading && shownNotifications.length === 0 && !loadError) ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text variant="bodyMedium" style={styles.message} accessibilityLiveRegion="polite">Loading alerts…</Text>
        </View>
      ) : (
        <FlatList
          data={settingsView ? [] : shownNotifications}
          renderItem={renderItem}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.listContent}
          onEndReachedThreshold={0.5}
          onEndReached={settingsView || loadError || olderError ? undefined : loadOlder}
          refreshControl={!settingsView ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
          ListHeaderComponent={<>
            <View style={styles.pageHeader}>
              {settingsView ? <Button icon="arrow-left" style={styles.headerAction}
                contentStyle={styles.retryTouch} onPress={() => {
                  if (router.canGoBack()) router.back();
                  else router.replace('/notifications');
                }}>{canReturnFromSettings ? 'Go back' : 'Back to notifications'}</Button> : null}
              <Text accessibilityRole="header" variant="headlineMedium" style={styles.pageTitle}>
                {settingsView ? 'Notification settings' : 'Notifications'}
              </Text>
              <Text variant="bodyMedium" style={styles.message}>
                {settingsView ? 'Choose how ChemistTasker keeps you up to date.' : 'Updates about your shifts, messages and account.'}
              </Text>
              {!settingsView && <View style={styles.headerActions}>
                <Button mode="outlined" icon="cog-outline" style={styles.headerAction}
                  contentStyle={styles.retryTouch} onPress={() => router.push("/alert-settings" as any)}>Notification settings</Button>
                {shownNotifications.some((item) => !item.readAt) || nextPage != null ? (
                  <Button style={styles.headerAction} contentStyle={styles.retryTouch}
                    disabled={pendingReads.has('all')} onPress={() => void submitRead('all')}>Mark all as read</Button>
                ) : null}
              </View>}
            </View>
            {preferenceScope !== null && <AlertPreferencesSection key={preferenceScope} isCurrentScope={currentPreferenceScope} />}
            {!settingsView && (loadError || failedRead !== null || activeAlertCheckFailure) ? <Surface elevation={0} style={styles.errorCard}>
              {loadError ? <>
                <Text accessibilityRole="alert" style={styles.errorTitle}>Could not load notifications</Text>
                <Text style={styles.errorBody}>{shownNotifications.length
                  ? 'You can still see the alerts that were already loaded.'
                  : 'Try again to see your latest alerts.'}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} onPress={() => void retryInbox()}>Try again</Button>
              </> : null}
              {activeAlertCheckFailure ? <>
                <Text accessibilityRole="alert" variant="titleSmall" style={styles.errorTitle}>{retryableAlert ? 'Could not check this alert' : 'Alert unavailable'}</Text>
                <Text variant="bodyMedium" style={styles.errorBody}>{retryableAlert
                  ? 'Your alerts are still here.'
                  : 'This alert can’t be opened. Refresh to see your latest alerts.'}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} onPress={() => {
                  if (retryableAlert) handleNotificationPress(retryableAlert, true);
                  else { setAlertCheckFailure(null); void fetchNotifications(); }
                }}>{retryableAlert ? 'Check again' : 'Refresh alerts'}</Button>
              </> : null}
              {failedRead !== null ? <>
                <Text accessibilityRole="alert" style={styles.errorTitle}>Read status not saved</Text>
                <Text style={styles.errorBody}>{failedRead === 'all'
                  ? 'We couldn’t mark all alerts as read.'
                  : 'We couldn’t mark this alert as read.'}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} disabled={pendingReads.has(failedRead)}
                  loading={pendingReads.has(failedRead)} onPress={() => void submitRead(failedRead)}>
                  {failedRead === 'all' ? 'Retry mark all as read' : 'Retry marking as read'}
                </Button>
              </> : null}
            </Surface> : null}
          </>}
          ListFooterComponent={!settingsView && (nextPage != null || olderError || loadingMore) ? <View style={styles.footer}>
            {olderError ? <Text accessibilityRole="alert" style={styles.errorBody}>Could not load older notifications.</Text> : null}
            <Button mode="outlined" contentStyle={styles.retryTouch} loading={loadingMore}
              disabled={loadingMore || nextPage == null} onPress={loadOlder}>
              {olderError ? 'Retry older notifications' : 'Load older notifications'}
            </Button>
          </View> : undefined}
          ListEmptyComponent={loadError || settingsView ? undefined : (
            <View style={styles.emptyState}>
              <View style={styles.iconSurface} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Icon source="bell-outline" size={22} color={colors.primary} />
              </View>
              <Text accessibilityRole="header" variant="titleLarge" style={styles.emptyTitle}>No notifications</Text>
              <Text variant="bodyMedium" style={styles.emptyText}>
                You’re all caught up. Shift offers, roster changes and messages will appear here.
              </Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

type AlertPreferences = Awaited<ReturnType<typeof getAlertPreferences>>;
type AlertChannel = keyof Parameters<typeof updateAlertEventPreference>[1];

function alertCategoryLabel(category: string, hubLabel = 'Hub tags') {
  if (category === 'hub_tags') return hubLabel;
  const words = category.replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function AlertPreferencesSection({ isCurrentScope }: { isCurrentScope: () => boolean }) {
  const active = useRef(false);
  const request = useRef(0);
  const pending = useRef(false);
  const needsReload = useRef(true);
  const [busy, setBusy] = useState(true);
  const [preferences, setPreferences] = useState<AlertPreferences | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedKind, setSelectedKind] = useState('');
  const [error, setError] = useState('');

  const run = useCallback(async (operation: () => Promise<AlertPreferences>, failure: string) => {
    if (!active.current || !isCurrentScope() || pending.current) return;
    const attempt = ++request.current;
    const current = () => active.current && isCurrentScope() && attempt === request.current;
    pending.current = true;
    setBusy(true);
    try {
      const result = await operation();
      if (!current()) return;
      setPreferences(result);
      needsReload.current = false;
      setError('');
    } catch {
      if (current()) {
        needsReload.current = true;
        setError(failure);
      }
    } finally {
      if (current()) {
        pending.current = false;
        setBusy(false);
      }
    }
  }, [isCurrentScope]);
  const reload = useCallback(
    () => run(getAlertPreferences, 'Couldn’t load your alert settings. Try again.'),
    [run],
  );
  React.useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      request.current += 1;
      pending.current = false;
      needsReload.current = true;
    };
  }, [isCurrentScope]);
  useEffect(() => { void reload(); }, [reload]);

  const change = (category: string, channel: 'app_enabled' | 'email_enabled', value: boolean) => {
    if (!needsReload.current) {
      void run(() => updateAlertPreferences(category, { [channel]: value }),
        'Couldn’t confirm your change. Reload your settings before trying again.');
    }
  };
  const changeEvent = (kind: string, channel: AlertChannel, value: boolean | null) => {
    if (!needsReload.current) {
      void run(() => updateAlertEventPreference(kind, { [channel]: value }),
        'Couldn’t confirm your change. Reload your settings before trying again.');
    }
  };
  const entries = Object.entries(preferences?.events ?? {});
  const categories = [...new Set(entries.map(([, event]) => event.category))];
  const selectedEvent = preferences?.events?.[selectedKind];
  const disabled = busy || Boolean(error);
  return <>
    <View style={styles.preferenceNotice}>
      <Text variant="titleSmall" style={styles.title}>Essential alerts stay on</Text>
      <Text variant="bodyMedium" style={styles.message}>You’ll still receive required confirmations, payment and security alerts.</Text>
    </View>
    {error ? <Surface elevation={0} style={styles.errorCard}>
      <Text accessibilityRole="alert" style={styles.errorTitle}>{error}</Text>
      <Button mode="outlined" contentStyle={styles.retryTouch} disabled={busy}
        onPress={() => void reload()}>Retry preferences</Button>
    </Surface> : null}
    {busy ? <View style={styles.statusCard}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text variant="bodyMedium" style={styles.flexMessage} accessibilityLiveRegion="polite">
        {error ? 'Reloading alert settings…' : preferences ? 'Confirming your change…' : 'Loading alert settings…'}
      </Text>
    </View> : null}
    {preferences && Object.keys(preferences.categories).length > 0 ? <View style={styles.preferenceSection}>
      <View style={styles.sectionHeading}>
        <Text accessibilityRole="header" variant="titleLarge" style={styles.sectionTitle}>Category defaults</Text>
        <Text variant="bodyMedium" style={styles.message}>Set how alerts in each category are delivered.</Text>
      </View>
      {Object.entries(preferences.categories).map(([category, value]) => (
        <View key={category} style={styles.preferenceCard}>
          <Text accessibilityRole="header" variant="titleMedium" style={styles.title}>{alertCategoryLabel(category, 'Hub tag emails')}</Text>
          {category === 'hub_tags' ? <Text variant="bodyMedium" style={styles.message}>In-app mentions stay on.</Text> : (
            <View style={styles.preferenceRow}>
              <Text variant="bodyMedium" style={styles.preferenceRowLabel}>In-app</Text>
              <Switch disabled={disabled} accessibilityLabel={`${category} in app`} value={value.app_enabled}
                onValueChange={next => change(category, 'app_enabled', next)} />
            </View>
          )}
          <View style={styles.preferenceRow}>
            <Text variant="bodyMedium" style={styles.preferenceRowLabel}>Email</Text>
            <Switch disabled={disabled} accessibilityLabel={`${category} email`} value={value.email_enabled}
              onValueChange={next => change(category, 'email_enabled', next)} />
          </View>
        </View>
      ))}
    </View> : null}
    {preferences && Object.keys(preferences.categories).length === 0 && categories.length === 0 && !error ? (
      <View style={styles.preferenceCard}>
        <Text accessibilityRole="header" variant="titleMedium" style={styles.title}>No optional alert settings</Text>
        <Text variant="bodyMedium" style={styles.message}>There are no optional alerts to change for this account.</Text>
      </View>
    ) : null}
    {categories.length > 0 ? <View style={styles.preferenceSection}>
      <View style={styles.sectionHeading}>
        <Text accessibilityRole="header" variant="titleLarge" style={styles.sectionTitle}>Individual alerts</Text>
        <Text variant="bodyMedium" style={styles.message}>Override a single alert without changing its category default.</Text>
      </View>
      {categories.map(category => {
        const open = selectedCategory === category;
        const label = alertCategoryLabel(category);
        return <View key={category} style={styles.preferenceCard}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Individual alerts: ${label}`}
            accessibilityState={{ expanded: open, disabled }} disabled={disabled} style={styles.preferenceChoice}
            onPress={() => { setSelectedCategory(open ? '' : category); setSelectedKind(''); }}>
            <View style={styles.contentContainer}>
              <Text variant="titleSmall" style={styles.title}>{label}</Text>
              <Text variant="bodySmall" style={styles.message}>{open ? 'Hide alerts' : 'Choose an alert'}</Text>
            </View>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Icon source={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          {open ? entries.filter(([, event]) => event.category === category).map(([kind, event]) => {
            const expanded = kind === selectedKind;
            return <View key={kind} style={styles.eventPreference}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Settings for: ${event.label}`}
                accessibilityState={{ expanded, disabled }} disabled={disabled} style={styles.preferenceChoice}
                onPress={() => setSelectedKind(expanded ? '' : kind)}>
                <Text variant="bodyMedium" style={styles.preferenceRowLabel}>{event.label}</Text>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Icon source={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
                </View>
              </Pressable>
              {expanded && selectedEvent ? (['app_enabled', 'email_enabled'] as const).map(channel => {
                const value = selectedEvent.channels[channel];
                if (value === undefined) return null;
                const channelLabel = channel === 'app_enabled' ? 'In-app delivery' : 'Email delivery';
                const categoryDefault = preferences?.categories[category]?.[channel] ?? true;
                const options = [
                  { value: null, label: `Use category setting (${categoryDefault ? 'on' : 'off'})` },
                  { value: true, label: 'On' },
                  { value: false, label: 'Off' },
                ];
                return <View key={channel} style={styles.channelGroup} accessibilityRole="radiogroup" accessibilityLabel={channelLabel}>
                  <Text variant="titleSmall" style={styles.title}>{channelLabel}</Text>
                  {options.map(option => <Pressable key={option.label} accessibilityRole="radio"
                    accessibilityLabel={`${channelLabel}: ${option.label}`}
                    accessibilityState={{ checked: value === option.value, disabled }} disabled={disabled}
                    style={[styles.preferenceOption, value === option.value && styles.selectedOption]} onPress={() => {
                      if (value !== option.value) changeEvent(kind, channel, option.value);
                    }}>
                    <Text style={[styles.optionIndicator, value === option.value && styles.eyebrow]}>{value === option.value ? '●' : '○'}</Text>
                    <Text variant="bodyMedium" style={styles.preferenceRowLabel}>{option.label}</Text>
                  </Pressable>)}
                </View>;
              }) : null}
            </View>;
          }) : null}
        </View>;
      })}
    </View> : null}
  </>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.pageBg },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.md, padding: space.lg },
  listContent: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: space.lg, paddingBottom: space['3xl'] },
  pageHeader: { gap: space.sm, marginBottom: space.xl },
  pageTitle: { fontFamily: font.outfit.medium, color: colors.textPrimary },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  headerAction: { alignSelf: 'flex-start', maxWidth: '100%' },
  notificationItem: {
    flexDirection: 'row', marginBottom: space.md, borderRadius: radius.card, borderWidth: 1,
    borderColor: colors.border, backgroundColor: colors.surfaceBg, alignItems: 'flex-start', overflow: 'hidden',
  },
  unreadItem: { borderColor: colors.tone.violet.border },
  notificationContent: { flex: 1, minWidth: 0, minHeight: touch.min, padding: space.lg, flexDirection: 'row', gap: space.md },
  actionPressed: { backgroundColor: colors.pressBg },
  markRead: { width: touch.min, height: touch.min, margin: space.sm, marginLeft: 0 },
  iconSurface: {
    backgroundColor: colors.tone.violet.bg, borderRadius: radius.control, width: 38, height: 38,
    alignItems: 'center', justifyContent: 'center',
  },
  contentContainer: { flex: 1, minWidth: 0, gap: space.xs },
  title: { fontFamily: font.inter.semiBold, color: colors.textPrimary },
  eyebrow: { color: colors.primary, fontFamily: font.inter.semiBold },
  time: { color: colors.textSecondary },
  message: { color: colors.textSecondary },
  flexMessage: { color: colors.textSecondary, flex: 1, minWidth: 0 },
  emptyState: {
    alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space['3xl'],
    borderRadius: radius.card, borderColor: colors.border, borderWidth: 1, backgroundColor: colors.surfaceBg,
  },
  emptyTitle: { fontFamily: font.outfit.medium, color: colors.textPrimary, textAlign: 'center' },
  emptyText: { color: colors.textSecondary, textAlign: 'center' },
  footer: { paddingVertical: space.lg, alignItems: 'center', gap: space.sm },
  errorCard: { borderRadius: radius.card, padding: space.lg, backgroundColor: colors.status.red.bg, borderColor: colors.status.red.fg, borderWidth: 1, marginBottom: space.md, gap: space.sm },
  errorTitle: { color: colors.status.red.fg, fontFamily: font.inter.semiBold },
  errorBody: { color: colors.textPrimary },
  retryTouch: { minHeight: touch.min },
  preferenceNotice: { borderRadius: radius.card, padding: space.lg, gap: space.xs, backgroundColor: colors.tone.violet.bg, marginBottom: space.lg },
  statusCard: { borderRadius: radius.nested, padding: space.lg, marginBottom: space.lg, backgroundColor: colors.surfaceBg, flexDirection: 'row', alignItems: 'center', gap: space.md },
  preferenceSection: { marginBottom: space.xl, gap: space.md },
  sectionHeading: { gap: space.xs },
  sectionTitle: { color: colors.textPrimary, fontFamily: font.outfit.medium },
  preferenceCard: {
    padding: space.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, backgroundColor: colors.surfaceBg,
    gap: space.xs,
  },
  preferenceChoice: { minHeight: touch.min, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.md },
  eventPreference: { borderTopWidth: 1, borderColor: colors.border },
  channelGroup: { padding: space.md, gap: space.xs, backgroundColor: colors.subtleBg, borderRadius: radius.nested, marginTop: space.xs },
  preferenceOption: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.control },
  selectedOption: { backgroundColor: colors.tone.violet.bg },
  optionIndicator: { color: colors.textSecondary },
  preferenceRow: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.md },
  preferenceRowLabel: { flex: 1, minWidth: 0, color: colors.textPrimary },
});
