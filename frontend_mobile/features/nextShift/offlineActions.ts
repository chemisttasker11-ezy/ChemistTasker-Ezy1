import * as SecureStore from 'expo-secure-store';
import {
  recordWorkerShiftEvidence, submitOfflineAvailabilityChange,
  type OfflineAvailabilityChange, type ShiftEvidencePayload,
} from '@chemisttasker/shared-core';
import { idempotencyKey } from '../parity/utils';

export type SafeOfflineAction =
  | { kind: 'availability'; payload: OfflineAvailabilityChange }
  | { kind: 'note'; payload: Extract<ShiftEvidencePayload, { kind: 'note' }> }
  | { kind: 'location'; payload: Extract<ShiftEvidencePayload, { kind: 'location' }> };
export type QueueScope = { userId: number; isCurrent: () => boolean; revocation: number };
export type OfflineDraft = {
  slot: number; id: string; state: 'pending' | 'needs-review' | 'unreadable' | 'recorded';
  error?: string; action?: SafeOfflineAction;
};
type Header = { v: 1; epoch: string; id: string; parts: number; state: 'pending' | 'needs-review' | 'recorded'; error?: string };
type Storage = Pick<typeof SecureStore, 'getItemAsync' | 'setItemAsync' | 'deleteItemAsync'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_DRAFTS = 20, MAX_PARTS = 16, PART_SIZE = 400;
const TTL = 14 * 86400000;
const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const iso = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const object = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const only = (value: Record<string, any>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));

/** Runtime allowlist as well as a TypeScript union: stored data can never choose an API path or arbitrary mutation. */
export function isSafeOfflineAction(value: unknown): value is SafeOfflineAction {
  if (!object(value) || !only(value, ['kind', 'payload']) || !object(value.payload)) return false;
  const p = value.payload;
  if (!UUID.test(p.request_id) || !iso(p.observed_at)) return false;
  if (value.kind === 'availability') {
    if (!only(p, ['request_id', 'operation', 'observed_at', 'id', 'expected_updated_at', 'values'])) return false;
    if (!['create', 'update', 'delete'].includes(p.operation)) return false;
    if (p.operation === 'create' ? ('id' in p || 'expected_updated_at' in p)
      : (!positive(p.id) || !iso(p.expected_updated_at))) return false;
    if (p.operation === 'delete') return p.values === undefined;
    if (!object(p.values) || !Object.keys(p.values).length) return false;
    if (!only(p.values, ['date', 'start_time', 'end_time', 'is_all_day', 'is_recurring',
      'recurring_days', 'recurring_end_date', 'notify_new_shifts', 'notes'])) return false;
    if (p.values.notes != null && (typeof p.values.notes !== 'string' || p.values.notes.length > 1000)) return false;
    return JSON.stringify(value).length <= MAX_PARTS * PART_SIZE;
  }
  if (!['note', 'location'].includes(value.kind) || p.kind !== value.kind
    || !positive(p.assignment_id) || !positive(p.shift_id) || !positive(p.slot_id) || !/^\d{4}-\d{2}-\d{2}$/.test(p.work_date)
    || !iso(p.expected_start) || !iso(p.expected_end) || Date.parse(p.expected_end) <= Date.parse(p.expected_start)) return false;
  const common = ['request_id', 'kind', 'assignment_id', 'shift_id', 'slot_id', 'work_date', 'expected_start', 'expected_end', 'observed_at'];
  if (value.kind === 'note') return only(p, [...common, 'note']) && typeof p.note === 'string'
    && p.note.trim().length > 0 && p.note.length <= 1000;
  return only(p, [...common, 'latitude', 'longitude', 'accuracy_m'])
    && [['latitude', 90], ['longitude', 180], ['accuracy_m', 10000]].every(([key, bound]) => {
      const raw = p[key];
      return typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw) && Number.isFinite(Number(raw))
        && Math.abs(Number(raw)) <= Number(bound) && (key !== 'accuracy_m' || Number(raw) >= 0);
    });
}

