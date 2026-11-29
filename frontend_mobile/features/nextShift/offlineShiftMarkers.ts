import AsyncStorage from '@react-native-async-storage/async-storage';

export const SHIFT_MARKER_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const bases = ['saved_shift_ids', 'applied_shift_ids', 'applied_slot_ids', 'rejected_shift_ids', 'rejected_slot_ids'];
type Entry = { id: number; savedAt: number };
type Snapshot = { version: 1; epoch: string; entries: Entry[] };
let pending: Promise<void> = Promise.resolve();
let purgeSequence = 0;
const localEpochs = new Map<string, string>();
const epochKey = (account: string) => `ct.offline.shift-markers.epoch.v1.${account}`;
const accountFor = (key: string): string | null => {
  const parts = key.split(':');
  return parts.length === 5 && bases.includes(parts[0]) && /^[1-9][0-9]*$/.test(parts[4]) ? parts[4] : null;
};
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}
async function epochFor(account: string): Promise<string> {
  return localEpochs.get(account) ?? await AsyncStorage.getItem(epochKey(account)) ?? 'initial';
}
function entriesFrom(raw: string | null, epoch: string, includeExpired = false): Entry[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as Snapshot;
    // Legacy arrays have no reliable age. They must be refreshed from the live
    // board rather than silently receiving a new fourteen-day lifetime.
    if (value?.version !== 1 || value.epoch !== epoch || !Array.isArray(value.entries)) return [];
    const now = Date.now();
    return value.entries.filter(row => Number.isSafeInteger(row?.id) && row.id > 0 &&
      Number.isFinite(row.savedAt) && now >= row.savedAt &&
      (includeExpired || now - row.savedAt < SHIFT_MARKER_CACHE_TTL_MS)).slice(0, 1000);
  } catch { return []; }
}

/** Display markers only: these never authorize an application, offer or booking. */
export function readShiftMarkers(key: string, isCurrent: () => boolean): Promise<number[]> {
  return serialize(async () => {
    const account = accountFor(key);
    if (!account || !isCurrent()) return [];
    const [raw, epoch] = await Promise.all([AsyncStorage.getItem(key), epochFor(account)]);
    if (!isCurrent()) return [];
    const entries = entriesFrom(raw, epoch);
    if (raw && !entries.length) await AsyncStorage.removeItem(key);
    return isCurrent() ? entries.map(row => row.id) : [];
  });
}

export function writeShiftMarkers(key: string, ids: Iterable<number>, isCurrent: () => boolean): Promise<void> {
  const values = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 1000);
  return serialize(async () => {
    const account = accountFor(key);
    if (!account || !isCurrent()) return;
    const [raw, epoch] = await Promise.all([AsyncStorage.getItem(key), epochFor(account)]);
    if (!isCurrent()) return;
    const existing = new Map(entriesFrom(raw, epoch, true).map(row => [row.id, row]));
    const now = Date.now();
    const entries = values.map(id => existing.get(id) ?? { id, savedAt: now })
      .filter(row => now - row.savedAt < SHIFT_MARKER_CACHE_TTL_MS);
    if (!entries.length) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, JSON.stringify({ version: 1, epoch, entries } satisfies Snapshot));
  });
}

/** Purge is ordered after active writes; queued old-session writers are fenced by their caller. */
export function clearShiftMarkers(accountId: number | string): Promise<void> {
  const account = String(accountId);
  if (!/^[1-9][0-9]*$/.test(account)) return Promise.resolve();
  const epoch = `${Date.now()}:${++purgeSequence}`;
  localEpochs.set(account, epoch);
  return serialize(async () => {
    // A durable epoch invalidates all old scopes even if enumeration/removal is
    // interrupted. It is not a credential and carries no shift information.
    await AsyncStorage.setItem(epochKey(account), epoch);
    const keys = await AsyncStorage.getAllKeys();
    for (const key of keys) {
      if (accountFor(key) === account || bases.includes(key)) {
        try { await AsyncStorage.removeItem(key); }
        catch { await AsyncStorage.setItem(key, 'null'); }
      }
    }
  });
}
