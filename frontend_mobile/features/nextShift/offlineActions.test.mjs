import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const load = (file, imports = {}, extra = {}) => {
  const exports = {};
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  } }).outputText;
  vm.runInNewContext(code, { exports, require: name => { assert.ok(name in imports, `Unstubbed boundary ${name}`); return imports[name]; },
    console, Date, Promise, Error, setTimeout, clearTimeout, ...extra });
  return exports;
};
const api = load('./offlineActions.ts', {
  'expo-secure-store': {}, '@chemisttasker/shared-core': {}, '../parity/utils': { idempotencyKey: randomUUID },
});
const fixed = Date.parse('2026-11-29T02:00:00Z');
const stamp = (time = fixed) => new Date(time).toISOString();
const note = (text = 'Bring badge') => ({ kind: 'note', payload: {
  kind: 'note', request_id: randomUUID(), assignment_id: 8, shift_id: 2, slot_id: 3,
  work_date: '2026-11-29', expected_start: '2026-11-29T00:00:00Z', expected_end: '2026-11-29T08:00:00Z',
  observed_at: stamp(), note: text,
} });
const availability = () => ({ kind: 'availability', payload: { request_id: randomUUID(), observed_at: stamp(),
  operation: 'create', values: { date: '2026-12-02', start_time: '09:00', end_time: '17:00', is_all_day: false,
    is_recurring: false, recurring_days: [], notes: 'Private availability' } } });
const location = () => { const n = note(); delete n.payload.note; return {
  kind: 'location', payload: { ...n.payload, kind: 'location', latitude: '-27.469800', longitude: '153.025100', accuracy_m: '12.00' },
}; };
const ack = action => ({ id: 31, request_id: action.payload.request_id,
  ...(action.kind === 'availability' ? { operation: action.payload.operation } : { kind: action.kind, status: 'recorded' }) });

function setup(overrides = {}) {
  const disk = overrides.disk || new Map();
  const writes = [];
  let current = true, time = fixed;
  const storage = {
    getItemAsync: async key => { await overrides.beforeRead?.(key); return disk.get(key) ?? null; },
    setItemAsync: async (key, value) => { await overrides.beforeWrite?.(key, value); writes.push([key, value]); disk.set(key, value); },
    deleteItemAsync: async key => { await overrides.beforeDelete?.(key); disk.delete(key); },
  };
  const sent = [];
  const queue = api.createOfflineActionQueue({ storage, newId: randomUUID, now: () => time,
    send: async action => { sent.push(plain(action)); return overrides.send ? overrides.send(action) : ack(action); } });
  return { queue, disk, writes, sent, storage, scope: queue.scope(7, () => current),
    expireSession: () => { current = false; }, setTime: value => { time = value; },
    restart: () => api.createOfflineActionQueue({ storage, newId: randomUUID, now: () => time,
      send: async action => { sent.push(plain(action)); return overrides.send ? overrides.send(action) : ack(action); } }),
  };
}

test('three safe actions survive restart in bounded SecureStore parts without storing transport credentials', async () => {
  const h = setup(); const actions = [note(), availability(), location()];
  for (const action of actions) await h.queue.enqueue(h.scope, action);
  const restarted = h.restart();
  const recovered = await restarted.list(restarted.scope(7, () => true));
  assert.deepEqual(plain(recovered.map(row => row.action)), actions);
  assert.ok(h.writes.every(([key, value]) => key.startsWith('ct.offline.safe.v1.7.') && Buffer.byteLength(value, 'utf8') <= 2000));
  assert.equal([...h.disk.values()].join('').includes('Authorization'), false);
  assert.deepEqual(plain(await restarted.list(restarted.scope(8, () => true))), []);
});