export function createOfflineActionQueue({
  storage, send, newId = idempotencyKey, now = Date.now,
}: {
  storage: Storage; send: (action: SafeOfflineAction) => Promise<unknown>;
  newId?: () => string; now?: () => number;
}) {
  let serial: Promise<unknown> = Promise.resolve();
  const revisions = new Map<number, number>();
  const running = new Map<number, Promise<void>>();
  const listeners = new Set<(userId: number) => void>();
  const prefix = (id: number) => `ct.offline.safe.v1.${id}`;
  const headKey = (id: number, slot: number) => `${prefix(id)}.${slot}.header`;
  const partKey = (id: number, slot: number, part: number) => `${prefix(id)}.${slot}.${part}`;
  const ordered = <T,>(fn: () => Promise<T>): Promise<T> => {
    const work = serial.catch(() => undefined).then(fn); serial = work.catch(() => undefined); return work;
  };
  const changed = (id: number) => { for (const listener of listeners) listener(id); };
  const guard = (scope: QueueScope) => {
    if (!positive(scope.userId) || !scope.isCurrent() || (revisions.get(scope.userId) || 0) !== scope.revocation) {
      throw new Error('Your session changed. This draft was not sent.');
    }
  };
  async function epoch(scope: QueueScope): Promise<string> {
    guard(scope);
    const key = `${prefix(scope.userId)}.epoch`;
    let value = await storage.getItemAsync(key);
    guard(scope);
    if (value !== null && !UUID.test(value)) throw new Error('Saved drafts cannot be read. Sign out to clear this account’s saved drafts.');
    if (!value) {
      value = newId();
      await storage.setItemAsync(key, value);
      guard(scope);
    }
    return value;
  }
  function expired(action: SafeOfflineAction): boolean {
    const observed = Date.parse(action.payload.observed_at);
    return observed < now() - TTL || observed > now() + 5 * 60000;
  }
  async function read(scope: QueueScope, expectedEpoch: string): Promise<OfflineDraft[]> {
    guard(scope);
    const rows: OfflineDraft[] = [];
    for (let slot = 0; slot < MAX_DRAFTS; slot++) {
      const raw = await storage.getItemAsync(headKey(scope.userId, slot));
      guard(scope);
      if (!raw) continue;
      try {
        const header: Header = JSON.parse(raw);
        // Logout rotates the epoch before deleting. Interrupted cleanup cannot revive an old account's draft.
        if (UUID.test(header.epoch) && header.epoch !== expectedEpoch) continue;
        if (header.v !== 1 || header.epoch !== expectedEpoch || !UUID.test(header.id)
          || !Number.isInteger(header.parts) || header.parts < 1 || header.parts > MAX_PARTS
          || !['pending', 'needs-review', 'recorded'].includes(header.state)) throw new Error('invalid header');
        if (header.state === 'recorded') {
          rows.push({ slot, id: header.id, state: 'recorded', error: 'Recorded by the server. Clearing this phone’s saved copy.' });
          continue;
        }
        const parts = await Promise.all(Array.from({ length: header.parts }, (_, part) =>
          storage.getItemAsync(partKey(scope.userId, slot, part))));
        guard(scope);
        if (parts.some(part => part === null)) throw new Error('missing saved draft');
        const action = JSON.parse(parts.join(''));
        if (!isSafeOfflineAction(action) || action.payload.request_id !== header.id) throw new Error('invalid action');
        rows.push({ slot, id: header.id, action, state: expired(action) ? 'needs-review' : header.state,
          error: expired(action) ? 'This draft is older than 14 days or its device time is invalid. Review it before creating a new change.' : header.error });
      } catch {
        guard(scope);
        rows.push({ slot, id: `unreadable-${slot}`, state: 'unreadable',
          error: 'This saved draft cannot be read. It has been kept on this phone and will not be overwritten or sent.' });
      }
    }
    return rows;
  }
  async function list(scope: QueueScope): Promise<OfflineDraft[]> {
    return ordered(async () => read(scope, await epoch(scope)));
  }
  function intent(action: SafeOfflineAction) {
    const { request_id: _request, observed_at: _observed, ...payload } = action.payload;
    return JSON.stringify({ kind: action.kind, payload });
  }
  async function enqueue(scope: QueueScope, action: SafeOfflineAction): Promise<string> {
    if (!isSafeOfflineAction(action) || expired(action)) throw new Error('This action cannot be saved for offline sync. Review the fields and device time.');
    return ordered(async () => {
      const currentEpoch = await epoch(scope);
      const rows = await read(scope, currentEpoch);
      const duplicate = rows.find(row => row.action && (row.id === action.payload.request_id
        || (!expired(row.action) && intent(row.action) === intent(action))));
      if (duplicate) {
        if (duplicate.id === action.payload.request_id && JSON.stringify(duplicate.action) !== JSON.stringify(action)) {
          throw new Error('This saved request already belongs to a different draft.');
        }
        return duplicate.id;
      }
      const slot = Array.from({ length: MAX_DRAFTS }, (_, index) => index).find(index => !rows.some(row => row.slot === index));
      if (slot === undefined) throw new Error('Your 20 saved changes are full. Sync or discard a draft before saving another.');
      const body = Array.from(JSON.stringify(action));
      const parts = Math.ceil(body.length / PART_SIZE);
      // First mark the slot as reserved. A crash during a write surfaces as an unreadable draft,
      // instead of silently reusing its space and losing the user's intention.
      const header: Header = { v: 1, epoch: currentEpoch, id: action.payload.request_id, parts, state: 'pending' };
      guard(scope);
      await storage.setItemAsync(headKey(scope.userId, slot), JSON.stringify({ ...header, parts: 0 }));
      for (let part = 0; part < parts; part++) {
        guard(scope);
        await storage.setItemAsync(partKey(scope.userId, slot, part), body.slice(part * PART_SIZE, (part + 1) * PART_SIZE).join(''));
      }
      guard(scope);
      await storage.setItemAsync(headKey(scope.userId, slot), JSON.stringify(header));
      guard(scope);
      changed(scope.userId);
      return header.id;
    });
  }
  async function discard(scope: QueueScope, draft: Pick<OfflineDraft, 'slot' | 'id'>) {
    return ordered(async () => {
      const rows = await read(scope, await epoch(scope));
      if (!rows.some(row => row.slot === draft.slot && row.id === draft.id)) return;
      guard(scope);
      // Keep the header until body deletion completes. A failed discard remains visible.
      for (let part = 0; part < MAX_PARTS; part++) {
        guard(scope); await storage.deleteItemAsync(partKey(scope.userId, draft.slot, part));
      }
      guard(scope); await storage.deleteItemAsync(headKey(scope.userId, draft.slot));
      guard(scope); changed(scope.userId);
    });
  }
  async function setState(scope: QueueScope, draft: OfflineDraft, state: Header['state'], message?: string) {
    await ordered(async () => {
      const currentEpoch = await epoch(scope);
      const raw = await storage.getItemAsync(headKey(scope.userId, draft.slot));
      guard(scope);
      if (!raw) return;
      const header: Header = JSON.parse(raw);
      if (header.id !== draft.id || header.epoch !== currentEpoch) return;
      await storage.setItemAsync(headKey(scope.userId, draft.slot), JSON.stringify({ ...header, state, error: message }));
      guard(scope); changed(scope.userId);
    });
  }
  function sync(scope: QueueScope): Promise<void> {
    guard(scope);
    const existing = running.get(scope.userId);
    if (existing) return existing;
    const work = (async () => {
      for (let count = 0; count < MAX_DRAFTS; count++) {
        const next = (await list(scope)).find(row => row.state === 'recorded' || (row.state === 'pending' && row.action));
        if (!next) return;
        guard(scope);
        try {
          if (next.state !== 'recorded' && next.action) {
            const acknowledgement = await send(next.action);
            guard(scope);
            if (!object(acknowledgement) || acknowledgement.request_id !== next.id || !positive(acknowledgement.id)
              || (next.action.kind === 'availability'
                ? acknowledgement.operation !== next.action.payload.operation
                : acknowledgement.kind !== next.action.kind || acknowledgement.status !== 'recorded')) {
              throw new Error('The server response did not acknowledge this saved request.');
            }
            await setState(scope, next, 'recorded');
          }
          guard(scope);
          await discard(scope, next);
        } catch (error: any) {
          guard(scope);
          const status = Number(error?.status ?? error?.response?.status);
          if ([400, 403, 404, 409, 410, 422].includes(status)) {
            await setState(scope, next, 'needs-review', status === 409
              ? 'The saved booking or availability changed. Refresh the current record, review this draft, then discard it and create a new change.'
              : 'The server did not accept this saved change. Review the current record and your access. Your draft is still here.');
            continue;
          }
          // A timeout, disconnect, rate limit or auth failure can have an unknown result.
          // Keep the exact body/key for the next live session-safe attempt; do not claim success.
          return;
        }
      }
    })();
    running.set(scope.userId, work);
    void work.finally(() => { if (running.get(scope.userId) === work) running.delete(scope.userId); }).catch(() => undefined);
    return work;
  }
  async function clear(userId: number) {
    if (!positive(userId)) return;
    revisions.set(userId, (revisions.get(userId) || 0) + 1);
    running.delete(userId);
    await ordered(async () => {
      const failures: unknown[] = [];
      try { await storage.setItemAsync(`${prefix(userId)}.epoch`, newId()); } catch (error) { failures.push(error); }
      for (let slot = 0; slot < MAX_DRAFTS; slot++) {
        for (const key of [headKey(userId, slot), ...Array.from({ length: MAX_PARTS }, (_, part) => partKey(userId, slot, part))]) {
          try { await storage.deleteItemAsync(key); } catch (error) { failures.push(error); }
        }
      }
      changed(userId);
      if (failures.length) throw new Error('Some protected drafts could not be removed from this phone.');
    });
  }
  return {
    scope: (userId: number, isCurrent: () => boolean): QueueScope => ({ userId, isCurrent, revocation: revisions.get(userId) || 0 }),
    list, enqueue, discard, sync, clear,
    subscribe: (listener: (userId: number) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export const offlineActions = createOfflineActionQueue({
  storage: SecureStore,
  send: action => action.kind === 'availability'
    ? submitOfflineAvailabilityChange(action.payload)
    : recordWorkerShiftEvidence(action.payload),
});

export const clearOfflineActions = offlineActions.clear;
