const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const token = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const secondId = '33333333-3333-4333-8333-333333333333';
const storageKey = 'ct.profile-qr.pending.v1';
const sid = 'a'.repeat(32);
const jwt = (account = 7, session = sid, suffix = '') => `header.${Buffer.from(JSON.stringify({ user_id: account, sid: session, jti: suffix })).toString('base64url')}.signature`;
const intent = (kind = 'pharmacy', extra = {}) => ({ kind, request: { token, request_id: requestId, pharmacy_id: 4,
  ...(kind === 'pharmacy' ? { application: { first_name: 'Synthetic', mobile_number: '0400111222', date_of_birth: '1990-04-05' } } : {}), ...extra } });

function fixture(existing) {
  const disk = existing || new Map([['REFRESH_KEY', jwt()]]), operations = [];
  const state = { environment: 'https://api.synthetic.test/api/v1', current: true, platform: 'android', setError: false, deleteError: false, holdSet: null, holdRead: null };
  const secure = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: async key => {
      if (key === storageKey && state.holdRead) { const hold = state.holdRead; state.holdRead = null; hold.entered.resolve(); await hold.release.promise; }
      operations.push(['read', key]); return disk.get(key) ?? null;
    },
    setItemAsync: async (key, value, options) => {
      operations.push(['set', key, options]);
      if (state.holdSet) { const hold = state.holdSet; state.holdSet = null; hold.entered.resolve(); await hold.release.promise; }
      if (state.setError) throw Error('SecureStore unavailable');
      disk.set(key, value);
    },
    deleteItemAsync: async key => { operations.push(['delete', key]); if (state.deleteError) throw Error('Keychain busy'); disk.delete(key); },
  };
  const scope = load('utils/pendingSessionScope.ts', {
    'expo-secure-store': secure, 'react-native': { Platform: { get OS() { return state.platform; } } },
    './apiUrl': { resolveApiBaseUrl: () => state.environment },
  }, { Buffer });
  const pending = load('features/profileQr/pending.ts', {
    'expo-secure-store': secure, 'react-native': { Platform: { get OS() { return state.platform; } } },
    '../../utils/pendingSessionScope': scope,
  }, { Buffer });
  return { disk, state, secure, operations, pending, current: () => state.current };
}

test('the exact request survives process restart and refresh rotation without persisting scanned profile or credentials', async () => {
  const f = fixture(), value = intent();
  assert.deepEqual(plain(await f.pending.savePendingProfileQr(7, value, f.current)), value);
  const stored = JSON.parse(f.disk.get(storageKey));
  assert.deepEqual(Object.keys(stored).sort(), ['accountId', 'environment', 'pending', 'sessionId', 'version']);
  assert.equal(f.disk.get(storageKey).includes('signature'), false);
  assert.equal(stored.pending.request.application.date_of_birth, '1990-04-05');
  assert.deepEqual(plain(f.operations.find(row => row[0] === 'set')[2]), { keychainAccessible: 6 });
  f.disk.set('REFRESH_KEY', jwt(7, sid, 'rotated'));
  const restarted = fixture(f.disk);
  assert.deepEqual(plain(await restarted.pending.loadPendingProfileQr(7, restarted.current)), value);
});

test('another account, API environment or new login session cannot recover a previous request', async () => {
  const f = fixture(); await f.pending.savePendingProfileQr(7, intent(), f.current);
  f.disk.set('REFRESH_KEY', jwt(8));
  assert.equal(await f.pending.loadPendingProfileQr(8, f.current), null);
  await assert.rejects(f.pending.loadPendingProfileQr(7, f.current));
  f.disk.set('REFRESH_KEY', jwt(7, 'b'.repeat(32)));
  assert.equal(await fixture(f.disk).pending.loadPendingProfileQr(7, f.current), null);
  f.disk.set('REFRESH_KEY', jwt()); f.state.environment = 'https://other.synthetic.test/api/v1';
  assert.equal(await f.pending.loadPendingProfileQr(7, f.current), null);
});

