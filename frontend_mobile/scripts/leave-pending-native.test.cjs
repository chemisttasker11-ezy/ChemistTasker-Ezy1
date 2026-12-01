const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { load, deferred } = require('./m4-notification-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const sid = 'a'.repeat(32);
const jwt = (account = 7, session = sid, rotation = 'first') => `header.${Buffer.from(JSON.stringify({ user_id: account, sid: session, jti: rotation })).toString('base64url')}.signature`;
const body = { pharmacy_id: 9, account_id: 12, through: '2026-12-01T00:00:00Z', request_key: 'saved-native-accrual' };
const receipt = request => ({ pharmacy_id: 9, account_id: 12, entry_id: 30, kind: 'ACCRUAL', source_type: 'STANDALONE_ACCRUAL',
  source_key: request.request_key, source_version: '1', effective_at: request.through, quantity: '0.500000', reverses_id: null, leave_id: null });

function harness(existing) {
  const data = existing ?? new Map([['REFRESH_KEY', jwt()]]), writes = [];
  const state = { current: true, clearCount: 0, hold: null, truncate: false };
  const secure = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: async key => data.get(key) ?? null,
    setItemAsync: async (key, value, options) => {
      writes.push([key, value, options]);
      if (state.hold && /\.0$/.test(key)) { const hold = state.hold; state.hold = null; hold.entered.resolve(); await hold.release.promise; }
      data.set(key, state.truncate && /\.0$/.test(key) ? value.slice(1) : value);
    },
    deleteItemAsync: async key => { data.delete(key); },
  };
  const scope = load('utils/pendingSessionScope.ts', { 'expo-secure-store': secure,
    'react-native': { Platform: { OS: 'android' } }, './apiUrl': { resolveApiBaseUrl: () => 'https://api.example.test/api/v1' } }, { Buffer });
  const store = load('../shared-core/src/domains/workforce/leavePendingStorage.ts', {});
  const receipts = load('../shared-core/src/domains/workforce/leaveAdministrationReceipts.ts', {});
  const command = load('../shared-core/src/domains/workforce/leaveAdministration.ts', { './leaveAdministrationReceipts': receipts });
  const pending = load('features/workforce/leavePending.ts', {
    'expo-secure-store': secure, 'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digestStringAsync: async (algorithm, value) => { assert.equal(algorithm, 'SHA-256'); return createHash('sha256').update(value).digest('hex'); } },
    '@chemisttasker/shared-core': { ...store, clearLeaveCommandSessions: () => { state.clearCount++; } },
    '../../utils/pendingSessionScope': scope,
  });
  const bind = (account = 7) => pending.bindNativeLeavePending(account, 9, () => state.current);
  return { data, writes, state, pending, command, bind };
}

test('actual native leave adapter securely restores exact unknown command after restart and refresh rotation', async () => {
  const h = harness(), sent = [];
  const session = h.command.createLeaveCommandSession(async (kind, request) => { sent.push([kind, plain(request)]); throw Error('response lost'); }, { storage: h.bind() });
  await assert.rejects(session.run('accruals', body), /response lost/);
  assert.ok(h.writes.length >= 3);
  assert.ok(h.writes.every(([, , options]) => options.keychainAccessible === 6));
  assert.ok(h.writes.every(([, value]) => !value.includes('signature') && !value.includes('header.')));
  h.data.set('REFRESH_KEY', jwt(7, sid, 'rotated'));
  const restarted = harness(h.data), retry = restarted.command.createLeaveCommandSession(async (kind, request) => {
    sent.push([kind, plain(request)]); return receipt(request);
  }, { storage: restarted.bind() });
  await retry.ready(); assert.equal(sent.length, 1); assert.deepEqual(plain(retry.pending), { kind: 'accruals', body });
  await retry.retry(); assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual([...h.data.keys()], ['REFRESH_KEY']);
});

test('actual native leave adapter rejects a foreign account claim before reading or dispatching its operation', async () => {
  const h = harness(); h.data.set('REFRESH_KEY', jwt(99)); let sent = 0;
  const session = h.command.createLeaveCommandSession(async () => { sent++; }, { storage: h.bind() });
  await assert.rejects(session.run('accruals', body), /current native account session/);
  assert.equal(sent, 0); assert.equal(h.writes.length, 0);
});

test('actual native leave adapter verifies secure-storage readback before a financial write can leave the client', async () => {
  const h = harness(); h.state.truncate = true; let sent = 0;
  const session = h.command.createLeaveCommandSession(async (_kind, request) => { sent++; return receipt(request); }, { storage: h.bind() });
  await assert.rejects(session.run('accruals', body), /could not be read/);
  assert.equal(sent, 0); assert.deepEqual(plain(session.pending), { kind: 'accruals', body });
  h.state.truncate = false; await session.retry(); assert.equal(sent, 1);
});

test('actual native logout fences an awaited write and removes its encrypted chunks before another session', async () => {
  const h = harness(), hold = { entered: deferred(), release: deferred() }; h.state.hold = hold;
  let sent = 0;
  const session = h.command.createLeaveCommandSession(async () => { sent++; }, { storage: h.bind(), isCurrent: () => h.state.current });
  const writing = session.run('accruals', body), rejected = assert.rejects(writing, /session changed/);
  await hold.entered.promise; h.state.current = false;
  const stopping = h.pending.stopLeavePendingSession(); assert.equal(h.state.clearCount, 1);
  hold.release.resolve(); await rejected; await stopping;
  assert.equal(sent, 0); assert.deepEqual([...h.data.keys()], ['REFRESH_KEY']);
});
