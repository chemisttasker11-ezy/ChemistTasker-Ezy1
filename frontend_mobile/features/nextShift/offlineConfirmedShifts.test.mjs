import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function loadOfflineShifts(asyncStorageMock) {
  const source = readFileSync(new URL('./offlineConfirmedShifts.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const scope = {
    exports: {},
    require: (id) => {
      if (id === '@react-native-async-storage/async-storage') return asyncStorageMock;
      if (id === './nextShiftModel') {
        return {
          sanitizeConfirmedShifts: (shifts) => shifts.map((s) => ({
            shiftId: s.id, slotId: 10, pharmacy: 'Test', address: '123 St',
            role: 'Pharmacist', start: '2027-01-01T00:00:00.000Z', end: '2027-01-01T08:00:00.000Z',
            wallStart: '2027-01-01T09:00:00', wallEnd: '2027-01-01T17:00:00', timeZone: 'Australia/Brisbane',
          })),
        };
      }
      throw new Error(`Unexpected import: ${id}`);
    },
    Date, JSON, Number, String, Array,
  };
  runInNewContext(js, scope);
  return scope.exports;
}

// The loader module gained a synchronous persona guard. Import its *real*
 // pure policy in this loader-only harness rather than duplicating its rules.
function loadShiftSurfacePolicy() {
  const file = new URL('../../roles/shared/shifts/shiftSurface.ts', import.meta.url);
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const scope = { exports: {}, URLSearchParams };
  runInNewContext(compiled, scope);
  return scope.exports;
}
const shiftSurfacePolicy = loadShiftSurfacePolicy();

function loadSequenceModule() {
  const source = readFileSync(new URL('../../app/next-shifts.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const scope = {
    exports: {},
    require: (id) => {
      if (id === '@/features/nextShift/nextShiftModel') {
        return {
          calendarEditorUrl: (r) => 'calendar:'+r.address, directionsUrl: (r) => r.address ? 'maps:'+r.address : null, offlineShiftKey: (r) => `${r.shiftId}:${r.slotId}:${r.wallStart}`,
          sanitizeConfirmedShifts: (shifts) => shifts.map((s) => ({ shiftId: s.id, slotId: 10, wallStart: s.wallStart || '2027-01-01T09:00:00', address: s.address })),
          upcomingShifts: (r) => r,
        };
      }
      if (id === '@/roles/shared/shifts/shiftSurface') return shiftSurfacePolicy;
      if (id === '@/features/nextShift/OfflineActionsPanel' || id === '@/features/nextShift/ShiftEvidenceActions') return {};
      if (id === '@/features/nextShift/offlineConfirmedShifts') {
        return { readConfirmedShiftSnapshot: async () => null, saveConfirmedShiftSnapshot: async () => {} };
      }
      if (id === '@chemisttasker/shared-core') return { fetchMyConfirmedShifts: async () => [] };
      if (id === '@/context/AuthContext') return { useAuth: () => ({ user: null }) };
      if (id === '@/utils/authSession') return { getSessionGeneration: () => 0 };
      if (id === '@/constants/tokens') return { colors: { status: { amber: { fg: '#000' } } }, radius: {}, space: {} };
      if (id === 'react') return { useCallback: (f) => f, useEffect: () => {}, useRef: () => ({ current: 0 }), useState: () => [[], () => {}] };
      if (id === '@/components/RootPageHeader') return { RootPageHeader: () => null };
      if (id === 'react-native' || id === 'expo-router' || id === 'react-native-safe-area-context' || id === 'react-native-paper' || id === 'react/jsx-runtime' || id === '@/components/ui/BrandActivityIndicator') {
        return { StyleSheet: { create: (s) => s }, BrandActivityIndicator: 'ActivityIndicator', ActivityIndicator: 'ActivityIndicator' };
      }
      throw new Error(`Unexpected import: ${id}`);
    },
    Date, Promise, Array,
  };
  runInNewContext(js, scope);
  return scope.exports;
}
function loadSequenceHelper() { return loadSequenceModule().loadNextShiftsSequence; }

test('readConfirmedShiftSnapshot returns null on storage rejection without throwing', async () => {
  const storageMock = { getItem: async () => { throw new Error('Simulated AsyncStorage rejection'); } };
  const { readConfirmedShiftSnapshot } = loadOfflineShifts(storageMock);
  const result = await readConfirmedShiftSnapshot(42);
  assert.equal(result, null);
});

test('per-user isolation preserves separate keys', async () => {
  const requestedKeys = [];
  const storageMock = { getItem: async (k) => { requestedKeys.push(k); return null; } };
  const { readConfirmedShiftSnapshot } = loadOfflineShifts(storageMock);
  await readConfirmedShiftSnapshot(101);
  assert.equal(requestedKeys[0], 'ct.offline.confirmed-shifts.v2.101');
});

test('cache read rejection does not block live fetch in next shifts loader', async () => {
  const loadSequence = loadSequenceHelper();
  let liveLoaded = false;
  await loadSequence({
    userId: 42,
    isCurrent: () => true,
    readSnapshot: async () => { throw new Error('Unreadable cache'); },
    fetchLive: async () => [{ id: 77, assignedOccurrences: [{ slotId: 10 }] }],
    onCached: () => {},
    onLive: (rows) => { liveLoaded = true; assert.equal(rows[0].shiftId, 77); },
    onError: (msg) => assert.fail(`Unexpected error: ${msg}`),
  });
  assert.equal(liveLoaded, true);
});

test('slow live fetch displays cached rows immediately while refresh is pending', async () => {
  const loadSequence = loadSequenceHelper();
  const events = [];
  await loadSequence({
    userId: 42,
    isCurrent: () => true,
    readSnapshot: async () => ({ rows: [{ shiftId: 10, slotId: 1, wallStart: '2027-01-01' }], savedAt: '2027-01-01T00:00:00Z' }),
    fetchLive: async () => {
      events.push('fetchStarted');
      await new Promise((r) => setTimeout(r, 10));
      events.push('fetchFinished');
      return [{ id: 20, assignedOccurrences: [{ slotId: 2 }] }];
    },
    onCached: () => events.push('cachedDisplayed'),
    onLive: () => events.push('liveDisplayed'),
    onError: () => {},
  });
  assert.deepEqual(events, ['cachedDisplayed', 'fetchStarted', 'fetchFinished', 'liveDisplayed']);
});

test('stale user completion rejected when user changes mid-flight', async () => {
  const loadSequence = loadSequenceHelper();
  let activeUser = 42;
  let liveCalled = false;
  await loadSequence({
    userId: 42,
    isCurrent: () => activeUser === 42,
    readSnapshot: async () => null,
    fetchLive: async () => {
      activeUser = 99; // account changed while live request was in flight
      return [{ id: 88, assignedOccurrences: [{ slotId: 1 }] }];
    },
    onCached: () => {},
    onLive: () => { liveCalled = true; },
    onError: () => {},
  });
  assert.equal(liveCalled, false);
});

const displayed = { shiftId: 77, slotId: 10, wallStart: '2027-01-01T09:00:00', address: 'Stale address' };
const liveBooking = { id: 77, assignedOccurrences: [{ slotId: 10 }], address: 'Current address' };

for (const kind of ['calendar', 'directions']) {
  test(kind+' uses the freshly verified booking, never the cached address', async () => {
    const { openVerifiedShiftLink } = loadSequenceModule();
    const opened = [];
    const result = await openVerifiedShiftLink({
      row: displayed, kind, userId: 42, isCurrent: () => true,
      fetchLive: async () => [liveBooking], openLink: async url => opened.push(url),
    });
    assert.equal(result, 'opened');
    assert.deepEqual(opened, [(kind === 'calendar' ? 'calendar:' : 'maps:')+'Current address']);
  });
}

test('cancelled, changed-date and legacy incomplete bookings cannot launch external links', async () => {
  const { openVerifiedShiftLink } = loadSequenceModule();
  for (const rows of [[], [{...liveBooking, wallStart: '2027-01-02T09:00:00'}], [{ id: 77 }]]) {
    const result = await openVerifiedShiftLink({
      row: displayed, kind: 'directions', userId: 42, isCurrent: () => true,
      fetchLive: async () => rows, openLink: async () => assert.fail('stale booking opened'),
    });
    assert.equal(result, 'unavailable');
  }
});

test('offline failure and account changes fail closed before any external handoff', async () => {
  const { openVerifiedShiftLink } = loadSequenceModule();
  let current = true;
  const options = {
    row: displayed, kind: 'calendar', userId: 42, isCurrent: () => current,
    openLink: async () => assert.fail('unverified booking opened'),
  };
  assert.equal(await openVerifiedShiftLink({...options, fetchLive: async () => { throw Error('offline'); }}), 'failed');
  assert.equal(await openVerifiedShiftLink({...options, fetchLive: async () => { current = false; return [liveBooking]; }}), 'stale-session');
  assert.equal(await openVerifiedShiftLink({...options, fetchLive: async () => assert.fail('old session fetched')}), 'stale-session');
});

test('confirmed offline snapshot expires at fourteen days and rejects future dates', async () => {
  const storage = new Map();
  const mock = { getItem: async k => storage.get(k) ?? null, setItem: async (k,v) => {storage.set(k,v);}, removeItem: async k => {storage.delete(k);} };
  const api = loadOfflineShifts(mock);
  const k = 'ct.offline.confirmed-shifts.v2.42';
  const snapshot = await api.saveConfirmedShiftSnapshot(42,[{id:7}]);
  storage.set(k, JSON.stringify({...snapshot,savedAt:new Date(Date.now()-13*86400000).toISOString()}));
  assert.equal((await api.readConfirmedShiftSnapshot(42)).rows[0].shiftId,7);
  storage.set(k, JSON.stringify({...snapshot,savedAt:new Date(Date.now()-14*86400000).toISOString()}));
  assert.equal(await api.readConfirmedShiftSnapshot(42),null);
  assert.equal(storage.has(k),false);
  storage.set(k,JSON.stringify({...snapshot,savedAt:new Date(Date.now()+86400000).toISOString()}));
  assert.equal(await api.readConfirmedShiftSnapshot(42),null);
});

test('failed cache deletion overwrites old data and cannot resurrect it', async () => {
  const storage = new Map();
  const api = loadOfflineShifts({getItem:async k=>storage.get(k)??null,setItem:async(k,v)=>{storage.set(k,v);},removeItem:async()=>{throw Error('storage deletion failed');}});
  await api.saveConfirmedShiftSnapshot(42,[{id:7}]);
  await api.clearConfirmedShiftSnapshot(42);
  assert.equal(await api.readConfirmedShiftSnapshot(42),null);
  const restarted = loadOfflineShifts({getItem:async k=>storage.get(k)??null,removeItem:async k=>{storage.delete(k);}});
  assert.equal(await restarted.readConfirmedShiftSnapshot(42),null);
});
