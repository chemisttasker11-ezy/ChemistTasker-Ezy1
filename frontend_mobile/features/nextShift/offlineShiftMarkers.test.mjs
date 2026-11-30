import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const scope = 'pharmacist:platform:all:7';
const key = (base = 'saved_shift_ids', value = scope) => `${base}:${value}`;
const flush = async () => { for (let i = 0; i < 120; i++) await Promise.resolve(); };
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function setup(storage = new Map(), overrides = {}) {
  let now = Date.parse('2026-11-29T00:00:00Z'), generation = 1;
  const operations = [];
  class Clock extends Date { static now() { return now; } }
  const driver = {
    getItem: async name => { operations.push(['get', name]); await overrides.get?.(name); return storage.get(name) ?? null; },
    setItem: async (name, value) => { operations.push(['set', name]); await overrides.set?.(name); storage.set(name, value); },
    removeItem: async name => { operations.push(['remove', name]); await overrides.remove?.(name); storage.delete(name); },
    getAllKeys: async () => { await overrides.keys?.(); return [...storage.keys()]; },
  };
  function load() {
    const exports = {};
    vm.runInNewContext(compile(readFileSync(new URL('./offlineShiftMarkers.ts', import.meta.url), 'utf8')), {
      exports, Date: Clock, require: name => {
        assert.equal(name, '@react-native-async-storage/async-storage'); return { __esModule: true, default: driver };
      },
    });
    return exports;
  }
  const api = load();
  return { api, storage, driver, operations, reload: load, generation: () => generation,
    current: () => generation === 1, switchAccount: () => generation++, advance: ms => { now += ms; },
    now: () => now };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('each saved marker expires at fourteen days; viewing or adding another does not renew old entries', async () => {
  const h = setup();
  await h.api.writeShiftMarkers(key(), [11], h.current);
  h.advance(13 * 86400000);
  await h.api.writeShiftMarkers(key(), [11, 22], h.current);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key(), h.current)), [11, 22]);
  h.advance(86400000);
  await h.api.writeShiftMarkers(key(), [11, 22], h.current);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key(), h.current)), [22]);
  h.advance(13 * 86400000);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key(), h.current)), []);
  assert.equal(h.storage.has(key()), false);
});

test('legacy, malformed, future-dated and other-account cache data fail closed', async () => {
  const h = setup();
  for (const value of [[11], { version: 1, epoch: 'initial', entries: [{ id: 11, savedAt: h.now() + 1 }] },
    { version: 1, epoch: 'wrong-account-session', entries: [{ id: 11, savedAt: h.now() }] },
    { version: 1, epoch: 'initial', entries: [{ id: -1, savedAt: h.now() }] }]) {
    h.storage.set(key(), JSON.stringify(value));
    assert.deepEqual(plain(await h.api.readShiftMarkers(key(), h.current)), []);
  }
  await h.api.writeShiftMarkers(key(), [11, 11, -1, 1.2, NaN], h.current);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key(), h.current)), [11]);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key('saved_shift_ids', 'pharmacist:platform:all:8'), h.current)), []);
  assert.deepEqual(plain(await h.api.readShiftMarkers('saved_shift_ids', h.current)), []);
});

test('logout purge waits for active writes and rejects an old-session write queued after it', async () => {
  const gate = deferred(); let hold = true;
  const h = setup(new Map([[key('saved_shift_ids', 'pharmacist:platform:all:8'), 'other-account']]), {
    set: async name => { if (name === key() && hold) { hold = false; await gate.promise; } },
  });
  const pending = h.api.writeShiftMarkers(key(), [11], h.current); await flush();
  h.switchAccount(); const purge = h.api.clearShiftMarkers(7);
  const stale = h.api.writeShiftMarkers(key(), [22], h.current);
  gate.resolve(); await Promise.all([pending, purge, stale]);
  assert.equal(h.storage.has(key()), false);
  assert.equal(h.storage.get(key('saved_shift_ids', 'pharmacist:platform:all:8')), 'other-account');
  assert.deepEqual(plain(await h.reload().readShiftMarkers(key(), () => true)), []);
  await h.api.writeShiftMarkers(key(), [33], () => true);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key(), () => true)), [33]);
});

