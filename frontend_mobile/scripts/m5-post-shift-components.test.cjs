process.env.TZ = 'Australia/Sydney';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const ts = require('../node_modules/typescript');
const root = path.resolve(__dirname, '../..');
const jsx = (type, props) => ({ type, props: props || {} });
function load(file, imports, head = false, DateImpl = Date) {
  const source = process.env.M5_BASE === '1' && !head
    ? execFileSync('git', ['show', `5c28634d:${file}`], { cwd: root, encoding: 'utf8' })
    : fs.readFileSync(path.join(root, file), 'utf8');
  const output = ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, Date: DateImpl, console, URLSearchParams, AbortController,
    require(name) {
      if (!(name in imports)) throw Error(`Unmocked import ${name}`);
      return imports[name];
    } }, { filename: file });
  return module.exports;
}
function nodes(node, result = []) {
  if (Array.isArray(node)) node.forEach(child => nodes(child, result));
  else if (node && typeof node === 'object') {
    result.push(node);
    nodes(node.props?.children, result);
  }
  return result;
}
const publicationPolicy = load('shared-core/src/domains/organizations/regionalEscalation.ts', {
  '../../transport/application': {},
}, true);
const react = { __esModule: true, default: null,
  useState: value => [value, () => {}], useEffect: () => {},
  useCallback: fn => fn, useRef: value => ({ current: value }) };
react.default = react;
const tokens = { colors: { status: { red: {} }, tone: { cyan: {} } }, radius: {}, space: {}, touch: { min: 44 },
  type: new Proxy({}, { get: () => ({ fontSize: 14, lineHeight: 20 }) }) };

// Row085 uses the real public list/detail adapters, mapper, registry and context components.
// Only the HTTP boundary and platform widgets are inert; no rendering decision is replaced.
function pharmacyContextFixture(client) {
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'shared-core/skills_registry.json'), 'utf8'));
  const skills = load('shared-core/src/skills.ts', {}, true);
  const profile = load('shared-core/src/domains/organizations/pharmacyProfile.ts', { '../../skills': skills }, true);
  const context = load('shared-core/src/domains/shifts/context.ts', { '../../skills': skills }, true);
  const calls = [];
  const raw = { id: 85, post_anonymously: true, must_have: [], nice_to_have: [], slots: [],
    pharmacy_detail: { name: 'Anonymous Pharmacy', suburb: 'Carlton', state: 'VIC',
      services: ['VACCINATION'], software: ['FRED', 'MYPAK'] } };
  const transport = { getSessionGeneration: () => 1, fetchApi: async (url, options = {}) => {
    calls.push({ url, options });
    assert.ok(['/public-shifts/', '/public-shifts/85/', '/public-job-board/'].includes(url));
    const value = JSON.parse(JSON.stringify(raw));
    return url === '/public-shifts/85/' ? value : { results: [value], count: 1, next: null };
  } };
  const serialization = load('shared-core/src/utils/serialization.ts', { '../transport/application': transport }, true);
  const agreementCodec = load('shared-core/src/contracts/bookingCancellationAgreement.ts', {}, true);
  const mappers = load('shared-core/src/domains/shifts/mappers.ts', { '../../utils/serialization': serialization,
    '../../contracts/bookingCancellationAgreement': agreementCodec }, true);
  const api = load('shared-core/src/domains/shifts/api.ts', {
    '../../contracts/bookingCancellationAgreement': agreementCodec,
    '../../transport/application': transport, '../../utils/serialization': serialization,
    '../../constants/endpoints': load('shared-core/src/constants/endpoints.ts', {}, true), './mappers': mappers,
    ...Object.fromEntries(['offerRequirements', 'postLifecycle', 'bookingNotes'].map(name => [
      `./${name}`, load(`shared-core/src/domains/shifts/${name}.ts`, { '../../transport/application': transport }, true),
    ])),
  }, true);
  const imports = { react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@chemisttasker/shared-core/skills_registry.json': registry,
    '@chemisttasker/shared-core': { ...skills, ...profile, ...context },
    '@mui/material': { Chip: 'Chip', Stack: 'Stack', Typography: 'Typography' },
    'lucide-react': { UsersRound: 'UsersRound' },
    './SkillGlyph': { ScriptLoadSymbol: 'ScriptLoadSymbol', SkillGlyph: 'SkillGlyph', SkillSymbol: 'SkillSymbol' },
    'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: value => value } },
    '@/components/ui': { Pill: 'Pill' },
    '@/constants/tokens': { ...tokens, font: { inter: { semiBold: 'Inter' } } },
    '../../../components/SkillIcon': { SkillIcon: 'SkillIcon' },
  };
  const Component = load(client === 'web' ? 'frontend_web/shared/PharmacyContext.tsx'
    : 'frontend_mobile/roles/shared/shifts/PharmacyContextDetails.tsx', imports, true).PharmacyContextDetails;
  const render = pharmacy => Component({ pharmacy });
  const labels = tree => nodes(tree).flatMap(node => [node.props?.label,
    ...(Array.isArray(node.props?.children) ? node.props.children : [node.props?.children])])
    .filter(value => typeof value === 'string');
  return { raw, calls, api, mappers, render, labels, skillLabel: code => skills.skillLabel(registry, code) };
}

for (const client of ['web', 'native']) {
  test(`row085 ${client}: anonymous public list, detail and public-board payloads render pharmacy software without creating requirements`, async () => {
    const h = pharmacyContextFixture(client);
    const list = await h.api.fetchPublicShifts();
    const detail = await h.api.fetchPublicShiftDetailService(85);
    const board = await h.api.getPublicJobBoard();
    const shifts = [list.results[0], detail, h.mappers.mapShift(board.results[0])];
    assert.deepEqual(h.calls.map(call => call.url), ['/public-shifts/', '/public-shifts/85/', '/public-job-board/']);
    assert.equal(h.calls[2].options.skipAuth, true, 'the public-board transport keeps its anonymous request contract');
    for (const shift of shifts) {
      const before = JSON.stringify(shift);
      const labels = h.labels(h.render(shift.pharmacyDetail));
      assert.ok(labels.includes('Pharmacy software'));
      for (const code of ['FRED', 'MYPAK', 'VACCINATION']) assert.ok(labels.includes(h.skillLabel(code)), code);
      assert.ok(!labels.some(label => /required|preferred/i.test(label)), 'context does not label software as a shift requirement');
      assert.equal(shift.postAnonymously, true);
      assert.deepEqual(JSON.parse(JSON.stringify(shift.mustHave)), []);
      assert.deepEqual(JSON.parse(JSON.stringify(shift.niceToHave)), []);
      assert.equal(JSON.stringify(shift), before, 'rendering never modifies transport or requirement data');
    }
  });

  test(`row085 ${client}: software-only context uses canonical labels and suppresses unknown or malformed values`, () => {
    const h = pharmacyContextFixture(client);
    const labels = h.labels(h.render({ software: ['FRED', 'WinIFRED', 'Secret pharmacy on Private Street',
      'VACCINATION', { code: 'MYPAK' }, ['MYPAK'], null] }));
    assert.ok(labels.includes('Pharmacy software'));
    assert.equal(labels.filter(label => label === h.skillLabel('FRED')).length, 1);
    assert.ok(!labels.includes(h.skillLabel('VACCINATION')), 'a service cannot be presented as software');
    assert.ok(!labels.includes(h.skillLabel('MYPAK')), 'nested objects/arrays are not software codes');
    assert.ok(!labels.join(' ').includes('Secret pharmacy'));
    for (const software of [undefined, null, [], 'FRED', { code: 'FRED' }, ['unlisted private label']]) {
      assert.equal(h.render({ software }), null, 'no false context row for absent or invalid software');
    }
  });

  test(`row085 ${client}: existing service context remains visible without software or identity fields`, () => {
    const h = pharmacyContextFixture(client);
    const labels = h.labels(h.render({ name: 'Do not render identity', streetAddress: 'Do not render address',
      services: ['VACCINATION'], scriptVolumeWeekday: 'BUSY' }));
    assert.ok(labels.includes(h.skillLabel('VACCINATION')));
    assert.ok(labels.some(label => label.startsWith('Weekdays:')));
    assert.ok(!labels.includes('Pharmacy software'));
    assert.ok(!labels.join(' ').includes('Do not render'));
  });
}

const paper = { Button: 'Button', Checkbox: 'Checkbox', Chip: 'Chip', Surface: 'Surface',
  Text: 'Text', TextInput: { Icon: 'Icon' }, Switch: 'Switch', Menu: 'Menu', Snackbar: 'Snackbar' };
const native = { TouchableOpacity: 'TouchableOpacity', View: 'View', ScrollView: 'ScrollView',
  KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'ios' }, Alert: {},
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 2 }),
  StyleSheet: { create: styles => styles } };
const purchaseApi = load('shared-core/src/domains/billing/postingPurchases.ts', {
  '../../transport/application': { fetchApi() { throw Error('No network in posting wizard fixture'); } },
}, true);
const purchaseCore = load('shared-core/src/domains/billing/postingPurchaseController.ts', {
  '../shifts/privateDrafts': { capturePrivatePostingDraft() { throw Error('No purchase draft writes in the disabled-feature wizard fixture'); } },
  './postingPurchases': purchaseApi,
}, true);
const namedPolicy = load('shared-core/src/domains/shifts/namedPatterns.ts', {}, true);
const wallClock = load('shared-core/src/domains/shifts/remainingWork.ts', {}, true);
const displayClock = load('shared-core/src/domains/shifts/postingWindow.ts', {}, true);
const displayHelpers = load('frontend_mobile/roles/shared/shifts/PostShiftScreen.helpers.ts', {
  '@chemisttasker/shared-core': { ...wallClock, ...displayClock },
}, true);
const postingPath = 'frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx';
const postingSource = process.env.M5_BASE === '1'
  ? execFileSync('git', ['show', `5c28634d:${postingPath}`], { cwd: root, encoding: 'utf8' })
  : fs.readFileSync(path.join(root, postingPath), 'utf8');
const postingScreen = ts.createSourceFile('PostShiftScreen.tsx', postingSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  .statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'PostShiftScreen');
// Locate the original hydrated inputs by name rather than retargeting assertions
// when the shipping form adds unrelated hooks.
const postShiftState = Object.fromEntries(postingScreen.body.statements.flatMap(statement =>
  ts.isVariableStatement(statement) ? [...statement.declarationList.declarations]
    .filter(declaration => ts.isArrayBindingPattern(declaration.name) && declaration.initializer
      && ts.isCallExpression(declaration.initializer) && declaration.initializer.expression.getText() === 'useState')
    .map(declaration => declaration.name.elements[0]?.name?.getText()) : [])
  .map((name, index) => [name, index]).filter(([name]) => name !== undefined));