test('unknown request remains immutable and duplicate preparations share the exact key', async () => {
  const f = fixture(), first = intent();
  const values = await Promise.all([f.pending.savePendingProfileQr(7, first, f.current), f.pending.savePendingProfileQr(7, first, f.current)]);
  assert.deepEqual(plain(values), [first, first]);
  await assert.rejects(f.pending.savePendingProfileQr(7, intent('pharmacy', { request_id: secondId }), f.current), /Finish the saved/);
  await assert.rejects(f.pending.savePendingProfileQr(7, intent('pharmacy', { application: { first_name: 'Changed' } }), f.current), /Finish the saved/);
  await assert.rejects(f.pending.finishPendingProfileQr(7, secondId, f.current));
  assert.deepEqual(plain(await f.pending.loadPendingProfileQr(7, f.current)), first);
  await f.pending.finishPendingProfileQr(7, requestId, f.current);
  assert.equal(await f.pending.loadPendingProfileQr(7, f.current), null);
});

test('logout invalidates a write in flight and removes the late encrypted payload in queue order', async () => {
  const f = fixture(), hold = { entered: deferred(), release: deferred() }; f.state.holdSet = hold;
  const writing = f.pending.savePendingProfileQr(7, intent(), f.current);
  const rejected = assert.rejects(writing, /session changed/);
  await hold.entered.promise;
  const stopped = f.pending.stopProfileQrSession();
  hold.release.resolve(); await rejected; await stopped;
  assert.equal(f.disk.has(storageKey), false);
  assert.equal(await f.pending.loadPendingProfileQr(7, f.current), null);
});

test('stale reads cannot reveal the old account after an authentication change during SecureStore wait', async () => {
  const f = fixture(); await f.pending.savePendingProfileQr(7, intent(), f.current);
  const hold = { entered: deferred(), release: deferred() }; f.state.holdRead = hold;
  const loading = f.pending.loadPendingProfileQr(7, f.current), rejected = assert.rejects(loading, /session changed/);
  await hold.entered.promise; f.state.current = false; const stopped = f.pending.stopProfileQrSession();
  hold.release.resolve(); await rejected; await stopped;
});

test('logout cleanup cannot delete a newer account request and old callbacks cannot clear it', async () => {
  const f = fixture(); await f.pending.savePendingProfileQr(7, intent(), f.current);
  const stopped = f.pending.stopProfileQrSession(); f.disk.set('REFRESH_KEY', jwt(8, 'b'.repeat(32)));
  const value = intent('worker', { request_id: secondId });
  await Promise.all([stopped, f.pending.savePendingProfileQr(8, value, f.current)]);
  await assert.rejects(f.pending.finishPendingProfileQr(7, requestId, () => false));
  assert.deepEqual(plain(await f.pending.loadPendingProfileQr(8, f.current)), value);
});

test('cleanup falls back to a nonprivate tombstone, and double failure blocks reuse', async () => {
  const f = fixture(); await f.pending.savePendingProfileQr(7, intent(), f.current);
  f.state.deleteError = true; await f.pending.stopProfileQrSession(); assert.equal(f.disk.get(storageKey), 'null');
  f.state.deleteError = false; await f.pending.savePendingProfileQr(7, intent(), f.current);
  f.state.deleteError = true; f.state.setError = true;
  await assert.rejects(f.pending.stopProfileQrSession());
  await assert.rejects(f.pending.loadPendingProfileQr(7, f.current), /could not be read or secured/);
  f.disk.set('REFRESH_KEY', jwt(7, 'c'.repeat(32)));
  assert.equal(await fixture(f.disk).pending.loadPendingProfileQr(7, () => true), null);
  f.state.deleteError = false; f.state.setError = false; await f.pending.stopProfileQrSession();
  assert.equal(await f.pending.loadPendingProfileQr(7, f.current), null);
});

test('corrupt data, extra private fields and web storage fail closed without replacing the pending identity', async () => {
  const f = fixture(); f.disk.set(storageKey, '{broken');
  await assert.rejects(f.pending.loadPendingProfileQr(7, f.current));
  await assert.rejects(f.pending.savePendingProfileQr(7, intent(), f.current));
  assert.equal(f.disk.get(storageKey), '{broken'); f.disk.delete(storageKey);
  await assert.rejects(f.pending.savePendingProfileQr(7, { ...intent(), profile: { email: 'hidden@example.test' } }, f.current));
  await assert.rejects(f.pending.savePendingProfileQr(7, intent('pharmacy', { application: { email: 'hidden@example.test' } }), f.current));
  await assert.rejects(f.pending.savePendingProfileQr(7, intent('worker', { pharmacy_id: true }), f.current));
  f.state.platform = 'web'; await assert.rejects(f.pending.savePendingProfileQr(7, intent(), f.current));
  assert.equal(f.disk.has(storageKey), false);
});