test('unknown server outcome replays the original request once and never invents success or a replacement key', async () => {
  const ledger = new Map(); let dropResponse = true;
  const h = setup({ send: async action => {
    ledger.set(action.payload.request_id, ledger.get(action.payload.request_id) || ack(action));
    if (dropResponse) { dropResponse = false; throw Error('response lost after commit'); }
    return ledger.get(action.payload.request_id);
  } });
  const action = availability(); await h.queue.enqueue(h.scope, action);
  await h.queue.sync(h.scope);
  assert.equal((await h.queue.list(h.scope))[0].state, 'pending');
  const restarted = h.restart(); await restarted.sync(restarted.scope(7, () => true));
  assert.equal(ledger.size, 1); assert.deepEqual(h.sent, [action, action]);
  assert.deepEqual(plain(await restarted.list(restarted.scope(7, () => true))), []);
});

test('conflict preserves the original draft for review and does not auto-overwrite or auto-retry it', async () => {
  const h = setup({ send: async () => { throw Object.assign(Error('changed'), { status: 409 }); } });
  const action = note(); await h.queue.enqueue(h.scope, action);
  await h.queue.sync(h.scope); await h.queue.sync(h.scope);
  const [draft] = await h.queue.list(h.scope);
  assert.equal(draft.state, 'needs-review'); assert.deepEqual(plain(draft.action), action); assert.equal(h.sent.length, 1);
  await h.queue.discard(h.scope, draft); assert.equal((await h.queue.list(h.scope)).length, 0);
});

test('a generic or wrong receipt never deletes a saved action even when transport returns success', async () => {
  for (const response of [{}, { id: 1, request_id: randomUUID(), operation: 'create' },
    { id: 1, operation: 'create' }]) {
    const h = setup({ send: async () => response });
    await h.queue.enqueue(h.scope, availability()); await h.queue.sync(h.scope);
    assert.equal((await h.queue.list(h.scope))[0].state, 'pending');
  }
});

test('arbitrary bookings/payments/routes cannot enter the queue, including through a corrupted stored payload', async () => {
  const h = setup();
  for (const action of [{ kind: 'apply', payload: {} }, { ...availability(), url: '/payments/' },
    { kind: 'availability', payload: { ...availability().payload, operation: 'pay' } },
    { kind: 'note', payload: { ...note().payload, access_token: 'private-token' } }]) {
    await assert.rejects(h.queue.enqueue(h.scope, action));
  }
  const action = note(); await h.queue.enqueue(h.scope, action);
  const headerKey = 'ct.offline.safe.v1.7.0.header';
  const header = JSON.parse(h.disk.get(headerKey));
  h.disk.set('ct.offline.safe.v1.7.0.0', JSON.stringify({ kind: 'pay', payload: action.payload }));
  h.disk.set(headerKey, JSON.stringify({ ...header, parts: 1 }));
  const [broken] = await h.queue.list(h.scope);
  assert.equal(broken.state, 'unreadable');
  await h.queue.sync(h.scope); assert.equal(h.sent.length, 0);
  await h.queue.enqueue(h.scope, note('Another note'));
  assert.equal((await h.queue.list(h.scope))[0].state, 'unreadable');
  assert.equal((await h.queue.list(h.scope))[1].slot, 1);
});

test('an interrupted encrypted write stays visible and cannot be silently replaced', async () => {
  let fail = true;
  const h = setup({ beforeWrite: key => { if (fail && key.endsWith('.0.1')) { fail = false; throw Error('storage full'); } } });
  await assert.rejects(h.queue.enqueue(h.scope, note('x'.repeat(1000))));
  const [broken] = await h.queue.list(h.scope); assert.equal(broken.state, 'unreadable');
  await h.queue.enqueue(h.scope, note('new')); assert.equal((await h.queue.list(h.scope)).length, 2);
  await h.queue.discard(h.scope, broken); assert.equal((await h.queue.list(h.scope)).length, 1);
});

test('logout fences a storage write already awaiting completion and every previously captured callback', async () => {
  const held = deferred(), entered = deferred(); let hold = true;
  const h = setup({ beforeWrite: async key => { if (hold && key.endsWith('.0.0')) { hold = false; entered.resolve(); await held.promise; } } });
  const saving = h.queue.enqueue(h.scope, note()); saving.catch(() => {});
  await entered.promise; h.expireSession(); const clearing = h.queue.clear(7); held.resolve();
  await assert.rejects(saving, /session changed/i); await clearing;
  const restarted = h.restart(); assert.deepEqual(plain(await restarted.list(restarted.scope(7, () => true))), []);
  await assert.rejects(h.queue.enqueue(h.scope, note('late')), /session changed/i);
});