const signatureSlots = load('shared-core/src/domains/shifts/draftSlots.ts', {}, true);
const signatureVisibility = load('shared-core/src/domains/shifts/visibility.ts', {
  './context': { autoEscalationDates: () => ({}) },
}, true);
const { buildShiftPostingPayload, buildPostingPurchasePayload } = load('shared-core/src/domains/shifts/postingDraft.ts', {
  './draftSlots': signatureSlots, './visibility': signatureVisibility, './mappers': { mapShift: row => row },
  './commercialRates': load('shared-core/src/domains/shifts/commercialRates.ts', {}, true),
}, true);
// This legacy wizard suite models the explicit server capability enabled:false.
// Its synchronous form-state fixtures do not model purchase storage/focus effects.
// Enabled purchase ordering, recovery, consent and scope use the real hook/panel
// in posting-purchase-clients.test.cjs; keep those controls in the same cohort.
const disabledPurchaseBoundary = () => ({
  controller: { canAct: () => true, allowLegacy: async () => true },
  view: { ...purchaseCore.emptyPostingPurchaseView(), capability: 'disabled' },
  locator: { kind: 'none' }, visible: false,
});
const common = { '../talent-board/pendingPitch': { mobilePendingIntentStore: () => ({ load: async () => null }) }, react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
  '@chemisttasker/shared-core': { ...displayClock, ...wallClock },
  'react-native': native, 'react-native-paper': paper, '@/constants/tokens': tokens,
  'lucide-react-native': {}, './PostShiftScreen.styles': { styles: {} },
  './PrivatePostingDrafts': { __esModule: true, default: 'PrivatePostingDrafts' },
  './PostingPatterns': { __esModule: true, default: 'PostingPatterns' },
  './historyShiftCopyRoute': load('frontend_mobile/roles/shared/shifts/historyShiftCopyRoute.ts', {}, true),
  '@/utils/authSession': { getSessionGeneration: () => 1, readExpiredForm: () => undefined },
  '@/features/parity/utils': { idempotencyKey() { throw Error('No named pattern writes in this wizard fixture'); } },
  './usePostingPurchase': { usePostingPurchase: disabledPurchaseBoundary },
  './PostingPurchasePanel': { __esModule: true, default: 'PostingPurchasePanel' },
  './PostShiftScreen.helpers': { ...displayHelpers, formatAuDate: x => x, formatLongSlotDate: x => x } };

test('R window_range: timetable disables boundary arrows and out-of-window cells', () => {
  const screen = load('frontend_mobile/roles/shared/shifts/PostShiftTimetableStep.tsx', {
    ...common, './PostShiftScreen.helpers': displayHelpers,
  }).default;
  const props = { postingWindow: { minIso: '2026-11-07', maxIso: '2027-03-31' },
    calendarMonthAnchor: new Date(2026, 10, 1), monthCalendarCells: [
      { iso: '2026-11-06', day: 6, inMonth: true },
      { iso: '2026-11-07', day: 7, inMonth: true } ],
    selectedDates: ['2026-11-07'], selectedDateSet: new Set(['2026-11-07']), slotDateSet: new Set(),
    selectedDateTimes: {}, slotRecurringDays: [], closedSelectedDates: [], slots: [],
    getDefaultTimesForDate: () => ({ startTime: '09:00', endTime: '17:00', closed: false }) };
  let all = nodes(screen(props));
  assert.equal(all.find(n => n.props.accessibilityLabel === 'Previous month').props.disabled, true);
  assert.equal(all.find(n => n.props.accessibilityLabel === 'Next month').props.disabled, false);
  const cells = all.filter(n => n.type === 'TouchableOpacity' && n.props.accessibilityRole === 'checkbox');
  assert.deepEqual(cells.map(n => n.props.accessibilityLabel), ['Fri, 6th of November 2026', 'Sat, 7th of November 2026']);
  assert.deepEqual(cells.map(n => n.props.disabled), [true, false]);
  assert.deepEqual(cells.map(n => n.props.accessibilityState.checked), [false, true]);
  props.calendarMonthAnchor = new Date(2027, 2, 1);
  all = nodes(screen(props));
  assert.equal(all.find(n => n.props.accessibilityLabel === 'Next month').props.disabled, true);
});

test('R legacy_create_route: forwards pharmacy to the canonical wizard without posting', () => {
  let posts = 0;
  const imports = { ...common,
    'expo-router': { Redirect: 'Redirect', useLocalSearchParams: () => ({ pharmacy_id: '7' }), useRouter: () => ({}) },
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'SegmentedButtons' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'DatePickerModal' },
    '@chemisttasker/shared-core': { createShift: () => { posts++; } },
    '@/components/ui': { ContentState: 'ContentState' },
    '@/roles/shared/shifts/useShiftSurface': { useShiftSurface: () => ({}) },
    '@/roles/shared/shifts/PostShiftScreen.helpers': { pickScopedPharmacyId: () => 7 },
  };
  const screen = load('frontend_mobile/roles/owner/shifts/create.tsx', imports).default;
  const tree = screen();
  assert.equal(tree.type, 'Redirect');
  assert.deepEqual(JSON.parse(JSON.stringify(tree.props.href)), { pathname: '/owner/post-shift', params: { pharmacyId: '7' } });
  assert.equal(posts, 0);
});

test('R window_range: mounted posting screen passes the window to its multiple picker', () => {
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-11-07T12:00:00+11:00'])); }
    static now() { return new Date('2026-11-07T12:00:00+11:00').getTime(); }
  }
  const policy = load('shared-core/src/domains/shifts/postingWindow.ts', {}, true);
  const core = { ...policy, ...publicationPolicy, ...namedPolicy, getApiConfig: () => ({ baseURL: 'https://synthetic.invalid/api/v1' }),
    buildShiftPostingPayload, buildPostingPurchasePayload, postingPurchaseDraftSignature: purchaseCore.postingPurchaseDraftSignature,
    isPrivateShiftBooking: () => false, expandShiftDraftSlots: () => [],
    getPharmacyHoursForDate: () => null, pharmacySoftwareDefaults: () => [], normalizeShiftRequirements: () => [],
    canNotifyShiftChainMembers: () => false };
  const helpers = load('frontend_mobile/roles/shared/shifts/PostShiftScreen.helpers.ts', { '@chemisttasker/shared-core': core });
  const hooks = { ...react, useMemo: fn => fn(), useState: value => [typeof value === 'function' ? value() : value, () => {}] };
  hooks.default = hooks;
  const components = Object.fromEntries(['PostShiftFeePreview', 'NativeShiftBoardPreview', 'PostShiftDetailsStep', 'PostShiftSkillsStep', 'PostShiftVisibilityStep', 'PostShiftProgress', 'PostShiftPayRateStep', 'PostShiftTimetableStep'].map(name => [`./${name}`, { default: name }]));
  let intent = null;
  const store = { load: async () => intent, acquire: async payload => intent ??= { key: 'test-key', exactPayload: payload }, settle: async (_key, id) => { intent.resultId = id; }, clear: async () => { intent = null; } };
  const imports = { ...common, ...components, react: hooks,
    '../talent-board/pendingPitch': { mobilePendingIntentStore: () => store }, '@chemisttasker/shared-core': core,
    '@chemisttasker/shared-core/skills_registry.json': { default: {} },
    './PostShiftScreen.helpers': helpers,
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'DatePickerModal', GuardedTimePickerModal: 'TimePickerModal' },
    'expo-router': { useFocusEffect: () => {}, useLocalSearchParams: () => ({}), useRouter: () => ({}) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/context/AuthContext': { useAuth: () => ({ hasCapability: () => true }) },
    '@/components/ui': { ContentState: 'ContentState' },
    './useShiftSurface': { useShiftSurface: () => ({ ready: true, persona: 'owner', canManageShifts: true, scopeKey: 'owner' }) },
    './shiftSurface': { shiftRoute: () => '' },
    '../forms/useUnsavedChangesGuard': { useUnsavedChangesGuard: () => ({ markClean() {} }) },
  };
  // Use a fixed clock in the complete screen module, including all its Date calls.
  const source = process.env.M5_BASE === '1' ? execFileSync('git', ['show', '5c28634d:frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx'], { cwd: root, encoding: 'utf8' }) : fs.readFileSync(path.join(root, 'frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx'), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, Date: FixedDate, console, URLSearchParams,
    require(name) { if (!(name in imports)) throw Error(`Unmocked import ${name}`); return imports[name]; } });
  const picker = nodes(module.exports.default()).find(n => n.type === 'DatePickerModal' && n.props.mode === 'multiple');
  assert.ok(picker);
  assert.equal(picker.props.validRange.startDate.getTime(), new Date('2026-11-07T00:00:00+11:00').getTime());
  assert.equal(picker.props.validRange.endDate.getTime(), new Date('2027-05-31T23:59:59+10:00').getTime());
});

test('R midnight rollover: mounted Post Shift picker must advance its minimum day on rerender', () => {
  let now = '2026-11-07T23:58:00+11:00';
  class MovingDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const policy = load('shared-core/src/domains/shifts/postingWindow.ts', {}, true);
  const core = { ...policy, ...publicationPolicy, ...namedPolicy, getApiConfig: () => ({ baseURL: 'https://synthetic.invalid/api/v1' }),
    buildShiftPostingPayload, buildPostingPurchasePayload, postingPurchaseDraftSignature: purchaseCore.postingPurchaseDraftSignature,
    isPrivateShiftBooking: () => false, expandShiftDraftSlots: () => [],
    getPharmacyHoursForDate: () => null, pharmacySoftwareDefaults: () => [], normalizeShiftRequirements: () => [],
    canNotifyShiftChainMembers: () => false };
  const helpers = load('frontend_mobile/roles/shared/shifts/PostShiftScreen.helpers.ts', { '@chemisttasker/shared-core': core });
  const memo = [];
  let memoIndex = 0;
  const hooks = {
    ...react,
    useMemo(fn, deps) {
      const index = memoIndex++;
      const previous = memo[index];
      if (previous && deps && previous.deps &&
          previous.deps.length === deps.length && deps.every((v, i) => v === previous.deps[i])) {
        return previous.value;
      }
      const next = { value: fn(), deps: deps ? [...deps] : null };
      memo[index] = next;
      return next.value;
    },
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
  };
  hooks.default = hooks;
  const components = Object.fromEntries(
    ['PostShiftFeePreview', 'NativeShiftBoardPreview', 'PostShiftDetailsStep', 'PostShiftSkillsStep', 'PostShiftVisibilityStep',
      'PostShiftProgress', 'PostShiftPayRateStep', 'PostShiftTimetableStep']
      .map(name => [`./${name}`, { default: name }]));
  let intent = null;
  const store = { load: async () => intent, acquire: async payload => intent ??= { key: 'test-key', exactPayload: payload }, settle: async (_key, id) => { intent.resultId = id; }, clear: async () => { intent = null; } };
  const imports = { ...common, ...components, react: hooks,
    '../talent-board/pendingPitch': { mobilePendingIntentStore: () => store }, '@chemisttasker/shared-core': core,
    '@chemisttasker/shared-core/skills_registry.json': { default: {} },
    './PostShiftScreen.helpers': helpers,
    '@/components/security/GuardedModal': { GuardedDatePickerModal: 'DatePickerModal', GuardedTimePickerModal: 'TimePickerModal' },
    'expo-router': { useFocusEffect: () => {}, useLocalSearchParams: () => ({}), useRouter: () => ({}) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/context/AuthContext': { useAuth: () => ({ hasCapability: () => true }) },
    '@/components/ui': { ContentState: 'ContentState' },
    './useShiftSurface': { useShiftSurface: () => ({ ready: true, persona: 'owner', canManageShifts: true, scopeKey: 'owner' }) },
    './shiftSurface': { shiftRoute: () => '' },
    '../forms/useUnsavedChangesGuard': { useUnsavedChangesGuard: () => ({ markClean() {} }) },
  };
  const relative = 'frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx';
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, Date: MovingDate, console, URLSearchParams,
    require(name) { if (!(name in imports)) throw Error(`Unmocked import ${name}`); return imports[name]; } });
  const picker = () => {
    memoIndex = 0;
    return nodes(module.exports.default()).find(n => n.type === 'DatePickerModal' && n.props.mode === 'multiple');
  };

  assert.equal(picker().props.validRange.startDate.getTime(),
    new Date('2026-11-07T00:00:00+11:00').getTime());
  now = '2026-11-08T00:02:00+11:00';
  assert.equal(picker().props.validRange.startDate.getTime(),
    new Date('2026-11-08T00:00:00+11:00').getTime(),
    'a wizard left open overnight must not permit yesterday');
});