const nodeText = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(nodeText).join(' ') : node && typeof node === 'object' ? [node.props?.title, nodeText(node.props?.children)].filter(Boolean).join(' ') : '';
function connection(f, { recovery, kind = 'pharmacy' } = {}) {
  const hooks = createHookScheduler(), calls = [], state = { generation: 0, interactive: true, error: null, response: null, pending: false, newIds: 0 };
  const api = {};
  for (const [name, resultKind] of [['applyProfileQr', 'application'], ['inviteProfileQr', 'invitation']]) api[name] = async request => {
    calls.push(plain(request)); if (state.response) return state.response.promise; if (state.error) throw state.error;
    return { kind: resultKind, id: 81, pharmacy_id: request.pharmacy_id, status: 'PENDING', replayed: calls.length > 1 };
  };
  const Component = load('features/profileQr/ProfileQrConnection.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native-paper': { Button: 'Button', Text: 'Text' },
    '@chemisttasker/shared-core': api, '@/utils/authSession': { getSessionGeneration: () => state.generation },
    'expo-crypto': { randomUUID: () => { state.newIds++; return state.newIds === 1 ? requestId : secondId; } },
    '../parity/ParityUI': Object.fromEntries(['ActionButtons', 'DataRow', 'Field', 'InfoNote', 'Section'].map(name => [name, name])),
    './pending': f.pending, './code': load('features/profileQr/code.ts', {}),
  }).default;
  const props = { accountId: 7, isCurrent: f.current, canInteract: () => state.interactive && f.current(), onPendingChange: value => { state.pending = value; },
    ...(recovery ? { recovery } : { token, profile: { kind, profile: { display_name: 'Synthetic Private Display', role: 'PHARMACIST' }, pharmacies: [{ id: 4, name: 'Synthetic Pharmacy', suburb: 'Southport', state: 'QLD' }] } }) };
  const Render = () => jsx(Component, props);
  const settle = async () => { await new Promise(setImmediate); return hooks.settle(Render); };
  const button = async () => (await settle()).find(row => row.type === 'Button' && /favourite|Retry connection/.test(nodeText(row)));
  const press = async () => { const row = await button(); assert.ok(row); assert.notEqual(row.props.disabled, true); row.props.onPress(); return settle(); };
  return { hooks, state, calls, props, settle, button, press };
}

test('an uncertain application recovers on remount and restart with the exact UUID, pharmacy and private body', async () => {
  const f = fixture(), h = connection(f); await h.settle();
  const field = (await h.settle()).find(row => row.type === 'Field' && row.props.label.startsWith('Date of birth'));
  field.props.onChangeText('1990-04-05'); h.state.error = Error('offline'); await h.press();
  assert.equal(h.calls.length, 1); const original = h.calls[0]; h.hooks.unmount();
  const nextStore = fixture(f.disk), recovery = await nextStore.pending.loadPendingProfileQr(7, nextStore.current);
  const next = connection(nextStore, { recovery });
  assert.doesNotMatch(nodeText(await next.settle()), /Synthetic Private Display|1990-04-05/);
  assert.equal(next.state.newIds, 0); await next.press();
  assert.deepEqual(next.calls, [original]); assert.equal(next.state.newIds, 0);
  assert.equal(f.disk.has(storageKey), false); assert.match(nodeText(await next.settle()), /Application submitted/); next.hooks.unmount();
});

test('SecureStore write failure prevents the network call and retains the same candidate for retry', async () => {
  const f = fixture(), h = connection(f); await h.settle(); f.state.setError = true; await h.press();
  assert.equal(h.calls.length, 0); assert.equal(h.state.pending, true); assert.equal(h.state.newIds, 1);
  f.state.setError = false; await h.press(); assert.equal(h.calls[0].request_id, requestId); assert.equal(h.state.newIds, 1); h.hooks.unmount();
});

test('a blur during durable preparation saves the request but does not start a mutation until explicit retry', async () => {
  const f = fixture(), h = connection(f, { kind: 'worker' }); await h.settle();
  const hold = { entered: deferred(), release: deferred() }; f.state.holdSet = hold;
  const button = await h.button(); button.props.onPress(); await hold.entered.promise; h.state.interactive = false;
  hold.release.resolve(); await h.settle(); assert.equal(h.calls.length, 0); assert.equal(h.state.pending, true);
  h.state.interactive = true; await h.press(); assert.equal(h.calls.length, 1); h.hooks.unmount();
});