test('logout during network replay cannot send a second draft or remove the next account’s work', async () => {
  const held = deferred(), entered = deferred(); const h = setup({ send: () => { entered.resolve(); return held.promise; } });
  await h.queue.enqueue(h.scope, note('first')); await h.queue.enqueue(h.scope, note('second'));
  const flushing = h.queue.sync(h.scope); flushing.catch(() => {}); await entered.promise;
  assert.equal(h.sent.length, 1);
  h.expireSession(); await h.queue.clear(7);
  const other = h.queue.scope(8, () => true); await h.queue.enqueue(other, note('other account'));
  held.resolve({ id: 1 }); await assert.rejects(flushing, /session changed/i);
  assert.equal(h.sent.length, 1); assert.equal((await h.queue.list(other))[0].action.payload.note, 'other account');
});

test('durable logout epoch prevents resurrection after deletion failures and a process restart', async () => {
  let cannotDelete = false;
  const h = setup({ beforeDelete: () => { if (cannotDelete) throw Error('OS deletion unavailable'); } });
  await h.queue.enqueue(h.scope, note()); cannotDelete = true;
  await assert.rejects(h.queue.clear(7));
  assert.ok([...h.disk.keys()].some(key => key.endsWith('header')));
  const restarted = h.restart(); assert.deepEqual(plain(await restarted.list(restarted.scope(7, () => true))), []);
});

test('14-day drafts and future device clocks need review; clocks and reading never renew the original intention', async () => {
  const h = setup(); await h.queue.enqueue(h.scope, note());
  h.setTime(fixed + 15 * 86400000);
  let [row] = await h.queue.list(h.scope); assert.equal(row.state, 'needs-review');
  await h.queue.sync(h.scope); assert.equal(h.sent.length, 0); assert.equal(row.action.payload.observed_at, stamp());
  h.setTime(fixed - 10 * 60000); [row] = await h.queue.list(h.scope); assert.equal(row.state, 'needs-review');
});

test('Unicode drafts round-trip without split surrogate data loss and capacity never evicts pending work', async () => {
  const h = setup(); const text = '📍'.repeat(499); await h.queue.enqueue(h.scope, note(text));
  assert.equal((await h.queue.list(h.scope))[0].action.payload.note, text);
  assert.ok(h.writes.every(([, value]) => Buffer.byteLength(value, 'utf8') <= 2000));
  for (let i = 1; i < 20; i++) await h.queue.enqueue(h.scope, note(`pending ${i}`));
  await assert.rejects(h.queue.enqueue(h.scope, note('21st')), /20 saved changes/);
  assert.equal((await h.queue.list(h.scope))[0].action.payload.note, text);
});

test('acknowledged receipt survives cleanup failure without retrying the business operation', async () => {
  let failed = false;
  const h = setup({ beforeDelete: key => { if (!failed && key.endsWith('.0.1')) { failed = true; throw Error('interrupted cleanup'); } } });
  await h.queue.enqueue(h.scope, note()); await h.queue.sync(h.scope);
  assert.equal((await h.queue.list(h.scope))[0].state, 'recorded');
  const restarted = h.restart(); await restarted.sync(restarted.scope(7, () => true));
  assert.equal(h.sent.length, 1); assert.equal((await restarted.list(restarted.scope(7, () => true))).length, 0);
});

test('duplicate taps preserve the saved key while changed payload with the same key is rejected', async () => {
  const h = setup(); const action = note(); const first = await h.queue.enqueue(h.scope, action);
  assert.equal(await h.queue.enqueue(h.scope, { ...action, payload: { ...action.payload, request_id: randomUUID() } }), first);
  await assert.rejects(h.queue.enqueue(h.scope, { ...action, payload: { ...action.payload, note: 'replacement' } }));
  await Promise.all([h.queue.sync(h.scope), h.queue.sync(h.scope)]); assert.equal(h.sent.length, 1);
});

