import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Shift } from '@chemisttasker/shared-core';
import { sanitizeConfirmedShifts, verifyCachedConfirmedShift, type ConfirmedShiftDisplayRow } from './nextShiftModel';

type Snapshot = { savedAt: string; rows: ConfirmedShiftDisplayRow[] };
const key = (userId: number | string) => 'ct.offline.confirmed-shifts.v2.' + String(userId).replace(/[^a-zA-Z0-9_-]/g, '_');
export const CONFIRMED_SHIFT_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
let pendingWrite: Promise<void> = Promise.resolve();
const clearedAccounts = new Set<string>();

function queueSnapshot<T>(change: () => Promise<T>): Promise<T> {
 const result = pendingWrite.then(change);
 pendingWrite = result.then(() => undefined, () => undefined);
 return result;
}

/** Read-only, minimally scoped display snapshot. Never proof of a live booking. */
export async function readConfirmedShiftSnapshot(userId: number | string): Promise<Snapshot | null> {
 return queueSnapshot(async () => {
 try {
  if (clearedAccounts.has(key(userId))) return null;
  const raw = await AsyncStorage.getItem(key(userId));
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  const age = Date.now() - Date.parse(parsed?.savedAt);
  if (!parsed || !Array.isArray(parsed.rows) || !Number.isFinite(age) || age < 0 || age >= CONFIRMED_SHIFT_CACHE_TTL_MS) {
   await AsyncStorage.removeItem(key(userId));
   return null;
  }
  const rows: ConfirmedShiftDisplayRow[] = parsed.rows.filter((r: ConfirmedShiftDisplayRow) =>
   Number.isSafeInteger(r?.shiftId) && Number.isSafeInteger(r?.slotId) &&
   typeof r.pharmacy==='string' &&
   typeof r.address==='string' && typeof r.role==='string' &&
   typeof r.wallStart==='string' && typeof r.wallEnd==='string' &&
   ((typeof r.start==='string' && typeof r.end==='string' && typeof r.timeZone==='string') ||
    (r.start===null && r.end===null && r.timeZone===null))
  ).slice(0,100).map(verifyCachedConfirmedShift);
  return {savedAt:parsed.savedAt,rows};
 } catch {return null;}
 });
}

export async function saveConfirmedShiftSnapshot(userId: number | string, shifts: Shift[]): Promise<Snapshot> {
 const snapshot: Snapshot = {savedAt:new Date().toISOString(),rows:sanitizeConfirmedShifts(shifts,userId)};
 await queueSnapshot(async () => {
  await AsyncStorage.setItem(key(userId),JSON.stringify(snapshot));
  clearedAccounts.delete(key(userId));
 });
 return snapshot;
}

export async function clearConfirmedShiftSnapshot(userId: number | string): Promise<void> {
 await queueSnapshot(async () => {
  clearedAccounts.add(key(userId));
  try { await AsyncStorage.removeItem(key(userId)); }
  catch { await AsyncStorage.setItem(key(userId), JSON.stringify({savedAt:'',rows:[]})); }
 });
}
