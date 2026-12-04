import React, { useRef, useState, useCallback, useEffect } from 'react';
import { View, StyleSheet, FlatList, Pressable, RefreshControl, DeviceEventEmitter, AppState } from 'react-native';
import { Text, Surface, Icon, IconButton, Badge, Button, Switch } from 'react-native-paper';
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
import { getSessionGeneration } from '@/utils/authSession';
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

export default function NotificationsScreen() {
  const router = useRouter();
  const { user, hasCapability } = useAuth();
  const notificationSession = getSessionGeneration();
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
  const visibleAccount = useRef(accountId);
  const preferenceScope = settingsView && user?.id != null ? `${accountId}:${notificationSession}` : null;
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
  const [loadError, setLoadError] = useState('');
  const [readError, setReadError] = useState('');
  const [navigationError, setNavigationError] = useState('');
  const [olderError, setOlderError] = useState('');
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const moreLoadingRef = useRef(false);
  const locallyReadIds = useRef(new Set<number>());

  // Only the newest list response may set rows: an older one would restore rows from before a mark-read.
  const generation = useRef(0);
  const refreshGeneration = useRef(0);
  const renderedAccount = useRef(accountId);
  if (renderedAccount.current !== accountId) {
    renderedAccount.current = accountId;
    generation.current += 1;
    refreshGeneration.current += 1;
  }
  const currentAccount = () => visibleAccount.current === accountId && renderedAccount.current === accountId;

  // Load on every focus (the first one included) and mark any unread as read.
  useFocusEffect(
    useCallback(() => {
      // A focus change is not an identity change. Keep previously loaded rows
      // and confirmed local receipts if only this same account returns.
      const changedAccount = visibleAccount.current !== accountId;
      generation.current += 1;
      refreshGeneration.current += 1;
      if (changedAccount) {
        visibleAccount.current = accountId;
        locallyReadIds.current.clear();
        setNotifications([]);
        setNextPage(null);
        setReadError('');
        setNavigationError('');
        setLoadError('');
        setOlderError('');
      }
      moreLoadingRef.current = false;
      setLoadingMore(false);
      setRefreshing(false);
      if (user?.id != null) void fetchNotifications(false, 1);
      else { setNotifications([]); setLoading(false); }
      return () => {
        generation.current += 1;
        refreshGeneration.current += 1;
        moreLoadingRef.current = false;
        setLoadingMore(false);
        setRefreshing(false);
      };
    }, [accountId])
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

  const fetchNotifications = async (markVisibleRead = false, page = 1) => {
    const first = page === 1;
    if (!first && moreLoadingRef.current) return;
    const request = first ? ++generation.current : generation.current;
    if (first) {
      setLoading(true);
      setLoadError('');
      setOlderError('');
      // Keep existing page and next-page information until a successful refresh;
      // only a real account change may invalidate those cached rows.
      moreLoadingRef.current = false;
      setLoadingMore(false);
    } else {
      moreLoadingRef.current = true;
      setLoadingMore(true);
      setOlderError('');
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
      if (markVisibleRead) {
        const unreadIds = normalized.filter((n: Notification) => !n.readAt).map((n: Notification) => n.id);
        if (unreadIds.length) {
          // Do not tell the shell or the user that a read was recorded until
          // the server actually confirms the mutation.
          try {
            await markAlertsRead(unreadIds);
            if (request !== generation.current || !currentAccount()) return;
            unreadIds.forEach(id => locallyReadIds.current.add(id));
            setNotifications(previous => previous.map(row =>
              locallyReadIds.current.has(row.id) ? { ...row, readAt: row.readAt || new Date().toISOString() } : row
            ));
            setReadError('');
            DeviceEventEmitter.emit(NOTIFICATIONS_READ_EVENT);
          } catch (failure: any) {
            if (request === generation.current && currentAccount()) setReadError(failure?.message || 'Notifications could not be marked as read.');
          }
        }
      }
    } catch (failure: any) {
      if (request !== generation.current || !currentAccount()) return;
      if (first) setLoadError(failure?.message || 'Unable to load notifications.');
      else setOlderError(failure?.message || 'Unable to load older notifications.');
    } finally {
      if (request === generation.current && currentAccount()) {
        if (first) setLoading(false);
        else { setLoadingMore(false); moreLoadingRef.current = false; }
      }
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
        socket.onopen = () => { if (active) void fetchNotifications(false, 1); };
        socket.onmessage = event => {
          try {
            const data = JSON.parse(event.data);
            if (active && ['notification.created', 'notification.updated', 'notification.counter'].includes(data.type)) void fetchNotifications(false, 1);
          } catch { /* Ignore malformed transport events. */ }
        };
        socket.onclose = () => { if (active) retry = setTimeout(connect, 5000); };
      } catch { if (active) retry = setTimeout(connect, 15000); }
    };
    if (user?.id != null) void connect();
    return () => { active = false; if (retry) clearTimeout(retry); socket?.close(); };
  }, [accountId]);

  // Refresh while visible, and immediately on resume. Push or socket delivery is
  // advisory; durable server state remains authoritative.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && currentAccount()) void fetchNotifications(false, 1);
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && currentAccount()) void fetchNotifications(false, 1);
    }, 15000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [accountId]);

  const markAll = async () => {
    try {
      await markAlertsRead();
      if (!currentAccount()) return;
      locallyReadIds.current.clear();
      await fetchNotifications(false, 1);
      DeviceEventEmitter.emit(NOTIFICATIONS_READ_EVENT);
    } catch (failure: any) {
      if (currentAccount()) setReadError(failure?.message || 'Unable to mark alerts as read.');
    }
  };
  const onRefresh = async () => {
    const token = ++refreshGeneration.current;
    const owner = accountId;
    setRefreshing(true);
    await fetchNotifications(false, 1);
    if (currentAccount() && owner === accountId && token === refreshGeneration.current) {
      setRefreshing(false);
    }
  };

  const markAsRead = async (id: number) => {
    const request = generation.current;
    const owner = accountId;
    if (!currentAccount()) return;
    try {
      await markAlertsRead([id]);
      if (request !== generation.current || owner !== accountId || !currentAccount()) return;
      locallyReadIds.current.add(id);
      setNotifications(previous =>
        previous.map(row => row.id === id ? { ...row, readAt: row.readAt || new Date().toISOString() } : row)
      );
      setReadError('');
      DeviceEventEmitter.emit(NOTIFICATIONS_READ_EVENT);
    } catch (failure: any) {
      if (request === generation.current && owner === accountId && currentAccount()) {
        setReadError(failure?.message || 'Unable to mark the notification as read.');
      }
    }
  };

  const loadOlder = () => {
    if (nextPage == null || moreLoadingRef.current || loading || refreshing) return;
    void fetchNotifications(false, nextPage);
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

  const handleNotificationPress = (item: Notification) => {
    if (!notificationMounted.current || !currentAccount() || notificationSession !== getSessionGeneration()) return;
    const marketplaceRoute = resolveVerifiedAccountNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload, userRole: user?.role });
    if (marketplaceRoute !== undefined) {
      if (!marketplaceRoute || !user?.id || !Number.isSafeInteger(item.id) || item.id <= 0) return;
      const listRequest = generation.current;
      const current = () => notificationMounted.current && currentAccount() && notificationSession === getSessionGeneration()
        && listRequest === generation.current && navigationScope.current.user === user && navigationScope.current.pathname === pathname;
      const key = `${notificationSession}:${accountId}:${item.id}`;
      if (!current() || pendingMarketplace.current.has(key)) return;
      pendingMarketplace.current.add(key);
      setNavigationError('');
      void (async () => {
        try {
          const alert = await getAlertById(item.id);
          if (!current() || alert.id !== item.id) return;
          const destination = resolveVerifiedAccountNotificationRoute({ actionUrl: alert.action_url, payload: alert.payload, userRole: user?.role });
          const sameFamily = verifiedAccountNotificationFamily(item.payload) === verifiedAccountNotificationFamily(alert.payload);
          if (!destination || !sameFamily) { setNavigationError('This alert no longer has an available destination. Refresh alerts.'); return; }
          const navigate = () => {
            if (!current()) return;
            if (!item.readAt) void markAsRead(item.id);
            router.push(destination as any);
          };
          if (navigationRegistry) await navigationRegistry.requestNavigation(navigate);
          else navigate();
        } catch { if (current()) setNavigationError('This alert is no longer available. Refresh alerts and try again.'); }
        finally { pendingMarketplace.current.delete(key); }
      })();
      return;
    }
    if (!item.readAt) {
      void markAsRead(item.id);
    }
    const ratingRoute = resolveRatingNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload, userRole: user?.role });
    if (ratingRoute !== undefined) {
      if (ratingRoute) router.push(ratingRoute as any);
      return;
    }
    const billingRoute = resolveBillingNotificationRoute({ actionUrl: item.actionUrl, payload: item.payload,
      userRole: user?.role, organizationRole: getOrganizationMembership(user)?.role });
    if (billingRoute !== undefined) {
      if (billingRoute) router.push(billingRoute as any);
      return;
    }
    if (item.payload?.kind === 'roster_published' || item.payload?.kind === 'roster_republished') {
      router.push('/my-roster' as any);
      return;
    }
    const kioskRoute = String(item.actionUrl || '');
    if (kioskRoute === '/kiosk-link?source=kiosk' || /^\/kiosk-link\?source=kiosk&authorization_id=\d+$/.test(kioskRoute) || kioskRoute === '/attendance-pin?show_setup_code=1') {
      router.push(kioskRoute as any);
      return;
    }
    const roomId = resolveChatNotificationRoomId({
      actionUrl: item.actionUrl,
      payload: item.payload,
    });
    if (roomId) {
      router.push(getMessageDetailRoute(user?.role, roomId, persona) as any);
      return;
    }
    const route = resolveShiftNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (route) {
      router.push(route as any);
      return;
    }
    const workforceRoute = resolveWorkforceNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      canManageRoster: (pharmacyId) => hasCapability('MANAGE_ROSTER', pharmacyId),
    });
    if (workforceRoute !== undefined) {
      if (workforceRoute) router.push(workforceRoute as any);
      return;
    }
    const calendarRoute = resolveCalendarNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (calendarRoute) {
      router.push(calendarRoute as any);
      return;
    }
    const hubRoute = resolveHubNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (hubRoute) {
      router.push(hubRoute as any);
      return;
    }
    const membershipRoute = resolveMembershipNotificationRoute({
      actionUrl: item.actionUrl,
      payload: item.payload,
      userRole: user?.role ?? null,
      persona,
      adminCan,
    });
    if (membershipRoute) {
      router.push(membershipRoute as any);
      return;
    }
  };

  const shownNotifications = currentAccount() ? notifications : [];
  const renderItem = ({ item }: { item: Notification }) => (
    <Surface
      style={[styles.notificationItem, !item.readAt && styles.unreadItem]}
      elevation={1}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.body}`}
        style={styles.notificationAction}
        onPress={() => handleNotificationPress(item)}
      >
        <View style={styles.iconContainer} importantForAccessibility="no-hide-descendants">
          <Surface style={styles.iconSurface} elevation={0}>
            <Icon source={getIconForType(item.type)} size={24} color={colors.primary} />
          </Surface>
          {!item.readAt && <Badge size={8} style={styles.unreadDot} />}
        </View>

        <View style={styles.contentContainer}>
          <View style={styles.headerRow}>
            <Text variant="titleSmall" style={styles.title}>
              {item.title}{item.payload?.important === true ? ' · Important' : ''}
            </Text>
            <Text variant="bodySmall" style={styles.time}>
              {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}
            </Text>
          </View>
          <Text variant="bodyMedium" style={styles.message} numberOfLines={2}>
            {item.body}
          </Text>
        </View>
      </Pressable>

      {!item.readAt && (
        <IconButton
          icon="check"
          size={20}
          onPress={() => markAsRead(item.id)}
          iconColor={colors.textSecondary}
          accessibilityLabel="Mark notification as read"
          accessibilityRole="button"
        />
      )}
    </Surface>
  );

  return (
    <SafeAreaView style={styles.container}>
      {!currentAccount() || (!settingsView && loading && shownNotifications.length === 0 && !loadError) ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={settingsView ? [] : shownNotifications}
          renderItem={renderItem}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.listContent}
          onEndReachedThreshold={0.5}
          onEndReached={settingsView ? undefined : loadOlder}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListHeaderComponent={<>
            <Button onPress={() => settingsView ? router.back() : router.push("/alert-settings" as any)}>
              {settingsView ? "Back to alerts" : "Alert settings"}
            </Button>
            {!settingsView && <Button onPress={() => void markAll()}>Mark all as read</Button>}
            {preferenceScope !== null && <AlertPreferencesSection key={preferenceScope} isCurrentScope={currentPreferenceScope} />}
            {loadError || readError || navigationError ? <Surface elevation={0} style={styles.errorCard}>
              {loadError ? <>
                <Text accessibilityRole="alert" style={styles.errorTitle}>Could not load notifications</Text>
                <Text style={styles.errorBody}>{loadError}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} onPress={() => void fetchNotifications(false, 1)}>Try again</Button>
              </> : null}
              {navigationError ? <>
                <Text accessibilityRole="alert" style={styles.errorTitle}>Alert unavailable</Text>
                <Text style={styles.errorBody}>{navigationError}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} onPress={() => { setNavigationError(''); void fetchNotifications(false, 1); }}>Refresh alerts</Button>
              </> : null}
              {readError ? <>
                <Text accessibilityRole="alert" style={styles.errorTitle}>Read status could not be saved</Text>
                <Text style={styles.errorBody}>{readError}</Text>
                <Button mode="outlined" contentStyle={styles.retryTouch} onPress={() => void fetchNotifications(false, 1)}>Retry read status</Button>
              </> : null}
            </Surface> : null}
          </>}
          ListFooterComponent={!settingsView && (nextPage != null || olderError || loadingMore) ? <View style={styles.footer}>
            {olderError ? <Text accessibilityRole="alert" style={styles.errorBody}>{olderError}</Text> : null}
            <Button mode="outlined" contentStyle={styles.retryTouch} loading={loadingMore}
              disabled={loadingMore || nextPage == null} onPress={loadOlder}>
              {olderError ? 'Retry older notifications' : 'Load older notifications'}
            </Button>
          </View> : undefined}
          ListEmptyComponent={loadError || settingsView ? undefined : (
            <View style={styles.emptyState}>
              <Text variant="titleMedium" style={styles.emptyTitle}>
                No notifications
              </Text>
              <Text variant="bodyMedium" style={styles.emptyText}>
                You&apos;re all caught up!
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
    <Text variant="titleMedium">Alert preferences</Text>
    <Text>Confirmations, money and security alerts are mandatory.</Text>
    {error ? <>
      <Text accessibilityRole="alert">{error}</Text>
      <Button disabled={busy} onPress={() => void reload()}>Retry preferences</Button>
    </> : null}
    {busy && !preferences && !error ? <Text accessibilityLiveRegion="polite">Loading alert settings…</Text> : null}
    {preferences && Object.entries(preferences.categories).map(([category, value]) => (
      <View key={category}>
        <Text variant="titleSmall">{category === 'hub_tags' ? 'Hub tag emails' : category}</Text>
        {category === 'hub_tags' ? <Text>In-app mentions stay on.</Text> : (
          <View style={styles.preferenceRow}>
            <Text>In app</Text>
            <Switch disabled={disabled} accessibilityLabel={`${category} in app`} value={value.app_enabled}
              onValueChange={next => change(category, 'app_enabled', next)} />
          </View>
        )}
        <View style={styles.preferenceRow}>
          <Text>Email</Text>
          <Switch disabled={disabled} accessibilityLabel={`${category} email`} value={value.email_enabled}
            onValueChange={next => change(category, 'email_enabled', next)} />
        </View>
      </View>
    ))}
    {categories.length > 0 ? <View style={styles.individualPreferences}>
      <Text variant="titleMedium">Individual alerts</Text>
      <Text>Change an alert without changing its category setting.</Text>
      {categories.map(category => {
        const open = selectedCategory === category;
        const label = category === 'hub_tags' ? 'Hub tags' : category.charAt(0).toUpperCase() + category.slice(1);
        return <View key={category}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Individual alerts: ${label}`}
            accessibilityState={{ expanded: open, disabled }} disabled={disabled} style={styles.preferenceChoice}
            onPress={() => { setSelectedCategory(open ? '' : category); setSelectedKind(''); }}>
            <Text variant="titleSmall">{label}</Text>
            <Text>{open ? 'Hide' : 'Choose an alert'}</Text>
          </Pressable>
          {open ? entries.filter(([, event]) => event.category === category).map(([kind, event]) => {
            const expanded = kind === selectedKind;
            return <View key={kind} style={styles.eventPreference}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Settings for: ${event.label}`}
                accessibilityState={{ expanded, disabled }} disabled={disabled} style={styles.preferenceChoice}
                onPress={() => setSelectedKind(expanded ? '' : kind)}>
                <Text variant="bodyMedium">{event.label}</Text>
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
                return <View key={channel} accessibilityRole="radiogroup" accessibilityLabel={channelLabel}>
                  <Text variant="titleSmall">{channelLabel}</Text>
                  {options.map(option => <Pressable key={option.label} accessibilityRole="radio"
                    accessibilityLabel={`${channelLabel}: ${option.label}`}
                    accessibilityState={{ checked: value === option.value, disabled }} disabled={disabled}
                    style={styles.preferenceChoice} onPress={() => {
                      if (value !== option.value) changeEvent(kind, channel, option.value);
                    }}>
                    <Text>{value === option.value ? '✓ ' : ''}{option.label}</Text>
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
  individualPreferences: { marginTop: space.lg, gap: space.sm },
  preferenceChoice: { minHeight: touch.min, paddingVertical: space.sm, justifyContent: 'center' },
  eventPreference: { paddingLeft: space.md, paddingBottom: space.sm },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  container: { flex: 1, backgroundColor: colors.pageBg },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: space.lg,
  },
  notificationItem: {
    flexDirection: 'row',
    marginBottom: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surfaceBg,
    alignItems: 'center',
    overflow: 'hidden',
  },
  notificationAction: {
    flex: 1,
    minHeight: touch.min + 20,
    padding: space.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  unreadItem: {
    backgroundColor: colors.tone.violet.bg,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
  },
  iconContainer: {
    position: 'relative',
    marginRight: 12,
  },
  iconSurface: {
    backgroundColor: colors.tone.violet.bg,
    borderRadius: radius.card,
  },
  unreadDot: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: colors.status.red.solid,
  },
  contentContainer: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    fontFamily: font.inter.semiBold,
    color: colors.textPrimary,
    flex: 1,
    marginRight: 8,
  },
  time: { color: colors.textSecondary },
  message: { color: colors.textSecondary },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontFamily: font.outfit.medium,
    marginBottom: space.sm,
    color: colors.textPrimary,
  },
  emptyText: { color: colors.textSecondary },
  footer: { paddingVertical: space.lg, alignItems: 'center', gap: space.sm },
  errorCard: { borderRadius: radius.card, padding: space.lg, backgroundColor: colors.status.red.bg, borderColor: colors.status.red.fg, borderWidth: 1, marginBottom: space.md, gap: space.sm },
  errorTitle: { color: colors.status.red.fg, fontFamily: font.inter.semiBold },
  errorBody: { color: colors.textPrimary },
  retryTouch: { minHeight: touch.min },
});