test('an expired draft does not deduplicate a fresh action with the same intent', async () => {
  const h = setup();
  const old = note();
  await h.queue.enqueue(h.scope, old);
  const time = fixed + 15 * 86400000;
  h.setTime(time);
  const fresh = note();
  fresh.payload.observed_at = stamp(time);
  assert.equal(await h.queue.enqueue(h.scope, fresh), fresh.payload.request_id);
  await h.queue.sync(h.scope);
  assert.deepEqual(h.sent, [fresh]);
  const [remaining] = await h.queue.list(h.scope);
  assert.equal(remaining.id, old.payload.request_id);
  assert.equal(remaining.state, 'needs-review');
});

const evidence = load('./ShiftEvidenceActions.tsx', {
  react: {}, 'react-native': { Platform: { OS: 'ios' } }, 'react-native-paper': {},
  'expo-location': { Accuracy: { Balanced: 3 } }, '@chemisttasker/shared-core': {},
  '../parity/utils': { idempotencyKey: randomUUID }, './offlineActions': { offlineActions: {} },
  './useOfflineActions': {},
}, { Date: class extends Date { static now() { return fixed; } constructor(...args) { super(...(args.length ? args : [fixed])); } } });
const row = { assignmentId: 8, shiftId: 2, slotId: 3, start: '2026-11-29T00:00:00Z', end: '2026-11-29T08:00:00Z',
  wallStart: '2026-11-29T10:00:00', arrivalStampAvailable: true };
const fix = { coords: { latitude: -27.4698, longitude: 153.0251, accuracy: 12 }, timestamp: fixed - 30000 };
test('real arrival capture requires foreground consent and a fresh measured location, keeping device timestamp', async () => {
  const calls = [];
  const native = { Accuracy: { Balanced: 3 }, requestForegroundPermissionsAsync: async () => { calls.push('permission'); return { granted: true }; },
    getCurrentPositionAsync: async options => { calls.push(options); return fix; } };
  const action = await evidence.captureArrivalAction(row, () => true, native);
  assert.equal(action.payload.observed_at, stamp(fix.timestamp)); assert.equal(action.payload.assignment_id, 8);
  assert.deepEqual(plain(calls), ['permission', { accuracy: 3 }]);
  assert.equal(action.payload.latitude, '-27.469800'); assert.equal(action.payload.accuracy_m, '12.00');
  for (const bad of [{ ...fix, timestamp: fixed - 180000 }, { ...fix, mocked: true },
    { ...fix, coords: { ...fix.coords, accuracy: null } }]) {
    await assert.rejects(evidence.captureArrivalAction(row, () => true, { ...native, getCurrentPositionAsync: async () => bad }));
  }
  await assert.rejects(evidence.captureArrivalAction(row, () => true, { ...native, requestForegroundPermissionsAsync: async () => ({ granted: false }) }), /permission/);
});

test('logout/unmount during native location permission prevents capture; unknown assignment and staff rows cannot request location', async () => {
  const permission = deferred(); let current = true, captures = 0;
  const pending = evidence.captureArrivalAction(row, () => current, {
    Accuracy: { Balanced: 3 }, requestForegroundPermissionsAsync: () => permission.promise,
    getCurrentPositionAsync: async () => { captures++; return fix; },
  });
  current = false; permission.resolve({ granted: true }); await assert.rejects(pending, /account changed/); assert.equal(captures, 0);
  const native = { Accuracy: { Balanced: 3 }, requestForegroundPermissionsAsync: async () => { captures++; return { granted: true }; }, getCurrentPositionAsync: async () => fix };
  await assert.rejects(evidence.captureArrivalAction({ ...row, assignmentId: undefined }, () => true, native));
  await assert.rejects(evidence.captureArrivalAction({ ...row, arrivalStampAvailable: false }, () => true, native));
  assert.equal(captures, 0);
});

