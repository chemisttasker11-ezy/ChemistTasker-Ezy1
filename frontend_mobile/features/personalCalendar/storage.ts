import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import type { CalendarState } from './model';

const key = (accountId: number) => `ct.personal-calendar.v1.${accountId}`;
const deviceKey = 'ct.personal-calendar.device.v1';
let devicePromise: Promise<string> | null = null;
const epochs = new Map<number, number>();
const writes = new Map<number, Promise<void>>();
const stops = new Map<number, Promise<void>>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const calendarEpoch = (accountId: number) => epochs.get(accountId) || 0;
export function invalidateCalendar(accountId: number) { epochs.set(accountId, calendarEpoch(accountId) + 1); }

export function calendarDeviceId(): Promise<string> {
  if (!devicePromise) devicePromise = (async () => {
    // Device-only keychain storage is not transferred to another iPhone by a
    // backup. Expo SecureStore excludes its Android keys from Auto Backup.
    const saved = await SecureStore.getItemAsync(deviceKey);
    if (saved && uuid.test(saved)) return saved;
    if (saved) throw new Error('The calendar device identity cannot be read. Contact support before linking.');
    const id = randomUUID();
    await SecureStore.setItemAsync(deviceKey, id, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    return id;
  })().catch(failure => { devicePromise = null; throw failure; });
  return devicePromise;
}

async function emptyState(accountId: number): Promise<CalendarState> {
  return { version: 1, accountId, deviceId: await calendarDeviceId(), scopeId: randomUUID(), consentId: null,
    enabled: false, exportEnabled: true, importEnabled: false, selectedCalendarIds: [],
    outputCalendarId: null, events: {}, recoveryWindow: null };
}

export async function readCalendarState(accountId: number): Promise<CalendarState> {
  // Reconnection waits for logout cleanup, including native deletes. Otherwise
  // a fast sign-in could create work that the preceding logout then removes.
  await stops.get(accountId)?.catch(() => undefined);
  return readState(accountId);
}

async function readState(accountId: number): Promise<CalendarState> {
  await writes.get(accountId)?.catch(() => undefined);
  const raw = await AsyncStorage.getItem(key(accountId));
  if (!raw) return emptyState(accountId);
  try {
    const value = JSON.parse(raw) as CalendarState;
    if (value.version !== 1 || value.accountId !== accountId || !uuid.test(value.deviceId) || !uuid.test(value.scopeId)
      || (value.consentId !== null && !uuid.test(value.consentId)) || !Array.isArray(value.selectedCalendarIds)
      || value.selectedCalendarIds.some(id => typeof id !== 'string') || !value.events || typeof value.events !== 'object'
      || Array.isArray(value.events) || Object.values(value.events).some(id => typeof id !== 'string')
      || typeof value.enabled !== 'boolean' || typeof value.exportEnabled !== 'boolean' || typeof value.importEnabled !== 'boolean'
      || (value.outputCalendarId !== null && typeof value.outputCalendarId !== 'string')
      || (value.recoveryWindow !== null && (!Number.isFinite(Date.parse(value.recoveryWindow?.start))
          || !Number.isFinite(Date.parse(value.recoveryWindow?.end)) || Date.parse(value.recoveryWindow.end) <= Date.parse(value.recoveryWindow.start)))) {
      throw new Error('Invalid saved calendar settings');
    }
    if (value.deviceId !== await calendarDeviceId()) {
      return { ...await emptyState(accountId), lastError: 'These settings came from another device. Reconnect on this phone to give calendar consent.' };
    }
    return value;
  } catch {
    throw new Error('Saved calendar settings could not be read. They have been preserved; contact support before reconnecting.');
  }
}

export async function writeCalendarState(accountId: number, state: CalendarState, epoch: number): Promise<void> {
  if (state.accountId !== accountId) throw new Error('Calendar state belongs to a different account.');
  const serialized = JSON.stringify(state);
  const write = (writes.get(accountId) || Promise.resolve()).catch(() => undefined).then(async () => {
    if (calendarEpoch(accountId) !== epoch) throw new Error('Calendar session ended.');
    await AsyncStorage.setItem(key(accountId), serialized);
  });
  writes.set(accountId, write);
  await write;
  if (calendarEpoch(accountId) !== epoch) throw new Error('Calendar session ended.');
}

/** Invalidates synchronously at sign-out; tombstones contain no event contents. */
export function stopCalendarSession(accountId: number): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  const existing = stops.get(accountId);
  if (existing) return existing;
  invalidateCalendar(accountId);
  const work = cleanupSession(accountId, calendarEpoch(accountId));
  stops.set(accountId, work);
  return work.finally(() => { if (stops.get(accountId) === work) stops.delete(accountId); });
}

async function cleanupSession(accountId: number, epoch: number): Promise<void> {
  const state = await readState(accountId);
  state.enabled = false; state.selectedCalendarIds = []; state.pendingConsent = undefined;
  state.pendingDisconnect = !!state.consentId; state.lastSyncAt = undefined;
  await writeCalendarState(accountId, state, epoch);
  // A native operation may be completing. Its engine checks the epoch after
  // every await and removes a just-created event when this fence has changed.
  const { nativeCalendar } = await import('./device');
  const { managedKey } = await import('./model');
  if (!await nativeCalendar.permission()) return;
  const events = new Map();
  if (state.outputCalendarId && state.recoveryWindow) {
    const calendars = await nativeCalendar.calendars();
    if (calendars.some(row => row.id === state.outputCalendarId)) {
      for (const event of await nativeCalendar.events([state.outputCalendarId], state.recoveryWindow)) events.set(event.id, event);
    }
  }
  for (const id of Object.values(state.events)) { const event = await nativeCalendar.event(id); if (event) events.set(event.id, event); }
  for (const event of events.values()) if (managedKey(event, state.scopeId)) await nativeCalendar.remove(event.id, event.marker);
  state.events = {}; state.outputCalendarId = null; state.recoveryWindow = null;
  await writeCalendarState(accountId, state, epoch);
}
