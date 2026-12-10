const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let ts;
try {
  ts = require('typescript');
} catch {
  ts = require(path.resolve(__dirname, '../node_modules/typescript'));
}

const text = fs.readFileSync(path.resolve(__dirname, '../app/workforce-timesheets.tsx'), 'utf8');

test('timesheet list invalidates in-flight data when changing pharmacy and period', () => {
  assert.match(text, /periodsRequestRef\.current \+= 1/);
  assert.match(text, /detailRequestRef\.current \+= 1/);
  assert.match(text, /request === periodsRequestRef\.current/);
  assert.match(text, /request === detailRequestRef\.current/);
  assert.match(text, /setReview\(null\)/);
  assert.match(text, /useFocusEffect/);
  assert.match(text, /accessibilityState=\{\{ checked: pharmacyId === pharmacy\.id, disabled: isInteractingDisabled \}\} disabled=\{isInteractingDisabled\}/);
  assert.match(text, /isInteractingDisabled = isBusy \|\| refreshing \|\| loading \|\| periodsLoading/);
});

test('manager timesheet lists do not show or mutate a previous account workspace', () => {
  assert.match(text, /const accountKey = user \? String\(user\.id \?\? user\.email/);
  assert.match(text, /if \(!pharmacyId \|\| loadedAccount !== scope\)/);
  assert.match(text, /if \(!periodId \|\| loadedAccount !== scope\)/);
  assert.match(text, /if \((?:writeRef\.current \|\| )?!accountKey \|\| loadedAccount !== accountKey\) return/);
  assert.match(text, /actionId === writeGeneration\.current && accountRef\.current === scope/);
});

test('worker My Hours rejects stale account reads and submissions', () => {
  const worker = fs.readFileSync(path.resolve(__dirname, '../app/my-hours.tsx'), 'utf8');
  assert.match(worker, /snapshot\.account === accountKey \? snapshot\.rows : \[\]/);
  assert.match(worker, /request === requestRef\.current && accountRef\.current === accountKey/);
  assert.match(worker, /submitGeneration\.current === action && accountRef\.current === scope/);
});

test('manager timesheet completion never writes into a different selected pharmacy', () => {
  assert.match(text, /pharmacyRef\.current === pharmacy/);
  assert.match(text, /pharmacyRef\.current === requestedPharmacy/);
  assert.match(text, /accountRef\.current === requestedAccount && pharmacyRef\.current === requestedPharmacy/);
});

test('production timesheets screen: busy pharmacy changes are blocked and later writes stay available', async () => {
  let deferredAction = null;
  const workforceMock = {
    listTimesheetPeriods: async () => [{ id: 1, start_date: '2026-11-02', end_date: '2026-11-15', status: 'OPEN' }],
    getTimesheetPeriodSummary: async () => ({ total_timesheets: 1 }),
    listTimesheets: async () => [],
    openTimesheetPeriod: async () => new Promise((res, rej) => { deferredAction = { resolve: res, reject: rej }; }),
  };

  const state = [];
  let cursor = 0;
  const effects = [];
  const cleanups = [];
  const reactMock = {
    useState(init) {
      const idx = cursor++;
      if (!(idx in state)) state[idx] = typeof init === 'function' ? init() : init;
      return [state[idx], (v) => { state[idx] = typeof v === 'function' ? v(state[idx]) : v; }];
    },
    useRef(init) {
      const idx = cursor++;
      return (state[idx] ??= { current: init });
    },
    useMemo(fn, deps) {
      const idx = cursor++;
      const prev = state[idx];
      if (!prev || !deps || deps.some((value, index) => value !== prev.deps[index])) {
        state[idx] = { deps, value: fn() };
      }
      return state[idx].value;
    },
    useCallback(fn, deps) { return reactMock.useMemo(() => fn, deps); },
    useEffect(effect, deps) {
      const idx = cursor++;
      const prev = state[idx];
      const changed = !prev || !deps || deps.some((d, i) => d !== prev[i]);
      state[idx] = deps;
      if (changed) {
        effects.push(() => {
          if (cleanups[idx]) cleanups[idx]();
          const cl = effect();
          if (typeof cl === 'function') cleanups[idx] = cl;
        });
      }
    },
    useFocusEffect(cb) { cb(); },
  };

  const flush = () => {
    while (effects.length > 0) effects.shift()();
  };

  const { outputText } = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });

  const exports = {};
  const context = {
    exports, module: { exports },
    require(id) {
      if (id === '@/components/ui/BrandActivityIndicator') return { BrandActivityIndicator: 'ActivityIndicator' };
      if (id === '@/components/RootPageHeader') return { RootPageHeader: (props) => ({ type: 'RootPageHeader', props }) };
      if (id === 'react') return reactMock;
      if (id === 'react/jsx-runtime') return { jsx: (t, p) => ({ type: t, props: p }), jsxs: (t, p) => ({ type: t, props: p }) };
      if (id === 'react-native') return { View: 'View', Text: 'Text', ScrollView: 'ScrollView', RefreshControl: 'RefreshControl', Alert: { alert: () => {} }, StyleSheet: { create: s => s } };
      if (id === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
      if (id === 'react-native-paper') return { Button: 'Button', Chip: 'Chip', List: { Item: 'ListItem', Icon: 'ListIcon' }, Card: { Content: 'CardContent' }, Text: 'Text', TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator' };
      if (id === 'expo-router') return { useRouter: () => ({ back: () => {}, push: () => {} }), useFocusEffect: cb => cb() };
      if (id === '@/context/AuthContext') return { useAuth: () => ({ user: { id: 7, email: 'mgr@test.com' } }) };
      if (id === '@/context/WorkspaceContext') return { useWorkspace: () => ({ selectedPharmacyId: 101, isLoading: false }) };
      if (id === '@chemisttasker/shared-core') return {
        fetchPharmaciesService: async () => [{ id: 101, name: 'Pharma A' }, { id: 102, name: 'Pharma B' }],
        workforce: workforceMock,
        formatAttendanceMinutes: m => `${m}m`,
      };
      if (id === '@/constants/tokens') return require('./tokens-fixture.cjs');
      throw new Error(`Unmocked dependency ${id}`);
    },
    console, Date, Promise, Set, Array, Object, Number, String, Boolean, Error,
  };

  vm.runInNewContext(outputText, context);
  const Screen = exports.default;

  // Initial render
  cursor = 0;
  let tree = Screen();
  flush();

  // Allow fetchPharmacies to resolve
  await new Promise(setImmediate);
  cursor = 0;
  tree = Screen();
  flush();
  // Period discovery settles separately from the initial pharmacy list.
  await new Promise(setImmediate);
  cursor = 0;
  tree = Screen();
  flush();
  await new Promise(setImmediate);
  cursor = 0;
  tree = Screen();

  function findNodes(node, type) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(n => findNodes(n, type));
    return [...(node.type === type ? [node.props] : []), ...findNodes(node.props?.children, type)];
  }

  const buttons = findNodes(tree, 'Button');
  const openBtn = buttons.find(b => b.children === 'Open this fortnight');
  assert.ok(openBtn, 'Must render Open this fortnight button');

  const picker = buttons.find(b => b.children === 'Change pharmacy');
  assert.ok(picker && !picker.disabled); picker.onPress();
  cursor = 0; tree = Screen();
  const retainedB = findNodes(tree, 'ListItem').find(c => c.title().props.children === 'Pharma B');
  assert.ok(retainedB, 'Must render Pharma B option');
  // Trigger write at Pharmacy 101
  openBtn.onPress();
  assert.ok(deferredAction, 'Write action must be triggered');

  // Re-render: busy should be true
  cursor = 0;
  tree = Screen();
  const busyButtons = findNodes(tree, 'Button');
  const busyOpen = busyButtons.find(b => b.children === 'Open this fortnight');
  assert.equal(busyOpen.disabled, true, 'Buttons must be disabled while busy');

  // Find pharmacy chips
  const optionB = findNodes(tree, 'ListItem').find(c => c.title().props.children === 'Pharma B');
  assert.ok(optionB, 'Must render Pharma B option');
  assert.equal(optionB.disabled, true, 'Pharmacy options must be disabled while busy');

  // A retained callback from before the write must refuse a pharmacy change.
  retainedB.onPress();

  // Resolve old deferred action in background
  deferredAction.resolve({ id: 999 });
  await new Promise(setImmediate);

  // Re-render: the completed write must release its busy state.
  cursor = 0;
  tree = Screen();
  const postButtons = findNodes(tree, 'Button');
  const postOpen = postButtons.find(b => b.children === 'Open this fortnight');
  assert.equal(postOpen.disabled, false, 'Screen must not remain locked after write completion');

  // Subsequent authorized action works
  let subsequentExecuted = false;
  workforceMock.openTimesheetPeriod = async () => { subsequentExecuted = true; return { id: 1000 }; };
  postOpen.onPress();
  await new Promise(setImmediate);
  assert.equal(subsequentExecuted, true, 'Subsequent authorized action must succeed');
});