function hookHarness(queue) {
  const cells = [], effects = [], layouts = [], cleanup = new Map();
  let cursor = 0, generation = 0, user = { id: 7 }, loading = false;
  let net = { isConnected: false, isInternetReachable: false };
  const active = new Set();
  const memo = (fn, deps) => {
    const at = cursor++, previous = cells[at];
    if (!previous || deps.some((value, index) => value !== previous.deps[index])) cells[at] = { value: fn(), deps };
    return cells[at].value;
  };
  const effect = (target, fn, deps) => {
    const at = cursor++, previous = cells[at];
    if (!previous || !deps || deps.some((value, index) => value !== previous.deps[index])) {
      cells[at] = { deps };
      target.push(() => { cleanup.get(at)?.(); cleanup.set(at, fn()); });
    }
  };
  const react = {
    useState(initial) { const at = cursor++; if (!(at in cells)) cells[at] = typeof initial === 'function' ? initial() : initial;
      return [cells[at], value => { cells[at] = typeof value === 'function' ? value(cells[at]) : value; }]; },
    useRef(initial) { const at = cursor++; return cells[at] ||= { current: initial }; },
    useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (fn, deps) => effect(effects, fn, deps), useLayoutEffect: (fn, deps) => effect(layouts, fn, deps),
  };
  const hook = load('./useOfflineActions.ts', {
    react, 'react-native': { Platform: { OS: 'android' }, AppState: { addEventListener: (_event, fn) => {
      active.add(fn); return { remove: () => active.delete(fn) };
    } } }, '@react-native-community/netinfo': { useNetInfo: () => net },
    '../../context/AuthContext': { useAuth: () => ({ user, isLoading: loading }) },
    '../../utils/authSession': { getSessionGeneration: () => generation }, './offlineActions': { offlineActions: queue },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    render() { cursor = 0; return hook.useOfflineActions(true); },
    async commit() { layouts.splice(0).forEach(fn => fn()); effects.splice(0).forEach(fn => fn()); await settle(); },
    setOnline(value) { net = { isConnected: value, isInternetReachable: value }; },
    setUser(value) { user = value; generation++; }, setLoading(value) { loading = value; },
    async foreground() { active.forEach(fn => fn('active')); await settle(); },
    unmount() { [...cleanup.values()].forEach(fn => fn?.()); },
  };
}

test('the real app-shell hook restores offline drafts and replays when NetInfo reconnects', async () => {
  const h = setup(); await h.queue.enqueue(h.scope, note());
  const ui = hookHarness(h.queue); ui.render(); await ui.commit();
  assert.equal(ui.render().drafts.length, 1); assert.equal(h.sent.length, 0);
  ui.setOnline(true); ui.render(); await ui.commit();
  assert.equal(h.sent.length, 1); assert.equal(ui.render().drafts.length, 0);
  ui.unmount();
});

test('the real hook hides another account’s drafts during render, before its clearing effect or late read', async () => {
  const h = setup(); await h.queue.enqueue(h.scope, note('private A'));
  const ui = hookHarness(h.queue); ui.render(); await ui.commit();
  const oldScope = ui.render().scope; assert.equal(ui.render().drafts[0].action.payload.note, 'private A');
  ui.setUser({ id: 8 });
  assert.equal(ui.render().drafts.length, 0, 'No one-frame private draft disclosure before effects.');
  await ui.commit(); assert.equal(oldScope.isCurrent(), false);
  await assert.rejects(h.queue.enqueue(oldScope, note('stale callback')), /session changed/i);
  ui.unmount();
});

test('identity hydration blocks automatic sync and unmount blocks captured storage callbacks', async () => {
  const h = setup(); await h.queue.enqueue(h.scope, note());
  const ui = hookHarness(h.queue); ui.setLoading(true); ui.setOnline(true);
  assert.equal(ui.render().scope, null); await ui.commit(); assert.equal(h.sent.length, 0);
  ui.setLoading(false); const scope = ui.render().scope; await ui.commit(); assert.equal(h.sent.length, 1);
  ui.unmount(); await assert.rejects(h.queue.enqueue(scope, note('after unmount')), /session changed/i);
});
