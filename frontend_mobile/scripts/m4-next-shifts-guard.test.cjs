// M4-05 senior: execute the entire native next-shifts module and its mount/effect path.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const jsx = (type, props) => ({ type, props: props || {} });
const file = path.resolve(__dirname, '../app/next-shifts.tsx');
const source = fs.readFileSync(file, 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
const shiftSource = fs.readFileSync(path.resolve(__dirname, '../roles/shared/shifts/shiftSurface.ts'), 'utf8');
const shiftJs = ts.transpileModule(shiftSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const shiftExports = { exports: {} };
vm.runInNewContext(shiftJs, { exports: shiftExports.exports, module: shiftExports, URLSearchParams });
function loadModel(file, imports = {}) {
  const js = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../features/nextShift', file), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, Date, Intl, URLSearchParams, require: id => {
    if (!(id in imports)) throw Error('Unexpected model import: ' + id);
    return imports[id];
  } });
  return exports;
}
const confirmedTimezone = loadModel('confirmedShiftTimezone.ts');
const remainingWork = loadModel('../../../shared-core/src/domains/shifts/remainingWork.ts');
const nextShiftModel = loadModel('nextShiftModel.ts', {
  './confirmedShiftTimezone': confirmedTimezone, '@chemisttasker/shared-core': remainingWork,
});

function mount(role, loading = false, fixtures = {}) {
  const effects = [], cells = [];
  const links = [];
  let hook = 0, fetches = 0, snapshots = 0, redirects = 0;
  const react = {
    useState(initial) {
      const at = hook++;
      if (!(at in cells)) cells[at] = typeof initial === 'function' ? initial() : initial;
      return [cells[at], value => { cells[at] = typeof value === 'function' ? value(cells[at]) : value; }];
    },
    useRef(initial) { const at = hook++; return cells[at] ||= { current: initial }; },
    useCallback(fn) { hook++; return fn; },
    useEffect(fn) { hook++; effects.push(fn); },
  };
  react.default = react;
  const user = role ? { id: role === 'EXPLORER' ? 71 : 72, role } : null;
  const mock = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': { Redirect: 'Redirect', Link: 'Link' },
    'react-native': { Linking: { openURL: async url => links.push(url) }, RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', StyleSheet: { create: s => s }, View: 'View' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'CardContent' }), Text: 'Text' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
    '@/components/RootPageHeader': { RootPageHeader: 'RootPageHeader' },
    '@chemisttasker/shared-core': { fetchMyConfirmedShifts: async () => { fetches++; return fixtures.shifts ?? []; } },
    '@/context/AuthContext': { useAuth: () => ({ user, isLoading: loading }) },
    '@/utils/authSession': { getSessionGeneration: () => 0 },
    '@/constants/tokens': { colors: { pageBg: '', surfaceBg: '', textPrimary: '', textSecondary: '',
      primary: '', border: '', status: { amber: { fg: '' } } }, radius: { card: 1 },
      space: { lg: 1, md: 1, sm: 1, '3xl': 1 } },
    '@/features/nextShift/nextShiftModel': nextShiftModel,
    '@/features/nextShift/confirmedShiftTimezone': confirmedTimezone,
    '@/features/nextShift/offlineConfirmedShifts': { readConfirmedShiftSnapshot: async () => {
      snapshots++; return fixtures.snapshot ?? null; }, saveConfirmedShiftSnapshot: async () => {} },
    '@/roles/shared/shifts/shiftSurface': shiftExports.exports,
    '@/features/nextShift/OfflineActionsPanel': { default: () => null },
    '@/features/nextShift/ShiftEvidenceActions': { ShiftEvidenceActions: 'ShiftEvidenceActions', PrivateShiftEvidenceHistory: 'PrivateShiftEvidenceHistory' },
  };
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    exports: module.exports, module, console, Date, URLSearchParams,
    require(name) {
      if (!(name in mock)) throw new Error('Unexpected next-shifts import: ' + name);
      const m = mock[name];
      return m && typeof m === 'object' && 'default' in m && !m.__esModule
        ? { __esModule: true, ...m } : m;
    },
  }, { filename: file });
  const entry = module.exports.default();
  let child = entry;
  if (typeof entry.type === 'function') {
    hook = 0;
    child = entry.type(entry.props);
  } else if (entry.type === 'Redirect') redirects++;
  const runEffects = () => effects.forEach(effect => effect());
  return { entry, child, runEffects, links, render() { hook = 0; return entry.type(entry.props); }, get fetches() { return fetches; },
    get snapshots() { return snapshots; }, get redirects() { return redirects; } };
}
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

function walk(node, predicate, result = []) {
  if (Array.isArray(node)) node.forEach(child => walk(child, predicate, result));
  else {
    if (predicate(node)) result.push(node);
    if (node?.props) walk(node.props.children, predicate, result);
  }
  return result;
}
const texts = tree => walk(tree, node => typeof node === 'string').join(' ');
const button = (tree, title) => walk(tree, n => n?.type === 'Button' && n.props.children === title)[0];
const booked = {
  id: 5, roleNeeded: 'Pharmacist', pharmacyDetail: { name: 'Test site', streetAddress: '10 Example Street', state: 'QLD' },
  assignedOccurrences: [{ slotId: 9, assignmentId: 99, date: '2099-01-08', startTime: '19:00:00', endTime: '08:00:00',
    arrivalStampAvailable: true, timezone: 'Australia/Brisbane', displayTimezone: null }],
};