test('timesheets screen mounts RootPageHeader across loading and loaded states with disabled tied to isBusy', () => {
  assert.match(text, /import \{ RootPageHeader \} from '@\/components\/RootPageHeader'/);
  assert.match(text, /<RootPageHeader title="Timesheets" disabled=\{isBusy\} \/>/);
  assert.match(text, /const isBusy = busy \|\| Boolean\(writeRef\.current\)/);
  assert.match(text, /edges=\{?\['bottom', 'left', 'right'\]\}?/);
});

function mountMyHours({ hooks, currentUser, currentGeneration, currentIdentity = currentGeneration,
  isLoading = () => false, getMyHoursHistory, routes = [], writes = [] }) {
  const { load, jsx } = require('./m4-notification-harness.cjs');
  return load('app/my-hours.tsx', {
    react: { ...hooks.react, useSyncExternalStore: (_subscribe, read) => read() }, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { RefreshControl: 'RefreshControl', ScrollView: 'ScrollView', StyleSheet: { create: value => value }, View: 'View' },
    'expo-router': { useFocusEffect: hooks.useFocusEffect, useRouter: () => ({ push: path => routes.push(path), replace: path => routes.push(path) }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Card: { Content: 'Content' }, Chip: 'Chip', Text: 'Text' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    '@chemisttasker/shared-core': { formatAttendanceMinutes: () => '00',
      workforce: { getMyHoursHistory, submitTimesheet: (...args) => { writes.push(args); } } },
    '@/context/AuthContext': { useAuth: () => ({ user: currentUser(), identityGeneration: currentIdentity(), isLoading: isLoading() }) },
    '@/utils/authSession': { getSessionGeneration: currentGeneration, watchSessionGeneration: () => () => {} },
    '@/constants/tokens': { colors: { status: { red: {} }, tone: { violet: {} } }, font: { outfit: {} }, radius: {}, space: {}, touch: { min: 48 } },
    '@/components/RootPageHeader': { RootPageHeader: 'RootPageHeader' },
  }).default;
}

test('worker My Hours loads earlier pages once and never attaches a stale page to another session', async () => {
  const { createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
  const hooks = createHookScheduler(), calls = [];
  let user = { id: 1 }, generation = 1;
  const row = (id, name) => ({ id, pharmacy: { id: 20, name }, start_date: '2026-11-02', end_date: '2026-11-05',
    status: 'APPROVED', blocking_checks: 0, warning_checks: 0 });
  const before = row(30, 'First account first period'), after = row(31, 'Other session period'), held = deferred();
  const Screen = mountMyHours({
    hooks, currentUser: () => user, currentGeneration: () => generation,
    getMyHoursHistory: async query => {
      calls.push(query?.cursor ?? 'first');
      return query?.cursor ? held.promise : { items: [generation === 1 ? before : after], next_cursor: generation === 1 ? 'older' : null };
    },
  });
  const rows = await hooks.settle(Screen);
  const button = rows.find(node => node.type === 'Button' && node.props.accessibilityLabel === 'Load earlier timesheets');
  button.props.onPress(); button.props.onPress();
  assert.deepEqual(calls, ['first', 'older']);
  generation++; user = { id: 2 };
  await hooks.settle(Screen);
  held.resolve({ items: [row(29, 'Old private history')], next_cursor: null });
  const current = await hooks.settle(Screen);
  assert.ok(current.some(node => node.type === 'Text' && node.props.children === 'Other session period'));
  assert.equal(current.some(node => node.type === 'Text' && node.props.children === 'Old private history'), false);
  hooks.unmount();
});

test('worker My Hours gives a safe first-load retry and explains invoice-track work after a successful empty result', async () => {
  const { createHookScheduler } = require('./m4-notification-harness.cjs');
  const hooks = createHookScheduler();
  let calls = 0;
  const Screen = mountMyHours({
    hooks, currentUser: () => ({ id: 1 }), currentGeneration: () => 1,
    getMyHoursHistory: async () => {
      if (++calls === 1) throw new Error('Raw 503 test response');
      return { items: [], next_cursor: null };
    },
  });
  const failed = await hooks.settle(Screen);
  assert.equal(failed.some(node => node.type === 'Text' && node.props.children === 'Raw 503 test response'), false);
  assert.ok(failed.some(node => node.type === 'Text' && node.props.children === 'We couldn’t load your hours.'));
  assert.equal(failed.some(node => node.type === 'Text' && node.props.children === 'No timesheet periods are available yet.'), false);
  const retry = failed.find(node => node.type === 'Button' && node.props.children === 'Try again');
  assert.ok(retry && !retry.props.disabled);
  retry.props.onPress();
  const recovered = await hooks.settle(Screen);
  assert.equal(calls, 2);
  assert.ok(recovered.some(node => node.type === 'Text' && node.props.children === 'No timesheet periods are available yet.'));
  assert.ok(recovered.some(node => node.type === 'Text' && node.props.children.includes('Attendance is not required to invoice.')));
  hooks.unmount();
});

const workerRow = (id, name, patch = {}) => ({ id, pharmacy: { id: 20, name }, start_date: '2026-11-02',
  end_date: '2026-11-05', status: 'REVIEWED', revision_number: 3, needs_rebuild: false, blocking_checks: 0, warning_checks: 0, ...patch });
const testHours = get => {
  const { createHookScheduler } = require('./m4-notification-harness.cjs');
  const hooks = createHookScheduler(), routes = [], writes = [], calls = [];
  const Screen = mountMyHours({ hooks, currentUser: () => ({ id: 1 }), currentGeneration: () => 1, routes, writes,
    getMyHoursHistory: query => {
      const key = query?.cursor ?? (query?.timesheet_id ? 'row:' + query.timesheet_id : 'first');
      calls.push(key);
      return get(key);
    } });
  return { hooks, routes, writes, calls, settle: () => hooks.settle(Screen), unmount: hooks.unmount };
};
const page = (items, next_cursor = null) => ({ items, next_cursor });
const myHoursButton = (nodes, label) => nodes.find(node => node.type === 'Button' &&
  (node.props.accessibilityLabel === label || node.props.children === label));
const shown = (nodes, copy) => nodes.some(node => node.type === 'Text' && node.props.children === copy);

test('transient earlier-page failure keeps recent hours and offers the exact cursor retry only once', async () => {
  let attempts = 0;
  const h = testHours(async key => {
    if (key === 'first') return page([workerRow(80, 'Recent site')], 'previous');
    if (++attempts === 1) throw { status: 503, message: 'Internal fixture' };
    return page([workerRow(80, 'duplicate site'), workerRow(79, 'Earlier site')]);
  });
  myHoursButton(await h.settle(), 'Load earlier timesheets').props.onPress();
  const failed = await h.settle();
  assert.ok(shown(failed, 'Recent site'));
  assert.ok(shown(failed, 'We couldn’t load earlier timesheets.'));
  assert.equal(shown(failed, 'No timesheet periods are available yet.'), false);
  assert.equal(myHoursButton(failed, 'Load earlier timesheets'), undefined);
  const retry = myHoursButton(failed, 'Retry earlier');
  retry.props.onPress(); retry.props.onPress();
  const recovered = await h.settle();
  assert.ok(shown(recovered, 'Earlier site'));
  assert.equal(shown(recovered, 'duplicate site'), false);
  assert.deepEqual(h.calls, ['first', 'previous', 'previous']);
  assert.deepEqual(h.writes, []);
  h.unmount();
});

test('denied older-page read removes private cards and fences an old action closure', async () => {
  const h = testHours(async key => {
    if (key === 'first') return page([workerRow(80, 'Private site')], 'previous');
    throw { response: { status: 403 } };
  });
  const initial = await h.settle();
  const staleDetails = myHoursButton(initial, 'View days and checks');
  const staleSubmit = myHoursButton(initial, 'Submit reviewed hours');
  myHoursButton(initial, 'Load earlier timesheets').props.onPress();
  const denied = await h.settle();
  assert.ok(shown(denied, 'Your hours are unavailable'));
  assert.equal(shown(denied, 'Private site'), false);
  assert.equal(myHoursButton(denied, 'View days and checks'), undefined);
  assert.equal(myHoursButton(denied, 'Try again'), undefined);
  staleDetails.props.onPress(); staleSubmit.props.onPress();
  assert.deepEqual(h.routes, []);
  assert.deepEqual(h.writes, []);
  h.unmount();
});

test('cursor rejection offers an explicit latest reload, not a retry of the rejected cursor', async () => {
  let first = 0;
  const h = testHours(async key => {
    if (key === 'first') return ++first === 1 ? page([workerRow(80, 'Cached site')], 'stale-cursor') : page([workerRow(81, 'Latest site')]);
    throw { status: 400 };
  });
  myHoursButton(await h.settle(), 'Load earlier timesheets').props.onPress();
  const failed = await h.settle();
  assert.ok(shown(failed, 'Cached site'));
  assert.equal(myHoursButton(failed, 'Retry earlier'), undefined);
  myHoursButton(failed, 'Reload latest').props.onPress();
  assert.ok(shown(await h.settle(), 'Latest site'));
  assert.deepEqual(h.calls, ['first', 'stale-cursor', 'first']);
  assert.deepEqual(h.writes, []);
  h.unmount();
});

test('return from the linked own detail refreshes only that row, keeps earlier pages and fences a revision', async () => {
  const h = testHours(async key => {
    if (key === 'first') return page([workerRow(80, 'Recent site')], 'previous');
    if (key === 'previous') return page([workerRow(79, 'Earlier site')], 'more');
    assert.equal(key, 'row:80');
    return page([workerRow(80, 'Recent site', { status: 'APPROVED', revision_number: 4 })]);
  });
  await h.settle(); h.hooks.focus();
  myHoursButton(await h.settle(), 'Load earlier timesheets').props.onPress();
  const loaded = await h.settle();
  const staleSubmit = myHoursButton(loaded, 'Submit reviewed hours');
  myHoursButton(loaded, 'View days and checks').props.onPress();
  assert.deepEqual(h.routes, ['/my-hours/80']);
  h.hooks.blur(); h.hooks.focus();
  const returned = await h.settle();
  staleSubmit.props.onPress();
  assert.ok(shown(returned, 'Earlier site'));
  assert.ok(returned.some(node => node.type === 'Chip' && node.props.children === 'APPROVED'));
  assert.ok(myHoursButton(returned, 'Load earlier timesheets'));
  assert.equal(myHoursButton(returned, 'Submit reviewed hours').props.disabled, true);
  assert.deepEqual(h.calls, ['first', 'previous', 'row:80']);
  assert.deepEqual(h.writes, []);
  h.unmount();
});

test('a full refresh outage retains last-read cards, disables stale actions and retries latest only', async () => {
  let attempt = 0;
  const h = testHours(async key => {
    assert.equal(key, 'first');
    if (++attempt === 2) throw { status: 503 };
    return page([workerRow(80, 'Previously confirmed site')], 'previous');
  });
  const initial = await h.settle();
  const oldAction = myHoursButton(initial, 'Submit reviewed hours');
  initial.find(node => node.type === 'RefreshControl').props.onRefresh();
  const failed = await h.settle();
  assert.ok(shown(failed, 'Previously confirmed site'));
  assert.ok(shown(failed, 'Last checked timesheets are shown below.'));
  assert.equal(myHoursButton(failed, 'View days and checks').props.disabled, true);
  assert.equal(myHoursButton(failed, 'Submit reviewed hours').props.disabled, true);
  oldAction.props.onPress();
  assert.deepEqual(h.writes, []);
  myHoursButton(failed, 'Try again').props.onPress();
  assert.equal(myHoursButton(await h.settle(), 'View days and checks').props.disabled, false);
  assert.deepEqual(h.calls, ['first', 'first', 'first']);
  h.unmount();
});

test('return read with a mismatched pharmacy removes only the opened row and offers a latest reload', async () => {
  const h = testHours(async key => key === 'first'
    ? page([workerRow(80, 'Opened site'), workerRow(79, 'Other owned site')])
    : page([workerRow(80, 'Mismatched private site', { pharmacy: { id: 99, name: 'Mismatched private site' } })]));
  await h.settle();h.hooks.focus();
  myHoursButton(await h.settle(), 'View days and checks').props.onPress();
  h.hooks.blur();h.hooks.focus();
  const returned = await h.settle();
  assert.ok(shown(returned, 'Other owned site'));
  assert.ok(shown(returned, 'That timesheet is no longer in this list'));
  assert.equal(shown(returned, 'Opened site'), false);
  assert.equal(shown(returned, 'Mismatched private site'), false);
  assert.ok(myHoursButton(returned, 'Reload latest'));
  assert.deepEqual(h.calls, ['first', 'row:80']);
  assert.deepEqual(h.writes, []);
  h.unmount();
});

test('an uncommitted account generation blocks outgoing reads and stale data', async () => {
  const { createHookScheduler } = require('./m4-notification-harness.cjs');
  const hooks = createHookScheduler();
  let generation = 1, committed = 1, calls = 0;
  const Screen = mountMyHours({ hooks, currentUser: () => ({ id: 1 }), currentIdentity: () => committed,
    currentGeneration: () => generation, getMyHoursHistory: async () => { calls++; return page([workerRow(80, 'Private site')]); } });
  assert.ok(shown(await hooks.settle(Screen), 'Private site'));
  generation = 2;
  assert.equal(shown(hooks.render(Screen), 'Private site'), false);
  await hooks.settle(Screen);
  assert.equal(calls, 1);
  committed = 2;
  await hooks.settle(Screen);
  assert.equal(calls, 2);
  hooks.unmount();
});
