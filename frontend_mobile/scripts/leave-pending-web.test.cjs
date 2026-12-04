const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { load, deferred } = require('./m4-notification-harness.cjs');

function storage() {
  const data = new Map();
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}
const body = { pharmacy_id: 9, account_id: 12, through: '2026-12-01T00:00:00Z', request_key: 'exact-existing-request' };
const command = { kind: 'accruals', body };
const receipt = { pharmacy_id: 9, account_id: 12, entry_id: 40, kind: 'ACCRUAL', source_type: 'STANDALONE_ACCRUAL',
  source_key: body.request_key, source_version: '1', effective_at: body.through, quantity: '0.000000', reverses_id: null, leave_id: null };
const plain = value => JSON.parse(JSON.stringify(value));
function harness(options = {}) {
  const localStorage = storage(), sessionStorage = storage();
  localStorage.setItem('ct:cookie-session-version', 'login-one');
  localStorage.setItem('ct:storage-owner', '7'); sessionStorage.setItem('ct:storage-owner', '7');
  const state = { generation: 0, clearCount: 0, listener: null };
  const disk = load('../shared-core/src/domains/workforce/leavePendingStorage.ts', {});
  const receipts = load('../shared-core/src/domains/workforce/leaveAdministrationReceipts.ts', {});
  const commands = load('../shared-core/src/domains/workforce/leaveAdministration.ts', { './leaveAdministrationReceipts': receipts });
  const loadAdapter = () => load('../frontend_web/src/features/workforce/leavePending.ts', {
    '@chemisttasker/shared-core': { ...disk, clearLeaveCommandSessions() { state.clearCount++; } },
    '../../../landing_next/shared/browser-session': { getSessionGeneration: () => state.generation,
      watchSession: listener => { state.listener = listener; return () => {}; } },
    '../../constants/api': { API_BASE_URL: 'https://api.example.test/api/v1' },
  }, { window: { localStorage, sessionStorage, crypto: options.crypto ?? webcrypto,
    location: { origin: 'https://app.example.test' } }, TextEncoder });
  const adapter = loadAdapter();
  const bind = (source = adapter) => {
    const generation = state.generation;
    return source.bindWebLeavePending(7, 9, () => state.generation === generation);
  };
  return { localStorage, sessionStorage, state, commands, loadAdapter, bind };
}

test('actual web adapter recovers an exact pending command after reload in the same proven login', async () => {
  const h = harness(); await h.bind().save(command);
  const restored = h.bind(h.loadAdapter());
  assert.equal(restored.isCurrent(), true);
  assert.deepEqual(plain(await restored.load()), command);
  await restored.finish(command);
  assert.equal([...h.sessionStorage.data.keys()].some(key => key.startsWith('ct.leave.pending.')), false);
});

test('an older login cannot adopt and replay a saved command before its cross-tab event arrives', async () => {
  const h = harness(), binding = h.bind(); let submissions = 0;
  const session = h.commands.createLeaveCommandSession(async () => {
    if (++submissions === 1) throw new Error('Response lost');
    return receipt;
  }, { storage: binding, isCurrent: binding.isCurrent });
  await assert.rejects(session.run('accruals', body), /Response lost/);
  const oldManifest = h.sessionStorage.getItem('ct.leave.pending.v1.active');
  // LocalStorage is already shared; the old tab's session event is still queued.
  h.localStorage.setItem('ct:cookie-session-version', 'login-two');
  assert.equal(binding.isCurrent(), false);
  await assert.rejects(session.retry(), /session changed/);
  assert.equal(submissions, 1);
  assert.equal(h.sessionStorage.getItem('ct.leave.pending.v1.active'), oldManifest);
  assert.deepEqual(plain(session.pending.body), body);
});

test('both storage owners, pending login, sign-out and application generation fence retained bindings synchronously', async () => {
  const h = harness(), binding = h.bind();
  await binding.save(command);
  for (const [store, key, value] of [
    [h.localStorage, 'ct:storage-owner', '8'], [h.sessionStorage, 'ct:storage-owner', '8'],
    [h.localStorage, 'ct:cookie-session-version', 'pending:next-login'], [h.localStorage, 'ct:signed-out', '1'],
  ]) {
    const old = store.getItem(key); store.setItem(key, value);
    assert.equal(binding.isCurrent(), false);
    await assert.rejects(binding.load(), /session changed/);
    if (old === null) store.removeItem(key); else store.setItem(key, old);
  }
  h.state.generation++;
  assert.equal(binding.isCurrent(), false); await assert.rejects(binding.save(command), /session changed/);
});

test('a binding created before storage ownership is proven never adopts later credentials', async () => {
  const h = harness(); h.sessionStorage.removeItem('ct:storage-owner');
  const unproven = h.bind();
  h.sessionStorage.setItem('ct:storage-owner', '7');
  assert.equal(unproven.isCurrent(), false); await assert.rejects(unproven.save(command), /session changed/);
  const proven = h.bind(); await proven.save(command);
  assert.deepEqual(plain(await proven.load()), command);
});

test('a cookie login change during asynchronous digest blocks manifest publication and network dispatch', async () => {
  const entered = deferred(), release = deferred(); let held = false;
  const h = harness({ crypto: { subtle: { digest: async (...args) => {
    if (!held) { held = true; entered.resolve(); await release.promise; }
    return webcrypto.subtle.digest(...args);
  } } } });
  const binding = h.bind(); let submissions = 0;
  const session = h.commands.createLeaveCommandSession(async () => { submissions++; return receipt; },
    { storage: binding, isCurrent: binding.isCurrent });
  const saving = session.run('accruals', body);
  await entered.promise;
  h.localStorage.setItem('ct:cookie-session-version', 'login-two'); release.resolve();
  await assert.rejects(saving, /session changed/);
  assert.equal(submissions, 0); assert.equal(h.sessionStorage.getItem('ct.leave.pending.v1.active'), null);
});

test('controller dispatch uses the same captured identity after durable save has completed', async () => {
  const h = harness(), binding = h.bind(); let submissions = 0;
  const session = h.commands.createLeaveCommandSession(async () => { submissions++; return receipt; }, {
    isCurrent: binding.isCurrent,
    storage: { ...binding, save: async value => {
      await binding.save(value);
      h.localStorage.setItem('ct:cookie-session-version', 'login-two');
    } },
  });
  await assert.rejects(session.run('accruals', body), /session changed/);
  assert.equal(submissions, 0);
  assert.equal(JSON.parse(h.sessionStorage.getItem('ct.leave.pending.v1.active')).scope.sessionId, 'login-one');
});

test('session-event cleanup is ordered before a new proven login records its own command', async () => {
  const h = harness(); await h.bind().save(command);
  h.state.generation++; h.localStorage.setItem('ct:cookie-session-version', 'login-two');
  h.state.listener('login', true);
  const current = h.bind(), next = { ...command, body: { ...body, request_key: 'new-login-action' } };
  await current.save(next);
  assert.equal(h.state.clearCount, 1); assert.deepEqual(plain(await current.load()), next);
  assert.equal(JSON.parse(h.sessionStorage.getItem('ct.leave.pending.v1.active')).scope.sessionId, 'login-two');
});