// Mounts the real Post Shift screen with state hooks; DateImpl is the clock the screen module sees.
// With opts.effects, memo/callback/effect hooks follow React's dependency rules and render() reruns until state settles.
function mountPostShift(DateImpl = Date, opts = {}) {
  const slots = [], refs = [], memos = [], effects = [];
  let index = 0, refIndex = 0, memoIndex = 0, effectIndex = 0, dirty = false, queued = [];
  const changed = (prev, deps) => !prev || !deps || deps.length !== prev.length || deps.some((v, i) => !Object.is(v, prev[i]));
  const useMemo = (fn, deps) => {
    const i = memoIndex++;
    if (changed(memos[i]?.deps, deps)) memos[i] = { value: fn(), deps };
    return memos[i].value;
  };
  const hooks = {
    useState(init) {
      const i = index++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
      return [slots[i], next => {
        const value = typeof next === 'function' ? next(slots[i]) : next;
        if (!Object.is(value, slots[i])) dirty = true;
        slots[i] = value;
      }];
    },
    useRef(init) {
      const i = refIndex++;
      return refs[i] ||= { current: init };
    },
    useMemo: opts.effects ? useMemo : fn => fn(),
    useCallback: opts.effects ? (fn, deps) => useMemo(() => fn, deps) : fn => fn,
    useEffect: opts.effects ? (fn, deps) => {
      const i = effectIndex++;
      if (changed(effects[i]?.deps, deps)) queued.push([i, fn, deps]);
    } : () => {},
  };
  hooks.default = hooks;
  const draftSlots = load('shared-core/src/domains/shifts/draftSlots.ts', {});
  const visibility = load('shared-core/src/domains/shifts/visibility.ts', {
    './context': { autoEscalationDates: () => ({}) },
  });
  const posting = load('shared-core/src/domains/shifts/postingDraft.ts', {
    './draftSlots': draftSlots,
    './visibility': visibility,
    './mappers': { mapShift: row => row },
    './commercialRates': load('shared-core/src/domains/shifts/commercialRates.ts', {}, true),
  });
  const window = load('shared-core/src/domains/shifts/postingWindow.ts', {});
  const core = { ...posting, ...window, ...wallClock, ...draftSlots, ...visibility, ...publicationPolicy, ...namedPolicy,
    getApiConfig: () => ({ baseURL: 'https://synthetic.invalid/api/v1' }),
    postingPurchaseDraftSignature: purchaseCore.postingPurchaseDraftSignature,
    getPharmacyHoursForDate: (_pharmacy, _date, fallback) => opts.effects ? { ...fallback, closed: false } : null,
    pharmacySoftwareDefaults: () => [], normalizeShiftRequirements: () => [],
    canNotifyShiftChainMembers: () => false };
  const helpers = load('frontend_mobile/roles/shared/shifts/PostShiftScreen.helpers.ts', {
    '@chemisttasker/shared-core': core,
  });
  const components = Object.fromEntries(
    ['PostShiftFeePreview','NativeShiftBoardPreview','PostShiftDetailsStep','PostShiftSkillsStep','PostShiftVisibilityStep',
     'PostShiftProgress','PostShiftPayRateStep','PostShiftTimetableStep']
      .map(name => [`./${name}`, { default: name }]));
  const destinations = [], submissions = [], updates = [], backs = [], alerts = [], cleans = [], pushes = [];
  const router = { push: route => pushes.push(route), replace: route => destinations.push(route), back: () => backs.push(1) };
  const api = { ...core,
    ApiError,
    createOwnerShiftService: async payload => { submissions.push(payload); return opts.create ? opts.create(payload) : { id: 95 }; },
    updateOwnerShiftService: async (id, payload) => {
      if (!opts.effects) throw Error('edit not part of the posting control');
      updates.push([id, payload]); return { id };
    },
    fetchPharmaciesService: async () => opts.pharmacies ?? [],
    fetchWorkerShiftDetailService: async id => opts.shift(id),
    calculateShiftRates: async () => [],
    listShiftDescriptionTemplates: async () => [],
    normalizeWorkloadTags: (_registry, tags) => tags, mergeSoftwareDefaults: current => current,
    ...opts.api,
  };
  let intent = opts.initialIntent ?? null;
  const store = { load: async () => intent, acquire: async payload => intent ??= { key: 'test-key', exactPayload: payload },
    acquireForDispatch: async (payload, start) => {
      const existing = !!intent;
      intent ??= { key: 'test-key', exactPayload: payload };
      const acquired = intent, started = start(acquired, existing);
      if (!existing && started === undefined) intent = null;
      return { intent: acquired, existing, started };
    },
    settle: async (_key, id) => { intent.resultId = id; },
    saveRecovery: async (_key, resultId, pendingEdit) => { intent = { ...intent, resultId, recovery: true, pendingEdit }; },
    clear: async () => { intent = null; } };
  const imports = { ...common, ...components, react: hooks,
    '../talent-board/pendingPitch': { mobilePendingIntentStore: () => store },
    './usePostingPurchase': { usePostingPurchase: opts.purchaseBoundary ?? disabledPurchaseBoundary },
    'react-native': { ...native, Platform: opts.platform ?? native.Platform, Alert: { alert: (...args) => alerts.push(args) } },
    '@chemisttasker/shared-core': api,
    '@chemisttasker/shared-core/skills_registry.json': { default: {} },
    './PostShiftScreen.helpers': helpers,
    '@/components/security/GuardedModal': {
      GuardedDatePickerModal: 'DatePickerModal', GuardedTimePickerModal: 'TimePickerModal',
    },
    'expo-router': {
      useFocusEffect: () => {}, useLocalSearchParams: () => opts.params ?? {},
      useRouter: () => router,
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: opts.userId ?? 1 }, hasCapability: opts.hasCapability ?? (() => true) }) },
    '@/components/ui': { ContentState: 'ContentState' },
    './useShiftSurface': {
      useShiftSurface: () => ({
        ready: true, persona: 'owner', canManageShifts: true, scopeKey: 'owner:7',
        scopedPharmacyId: 7, ...opts.surface,
      }),
    },
    './shiftSurface': load('frontend_mobile/roles/shared/shifts/shiftSurface.ts', {}, true),
    '../forms/useUnsavedChangesGuard': {
      useUnsavedChangesGuard: () => ({ markClean: snapshot => { if (snapshot) cleans.push(snapshot); } }),
    },
  };
  const component = load('frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx', imports, false, DateImpl).default;
  function render() {
    let tree;
    for (let pass = 0; pass < 50; pass++) {
      index = 0; refIndex = 0; memoIndex = 0; effectIndex = 0; dirty = false; queued = [];
      tree = nodes(component());
      for (const [i, fn, deps] of queued) {
        effects[i]?.cleanup?.();
        effects[i] = { deps, cleanup: fn() };
      }
      if (!dirty) return tree;
    }
    throw Error('Post Shift state never settled');
  }
  // Lets pending service promises resolve and renders after each turn, so requests started by effects also settle.
  async function flush() {
    let tree;
    for (let k = 0; k < 10; k++) {
      await new Promise(resolve => setImmediate(resolve));
      tree = render();
    }
    return tree;
  }
  return { slots, render, flush, submissions, destinations, updates, backs, alerts, cleans, pushes, get intent() { return intent; } };
}
const { ApiError } = load('shared-core/src/transport/errors.ts', {
  '../domains/onboarding/ahpra': { reportAhpraError: () => null, AHPRA_UNREADABLE_MESSAGE: '' } }, true);
const postButton = tree => tree.find(n => n.type === 'Button' && n.props.children === 'Post Shift');
// Local calendar day `offset` days from now, so fixtures never age into the past.
function isoDayFromNow(offset, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
}
function hydrateReview(slots, date) {
  slots[postShiftState.pharmacies] = [{ id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['FULL_PART_TIME','LOCUM_CASUAL'] }];
  slots[postShiftState.pharmacyId] = 7;
  slots[postShiftState.pharmaciesLoaded] = true;
  slots[postShiftState.slots] = [{
    date, startTime: '09:00', endTime: '17:00',
    isRecurring: false, recurringDays: [], recurringEndDate: '',
  }];
  slots[postShiftState.activeStep] = 'review';
}