test('durable logout epoch invalidates every scope even if storage enumeration fails', async () => {
  const h = setup(new Map(), { keys: () => { throw Error('interrupted enumeration'); } });
  await h.api.writeShiftMarkers(key(), [11], h.current);
  await h.api.writeShiftMarkers(key('saved_shift_ids', 'admin:all:99:7'), [22], h.current);
  await assert.rejects(h.api.clearShiftMarkers(7));
  const restarted = h.reload();
  assert.deepEqual(plain(await restarted.readShiftMarkers(key(), () => true)), []);
  assert.deepEqual(plain(await restarted.readShiftMarkers(key('saved_shift_ids', 'admin:all:99:7'), () => true)), []);
});

function hookHarness(h, overrides = {}) {
  const values = [], effects = [], cleanups = {};
  let cursor = 0, stateWrites = 0, result, params = { shifts: [{ id: 11 }], scopeKey: scope, savedFeatureEnabled: true, ...overrides };
  const react = {
    useState(initial) { const i = cursor++; if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial;
      return [values[i], value => { stateWrites++; values[i] = typeof value === 'function' ? value(values[i]) : value; }]; },
    useRef(initial) { const i = cursor++; return values[i] || (values[i] = { current: initial }); },
    useMemo(fn, deps) { const i = cursor++, old = values[i];
      if (!old || deps.some((value, j) => value !== old.deps[j])) values[i] = { value: fn(), deps };
      return values[i].value; },
    useEffect(fn, deps) { const i = cursor++, old = values[i];
      if (!old || deps.some((value, j) => value !== old.deps[j])) { values[i] = { deps }; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn(); }); } },
  };
  react.useCallback = (fn, deps) => react.useMemo(() => fn, deps);
  react.useLayoutEffect = react.useEffect;
  const constants = { exports: {} };
  vm.runInNewContext(compile(readFileSync(new URL('../../roles/shared/shifts/ShiftsBoard/constants.ts', import.meta.url), 'utf8')), constants);
  const exports = {};
  const imports = { react, '../constants': constants.exports,
    '@react-native-async-storage/async-storage': { __esModule: true, default: h.driver },
    '@/features/nextShift/offlineShiftMarkers': h.api,
    '@/utils/authSession': { getSessionGeneration: h.generation } };
  vm.runInNewContext(compile(readFileSync(new URL('../../roles/shared/shifts/ShiftsBoard/hooks/useShiftPersistence.ts', import.meta.url), 'utf8')), {
    exports, console, require: name => { assert.ok(name in imports, name); return imports[name]; },
  });
  return {
    render(next = params) { params = next; cursor = 0; result = exports.useShiftPersistence(params);
      for (const fn of effects.splice(0)) fn(); return result; },
    unmount() { Object.values(cleanups).forEach(fn => fn?.()); }, writes: () => stateWrites,
  };
}

test('real persistence hook never erases saved cache before hydration and keeps bookmarks outside current page', async () => {
  const gate = deferred(); let hold = false;
  const h = setup(new Map(), { get: async name => { if (hold && name === key()) await gate.promise; } });
  await h.api.writeShiftMarkers(key(), [11, 22], h.current); hold = true;
  const hook = hookHarness(h); h.operations.length = 0;
  hook.render(); await flush();
  assert.equal(h.operations.some(([op]) => op === 'set' || op === 'remove'), false, 'hydration must finish before any persistence');
  gate.resolve(); await flush(); hook.render(); await flush(); const result = hook.render();
  assert.deepEqual([...result.savedShiftIds], [11, 22], 'filtering the visible page must not delete saved bookmarks');
});

test('real persistence hook ignores late cache reads on account switch and unmount', async () => {
  for (const boundary of ['account', 'unmount']) {
    const gate = deferred();
    const h = setup(new Map([[key(), '[11]']]), { get: async name => { if (name === key()) await gate.promise; } });
    const hook = hookHarness(h); hook.render(); await flush();
    if (boundary === 'account') h.switchAccount(); else hook.unmount();
    const writes = hook.writes(); gate.resolve(); await flush();
    assert.equal(hook.writes(), writes, boundary);
  }
});

test('server slot markers survive hydration and are not filtered using unrelated shift ids', async () => {
  const h = setup();
  const hook = hookHarness(h, { initialAppliedSlotIds: [111], initialRejectedSlotIds: [222] });
  hook.render(); await flush(); assert.equal(hook.render().isHydrated, true); await flush();
  assert.deepEqual(plain(await h.api.readShiftMarkers(key('applied_slot_ids'), h.current)), [111]);
  assert.deepEqual(plain(await h.api.readShiftMarkers(key('rejected_slot_ids'), h.current)), [222]);
});
