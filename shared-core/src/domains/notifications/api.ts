import type { NotificationApi } from '../../types';
import type { Collection } from '../../contracts/common';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi } from '../../transport/application';
import { mapNotification } from './mappers';
export function getNotifications(page = 1) {
    return fetchApi<Collection<NotificationApi> & {
        unread?: number;
        count_unread?: number;
    }>(`/notifications/?page=${page}`);
}
export function markNotificationsAsRead(ids: number[] | undefined) {
    return fetchApi<{
        marked?: number;
        unread?: number;
    }>('/notifications/mark-read/', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) });
}
export async function fetchNotificationsPage(page = 1) {
    const data = await getNotifications(page);
    const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
            ? data
            : [];
    const notifications = list.map(mapNotification);
    return {
        count: typeof data?.count === 'number' ? data.count : notifications.length,
        next: data?.next ?? null,
        previous: data?.previous ?? null,
        results: notifications,
        unread: typeof data?.unread === 'number' ? data.unread : undefined,
        countUnread: typeof data?.count_unread === 'number' ? data.count_unread : undefined,
    };
}
export async function markNotificationsReadService(ids: number[] | undefined) {
    const response = await markNotificationsAsRead(ids);
    return {
        marked: typeof response?.marked === 'number' ? response.marked : undefined,
        unread: typeof response?.unread === 'number' ? response.unread : undefined,
    };
}

/** A best-effort Expo push-device registration; notification failure is not a login failure. */
export function registerPushDeviceToken(token: string, platform: 'ios' | 'android' | 'web') {
    return fetchApi('/device-tokens/', {
        method: 'POST',
        body: JSON.stringify({ token, platform }),
    });
}


/** Server-authoritative, user-scoped Expo push notification preferences. */
export interface NotificationPushPreferences {
  push_messages: boolean;
  push_tasks: boolean;
  push_work_notes: boolean;
  push_alerts: boolean;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  time_zone: string;
}
export function getNotificationPushPreferences() {
  return fetchApi<NotificationPushPreferences>('/notification-push-preferences/');
}
export function updateNotificationPushPreferences(data: Partial<NotificationPushPreferences>) {
  return fetchApi<NotificationPushPreferences>('/notification-push-preferences/', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function getAlerts(page = 1) {
  return fetchApi<Collection<NotificationApi>>(`/alerts/?page=${page}`);
}
/** Resolve a tapped notification against the current account before restoring a native destination. */
export function getAlertById(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) return Promise.reject(new Error('Invalid alert ID.'));
  return fetchApi<NotificationApi>(`/alerts/${id}/`, { cache: 'no-store' });
}
export function markAlertsRead(ids?: number[]) {
  return fetchApi<{ marked: number; unread: number }>('/alerts/mark-read/', {
    method: 'POST', body: JSON.stringify(ids ? { ids } : {}),
  });
}
export type AlertChannel = 'app_enabled' | 'email_enabled';

export interface AlertPreferences {
  categories: Record<string, { app_enabled: boolean; email_enabled: boolean }>;
  mandatory: string[];
  events?: Record<string, { category: string; label: string; channels: Partial<Record<AlertChannel, boolean | null>> }>;
}
const preferenceRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const preferenceChannel = (value: unknown) => typeof value === 'boolean' || value === null || value === undefined;

function validateAlertPreferences(value: unknown): AlertPreferences {
  if (!preferenceRecord(value)
    || !preferenceRecord(value.categories)
    || !Object.values(value.categories).every(row =>
      preferenceRecord(row) && typeof row.app_enabled === 'boolean' && typeof row.email_enabled === 'boolean')
    || !Array.isArray(value.mandatory) || !value.mandatory.every(entry => typeof entry === 'string')
    || (value.events !== undefined && (!preferenceRecord(value.events) || !Object.values(value.events).every(event =>
      preferenceRecord(event) && typeof event.category === 'string' && typeof event.label === 'string'
      && preferenceRecord(event.channels) && preferenceChannel(event.channels.app_enabled)
      && preferenceChannel(event.channels.email_enabled))))) {
    throw new Error('Invalid alert preferences response.');
  }
  return value as unknown as AlertPreferences;
}

export function getAlertPreferences() {
  return fetchApi<unknown>('/alert-preferences/').then(validateAlertPreferences);
}
export function updateAlertPreferences(category: string, values: { app_enabled?: boolean; email_enabled?: boolean }) {
  return fetchApi<unknown>('/alert-preferences/', { method: 'PATCH', body: JSON.stringify({ category, ...values }) })
    .then(validateAlertPreferences);
}
export function updateAlertEventPreference(kind: string, values: Partial<Record<AlertChannel, boolean | null>>) {
  return fetchApi<unknown>('/alert-preferences/', { method: 'PATCH', body: JSON.stringify({ kind, ...values }) })
    .then(validateAlertPreferences);
}

export async function fetchAlertsPage(page = 1) {
  const data = await getAlerts(page);
  const list = Array.isArray(data) ? data : data.results;
  return { results: list.map(mapNotification), next: data.next ?? null,
    unread: !Array.isArray(data) && typeof (data as any).unread_count === 'number' ? (data as any).unread_count as number : undefined };
}