for (const action of ['explicit review', 'enabled submit fallback']) {
  test(`actual mounted native ${action} sends the purchase projection and its matching signature`, async () => {
    const reviewed = [];
    let currentSignature;
    const controller = {
      canAct: () => true, allowLegacy: async () => false,
      getState: () => ({ capability: 'enabled', error: null }),
      review: async (...args) => reviewed.push(args),
    };
    const { slots, render, submissions } = mountPostShift(Date, {
      api: { getApiConfig: () => ({ baseURL: 'https://synthetic.invalid/api/v1' }) },
      purchaseBoundary: options => {
        currentSignature = options.formSignature;
        return { controller, view: { ...purchaseCore.emptyPostingPurchaseView(), capability: 'enabled' },
          locator: { kind: 'none' }, visible: true };
      },
    });
    render();
    slots[postShiftState.pharmacies] = [{ id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'] }];
    slots[postShiftState.pharmacyId] = 7; slots[postShiftState.pharmaciesLoaded] = true;
    const details = render().find(node => node.type?.default === 'PostShiftDetailsStep').props;
    details.setEmploymentType('FULL_TIME'); details.setDescription('Retained purchase terms');
    slots[postShiftState.activeStep] = 'payrate';
    const pay = render().find(node => node.type?.default === 'PostShiftPayRateStep').props;
    pay.setMinHourly('50'); pay.setMaxHourly('60');
    slots[postShiftState.activeStep] = 'review';
    const tree = render();
    if (action === 'explicit review') await tree.find(node => node.type === 'PostingPurchasePanel').props.onReview();
    else await tree.find(node => node.type === 'Button' && node.props.children === 'Review purchase').props.onPress();
    assert.equal(reviewed.length, 1);
    const [draft, payload, signature] = reviewed[0];
    assert.deepEqual(JSON.parse(JSON.stringify(payload)), JSON.parse(JSON.stringify(buildPostingPurchasePayload(draft))));
    assert.equal(signature, purchaseCore.postingPurchaseDraftSignature(payload));
    assert.equal(signature, currentSignature);
    assert.equal(payload.employment_type, 'FULL_TIME');
    assert.equal(payload.min_hourly_rate, '50');
    for (const period of ['weekday', 'saturday', 'sunday', 'public_holiday', 'early_morning', 'late_night']) {
      assert.ok(!Object.prototype.hasOwnProperty.call(payload, `rate_${period}`));
      assert.ok(Object.prototype.hasOwnProperty.call(buildShiftPostingPayload(draft), `rate_${period}`));
    }
    assert.equal(submissions.length, 0);
  });
}

test('R success_destination: actual mounted Post Shift keeps confirmation visible before navigation', async () => {
  const { slots, render, submissions, destinations } = mountPostShift();
  // These values are established through the actual form's state setters during normal
  // hydrated use. Start from the same hydrated values to focus this mounted test
  // on the submit-success/navigation boundary.
  render();
  hydrateReview(slots, isoDayFromNow(5));

  let tree = render();
  const post = tree.find(n => n.type === 'Button' && n.props.children === 'Post Shift');
  assert.ok(post, 'real mounted wizard has its Post Shift control');
  assert.notEqual(post.props.disabled, true);
  await post.props.onPress();
  assert.equal(submissions.length, 1, 'one real shared-domain posting payload reaches the API boundary');
  assert.equal(destinations.length, 0,
    'success navigation must wait until the visible confirmation has been acknowledged or dismissed');
  tree = render();
  const snackbar = tree.find(n => n.type === 'Snackbar' && n.props.visible);
  assert.ok(snackbar, 'success feedback remains mounted on the posting screen: ' + JSON.stringify({ rendered: tree.map(n => ({ type: n.type, visible: n.props?.visible })).filter(n => n.type === 'Snackbar' || n.type === 'ContentState'), toastState: slots[postShiftState.toast], loaded: slots[postShiftState.pharmaciesLoaded], pharmacies: slots[postShiftState.pharmacies]?.length }));
  assert.equal(snackbar.props.children, 'Shift posted successfully!');
  snackbar.props.onDismiss();
  assert.deepEqual(destinations, ['/owner/shifts?section=active']);
});

test('R midnight submit: Post pressed after midnight without a rerender must not send yesterday', async () => {
  let now = '2026-11-07T23:58:00+11:00';
  class MovingDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const { slots, render, submissions } = mountPostShift(MovingDate);
  render();
  hydrateReview(slots, '2026-11-07');
  const post = render().find(n => n.type === 'Button' && n.props.children === 'Post Shift');
  assert.ok(post, 'real mounted wizard has its Post Shift control');
  now = '2026-11-08T00:02:00+11:00';
  await post.props.onPress();
  assert.equal(submissions.length, 0, 'a slot dated yesterday must not reach create');
  assert.match(String(slots.find(v => typeof v === 'string' && /date has passed/.test(v))), /date has passed/);
});

test('C midnight submit: the same render before midnight still posts today', async () => {
  const now = '2026-11-07T23:58:00+11:00';
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const { slots, render, submissions } = mountPostShift(FixedDate);
  render();
  hydrateReview(slots, '2026-11-07');
  await render().find(n => n.type === 'Button' && n.props.children === 'Post Shift').props.onPress();
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].slots?.[0]?.date ?? submissions[0].slots_data?.[0]?.date, '2026-11-07');
});

test('R server_error_text: the server message is shown, fields are kept and a retry posts once', async () => {
  const message = 'Maximum of 10 public shifts per day reached for A.';
  let fail = true;
  const { slots, render, submissions, destinations } = mountPostShift(Date, {
    create: () => { if (fail) throw new ApiError(message, 400, { detail: message }); return { id: 96 }; } });
  render();
  const date = isoDayFromNow(5);
  hydrateReview(slots, date);
  await postButton(render()).props.onPress();
  assert.equal(submissions.length, 1);
  const tree = render();
  assert.ok(tree.some(n => [].concat(n.props?.children).includes(message)), 'the server text is visible on the form');
  assert.equal(tree.some(n => [].concat(n.props?.children).includes('Unable to save shift')), false);
  assert.equal(slots[postShiftState.pharmacyId], 7, 'pharmacy kept');
  assert.equal(slots[postShiftState.slots][0].date, date, 'slot kept');
  assert.equal(slots[postShiftState.activeStep], 'review', 'still on review');
  assert.deepEqual(destinations, []);
  fail = false;
  const retry = postButton(tree);
  await retry.props.onPress();
  assert.equal(submissions.length, 2, 'the retry posts exactly once');
});

test('R success_destination: organization and admin posters land on their own Shift Centre Active', async () => {
  for (const [surface, route] of [
    [{ persona: 'organization', scopeKey: 'organization:3', scopedPharmacyId: null }, '/organization/shifts?section=active'],
    [{ persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 }, '/admin/shifts?section=active'],
  ]) {
    const { slots, render, submissions, destinations } = mountPostShift(Date, { surface });
    render();
    hydrateReview(slots, isoDayFromNow(5));
    await postButton(render()).props.onPress();
    assert.equal(submissions.length, 1, surface.persona);
    render().find(n => n.type === 'Snackbar' && n.props.visible).props.onDismiss();
    assert.deepEqual(destinations, [route], surface.persona);
  }
});

test('C posting: two presses of Post from the same render send one create; a validation error sends none', async () => {
  let finish;
  const { slots, render, submissions } = mountPostShift(Date, { create: () => new Promise(resolve => { finish = resolve; }) });
  render();
  hydrateReview(slots, isoDayFromNow(5));
  const post = postButton(render());
  const first = post.props.onPress(), second = post.props.onPress();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(submissions.length, 1, 'same-render double press is single-flight');
  finish({ id: 97 });
  await Promise.all([first, second]);
  const invalid = mountPostShift();
  invalid.render();
  hydrateReview(invalid.slots, isoDayFromNow(5));
  invalid.slots[postShiftState.slots] = [];
  await postButton(invalid.render()).props.onPress();
  assert.equal(invalid.submissions.length, 0, 'a draft without dates is refused before the API');
});

test('C access: staff-only admin and worker/explorer personas get the forbidden state and never post', async () => {
  for (const [name, surface] of [
    ['Sam', { persona: 'admin', canManageShifts: false, scopeKey: 'admin:7' }],
    ['Omar', { persona: 'pharmacist', canManageShifts: false, scopeKey: 'pharmacist' }],
    ['Ali', { persona: 'otherstaff', canManageShifts: false, scopeKey: 'otherstaff' }],
    ['Zoe', { persona: 'explorer', canManageShifts: false, scopeKey: 'explorer' }],
  ]) {
    const { slots, render, submissions } = mountPostShift(Date, { surface, hasCapability: () => false });
    render();
    hydrateReview(slots, isoDayFromNow(5));
    const tree = render();
    const state = tree.find(n => n.type === 'ContentState');
    assert.equal(state?.props.kind, 'forbidden', name);
    assert.equal(postButton(tree), undefined, name + ' has no Post control');
    assert.equal(submissions.length, 0, name);
  }
});

const pharmacyA = { id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'] };
function editShift(id, pharmacy, description) {
  return { id, pharmacy: pharmacy.id, pharmacy_detail: pharmacy, role_needed: 'PHARMACIST', employment_type: 'LOCUM',
    visibility: 'FULL_PART_TIME', description, rate_type: 'FLEXIBLE',
    slots: [{ date: isoDayFromNow(5), start_time: '09:00', end_time: '17:00' }] };
}
// Step modules are mocked as { default: name }; the screen's default import keeps that object as the element type.
const detailsStep = tree => tree.find(n => n.type?.default === 'PostShiftDetailsStep').props;
const shown = (tree, text) => tree.some(n => Object.values(n.props || {}).some(v => [].concat(v).includes(text)));

test('R admin_edit_scope: Dee scoped to A opening a B shift edit is refused without hydrating or patching', async () => {
  const refusal = 'You do not have access to this shift. If you think this is a mistake, contact the pharmacy’s owner or admin.';
  const b = { id: 8, name: 'Pharmacy B', allowed_escalation_levels: ['FULL_PART_TIME'] };
  const dee = mountPostShift(Date, { effects: true, params: { edit: '55' }, pharmacies: [pharmacyA],
    surface: { persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 },
    shift: id => editShift(id, b, 'B secret notes') });
  dee.render();
  const tree = await dee.flush();
  assert.ok(shown(tree, refusal), 'the refusal text is on screen');
  assert.equal(dee.backs.length, 1, 'goes back once');
  assert.equal(JSON.stringify(dee.slots).includes('B secret notes'), false, 'no field holds B data');
  assert.notEqual(dee.slots[postShiftState.pharmacyId], 8, 'B pharmacy never selected');
  assert.equal(postButton(tree), undefined);
  assert.equal(tree.some(n => n.type === 'Button' && n.props.children === 'Update Shift'), false, 'no update control');
  assert.equal(dee.updates.length, 0);
});

test('C admin_edit_scope: Dee editing an A shift and Tom editing his own shift hydrate and patch once', async () => {
  for (const [name, surface] of [
    ['Dee', { persona: 'admin', scopeKey: 'admin:7', scopedPharmacyId: 7 }],
    ['Tom', { persona: 'owner', scopeKey: 'owner', scopedPharmacyId: null }],
  ]) {
    const screen = mountPostShift(Date, { effects: true, params: { edit: '56' }, pharmacies: [pharmacyA], surface,
      shift: id => editShift(id, pharmacyA, 'A notes') });
    screen.render();
    let tree = await screen.flush();
    const details = detailsStep(tree);
    assert.equal(details.pharmacyId, 7, name + ' hydrated pharmacy');
    assert.equal(details.description, 'A notes', name + ' hydrated description');
    assert.equal(screen.backs.length, 0, name);
    screen.slots[postShiftState.activeStep] = 'review';
    tree = screen.render();
    const update = tree.find(n => n.type === 'Button' && n.props.children === 'Update Shift');
    assert.ok(update, name + ' has Update Shift');
    const first = update.props.onPress(), second = update.props.onPress();
    await Promise.all([first, second]);
    assert.equal(screen.updates.length, 1, name + ' patches once');
    assert.equal(screen.updates[0][0], 56, name);
  }
});

test('native post role lock follows authoritative detail and ignores a late stale edit route', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const shift = (id, locked) => ({ ...editShift(id, pharmacyA, 'Synthetic notes'), roleChangeRequiresNewPost: locked });
  const opts = { effects: true, params: { edit: '71' }, pharmacies: [pharmacyA],
    shift: id => id === 72 ? pending : shift(id, id === 71 ? true : undefined) };
  const screen = mountPostShift(Date, opts);
  screen.render();
  assert.equal(detailsStep(await screen.flush()).roleLocked, true);
  opts.params = { edit: '72' };
  screen.render();
  opts.params = { edit: '73' };
  assert.equal(detailsStep(await screen.flush()).roleLocked, false);
  release(shift(72, true));
  assert.equal(detailsStep(await screen.flush()).roleLocked, false);
  opts.params = {};
  assert.equal(detailsStep(await screen.flush()).roleLocked, false);
});