test('already-sent results may finish while blurred, while stale handlers cannot initiate another request', async () => {
  const f = fixture(), h = connection(f, { kind: 'worker' }); h.state.response = deferred();
  const button = await h.button(); button.props.onPress(); await h.settle(); assert.equal(h.calls.length, 1);
  h.state.interactive = false; button.props.onPress(); assert.equal(h.calls.length, 1);
  h.state.response.resolve({ kind: 'invitation', id: 81, pharmacy_id: 4, status: 'PENDING', replayed: false });
  assert.match(nodeText(await h.settle()), /Invitation sent/); assert.equal(f.disk.has(storageKey), false); h.hooks.unmount();
});

test('a response after unmount remains recoverable without creating a second request', async () => {
  const f = fixture(), h = connection(f, { kind: 'worker' }); h.state.response = deferred(); await h.press(); h.hooks.unmount();
  h.state.response.resolve({ kind: 'invitation', id: 81, pharmacy_id: 4, status: 'PENDING', replayed: false }); await new Promise(setImmediate);
  const recovery = await f.pending.loadPendingProfileQr(7, f.current); assert.equal(recovery.request.request_id, requestId);
  const next = connection(f, { recovery }); await next.press(); assert.equal(next.calls[0].request_id, requestId); next.hooks.unmount();
});

test('logout during the response drops old UI and storage, and stale recovery cannot replay in a new session', async () => {
  const f = fixture(), h = connection(f, { kind: 'worker' }); h.state.response = deferred(); await h.press();
  const recovery = await f.pending.loadPendingProfileQr(7, f.current);
  f.state.current = false; h.state.generation++; await f.pending.stopProfileQrSession();
  h.state.response.resolve({ kind: 'invitation', id: 81, pharmacy_id: 4, status: 'PENDING', replayed: false }); await h.settle(); h.hooks.unmount();
  f.state.current = true; f.disk.set('REFRESH_KEY', jwt(7, 'd'.repeat(32)));
  const next = connection(f, { recovery }); await next.settle();
  assert.equal((await next.button()).props.disabled, true); assert.equal(next.calls.length, 0); assert.equal(f.disk.has(storageKey), false); next.hooks.unmount();
});

test('revoked codes are retried without resolving private profile data and a terminal reply releases the slot', async () => {
  const f = fixture(), recovery = intent('worker'); await f.pending.savePendingProfileQr(7, recovery, f.current);
  const h = connection(f, { recovery }); h.state.error = { status: 404, payload: { code: 'profile_qr_unavailable' } };
  await h.press(); assert.deepEqual(h.calls, [recovery.request]); assert.equal(h.state.pending, false);
  assert.equal(f.disk.has(storageKey), false); assert.match(nodeText(await h.settle()), /current code/); h.hooks.unmount();
});

test('transport/server/time-limit errors retain the exact request until a definitive response', async () => {
  for (const status of [408, 429, 500]) {
    const f = fixture(), h = connection(f, { kind: 'worker' }); h.state.error = { status }; await h.press();
    assert.equal(h.state.pending, true); assert.equal((await f.pending.loadPendingProfileQr(7, f.current)).request.request_id, requestId); h.hooks.unmount();
  }
});

test('malformed or mismatched successful responses retain the exact request instead of claiming success', async () => {
  const valid = { kind: 'invitation', id: 81, pharmacy_id: 4, status: 'PENDING', replayed: false };
  for (const value of [null, {}, { ...valid, kind: 'application' }, { ...valid, id: 0 },
    { ...valid, pharmacy_id: 99 }, { ...valid, status: null }, { ...valid, replayed: undefined }]) {
    const f = fixture(), h = connection(f, { kind: 'worker' }); h.state.response = deferred(); await h.press();
    h.state.response.resolve(value); const tree = await h.settle();
    assert.equal(h.state.pending, true); assert.doesNotMatch(nodeText(tree), /Invitation sent/);
    assert.equal((await f.pending.loadPendingProfileQr(7, f.current)).request.request_id, requestId);
    h.state.response = null; await h.press();
    assert.deepEqual(h.calls[0], h.calls[1]); assert.match(nodeText(await h.settle()), /Invitation sent/); h.hooks.unmount();
  }
});