test('D10 mounted Next keeps unknown-zone booked wall time and only opens directions after live exact-scope verification', async () => {
  const fixtures = { shifts: [booked] };
  const h = mount('PHARMACIST', false, fixtures);
  h.runEffects();
  await settle();
  let tree = h.render();
  const text = texts(tree);
  assert.match(text, /8 Jan.*19:00–.*9 Jan.*08:00/);
  assert.match(text, /Pharmacy time zone unavailable/);
  assert.doesNotMatch(text, /Australia\/Brisbane|NEXT SHIFT|No upcoming confirmed shifts|Add to calendar|Location clock-in/);
  assert.equal(walk(tree, n => n?.type === 'ShiftEvidenceActions').length, 0);
  button(tree, 'Directions').props.onPress();
  await settle();
  assert.equal(h.fetches, 2);
  assert.match(h.links[0], /google\.com\/maps\/dir.*10%20Example%20Street/);

  fixtures.shifts = [{ ...booked, assignedOccurrences: [{ ...booked.assignedOccurrences[0], assignmentId: 101 }] }];
  button(h.render(), 'Directions').props.onPress();
  await settle();
  assert.equal(h.links.length, 1, 'another assignment of that slot/date must not open');
  assert.match(texts(h.render()), /booking could not be verified or has changed/);
});

test('D10 mounted Next prefers a known frozen display zone; newly unknown zone invalidates the calendar handoff', async () => {
  const known = { ...booked, assignedOccurrences: [{ ...booked.assignedOccurrences[0], displayTimezone: 'Australia/Sydney' }] };
  const fixtures = { shifts: [known] };
  const h = mount('OTHER_STAFF', false, fixtures);
  h.runEffects();
  await settle();
  const tree = h.render();
  assert.match(texts(tree), /NEXT SHIFT.*Pharmacy time zone: Australia\/Sydney/);
  assert.doesNotMatch(texts(tree), /Australia\/Brisbane/);
  assert.ok(button(tree, 'Location clock-in / out'));
  assert.equal(walk(tree, n => n?.type === 'ShiftEvidenceActions').length, 1);
  const openCalendar = button(tree, 'Add to calendar').props.onPress;
  openCalendar();
  await settle();
  assert.equal(new URL(h.links[0]).searchParams.get('ctz'), 'Australia/Sydney');
  fixtures.shifts = [booked];
  openCalendar();
  await settle();
  assert.equal(h.links.length, 1, 'the authoritative unknown zone must never launch calendar');
  assert.match(texts(h.render()), /booking could not be verified or has changed/);
});

test('D10 mounted Next keeps a Sydney DST fold and gap visible without temporal actions', async () => {
  const occurrences = [
    { ...booked.assignedOccurrences[0], date: '2030-04-07', startTime: '02:30:21', endTime: '04:00', displayTimezone: 'Australia/Sydney' },
    { ...booked.assignedOccurrences[0], assignmentId: 100, slotId: 10, date: '2030-10-06',
      startTime: '02:30:32', endTime: '04:15', displayTimezone: 'Australia/Sydney' },
  ];
  const h = mount('PHARMACIST', false, { shifts: [{ ...booked, assignedOccurrences: occurrences }] });
  h.runEffects();
  await settle();
  const tree = h.render();
  const text = texts(tree);
  assert.match(text, /7 Apr.*02:30–04:00/);
  assert.match(text, /6 Oct.*02:30–04:15/);
  assert.equal((text.match(/Booked time could not be verified in Australia\/Sydney/g) || []).length, 2);
  assert.doesNotMatch(text, /NEXT SHIFT|No upcoming confirmed shifts|Add to calendar|Location clock-in|Pharmacy time zone unavailable/);
  assert.equal(walk(tree, n => n?.type === 'ShiftEvidenceActions').length, 0);
  const directions = walk(tree, n => n?.type === 'Button' && n.props.children === 'Directions');
  assert.equal(directions.length, 2);
  directions[0].props.onPress();
  await settle();
  assert.match(h.links[0], /google\.com\/maps\/dir.*10%20Example%20Street/);
});

test('R: Explorer deep link redirects synchronously, without mounting personal loader or touching snapshot/API', async () => {
  const app = mount('EXPLORER');
  // Effects must run before the *first* red assertion: on the base, the
  // rendered ScopedNextShifts still fetches while an ancestor redirects.
  app.runEffects();
  await settle();
  assert.equal(app.fetches, 0, 'Explorer must never start fetchMyConfirmedShifts on this deep link');
  assert.equal(app.snapshots, 0, 'Explorer must never read another worker\'s cached shifts');
  assert.equal(app.entry.type, 'Redirect');
  assert.equal(app.entry.props.href, '/explorer/shifts?section=public');
});

test('C: while identity hydrates /next-shifts cannot start a personal request', async () => {
  const app = mount(null, true);
  app.runEffects();
  await settle();
  assert.equal(app.fetches, 0);
  assert.equal(app.snapshots, 0);
});

test('C: both pharmacist and OTHER_STAFF mount the real loadNextShiftsSequence path', async () => {
  for (const role of ['PHARMACIST', 'OTHER_STAFF']) {
    const app = mount(role);
    assert.notEqual(app.entry.type, 'Redirect');
    app.runEffects();
    await settle();
    assert.equal(app.fetches, 1, role);
    assert.equal(app.snapshots, 1, role);
  }
});

test('R: signed-out route redirects synchronously without mounting a personal loader', async () => {
  const app = mount(null, false);
  assert.equal(app.entry.type, 'Redirect');
  app.runEffects();
  await settle();
  assert.equal(app.fetches, 0);
  assert.equal(app.snapshots, 0);
});