test('native post role lock does not cross a signed-in user change on the same route', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const shift = editShift(75, pharmacyA, 'Current actor notes');
  const opts = { effects: true, params: { edit: '75' }, pharmacies: [pharmacyA], userId: 1 };
  opts.shift = () => opts.userId === 1 ? pending : shift;
  const screen = mountPostShift(Date, opts);
  screen.render();
  await screen.flush();
  opts.userId = 2;
  assert.equal(detailsStep(await screen.flush()).roleLocked, false);
  release({ ...shift, roleChangeRequiresNewPost: true });
  assert.equal(detailsStep(await screen.flush()).roleLocked, false);
});

test('C templates: per pharmacy+role list, auto-fill once, use, upsert save and delete with stale-scope guards', async () => {
  const lists = [], saves = [], deletes = [];
  let finishSave;
  const stored = { '7:PHARMACIST': { id: 1, description: 'Saved A' }, '7:TECHNICIAN': { id: 3, description: 'Tech saved' } };
  const screen = mountPostShift(Date, { effects: true,
    pharmacies: [pharmacyA, { id: 9, name: 'Pharmacy C', allowed_escalation_levels: ['FULL_PART_TIME'] }],
    api: {
      listShiftDescriptionTemplates: async (pharmacy, role) => {
        lists.push(`${pharmacy}:${role}`);
        return stored[`${pharmacy}:${role}`] ? [stored[`${pharmacy}:${role}`]] : [];
      },
      saveShiftDescriptionTemplate: (pharmacy, role, description) => {
        saves.push([pharmacy, role, description]);
        return new Promise(resolve => { finishSave = () => resolve({ id: 1, description }); });
      },
      deleteShiftDescriptionTemplate: async id => { deletes.push(id); },
    } });
  const toast = tree => tree.find(n => n.type === 'Snackbar')?.props.children;
  screen.render();
  let tree = await screen.flush();
  assert.deepEqual(lists, ['7:PHARMACIST']);
  assert.equal(detailsStep(tree).description, 'Saved A', 'auto-filled');
  detailsStep(tree).setDescription('Mine');
  tree = await screen.flush();
  assert.equal(detailsStep(tree).description, 'Mine', 'the user edit is kept, not refilled');
  assert.deepEqual(lists, ['7:PHARMACIST'], 'no refetch per keystroke');
  detailsStep(tree).handleUseDescriptionTemplate();
  tree = await screen.flush();
  assert.equal(detailsStep(tree).description, 'Saved A', 'Use saved description');
  detailsStep(tree).setRoleNeeded('TECHNICIAN');
  tree = await screen.flush();
  assert.deepEqual(lists, ['7:PHARMACIST', '7:TECHNICIAN'], 'listed per pharmacy+role');
  assert.equal(detailsStep(tree).descriptionTemplate.id, 3, 'the role template is offered');
  assert.equal(detailsStep(tree).description, 'Saved A', 'a new scope template never overwrites existing text');
  detailsStep(tree).setRoleNeeded('PHARMACIST');
  tree = await screen.flush();
  detailsStep(tree).setDescription('Updated');
  tree = await screen.flush();
  void detailsStep(tree).handleSaveDescriptionTemplate();
  finishSave();
  tree = await screen.flush();
  assert.deepEqual(saves, [[7, 'PHARMACIST', 'Updated']]);
  assert.equal(detailsStep(tree).descriptionTemplate.description, 'Updated');
  assert.equal(toast(tree), 'Description template saved for this role');
  // Switch pharmacy while a save is deferred: its result must not land in the new scope.
  void detailsStep(tree).handleSaveDescriptionTemplate();
  detailsStep(screen.render()).setPharmacyId(9);
  tree = await screen.flush();
  finishSave();
  tree = await screen.flush();
  assert.deepEqual(saves.map(s => s[0]), [7, 7], 'no write to the new scope');
  assert.equal(detailsStep(tree).descriptionTemplate, null, 'scope 9 shows no template');
  assert.equal(detailsStep(tree).descriptionTemplateSaving, false);
  // Delete: a confirm opened in one scope is ignored after a switch; in scope it deletes once and keeps the text.
  detailsStep(tree).setPharmacyId(7);
  tree = await screen.flush();
  detailsStep(tree).handleDeleteDescriptionTemplate();
  detailsStep(screen.render()).setPharmacyId(9);
  tree = await screen.flush();
  screen.alerts.at(-1)[2].find(b => b.text === 'Delete template').onPress();
  assert.deepEqual(deletes, [], 'stale confirm deletes nothing');
  detailsStep(tree).setPharmacyId(7);
  tree = await screen.flush();
  detailsStep(tree).handleDeleteDescriptionTemplate();
  screen.alerts.at(-1)[2].find(b => b.text === 'Delete template').onPress();
  tree = await screen.flush();
  assert.deepEqual(deletes, [1]);
  assert.equal(detailsStep(tree).descriptionTemplate, null);
  assert.equal(detailsStep(tree).description, 'Updated', 'delete keeps the current description');
  assert.equal(toast(tree), 'Description template removed');
});

const stepNode = (tree, name) => tree.find(n => n.type?.default === name);
const textOf = n => [].concat(n.props?.children).filter(c => typeof c === 'string').join('');
test('R review_helper: the Review step shows the web helper above the board preview', () => {
  const { slots, render } = mountPostShift();
  render();
  hydrateReview(slots, isoDayFromNow(5));
  const tree = render();
  const helper = tree.findIndex(n => n.type === 'Text' && textOf(n).includes('This is how your shift appears on the job board. Go back to change anything.'));
  const preview = tree.findIndex(n => n.type?.default === 'NativeShiftBoardPreview');
  assert.ok(helper >= 0, 'helper shown');
  assert.ok(preview > helper, 'helper sits above the preview');
});

test('C header and progress: titles, step count, next label and jump-back rules (new vs edit)', async () => {
  const fresh = mountPostShift(Date, { effects: true, pharmacies: [pharmacyA] });
  fresh.render();
  let tree = await fresh.flush();
  assert.ok(tree.some(n => textOf(n) === 'Post a shift'));
  assert.ok(tree.some(n => textOf(n) === 'Add the role, times and pay to post your shift.'));
  const progress = stepNode(tree, 'PostShiftProgress').props;
  assert.deepEqual(Array.from(progress.steps), ['details', 'skills', 'visibility', 'timetable', 'payrate', 'review']);
  progress.onSelect('payrate');
  assert.equal(stepNode(fresh.render(), 'PostShiftProgress').props.active, 'details', 'a new form cannot jump ahead');
  fresh.slots[postShiftState.activeStep] = 'payrate';
  stepNode(fresh.render(), 'PostShiftProgress').props.onSelect('skills');
  assert.equal(stepNode(fresh.render(), 'PostShiftProgress').props.active, 'skills', 'jump back to a done step');
  const edit = mountPostShift(Date, { effects: true, params: { edit: '56' }, pharmacies: [pharmacyA],
    shift: id => editShift(id, pharmacyA, 'A notes') });
  edit.render();
  tree = await edit.flush();
  assert.ok(tree.some(n => textOf(n) === 'Edit shift'));
  stepNode(tree, 'PostShiftProgress').props.onSelect('review');
  assert.equal(stepNode(edit.render(), 'PostShiftProgress').props.active, 'review', 'editing may jump to any step');

  const Progress = load('frontend_mobile/roles/shared/shifts/PostShiftProgress.tsx', { ...common,
    'react-native': { ...native, Pressable: 'Pressable' },
    '@/constants/tokens': { ...tokens, colors: { ...tokens.colors, tone: { blue: {}, cyan: {}, magenta: {} } } },
    'lucide-react-native': new Proxy({}, { get: (_, name) => String(name) }) }, true).default;
  const selected = [];
  const all = nodes(Progress({ steps: ['details', 'skills', 'visibility', 'payrate', 'review'], active: 'skills', onSelect: step => selected.push(step) }));
  assert.ok(all.some(n => [].concat(n.props.children).join('') === 'Step 2 of 5'));
  assert.ok(all.some(n => [].concat(n.props.children).join('') === 'Next: Who sees it'));
  const segments = all.filter(n => n.type === 'Pressable');
  assert.equal(segments[0].props.accessibilityLabel, 'Go to Details');
  segments[0].props.onPress();
  assert.deepEqual(selected, ['details']);
  assert.equal(segments[2].props.disabled, true, 'future steps are not reachable');
  assert.equal(segments[2].props.onPress, undefined);
});

test('C header and progress: the Who sees it step shows the web visibility titles and hints (mounted step)', async () => {
  const screen = mountPostShift(Date, { effects: true, pharmacies: [pharmacyA] });
  screen.render(); await screen.flush();
  screen.slots[postShiftState.activeStep] = 'visibility';
  const tree = screen.render();
  const icons = new Proxy({}, { get: (_, name) => String(name) });
  const colors = new Proxy({}, { get: (_, name) => name === 'status' || name === 'tone'
    ? new Proxy({}, { get: () => ({ fg: '#000', bg: '#fff' }) }) : '#000' });
  const stepImports = { ...common, 'react-native': { ...native, Pressable: 'Pressable' },
    '@/constants/tokens': { ...tokens, colors }, 'lucide-react-native': icons };
  const Progress = load('frontend_mobile/roles/shared/shifts/PostShiftProgress.tsx', stepImports, true).default;
  const header = nodes(Progress(stepNode(tree, 'PostShiftProgress').props)).map(n => [].concat(n.props.children).join(''));
  for (const copy of ['Step 3 of 6', 'Who sees it', 'Next: Dates']) assert.ok(header.includes(copy), 'progress shows ' + copy);
  const Visibility = load('frontend_mobile/roles/shared/shifts/PostShiftVisibilityStep.tsx', { ...stepImports,
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'SegmentedButtons' } }).default;
  const shown = nodes(Visibility(stepNode(tree, 'PostShiftVisibilityStep').props)).filter(n => n.type === 'Text').map(textOf);
  for (const copy of [
    'Who sees it first?', 'Start small if you like; you can open it to more people later.',
    'Your pharmacy team', 'Full-time and part-time staff at this pharmacy.',
    'Your favourite staff', 'Locums and casuals you have marked as favourites.',
    'Still not filled? Open it up later', 'The audience widens one group at a time, and only while nobody has shown interest.',
  ]) assert.ok(shown.includes(copy), 'visibility step shows ' + copy);
});

