import type { LeaveCommandStorage, PendingLeaveCommand } from '../../contracts/workforceLeave';

export type LeavePendingScope = { environment: string; accountId: number; sessionId: string };
export interface LeavePendingDisk {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  digest(value: string): Promise<string>;
}
type Manifest = { version: 1; phase: 'READY' | 'RESOLVED'; scope: LeavePendingScope; pharmacyId: number;
  nonce: string; parts: number; length: number; digest: string };
const kinds = new Set(['policies', 'certifications', 'opening-import', 'grants', 'accruals', 'sources', 'service-evidence', 'adjustments', 'reversals', 'advances', 'taken', 'approval-corrections', 'dated-hours']);
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const sameScope = (one: LeavePendingScope, two: LeavePendingScope) => one.environment === two.environment && one.accountId === two.accountId && one.sessionId === two.sessionId;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export class LeavePendingStorageError extends Error {}
const unreadable = () => new LeavePendingStorageError('The saved leave operation could not be read or secured. Review its ledger receipt before starting another action.');

/** Transport recovery only. The API remains authoritative for every legal input and permission. */
export function createLeavePendingStorage(disk: LeavePendingDisk, namespace = 'ct.leave.pending.v1') {
  if (!/^[a-zA-Z0-9._-]+$/.test(namespace)) throw new Error('Invalid pending storage namespace.');
  const activeKey = `${namespace}.active`, stagingKey = `${namespace}.staging`;
  let epoch = 0, queue: Promise<unknown> = Promise.resolve(), cleanupFailed = false;
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(operation); queue = result.catch(() => undefined); return result;
  };
  const partKey = (manifest: Manifest, index: number) => `${namespace}.${manifest.nonce}.${index}`;
  const parse = (raw: string | null): Manifest | null => {
    if (raw === null) return null;
    try {
      const value = JSON.parse(raw);
      if (!object(value) || value.version !== 1 || !['READY', 'RESOLVED'].includes(String(value.phase))
        || !object(value.scope) || !positive(value.scope.accountId) || typeof value.scope.environment !== 'string'
        || !value.scope.environment || typeof value.scope.sessionId !== 'string' || !value.scope.sessionId
        || !positive(value.pharmacyId) || typeof value.nonce !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(value.nonce)
        || !positive(value.parts) || value.parts > 3000 || !positive(value.length) || value.length > 1000000
        || typeof value.digest !== 'string' || !/^[a-f0-9]{64}$/.test(value.digest)) throw unreadable();
      return value as unknown as Manifest;
    } catch { throw unreadable(); }
  };
  const readManifest = async (key: string, guard: () => void) => { const raw = await disk.getItem(key); guard(); return parse(raw); };
  const removeParts = async (manifest: Manifest, guard: () => void) => {
    for (let index = 0; index < manifest.parts; index++) { await disk.removeItem(partKey(manifest, index)); guard(); }
  };
  const readPayload = async (manifest: Manifest, guard: () => void): Promise<PendingLeaveCommand> => {
    let raw = '';
    for (let index = 0; index < manifest.parts; index++) {
      const value = await disk.getItem(partKey(manifest, index)); guard();
      if (value === null || [...value].length > 400) throw unreadable();
      raw += value;
    }
    if (raw.length !== manifest.length || await disk.digest(raw) !== manifest.digest) throw unreadable();
    guard();
    try {
      const value = JSON.parse(raw);
      if (!object(value) || Object.keys(value).some(key => !['kind', 'body'].includes(key))
        || !kinds.has(String(value.kind)) || !object(value.body) || value.body.pharmacy_id !== manifest.pharmacyId) throw unreadable();
      return value as unknown as PendingLeaveCommand;
    } catch { throw unreadable(); }
  };
  const cleanup = async (guard: () => void) => {
    const active = await readManifest(activeKey, guard), staged = await readManifest(stagingKey, guard);
    if (active) await removeParts(active, guard);
    if (staged && staged.nonce !== active?.nonce) await removeParts(staged, guard);
    await disk.removeItem(stagingKey); guard();
    await disk.removeItem(activeKey); guard();
    if (await disk.getItem(activeKey) !== null || await disk.getItem(stagingKey) !== null) throw unreadable();
    guard();
  };
  const recoverStaging = async (guard: () => void): Promise<Manifest | null> => {
    let active = await readManifest(activeKey, guard);
    const staged = await readManifest(stagingKey, guard);
    if (active?.phase === 'RESOLVED') { await cleanup(guard); active = null; }
    else if (staged) {
      // Network dispatch is impossible before the READY manifest is committed
      // and verified. Unpublished chunks therefore cannot represent a write.
      if (staged.nonce !== active?.nonce) await removeParts(staged, guard);
      await disk.removeItem(stagingKey); guard();
    }
    return active;
  };
  return {
    bind(pharmacyId: number, getScope: (assertCurrent: () => void) => Promise<LeavePendingScope>, isCurrent: () => boolean): LeaveCommandStorage {
      if (!positive(pharmacyId)) throw new Error('A current pharmacy scope is required.');
      const invoke = <T>(operation: (scope: LeavePendingScope, guard: () => void) => Promise<T>) => {
        const captured = epoch;
        return serialize(async () => {
          const guard = () => { if (captured !== epoch || !isCurrent()) throw new LeavePendingStorageError('Your session changed. Reopen leave balances before continuing.'); if (cleanupFailed) throw unreadable(); };
          guard(); const scope = await getScope(guard); guard();
          if (!positive(scope.accountId) || !scope.environment || !scope.sessionId) throw unreadable();
          return operation(scope, guard);
        });
      };
      const current = async (scope: LeavePendingScope, guard: () => void) => {
        const manifest = await recoverStaging(guard);
        if (!manifest) return null;
        if (!sameScope(manifest.scope, scope)) { await cleanup(guard); return null; }
        if (manifest.pharmacyId !== pharmacyId) throw new LeavePendingStorageError(`A saved leave operation for pharmacy #${manifest.pharmacyId} must be confirmed before another pharmacy operation.`);
        return { manifest, command: await readPayload(manifest, guard) };
      };
      return {
        load: () => invoke(async (scope, guard) => clone((await current(scope, guard))?.command ?? null)),
        save: command => invoke(async (scope, guard) => {
          if (!kinds.has(command.kind) || command.body.pharmacy_id !== pharmacyId) throw unreadable();
          const raw = JSON.stringify(command);
          if (!raw || raw.length > 1000000) throw new LeavePendingStorageError('This leave operation exceeds the bounded recovery record. Split the opening batch before posting.');
          const existing = await current(scope, guard);
          if (existing) { if (JSON.stringify(existing.command) !== raw) throw new LeavePendingStorageError('Confirm the saved leave operation before starting a different one.'); return; }
          const characters = [...raw], parts: string[] = [];
          for (let index = 0; index < characters.length; index += 400) parts.push(characters.slice(index, index + 400).join(''));
          const digest = await disk.digest(raw); guard();
          if (!/^[a-f0-9]{64}$/.test(digest)) throw unreadable();
          const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
          const manifest: Manifest = { version: 1, phase: 'READY', scope, pharmacyId, nonce, parts: parts.length, length: raw.length, digest };
          const encoded = JSON.stringify(manifest);
          await disk.setItem(stagingKey, encoded); guard();
          if (await disk.getItem(stagingKey) !== encoded) throw unreadable(); guard();
          for (let index = 0; index < parts.length; index++) { await disk.setItem(partKey(manifest, index), parts[index]); guard(); }
          if (JSON.stringify(await readPayload(manifest, guard)) !== raw) throw unreadable();
          await disk.setItem(activeKey, encoded); guard();
          if (await disk.getItem(activeKey) !== encoded) throw unreadable(); guard();
          await disk.removeItem(stagingKey); guard();
        }),
        finish: command => invoke(async (scope, guard) => {
          const existing = await current(scope, guard);
          if (!existing) return;
          if (JSON.stringify(existing.command) !== JSON.stringify(command)) throw unreadable();
          const resolved = JSON.stringify({ ...existing.manifest, phase: 'RESOLVED' });
          await disk.setItem(activeKey, resolved); guard();
          if (await disk.getItem(activeKey) !== resolved) throw unreadable(); guard();
          await cleanup(guard);
        }),
      };
    },
    stop(): Promise<void> {
      epoch++;
      return serialize(async () => {
        try { await cleanup(() => {}); cleanupFailed = false; }
        catch (error) { cleanupFailed = true; throw error; }
      });
    },
  };
}
