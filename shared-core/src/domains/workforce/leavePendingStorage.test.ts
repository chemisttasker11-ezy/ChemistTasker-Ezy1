import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLeavePendingStorage, type LeavePendingDisk } from './leavePendingStorage';
import type { PendingLeaveCommand } from '../../contracts/workforceLeave';

const scope = { environment: 'https://api.example.test/api/v1', accountId: 7, sessionId: 'login-session-one' };
const command = (reason = 'Certified source'): PendingLeaveCommand => ({ kind: 'adjustments', body: {
  pharmacy_id: 9, account_id: 22, expected_revision: 1, amount: '0.125000', effective_at: '2026-12-01T00:00:00Z',
  source_key: 'exact-adjustment', source_version: '1', reason, source_reference: 'retained written evidence',
} });
function fixture() {
  const data = new Map<string, string>();
  const writes: [string, string][] = [];
  let hook: ((kind: string, key: string) => Promise<void>) | undefined;
  const disk: LeavePendingDisk = {
    getItem: async key => { await hook?.('get', key); return data.get(key) ?? null; },
    setItem: async (key, value) => { data.set(key, value); writes.push([key, value]); await hook?.('set', key); },
    removeItem: async key => { await hook?.('remove', key); data.delete(key); },
    digest: async value => createHash('sha256').update(value).digest('hex'),
  };
  return { data, disk, writes, setHook: (next?: typeof hook) => { hook = next; } };
}
const deferred = () => { let resolve!: () => void; return { promise: new Promise<void>(yes => { resolve = yes; }), resolve }; };

describe('durable exact leave command recovery', () => {
  it('restores a verified Unicode command after process recreation with bounded secure-storage chunks', async () => {
    const f = fixture(), saved = command('😀'.repeat(1400));
    await createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true).save(saved);
    const restored = createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true);
    expect(await restored.load()).toEqual(saved);
    expect(f.writes.filter(([key]) => /\.\d+$/.test(key)).length).toBeGreaterThan(3);
    expect(f.writes.every(([, value]) => Buffer.byteLength(value) < 2048)).toBe(true);
    const active = f.writes.findIndex(([key]) => key.endsWith('.active'));
    expect(f.writes.slice(active + 1).some(([key]) => /\.\d+$/.test(key))).toBe(false);
    await restored.finish(saved); expect(f.data.size).toBe(0);
  });

  it('allows exact retries but blocks a different command or pharmacy from overwriting an unknown operation', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk), own = store.bind(9, async () => scope, () => true);
    await own.save(command()); await own.save(command());
    await expect(own.save(command('different facts'))).rejects.toThrow('different one');
    await expect(store.bind(10, async () => scope, () => true).load()).rejects.toThrow('pharmacy #9');
    expect(await own.load()).toEqual(command());
  });

  it('removes a previous login partition without exposing its saved command to the next account', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk);
    await store.bind(9, async () => scope, () => true).save(command());
    const current = store.bind(9, async () => ({ ...scope, accountId: 8, sessionId: 'new-login' }), () => true);
    expect(await current.load()).toBeNull(); expect(f.data.size).toBe(0);
  });

  it('refuses missing or changed payload chunks before any replacement can be saved', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk), binding = store.bind(9, async () => scope, () => true);
    await binding.save(command());
    const part = [...f.data.keys()].find(key => /\.0$/.test(key))!;
    f.data.set(part, f.data.get(part)!.replace('0.125000', '9.000000'));
    const before = f.writes.length;
    await expect(binding.load()).rejects.toThrow('could not be read');
    await expect(binding.save(command('replacement'))).rejects.toThrow('could not be read');
    expect(f.writes).toHaveLength(before);
  });

  it('recovers an interrupted pre-dispatch staging write without mistaking it for a submitted command', async () => {
    const f = fixture(); let failed = false;
    f.setHook(async (kind, key) => { if (!failed && kind === 'set' && /\.0$/.test(key)) { failed = true; throw new Error('Storage interrupted'); } });
    const binding = createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true);
    await expect(binding.save(command())).rejects.toThrow('Storage interrupted');
    expect(f.data.has('ct.leave.pending.v1.active')).toBe(false);
    f.setHook();
    const restored = createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true);
    expect(await restored.load()).toBeNull(); expect(f.data.size).toBe(0);
    await restored.save(command()); expect(await restored.load()).toEqual(command());
  });

  it('restores the exact command if the committed manifest write succeeded but its acknowledgement was lost', async () => {
    const f = fixture();
    f.setHook(async (kind, key) => { if (kind === 'set' && key.endsWith('.active')) throw new Error('Write acknowledgement lost'); });
    await expect(createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true).save(command())).rejects.toThrow('acknowledgement');
    f.setHook();
    expect(await createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true).load()).toEqual(command());
  });

  it('finishes a confirmed tombstone after interrupted erasure instead of replaying a settled operation', async () => {
    const f = fixture(), binding = createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true);
    await binding.save(command());
    f.setHook(async (kind, key) => { if (kind === 'remove' && /\.0$/.test(key)) throw new Error('Erasure interrupted'); });
    await expect(binding.finish(command())).rejects.toThrow('Erasure interrupted');
    expect(JSON.parse(f.data.get('ct.leave.pending.v1.active')!).phase).toBe('RESOLVED');
    f.setHook();
    expect(await createLeavePendingStorage(f.disk).bind(9, async () => scope, () => true).load()).toBeNull();
    expect(f.data.size).toBe(0);
  });

  it('fences an in-flight write synchronously and serializes logout erasure before a new account write', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk), entered = deferred(), release = deferred();
    let paused = false;
    f.setHook(async (kind, key) => { if (!paused && kind === 'set' && /\.0$/.test(key)) { paused = true; entered.resolve(); await release.promise; } });
    const old = store.bind(9, async () => scope, () => true).save(command());
    await entered.promise;
    const stopped = store.stop();
    const nextScope = { ...scope, accountId: 8, sessionId: 'new-login' };
    const next = store.bind(9, async () => nextScope, () => true), saving = next.save(command('New account operation'));
    release.resolve();
    await expect(old).rejects.toThrow('session changed'); await stopped; await saving;
    expect(await next.load()).toEqual(command('New account operation'));
    expect(JSON.parse(f.data.get('ct.leave.pending.v1.active')!).scope).toEqual(nextScope);
  });

  it('fails closed after an erasure error and permits recovery only after ordered cleanup succeeds', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk), binding = store.bind(9, async () => scope, () => true);
    await binding.save(command());
    f.setHook(async kind => { if (kind === 'remove') throw new Error('Device storage locked'); });
    await expect(store.stop()).rejects.toThrow('Device storage locked');
    await expect(binding.load()).rejects.toThrow('could not be read');
    f.setHook(); await store.stop(); expect(await binding.load()).toBeNull();
  });

  it('checks current session after asynchronous claim reading and rejects malformed or oversized records', async () => {
    const f = fixture(), store = createLeavePendingStorage(f.disk); let current = true;
    const binding = store.bind(9, async () => { current = false; return scope; }, () => current);
    await expect(binding.save(command())).rejects.toThrow('session changed'); expect(f.data.size).toBe(0);
    current = true;
    await expect(store.bind(9, async () => scope, () => true).save(command('x'.repeat(1000000)))).rejects.toThrow('exceeds');
    f.data.set('ct.leave.pending.v1.active', '{"nonce":"../../outside"}');
    await expect(store.bind(9, async () => scope, () => true).load()).rejects.toThrow('could not be read');
  });
});