test('named auto at the final audience has a real turn-off control without changing ordinary posting', () => {
  const icons = new Proxy({}, { get: (_, name) => String(name) });
  const colors = new Proxy({}, { get: (_, name) => name === 'status' || name === 'tone'
    ? new Proxy({}, { get: () => ({ fg: '#000', bg: '#fff' }) }) : '#000' });
  const Visibility = load('frontend_mobile/roles/shared/shifts/PostShiftVisibilityStep.tsx', {
    ...common, 'react-native': { ...native, Pressable: 'Pressable' },
    '@/constants/tokens': { ...tokens, colors }, 'lucide-react-native': icons,
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'SegmentedButtons' },
  }, true).default;
  let plan = { mode: 'auto', everyHours: 24 }, dates = { platform: 'old' };
  const props = { namedPattern: true, allowedVis: ['FULL_PART_TIME', 'LOCUM_CASUAL'], initialAudience: 'LOCUM_CASUAL',
    escalationPlan: plan, escalationDates: dates, setEscalationPlan: fn => { plan = fn(plan); }, setEscalationDates: value => { dates = value; } };
  const off = nodes(Visibility(props)).find(node => node.type === 'Button' && node.props.children === "Don't widen");
  assert.ok(off); off.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), { mode: 'off', everyHours: 24 });
  assert.deepEqual(Object.keys(dates), []);
  assert.ok(!nodes(Visibility({ ...props, namedPattern: false }))
    .some(node => node.type === 'Button' && node.props.children === "Don't widen"));
});

test('real native PostShiftScreen binds explicit regional selection and removes a stale choice after reassignment', async () => {
  const pharmacy = { ...pharmacyA, regionalEscalation: { enabled: true, revision: 1, regions: ['north', 'south'] },
    allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION', 'ORG_CHAIN', 'PLATFORM'] };
  const screen = mountPostShift(Date, { effects: true, pharmacies: [pharmacy] });
  screen.render(); await screen.flush(); screen.slots[postShiftState.activeStep] = 'visibility';
  let visibility = stepNode(screen.render(), 'PostShiftVisibilityStep').props;
  assert.deepEqual(Array.from(visibility.regionalChoices), ['north', 'south']);
  assert.equal(visibility.escalationRegion, '');
  visibility.setInitialAudience('REGION'); visibility.setEscalationRegion('south');
  visibility = stepNode(screen.render(), 'PostShiftVisibilityStep').props;
  assert.equal(visibility.escalationRegion, 'south');
  screen.slots[postShiftState.slots] = [{ date: isoDayFromNow(3), startTime: '09:00', endTime: '17:00', isRecurring: false }];
  screen.slots[postShiftState.activeStep] = 'review';
  await postButton(screen.render()).props.onPress();
  assert.equal(screen.submissions.length, 1);
  assert.equal(screen.submissions[0].visibility, 'REGION');
  assert.equal(screen.submissions[0].escalation_region, 'south');
  screen.slots[postShiftState.pharmacies] = [{ ...pharmacy, regionalEscalation: { enabled: true, revision: 2, regions: ['north'] } }];
  screen.slots[postShiftState.activeStep] = 'visibility';
  visibility = stepNode(screen.render(), 'PostShiftVisibilityStep').props;
  assert.deepEqual(Array.from(visibility.regionalChoices), ['north']);
  assert.equal(visibility.escalationRegion, '', 'a removed selection is not silently redirected to the sole remaining region');
});

// UI-only setters (menus, pickers, calendar paging) are deliberately unwrapped and never mark the form dirty.
const UI_ONLY = new Set(['setPharmacyMenuVisible', 'setSlotDatePickerOpen', 'setRecurringEndPickerOpen', 'setEscalationPicker',
  'setEscalationTimePicker', 'setCalendarMonthAnchor']);
const DATA_HANDLERS = { toggleRecurringDay: [1], handleSlotRateChange: [0, '50'], handleUseDescriptionTemplate: [],
  removeSlot: [0], editSlot: [0], addManualSlot: [], addAllSelectedSlots: [], addSelectedDateSlot: [isoDayFromNow(6)] };
test('C unsaved baseline: every data setter handed to a step freezes the baseline; UI-only setters do not', async () => {
  const steps = { details: 'PostShiftDetailsStep', skills: 'PostShiftSkillsStep', visibility: 'PostShiftVisibilityStep',
    timetable: 'PostShiftTimetableStep', payrate: 'PostShiftPayRateStep' };
  let checked = 0;
  for (const [step, name] of Object.entries(steps)) {
    const probe = mountPostShift(Date, { effects: true, pharmacies: [pharmacyA] });
    probe.render(); await probe.flush();
    probe.slots[postShiftState.activeStep] = step;
    const probeProps = stepNode(probe.render(), name).props;
    const keys = Object.keys(probeProps).filter(k => (/^set[A-Z]/.test(k) || k in DATA_HANDLERS) && typeof probeProps[k] === 'function');
    for (const key of keys) {
      const screen = mountPostShift(Date, { effects: true, pharmacies: [pharmacyA] });
      screen.render(); await screen.flush();
      screen.slots[postShiftState.activeStep] = step;
      const props = stepNode(screen.render(), name).props;
      screen.cleans.length = 0;
      props[key](...(DATA_HANDLERS[key] ?? [current => current]));
      screen.render();
      if (UI_ONLY.has(key)) assert.ok(screen.cleans.length > 0, key + ' is UI-only and keeps following the baseline');
      else { assert.equal(screen.cleans.length, 0, key + ' must freeze the unsaved baseline'); checked++; }
    }
  }
  assert.ok(checked >= 40, 'covers the data setters of every step: ' + checked);
});

test('C keyboard: footer sits outside the scroll content inside the keyboard-aware view (iOS padding)', () => {
  const { slots, render } = mountPostShift(Date, { platform: { OS: 'ios' } });
  render();
  hydrateReview(slots, isoDayFromNow(5));
  const tree = render();
  const kav = tree.find(n => n.type === 'KeyboardAvoidingView');
  assert.equal(kav.props.behavior, 'padding');
  const inKav = nodes(kav.props.children);
  const scroll = inKav.find(n => n.type === 'ScrollView');
  assert.ok(inKav.includes(postButton(tree)), 'Post Shift is inside the keyboard-aware view');
  assert.equal(nodes(scroll.props.children).includes(postButton(tree)), false, 'and not scrolled away with the form');
});

const wideningFixture = (timezone, values, initialIntent) => {
  const screen = mountPostShift(Date, { initialIntent });
  hydrateReview(screen.slots, isoDayFromNow(5));
  screen.slots[postShiftState.pharmacies] = [{
    id: 7, name: 'Selected pharmacy', timezone: 'Australia/Brisbane', resolvedTimezone: timezone,
    allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN'],
  }];
  screen.slots[postShiftState.escalationPlan] = { mode: 'custom', everyHours: 24 };
  screen.slots[postShiftState.escalationDates] = values;
  screen.slots[postShiftState.initialAudience] = 'FULL_PART_TIME';
  screen.slots[postShiftState.activeStep] = 'visibility';
  return screen;
};
const wideningStep = screen => stepNode(screen.render(), 'PostShiftVisibilityStep').props;
const wideningModal = (screen, type) => screen.render().find(node => node.type === type && node.props.visible)?.props;
const openWideningDate = screen => {
  wideningStep(screen).setEscalationPicker({ key: 'locum_casual', open: true });
  return wideningModal(screen, 'DatePickerModal');
};
const visibleError = (screen, pattern) => screen.render().some(node => String(node.props.children).match(pattern));

test('mounted custom widening controls prefill pharmacy date/time abroad and write only an intentional edit', () => {
  const oldTZ = process.env.TZ;
  const first = '2026-12-03T13:30:47.123Z', other = '2026-12-05T00:30:52+11:00';
  try {
    for (const device of ['Pacific/Honolulu', 'Europe/London']) {
      process.env.TZ = device;
      for (const [zone, expectedDay, hour, expected] of [
        ['Australia/Brisbane', 3, 23, '2026-12-03T13:45:00.000Z'],
        ['Australia/Sydney', 4, 0, '2026-12-03T13:45:00.000Z'],
      ]) {
        const screen = wideningFixture(zone, { locum_casual: first, owner_chain: other });
        const date = openWideningDate(screen);
        assert.equal(date.date.getFullYear(), 2026); assert.equal(date.date.getMonth(), 11); assert.equal(date.date.getDate(), expectedDay);
        date.onConfirm({ date: date.date });
        let clock = wideningModal(screen, 'TimePickerModal');
        assert.equal(clock.hours, hour); assert.equal(clock.minutes, 30);
        clock.onDismiss(); assert.equal(wideningStep(screen).escalationDates.locum_casual, first);
        wideningStep(screen).setEscalationTimePicker({ key: 'locum_casual', open: true });
        clock = wideningModal(screen, 'TimePickerModal');
        clock.onConfirm({ hours: hour, minutes: 30 });
        assert.equal(wideningStep(screen).escalationDates.locum_casual, first, 'accepting unchanged visible minutes preserves exact precision');
        wideningStep(screen).setEscalationTimePicker({ key: 'locum_casual', open: true });
        wideningModal(screen, 'TimePickerModal').onConfirm({ hours: hour, minutes: 45 });
        assert.equal(wideningStep(screen).escalationDates.locum_casual, expected);
        assert.equal(wideningStep(screen).escalationDates.owner_chain, other);
      }
    }
  } finally { process.env.TZ = oldTZ; }
});

test('Expo Visibility shows the selected pharmacy zone and marks saved offset-less values for review', () => {
  const screen = wideningFixture('Australia/Sydney', {
    locum_casual: '2026-12-03T13:30:00Z', owner_chain: '2026-12-05T13:30',
  });
  const colors = new Proxy({}, { get: (_, name) => name === 'status' || name === 'tone'
    ? new Proxy({}, { get: () => ({ fg: '#000', bg: '#fff' }) }) : '#000' });
  const Visibility = load('frontend_mobile/roles/shared/shifts/PostShiftVisibilityStep.tsx', {
    ...common, 'react-native': { ...native, Pressable: 'Pressable' },
    '@/constants/tokens': { ...tokens, colors }, 'lucide-react-native': new Proxy({}, { get: (_, key) => String(key) }),
    '@/components/ui/ResponsiveSegmentedButtons': { ResponsiveSegmentedButtons: 'SegmentedButtons' },
  }, true).default;
  const labels = nodes(Visibility(wideningStep(screen))).filter(n => n.type === 'Text').map(textOf).join(' ').replace(/\s+/g, ' ');
  assert.match(labels, /4 Dec 2026.*12:30 am AEDT/);
  assert.match(labels, /Review this date and time/);
  assert.doesNotMatch(labels, /2026-12-05T13:30/);
});

test('mounted Expo widening refuses Sydney gap, fold and missing timezone and drops an earlier scope picker', () => {
  const original = '2030-01-02T05:00:00Z';
  const screen = wideningFixture('Australia/Sydney', { locum_casual: original });
  for (const [month, day] of [[9, 6], [3, 7]]) {
    openWideningDate(screen).onConfirm({ date: new Date(2030, month, day, 12) });
    wideningModal(screen, 'TimePickerModal').onConfirm({ hours: 2, minutes: 30 });
    assert.ok(visibleError(screen, /Choose a different time/));
    assert.equal(wideningStep(screen).escalationDates.locum_casual, original);
  }
  wideningStep(screen).setEscalationTimePicker({ key: 'locum_casual', open: true });
  const held = wideningModal(screen, 'TimePickerModal');
  screen.slots[postShiftState.pharmacies] = [{ ...screen.slots[postShiftState.pharmacies][0],
    timezone: null, resolvedTimezone: 'invalid/zone' }];
  assert.equal(wideningModal(screen, 'TimePickerModal'), undefined);
  held.onConfirm({ hours: 9, minutes: 15 });
  assert.equal(wideningStep(screen).escalationDates.locum_casual, original);
  assert.equal(openWideningDate(screen), undefined);
  assert.ok(visibleError(screen, /find the pharmacy’s timezone/));
});

test('Expo blocks a fresh unzoned draft but preserves prior exact network create recovery', async () => {
  const legacy = '2026-12-03T23:30';
  const ordinary = wideningFixture('Australia/Brisbane', { locum_casual: legacy });
  ordinary.slots[postShiftState.activeStep] = 'review';
  await postButton(ordinary.render()).props.onPress();
  assert.equal(ordinary.submissions.length, 0);
  assert.ok(visibleError(ordinary, /Review the highlighted widening/));
  assert.equal(ordinary.slots[postShiftState.escalationDates].locum_casual, legacy);

  const issued = { key: 'already-issued', exactPayload: { pharmacy: 7, escalate_to_locum_casual: legacy } };
  const recovery = wideningFixture('Australia/Brisbane', { locum_casual: legacy }, issued);
  recovery.slots[postShiftState.activeStep] = 'review';
  await postButton(recovery.render()).props.onPress();
  assert.deepEqual(recovery.submissions, [issued.exactPayload]);
  assert.deepEqual(recovery.updates, []);
  assert.equal(recovery.intent.resultId, 95);
  assert.equal(recovery.intent.pendingEdit, null);
  assert.ok(visibleError(recovery, /Your earlier post is saved/));
});

test('ordinary Expo edit preserves stored widening unchanged while pharmacy time is unavailable', async () => {
  const original = '2026-12-03T23:30:47.123+10:00';
  const pharmacy = { ...pharmacyA, timezone: null };
  const screen = mountPostShift(Date, { effects: true, params: { edit: '71' }, pharmacies: [pharmacy],
    shift: id => ({ ...editShift(id, pharmacy, 'Old notes'), escalate_to_locum_casual: original }) });
  screen.render();
  let tree = await screen.flush();
  detailsStep(tree).setDescription('New notes');
  tree = await screen.flush();
  screen.slots[postShiftState.activeStep] = 'visibility';
  assert.equal(wideningStep(screen).escalationDates.locum_casual, original);
  assert.equal(openWideningDate(screen), undefined);
  screen.slots[postShiftState.activeStep] = 'review';
  tree = screen.render();
  const update = tree.find(node => node.type === 'Button' && node.props.children === 'Update Shift');
  await update.props.onPress();
  assert.equal(screen.updates.length, 1);
  assert.equal(screen.updates[0][1].description, 'New notes');
  assert.equal(screen.updates[0][1].escalate_to_locum_casual, original);
});

test('a rejected daylight-saving manual time invalidates a new Expo quote without changing the saved instant', async () => {
  const reviewed = [];
  let liveSignature;
  const controller = {
    canAct: () => true,
    getState: () => ({ capability: 'enabled', error: null }),
    review: async (...args) => reviewed.push(args),
  };
  const screen = mountPostShift(Date, {
    purchaseBoundary: options => {
      liveSignature = options.formSignature;
      return { controller, view: { ...purchaseCore.emptyPostingPurchaseView(), capability: 'enabled' },
        locator: { kind: 'none' }, visible: true };
    },
  });
  screen.render();
  const state = screen.slots;
  state[postShiftState.pharmacies] = [{ ...pharmacyA, resolvedTimezone: 'Australia/Sydney' }];
  state[postShiftState.pharmacyId] = 7;
  state[postShiftState.pharmaciesLoaded] = true;
  const details = detailsStep(screen.render());
  details.setEmploymentType('FULL_TIME'); details.setDescription('Retained purchase terms');
  state[postShiftState.activeStep] = 'payrate';
  const pay = stepNode(screen.render(), 'PostShiftPayRateStep').props;
  pay.setMinHourly('50'); pay.setMaxHourly('60');
  state[postShiftState.initialAudience] = 'FULL_PART_TIME';
  state[postShiftState.escalationPlan] = { mode: 'custom', everyHours: 24 };
  const original = '2030-10-05T14:30:17.234Z';
  state[postShiftState.escalationDates] = { locum_casual: original };
  state[postShiftState.activeStep] = 'review';
  const panel = () => screen.render().find(node => node.type === 'PostingPurchasePanel').props;
  await panel().onReview();
  assert.equal(reviewed.length, 1);
  const [, paidPosting, quoteSignature] = reviewed[0];
  assert.equal(paidPosting.escalate_to_locum_casual, original);
  assert.equal(liveSignature, quoteSignature);

  state[postShiftState.activeStep] = 'visibility';
  openWideningDate(screen).onConfirm({ date: new Date(2030, 9, 6, 12) });
  wideningModal(screen, 'TimePickerModal').onConfirm({ hours: 2, minutes: 30 });
  assert.ok(visibleError(screen, /Choose a different time/));
  assert.equal(wideningStep(screen).escalationDates.locum_casual, original);
  state[postShiftState.activeStep] = 'review';
  assert.equal(panel().formSignature, 'widening-times-need-review');
  assert.notEqual(liveSignature, quoteSignature);
  await panel().onReview();
  assert.equal(reviewed.length, 1);
  assert.equal(screen.submissions.length, 0);
});

test('Expo requires a known pharmacy clock for new manual and automatic widening, even with absolute timestamps', async () => {
  const planned = '2030-10-05T14:30:17.234Z';
  for (const mode of ['custom', 'auto']) {
    const screen = wideningFixture('missing/zone', { locum_casual: planned });
    screen.slots[postShiftState.escalationPlan] = { mode, everyHours: 24 };
    screen.slots[postShiftState.activeStep] = 'review';
    await postButton(screen.render()).props.onPress();
    assert.equal(screen.submissions.length, 0);
    assert.ok(visibleError(screen, /find the pharmacy’s timezone/));
  }
});

test('an old Expo picker cannot recreate widening after it was turned off', async () => {
  const screen = wideningFixture('Australia/Brisbane', { locum_casual: '2030-01-02T05:00:00Z' });
  wideningStep(screen).setEscalationTimePicker({ key: 'locum_casual', open: true });
  const oldTimePicker = wideningModal(screen, 'TimePickerModal');
  assert.ok(oldTimePicker);
  // Same transitions as the Visibility step's Off control.
  wideningStep(screen).setEscalationPlan({ mode: 'off', everyHours: 24 });
  wideningStep(screen).setEscalationDates({});
  screen.render();
  oldTimePicker.onConfirm({ hours: 17, minutes: 45 });
  screen.slots[postShiftState.activeStep] = 'review';
  await postButton(screen.render()).props.onPress();
  assert.equal(screen.submissions.length, 1);
  assert.equal(screen.submissions[0].escalate_to_locum_casual, null);
});

test('date picker callbacks are consumed when Expo advances to the widening time picker', () => {
  const screen = wideningFixture('Australia/Brisbane', { locum_casual: '2030-01-02T05:00:00Z' });
  const datePicker = openWideningDate(screen);
  datePicker.onConfirm({ date: new Date(2030, 0, 3, 12) });
  assert.ok(wideningModal(screen, 'TimePickerModal'));
  datePicker.onConfirm({ date: new Date(2030, 0, 4, 12) });
  datePicker.onDismiss();
  const timePicker = wideningModal(screen, 'TimePickerModal');
  assert.ok(timePicker, 'a retired date picker cannot close the time picker');
  timePicker.onConfirm({ hours: 17, minutes: 45 });
  assert.equal(wideningStep(screen).escalationDates.locum_casual, '2030-01-03T07:45:00.000Z');
});

test('a rejected widening time still blocks on changing the starting audience if its tier remains later', async () => {
  const oldTime = '2030-10-05T14:30:00Z';
  const screen = wideningFixture('Australia/Sydney', { owner_chain: oldTime });
  wideningStep(screen).setEscalationPicker({ key: 'owner_chain', open: true });
  wideningModal(screen, 'DatePickerModal').onConfirm({ date: new Date(2030, 9, 6, 12) });
  wideningModal(screen, 'TimePickerModal').onConfirm({ hours: 2, minutes: 30 });
  assert.ok(visibleError(screen, /Choose a different time/));
  wideningStep(screen).setInitialAudience('LOCUM_CASUAL');
  screen.render();
  screen.slots[postShiftState.activeStep] = 'review';
  await postButton(screen.render()).props.onPress();
  assert.equal(screen.submissions.length, 0, 'the retained old OWNER_CHAIN instant was not approved again');
  assert.ok(visibleError(screen, /Choose a different time/));
  screen.slots[postShiftState.activeStep] = 'visibility';
  wideningStep(screen).setEscalationPicker({ key: 'owner_chain', open: true });
  wideningModal(screen, 'DatePickerModal').onConfirm({ date: new Date(2030, 9, 6, 12) });
  wideningModal(screen, 'TimePickerModal').onConfirm({ hours: 9, minutes: 30 });
  screen.slots[postShiftState.activeStep] = 'review';
  await postButton(screen.render()).props.onPress();
  assert.equal(screen.submissions[0].escalate_to_owner_chain, '2030-10-05T22:30:00.000Z');
});

const pharmacySwitchWideningFixture = async (initialIntent = null) => {
  class PostingDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2030-01-01T00:00:00Z'])); }
    static now() { return Date.parse('2030-01-01T00:00:00Z'); }
  }
  const pharmacies = [
    { id: 7, name: 'Queensland pharmacy', state: 'QLD', timezone: 'Australia/Brisbane', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'] },
    { id: 8, name: 'NSW pharmacy', state: 'NSW', timezone: 'Australia/Sydney', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'] },
  ];
  const screen = mountPostShift(PostingDate, { effects: true, pharmacies, initialIntent, surface: { scopedPharmacyId: undefined } });
  await screen.flush();
  const changePharmacy = async (id) => {
    screen.slots[postShiftState.activeStep] = 'details';
    stepNode(screen.render(), 'PostShiftDetailsStep').props.setPharmacyId(id);
    await screen.flush();
    screen.slots[postShiftState.activeStep] = 'visibility';
  };
  const setTime = () => {
    openWideningDate(screen).onConfirm({ date: new Date(2030, 0, 2, 12) });
    wideningModal(screen, 'TimePickerModal').onConfirm({ hours: 10, minutes: 0 });
    return wideningStep(screen).escalationDates.locum_casual;
  };
  const post = async () => {
    screen.slots[postShiftState.slots] = [{ date: '2030-01-03', startTime: '09:00', endTime: '17:00', isRecurring: false, recurringDays: [], recurringEndDate: '' }];
    screen.slots[postShiftState.activeStep] = 'review';
    const button = postButton(screen.render());
    assert.ok(button && !button.props.disabled, 'the real Review submit handler performs the boundary checks');
    await button.props.onPress();
    screen.render();
  };
  await changePharmacy(7);
  wideningStep(screen).setEscalationPlan({ mode: 'custom', everyHours: 24 });
  assert.equal(setTime(), '2030-01-02T00:00:00.000Z');
  return { screen, changePharmacy, setTime, post };
};

for (const deviceTZ of ['Australia/Brisbane', 'Australia/Sydney', 'America/Los_Angeles']) {
  test(`Expo pharmacy change retires the previous custom schedule and requires a choice before posting [${deviceTZ}]`, async () => {
    const priorTZ = process.env.TZ;
    process.env.TZ = deviceTZ;
    try {
      const { screen, changePharmacy, setTime, post } = await pharmacySwitchWideningFixture();
      await changePharmacy(7);
      assert.equal(wideningStep(screen).escalationDates.locum_casual, '2030-01-02T00:00:00.000Z', 'reselecting the same pharmacy keeps valid times');
      openWideningDate(screen).onConfirm({ date: new Date(2030, 0, 4, 12) });
      const oldPicker = wideningModal(screen, 'TimePickerModal');
      assert.ok(oldPicker);
      await changePharmacy(8);
      oldPicker.onConfirm({ hours: 12, minutes: 0 });
      assert.equal(wideningModal(screen, 'TimePickerModal'), undefined);
      assert.equal(wideningStep(screen).escalationDates.locum_casual, undefined);
      assert.ok(visibleError(screen, /Widening times from the previous pharmacy were cleared/));
      await post();
      assert.equal(screen.submissions.length, 0);
      screen.slots[postShiftState.activeStep] = 'visibility';
      assert.ok(openWideningDate(screen));
      assert.equal(wideningModal(screen, 'TimePickerModal'), undefined, 'the old clock stays closed when the new date picker opens');
      assert.equal(setTime(), '2030-01-01T23:00:00.000Z');
      await post();
      assert.equal(screen.submissions.length, 1);
      assert.equal(screen.submissions[0].pharmacy, 8);
      assert.equal(screen.submissions[0].escalate_to_locum_casual, '2030-01-01T23:00:00.000Z');
    } finally {
      process.env.TZ = priorTZ;
    }
  });
}

test('Expo pharmacy switch does not revive any old time on returning; explicitly turning widening off can post', async () => {
  const { screen, changePharmacy, post } = await pharmacySwitchWideningFixture();
  await changePharmacy(8);
  await changePharmacy(7);
  assert.equal(wideningStep(screen).escalationDates.locum_casual, undefined);
  await post();
  assert.equal(screen.submissions.length, 0);
  screen.slots[postShiftState.activeStep] = 'visibility';
  wideningStep(screen).setEscalationPlan({ mode: 'off', everyHours: 24 });
  wideningStep(screen).setEscalationDates({});
  await post();
  assert.equal(screen.submissions.length, 1);
  assert.equal(screen.submissions[0].pharmacy, 7);
  assert.equal(screen.submissions[0].escalate_to_locum_casual, null);
});

test('Expo widening recovery stays with its original pharmacy and preserves exact issued bytes', async () => {
  const issued = { key: 'issued-queensland', exactPayload: { pharmacy: 7, visibility: 'FULL_PART_TIME', escalate_to_locum_casual: '2030-01-02T00:00:53.123Z' } };
  const { screen, changePharmacy, post } = await pharmacySwitchWideningFixture(issued);
  await changePharmacy(8);
  await post();
  assert.equal(screen.submissions.length, 0);
  assert.equal(screen.intent, issued);
  assert.ok(visibleError(screen, /Switch back to the pharmacy on your earlier shift/));
  await changePharmacy(7);
  await post();
  assert.equal(screen.submissions.length, 1);
  assert.equal(screen.submissions[0], issued.exactPayload);
  assert.equal(screen.updates.length, 0, 'do not apply an unreviewed follow-on edit to the earlier shift');
  assert.equal(screen.intent.resultId, 95);
});

test('public pharmacist posting leads to this pharmacy, preserves the draft and resumes after verification', async () => {
  const missing = { ready: false, state: 'MISSING', detail: 'Nominate the proprietor pharmacist for this pharmacy.' };
  const labels = text => n => n.type === 'Button' && n.props.children === text;
  const reads = [];
  const h = mountPostShift(Date, { api: { getPharmacyById: async site => {
    reads.push(site);
    return { id: site, public_pharmacist_advertising: { ready: true, state: 'VERIFIED', detail: 'Complete' } };
  } } });
  h.render(); hydrateReview(h.slots, isoDayFromNow(5));
  h.slots[postShiftState.pharmacies][0] = { id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['FULL_PART_TIME', 'PLATFORM'], public_pharmacist_advertising: missing };
  h.slots[postShiftState.roleNeeded] = 'PHARMACIST';
  h.slots[postShiftState.initialAudience] = 'PLATFORM';
  h.slots[postShiftState.description] = 'Preserve the handover note.';
  let tree = h.render();
  assert.ok(postButton(tree).props.disabled);
  await postButton(tree).props.onPress(); // Even a captured press is refused.
  assert.equal(h.submissions.length, 0);
  tree.find(labels('Open pharmacy details')).props.onPress();
  assert.deepEqual(h.pushes, ['/owner/pharmacies/7']);
  assert.ok(tree.find(labels('Go to private draft tools')));
  await tree.find(labels('Check verification status')).props.onPress();
  tree = await h.flush();
  assert.deepEqual(reads, [7]);
  assert.equal(h.slots[postShiftState.description], 'Preserve the handover note.');
  assert.equal(tree.find(labels('Open pharmacy details')), undefined);
  assert.notEqual(postButton(tree).props.disabled, true);
  assert.equal(h.submissions.length, 0, 'verification must never submit the draft');
  await postButton(tree).props.onPress();
  assert.equal(h.submissions.length, 1);
  assert.equal(h.submissions[0].visibility, 'PLATFORM');
});

test('missing proprietor does not block internal publishing or show a warning for other roles', async () => {
  const h = mountPostShift();
  h.render(); hydrateReview(h.slots, isoDayFromNow(5));
  h.slots[postShiftState.pharmacies][0] = { id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['FULL_PART_TIME','PLATFORM'], public_pharmacist_advertising: { ready: false, state: 'MISSING', detail: 'Missing proprietor' } };
  h.slots[postShiftState.roleNeeded] = 'PHARMACIST';
  h.slots[postShiftState.initialAudience] = 'FULL_PART_TIME';
  h.slots[postShiftState.escalationPlan] = { mode: 'custom', everyHours: 2 };
  h.slots[postShiftState.escalationDates] = { platform: new Date(Date.now() + 86400000).toISOString() };
  let tree = h.render();
  assert.ok(tree.find(n => n.props?.children === 'Verify this pharmacy’s proprietor before widening to Public'));
  assert.notEqual(postButton(tree).props.disabled, true);
  h.slots[postShiftState.roleNeeded] = 'ASSISTANT';
  h.slots[postShiftState.initialAudience] = 'PLATFORM';
  tree = h.render();
  assert.ok(!tree.find(n => n.props?.children === 'Open pharmacy details'));
  assert.notEqual(postButton(tree).props.disabled, true);
});

test('late public refusal reveals recovery on Expo without retrying Post or losing inputs', async () => {
  const h = mountPostShift(Date, { create: () => { throw new ApiError('The new proprietor has not confirmed yet.', 400,
    { code: 'PROPRIETOR_VERIFICATION_REQUIRED', proprietor_state: 'PENDING', detail: 'The new proprietor has not confirmed yet.' }); },
    api: { getPharmacyById: async () => { throw Error('Temporary outage'); } } });
  h.render(); hydrateReview(h.slots, isoDayFromNow(5));
  h.slots[postShiftState.pharmacies][0] = { id: 7, name: 'Pharmacy A', allowed_escalation_levels: ['PLATFORM'],
    public_pharmacist_advertising: { ready: true, state: 'VERIFIED', detail: 'Complete' } };
  h.slots[postShiftState.roleNeeded] = 'PHARMACIST';
  h.slots[postShiftState.initialAudience] = 'PLATFORM';
  h.slots[postShiftState.description] = 'Keep this description.';
  let tree = h.render();
  assert.notEqual(postButton(tree).props.disabled, true);
  await postButton(tree).props.onPress();
  tree = h.render();
  assert.ok(postButton(tree).props.disabled);
  assert.ok(tree.find(n => n.props?.children === 'The new proprietor has not confirmed yet.'));
  assert.ok(tree.find(n => n.props?.children === 'Open pharmacy details'));
  await tree.find(n => n.props?.children === 'Check verification status').props.onPress();
  tree = await h.flush();
  assert.ok(tree.find(n => String(n.props?.children).startsWith('Could not refresh verification')));
  assert.ok(postButton(tree).props.disabled);
  assert.equal(h.slots[postShiftState.description], 'Keep this description.');
  assert.equal(h.submissions.length, 1);
});
