const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function getTs() {
  try {
    return require('typescript');
  } catch {
    const candidatePath = path.resolve(__dirname, '../node_modules/typescript');
    return require(candidatePath);
  }
}
const ts = getTs();

function createTestHarness(initialUser = { id: 7001, role: 'PHARMACIST' }, useProductionGuard = false, calendarToday = null, offlineOptions = {}) {
  let currentUser = initialUser;
  let capturedGuard = null;
  let fetchAvailability = async () => [];
  let deleteAvailability = async () => {};
  let updateLocation = async () => ({});
  let preventRemove = null;
  let offline = Boolean(offlineOptions.offline);
  const createCalls = [];
  const stateSlots = [];
  const refSlots = [];
  const effectSlots = [];
  const effectCleanups = new Map();
  const effectPrevDeps = new Map();
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;

  const resetIndices = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
  };

  const areDepsEqual = (prevDeps, nextDeps) => {
    if (!prevDeps || !nextDeps) return false;
    if (prevDeps.length !== nextDeps.length) return false;
    for (let i = 0; i < prevDeps.length; i++) {
      if (!Object.is(prevDeps[i], nextDeps[i])) return false;
    }
    return true;
  };

  const react = {
    useState: (initial) => {
      const idx = stateIndex++;
      if (stateSlots.length <= idx) {
        stateSlots.push(typeof initial === 'function' ? initial() : initial);
      }
      const setState = (action) => {
        stateSlots[idx] = typeof action === 'function' ? action(stateSlots[idx]) : action;
      };
      return [stateSlots[idx], setState];
    },
    useRef: (initial) => {
      const idx = refIndex++;
      if (refSlots.length <= idx) {
        refSlots.push({ current: initial });
      }
      return refSlots[idx];
    },
    useEffect: (fn, deps) => {
      const idx = effectIndex++;
      effectSlots[idx] = { fn, deps };
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    createElement: (type, props, ...children) => {
      const flatChildren = children.length === 1 ? children[0] : (children.length > 0 ? children : props?.children);
      return { type, props: { ...props, children: flatChildren } };
    },
  };

  const runEffects = async () => {
    for (let i = 0; i < effectSlots.length; i++) {
      const slot = effectSlots[i];
      if (!slot) continue;
      const prevDeps = effectPrevDeps.get(i);
      const shouldRun = !effectPrevDeps.has(i) || !slot.deps || !areDepsEqual(prevDeps, slot.deps);
      if (shouldRun) {
        if (effectCleanups.has(i)) {
          const prevCleanup = effectCleanups.get(i);
          if (typeof prevCleanup === 'function') {
            try { prevCleanup(); } catch {}
          }
          effectCleanups.delete(i);
        }
        const cleanup = slot.fn();
        if (typeof cleanup === 'function') {
          effectCleanups.set(i, cleanup);
        }
        effectPrevDeps.set(i, slot.deps);
      }
    }
    for (let r = 0; r < 20; r++) {
      await Promise.resolve();
    }
  };

  const modelPath = path.resolve(__dirname, '../roles/shared/availability/availabilityModel.ts');
  const modelSource = fs.readFileSync(modelPath, 'utf8');
  const modelCompiled = ts.transpileModule(modelSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const modelExports = {};
  const modelModule = { exports: modelExports };
  const modelContext = vm.createContext({
    __DEV__: true,
    process: { env: { NODE_ENV: 'test', EXPO_PUBLIC_ENABLE_NATIVE_MAP_PREVIEW: 'false' } },
    module: modelModule,
    exports: modelExports,
    require: () => ({}),
    FormData: class { constructor() { this.fields = {}; } append(key, value) { this.fields[key] = value; } },
    console, Date, String, Number, Boolean, Array, Object, Set, Map, RegExp, Promise, Error, TypeError, RangeError, setTimeout, clearTimeout,
  });
  vm.runInContext(modelCompiled, modelContext);
  const availabilityModel = modelContext.module.exports;
  const queueDisk = new Map();
  const queueStorage = {
    getItemAsync: async key => queueDisk.get(key) ?? null,
    setItemAsync: async (key, value) => { queueDisk.set(key, value); },
    deleteItemAsync: async key => { queueDisk.delete(key); },
  };
  function loadOffline(file, imports) {
    const exports = {};
    const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(compiled, { exports, require: name => { assert.ok(name in imports, name); return imports[name]; }, console, Date });
    return exports;
  }
  const offlineModule = loadOffline('../features/nextShift/offlineActions.ts', {
    'expo-secure-store': queueStorage, '@chemisttasker/shared-core': {},
    '../parity/utils': { idempotencyKey: require('node:crypto').randomUUID },
  });
  const capturedUser = initialUser.id;
  const offlineScope = offlineOptions.enabled ? offlineModule.offlineActions.scope(capturedUser, () => currentUser?.id === capturedUser) : null;
  const offlineAvailability = loadOffline('../roles/shared/availability/offlineAvailability.ts', {
    '../../../features/nextShift/offlineActions': offlineModule,
    '../../../features/parity/utils': { idempotencyKey: require('node:crypto').randomUUID },
    './availabilityModel': availabilityModel,
  });

  const mockGuardHook = (value, options) => {
    let baseline = capturedGuard?.baseline ?? null;
    const normalize = (v) => JSON.stringify(v);
    const isDirty = baseline !== null && normalize(baseline) !== normalize(value);

    capturedGuard = {
      value,
      options,
      baseline,
      isDirty,
      markClean: (next) => {
        baseline = next !== undefined ? next : value;
        capturedGuard.baseline = baseline;
      },
      discardChanges: async () => {
        if (options.onDiscard) await options.onDiscard();
        return true;
      },
    };
    return {
      isDirty: capturedGuard.isDirty,
      markClean: (next) => capturedGuard.markClean(next),
      discardChanges: capturedGuard.discardChanges,
      confirmDiscard: (action) => action(),
    };
  };

  let guardHook = mockGuardHook;
  if (useProductionGuard) {
    const guardPath = fs.existsSync(path.resolve(__dirname, '../roles/shared/forms/useUnsavedChangesGuard.ts')) ? path.resolve(__dirname, '../roles/shared/forms/useUnsavedChangesGuard.ts') : path.resolve(__dirname, '../roles/shared/forms/useUnsavedChangesGuard.ts');
    const compiled = ts.transpileModule(fs.readFileSync(guardPath, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const guardModule = { exports: {} };
    const guardMocks = {
      react,
      'react-native': { Alert: { alert() {} }, Platform: { OS: 'ios' } },
      'expo-router': { useIsFocused: () => true },
      'expo-router/react-navigation': { usePreventRemove: (enabled, callback) => { preventRemove = enabled ? callback : null; } },
      './UnsavedChangesDialogProvider': { useUnsavedChangesDialog: () => null },
      './UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => null },
    };
    vm.runInNewContext(compiled, { module: guardModule, exports: guardModule.exports, require: (name) => guardMocks[name], JSON, Object, Array, Date, Promise });
    guardHook = guardModule.exports.useUnsavedChangesGuard;
  }

  const screenPath = path.resolve(__dirname, '../roles/shared/availability/SetAvailabilityScreen.tsx');
  const screenSource = fs.readFileSync(screenPath, 'utf8');
  const screenCompiled = ts.transpileModule(screenSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;

  const mocks = {
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    react,
    'react-native': {
      LayoutAnimation: { configureNext: () => {}, Presets: { easeInEaseOut: {} } },
      LogBox: { ignoreLogs: () => {} },
      Platform: { OS: 'ios', select: (options) => options.ios ?? options.default },
      useWindowDimensions: () => ({width: 390, fontScale: 1}),
      Pressable: (props) => props,
      ScrollView: (props) => props,
      StyleSheet: { create: (s) => s },
      UIManager: {},
      View: (props) => props,
    },
    'react-native-safe-area-context': {
      SafeAreaView: (props) => props,
    },
    'react-native-paper': {
      Button: (props) => props,
      Checkbox: (props) => props,
      Chip: (props) => props,
      HelperText: (props) => props,
      IconButton: (props) => props,
      Menu: Object.assign((props) => props, { Item: (props) => props }),
      Snackbar: (props) => props,
      Surface: (props) => props,
      Text: (props) => props,
      TextInput: (props) => props,
    },
    '@chemisttasker/shared-core': {
      ...require('./m4-notification-harness.cjs').load('../shared-core/src/utils/slotDisplay.ts', {}),
      fetchUserAvailabilityService: async () => fetchAvailability(),
      createUserAvailabilityService: async (payload) => { createCalls.push(payload); return payload; },
      deleteUserAvailabilityService: async (...args) => deleteAvailability(...args),
      getOnboarding: async () => ({
        street_address: '100 Queen St',
        suburb: 'Melbourne',
        state: 'VIC',
        postcode: '3000',
        coverage_radius_km: 30, latitude: -37.8, longitude: 145.0, google_place_id: 'old-place',
      }),
      updateOnboardingForm: async (...args) => updateLocation(...args),
    },
    '../../../context/AuthContext': {
      useAuth: () => ({ user: currentUser }),
    },
    '@react-google-maps/api': {
      Autocomplete: (props) => props,
      Circle: (props) => props,
      GoogleMap: (props) => props,
      Marker: (props) => props,
      useJsApiLoader: () => ({ isLoaded: true, loadError: null }),
    },
    '../pharmacies/GooglePlacesInput': () => null,
    './AvailabilityRadiusMap': () => null,
    './AvailabilityReviewPanel': () => null,
    './AvailabilityDatesOffPanel': () => null,
    '@/features/personalCalendar/PersonalCalendarLink': () => null,
    './availabilityModel': availabilityModel,
    '@/features/nextShift/useOfflineActions': { useOfflineActions: () => ({ scope: offlineScope, drafts: [], online: !offline, offline }) },
    '@/features/nextShift/OfflineActionsPanel': () => null,
    './offlineAvailability': offlineAvailability,
    '../forms/useUnsavedChangesGuard': {
      useUnsavedChangesGuard: guardHook,
    },
    '@/components/ui': {
      BrandLoader: (props) => ({ type: 'BrandLoader', props }),
      ConfirmDialog: (props) => ({ type: 'ConfirmDialog', props }),
    },
  };

  const screenExports = {};
  const screenModule = { exports: screenExports };
  const customRequire = (spec) => mocks[spec] || require(spec);

  const screenContext = vm.createContext({
    __DEV__: true,
    process: { env: { NODE_ENV: 'test', EXPO_PUBLIC_ENABLE_NATIVE_MAP_PREVIEW: 'false' } },
    module: screenModule,
    exports: screenExports,
    require: customRequire,
    console, Date: calendarToday ? class extends Date { constructor(...args) { super(...(args.length ? args : [calendarToday])); } } : Date,
    String, Number, Boolean, Array, Object, Set, Map, RegExp, Promise, Error, TypeError, RangeError, setTimeout, clearTimeout,
  });
  vm.runInContext(screenCompiled, screenContext);

  const { SetAvailabilityInner } = screenContext.module.exports;

  const render = () => {
    resetIndices();
    return SetAvailabilityInner();
  };

  const find = (node, predicate) => {
    if (!node) return null;
    if (Array.isArray(node)) {
      for (const child of node) { const found = find(child, predicate); if (found) return found; }
      return null;
    }
    if (predicate(node)) return node;
    return find(node.props?.children, predicate);
  };

  return {
    render,
    runEffects,
    find,
    setFetchAvailability: (fn) => { fetchAvailability = fn; },
    setDeleteAvailability: (fn) => { deleteAvailability = fn; },
    setUpdateLocation: (fn) => { updateLocation = fn; },
    getGuard: () => capturedGuard,
    stateSlots,
    availabilityModel,
    getPreventRemove: () => preventRemove,
    getQueued: () => offlineModule.offlineActions.list(offlineScope),
    createCalls, setOffline: value => { offline = value; },
    setCurrentUser: value => { currentUser = value; },
  };
}

test('availability unsaved guard: initial readonly load produces no spurious dirty', async () => {
  const harness = createTestHarness();
  harness.render();
  await harness.runEffects();
  harness.render();

  const guard = harness.getGuard();
  assert.ok(guard, 'Guard must be registered');
  assert.equal(guard.options.saving, false, 'Initial load must not set saving/busy flag');
  assert.equal(guard.options.title, 'Discard changes?');
});

test('dates off override calendar availability and stay out of positive-slot edits and dedup', async () => {
  const harness = createTestHarness();
  const positive = { id: 1, date: '2030-01-02', startTime: '00:00', endTime: '23:59', isAllDay: true,
    isRecurring: false, recurringDays: [], notifyNewShifts: false, notes: '' };
  const off = { ...positive, id: 8, isUnavailable: true };
  const next = { ...positive, id: 2, date: '2030-01-03' };
  harness.setFetchAvailability(async () => [positive, off, next]);
  harness.render(); await harness.runEffects(); const tree = harness.render();
  assert.equal(harness.find(tree, node => node.props?.testID === 'availability-slot-delete-8'), null);
  assert.ok(harness.find(tree, node => node.props?.testID === 'availability-slot-delete-1'));
  const dates = harness.availabilityModel.computeMonthAvailabilityDates([positive, off, next], new Date(2030, 0, 1));
  assert.equal(dates.has('2030-01-02'), false);
  assert.equal(dates.has('2030-01-03'), true);
  assert.equal(harness.availabilityModel.unsavedAvailabilityPayloads([positive], [off]).length, 1);
});

test('availability unsaved guard: draft Keep editing/Discard callback restores clean baseline without network', async () => {
  const harness = createTestHarness();
  harness.render();
  await harness.runEffects();
  harness.render();

  const guard = harness.getGuard();
  assert.ok(guard, 'Guard exists');
  assert.equal(typeof guard.options.onDiscard, 'function', 'onDiscard callback must be registered');

  // Trigger onDiscard
  await guard.options.onDiscard();
  harness.render();

  const postDiscardGuard = harness.getGuard();
  assert.equal(postDiscardGuard.value.slotDraft.selectedDates.length, 0, 'Slot draft dates must be cleared on discard');
});


test('availability reload failure preserves saved notification and clean guard', async () => {
  const harness = createTestHarness();
  harness.setFetchAvailability(async () => [{ id: 7, date: '2027-02-11', startTime: '09:00', endTime: '17:00', notifyNewShifts: true }]);
  harness.render();
  await harness.runEffects();
  let tree = harness.render();
  assert.equal(harness.getGuard().value.slotDraft.notifyNewShifts, true);
  assert.equal(harness.getGuard().isDirty, false);
  harness.setDeleteAvailability(async () => { throw new Error('delete failed'); });
  harness.setFetchAvailability(async () => { throw new Error('reload failed'); });
  harness.find(tree, (n) => n.props?.testID === 'availability-slot-delete-7').props.onPress();
  tree = harness.render();
  await harness.find(tree, (n) => n.props?.confirmTestID === 'availability-delete-confirm').props.onConfirm();
  harness.render();
  await harness.runEffects();
  harness.render();
  assert.equal(harness.getGuard().value.slotDraft.notifyNewShifts, true);
  assert.equal(harness.getGuard().isDirty, false);
});

test('successful availability retry preserves notification edited after failure', async () => {
  const harness = createTestHarness();
  const entries = [{ id: 7, date: '2027-02-11', startTime: '09:00', endTime: '17:00', notifyNewShifts: true }];
  harness.setFetchAvailability(async () => entries);
  harness.render();
  await harness.runEffects();
  let tree = harness.render();
  harness.setDeleteAvailability(async () => { throw new Error('delete failed'); });
  harness.setFetchAvailability(async () => { throw new Error('reload failed'); });
  harness.find(tree, (n) => n.props?.testID === 'availability-slot-delete-7').props.onPress();
  tree = harness.render();
  await harness.find(tree, (n) => n.props?.confirmTestID === 'availability-delete-confirm').props.onConfirm();
  harness.render();
  await harness.runEffects();
  tree = harness.render();
  harness.find(tree, (n) => n.props?.accessibilityLabel === 'Notify me when new public shifts match my availability').props.onPress();
  tree = harness.render();
  harness.setFetchAvailability(async () => entries);
  harness.find(tree, (n) => n.props?.testID === 'availability-retry-before-save').props.onPress();
  harness.render();
  await harness.runEffects();
  harness.render();
  assert.equal(harness.getGuard().value.slotDraft.notifyNewShifts, false);
  assert.equal(harness.getGuard().baseline.slotDraft.notifyNewShifts, true);
  assert.equal(harness.getGuard().isDirty, true);
});

test('composer and saved slots retry share one read and do not replace the draft', async () => {
  const harness = createTestHarness();
  let reads = 0;
  harness.setFetchAvailability(async () => { reads += 1; throw new Error('initial failure'); });
  harness.render();
  await harness.runEffects();
  let tree = harness.render();
  const byId = (id) => harness.find(tree, (n) => n.props?.testID === id);
  const add = () => harness.find(tree, (n) => n.props?.children === 'Add Time Slot');
  const composerRetry = 'availability-retry-before-save';
  const listRetry = 'availability-retry-saved-slots';
  assert.equal(add().props.disabled, true);
  harness.find(tree, (n) => n.props?.label === 'Notes').props.onChangeText('Keep this draft');
  tree = harness.render();
  let resolve;
  harness.setFetchAvailability(() => { reads += 1; return new Promise((done) => { resolve = done; }); });
  byId(composerRetry).props.onPress();
  byId(listRetry).props.onPress();
  tree = harness.render();
  await harness.runEffects();
  tree = harness.render();
  assert.equal(byId(listRetry).props.accessibilityState.busy, true);
  byId(listRetry).props.onPress();
  tree = harness.render();
  await harness.runEffects();
  assert.equal(reads, 2);
  resolve([{ id: 7, date: '2027-02-11', startTime: '09:00', endTime: '17:00' }]);
  await harness.runEffects();
  tree = harness.render();
  assert.equal(add().props.disabled, false);
  assert.equal(byId(composerRetry), null);
  assert.equal(byId(listRetry), null);
  assert.equal(harness.getGuard().value.slotDraft.currentEntry.notes, 'Keep this draft');
  assert.equal(harness.createCalls.length, 0);
});

test('availability location save retains dirty indication for later address selection', async () => {
  const harness = createTestHarness();
  harness.render();
  await harness.runEffects();
  let tree = harness.render();
  harness.find(tree, (n) => n.props?.accessibilityLabel?.startsWith('Location and travel settings:')).props.onPress();
  tree = harness.render();
  const place = (address) => ({ street_address: address, suburb: 'Melbourne', state: 'VIC', postcode: '3000' });
  harness.find(tree, (n) => typeof n.props?.onPlaceSelected === 'function').props.onPlaceSelected(place('First St'));
  tree = harness.render();
  let resolveSave;
  harness.setUpdateLocation(() => new Promise((resolve) => { resolveSave = resolve; }));
  const saving = harness.find(tree, (n) => n.props?.children === 'Save Location').props.onPress();
  tree = harness.render();
  harness.find(tree, (n) => typeof n.props?.onPlaceSelected === 'function').props.onPlaceSelected(place('Second St'));
  harness.render();
  resolveSave({});
  await saving;
  tree = harness.render();
  assert.equal(harness.getGuard().value.location.streetAddress, 'Second St');
  assert.equal(harness.getGuard().baseline.location.streetAddress, 'First St');
  assert.equal(harness.getGuard().isDirty, true);
  assert.ok(harness.find(tree, (n) => typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.includes('(Unsaved)')));
});

test('production guard blocks navigation when availability loads during location save', async () => {
  const harness = createTestHarness(undefined, true);
  let resolveAvailability;
  harness.setFetchAvailability(() => new Promise((resolve) => { resolveAvailability = resolve; }));
  harness.render();
  await harness.runEffects();
  let tree = harness.render();
  harness.find(tree, (n) => n.props?.accessibilityLabel?.startsWith('Location and travel settings:')).props.onPress();
  tree = harness.render();
  harness.find(tree, (n) => typeof n.props?.onPlaceSelected === 'function').props.onPlaceSelected({ street_address: 'First St' });
  tree = harness.render();
  let resolveSave;
  harness.setUpdateLocation(() => new Promise((resolve) => { resolveSave = resolve; }));
  const saving = harness.find(tree, (n) => n.props?.children === 'Save Location').props.onPress();
  harness.render();
  await harness.runEffects();
  resolveAvailability([{ id: 7, notifyNewShifts: true }]);
  await Promise.resolve();
  await Promise.resolve();
  harness.render();
  await harness.runEffects();
  let repeated = false;
  assert.ok(harness.getPreventRemove());
  harness.getPreventRemove()({ repeat: () => { repeated = true; } });
  assert.equal(repeated, false, 'an unrelated load must not permit leaving during a save');
  resolveSave({});
  await saving;
  harness.render();
  await harness.runEffects();
});

test('repeat start edits preserve end and show validation when the range becomes invalid', async () => {
  const h = createTestHarness();
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.children === 'Repeating').props.onPress();
  tree = h.render();
  h.find(tree, n => n.props?.label === 'Start date').props.onChangeText('2027-02-01');
  tree = h.render();
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText('2027-02-20');
  tree = h.render();
  h.find(tree, n => n.props?.label === 'Start date').props.onChangeText('2027-02-05');
  tree = h.render();
  assert.equal(h.find(tree, n => n.props?.label === 'End Date').props.value, '2027-02-20');
  assert.equal(h.find(tree, n => n.props?.children === 'Repeat end must be on or after the start date'), null);
  h.find(tree, n => n.props?.label === 'Start date').props.onChangeText('2027-02-25');
  tree = h.render();
  assert.equal(h.find(tree, n => n.props?.label === 'End Date').props.value, '2027-02-20');
  assert.ok(h.find(tree, n => n.props?.children === 'Repeat end must be on or after the start date'));
});

test('calendar taps preserve the chosen repeat end and still initialize an empty end', async () => {
  const h = createTestHarness(undefined, false, '2026-11-07T12:00:00');
  h.render(); await h.runEffects();
  let tree = h.render();
  const day = (number) => h.find(tree, n => n.props?.accessibilityRole === 'button' && n.props.children?.props?.children === number);
  h.find(tree, n => n.props?.children === 'Repeating').props.onPress();
  tree = h.render();
  day(10).props.onPress();
  tree = h.render();
  const firstDate = h.getGuard().value.slotDraft.currentEntry.date;
  assert.equal(h.find(tree, n => n.props?.label === 'End Date').props.value, firstDate, 'first selection supplies the initial end');
  const chosenEnd = `${firstDate.slice(0, 4)}-12-31`;
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText(chosenEnd);
  tree = h.render();
  day(11).props.onPress();
  tree = h.render();
  assert.equal(h.find(tree, n => n.props?.label === 'End Date').props.value, chosenEnd);
  h.find(tree, n => n.props?.accessibilityLabel === 'Clear selected dates').props.onPress();
  tree = h.render();
  assert.equal(h.find(tree, n => n.props?.label === 'End Date').props.value, chosenEnd, 'clearing dates does not edit the end');
});

test('calendar responder drag adds dates, retains accessible taps, and yields vertical scrolling', async () => {
  const h = createTestHarness(undefined, false, '2026-11-07T12:00:00');
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.children === 'Repeating').props.onPress();
  tree = h.render();
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText('2026-12-31');
  tree = h.render();
  const grid = () => h.find(tree, n => typeof n.props?.onMoveShouldSetResponderCapture === 'function');
  const day = (number) => h.find(tree, n => n.props?.accessibilityRole === 'button' && n.props.children?.props?.children === number);
  assert.ok(grid(), 'calendar must negotiate drag responder ownership');
  grid().props.onLayout({ nativeEvent: { layout: { width: 350, height: 264 } } });
  tree = h.render();
  const event = (pageX, pageY) => ({ nativeEvent: { pageX, pageY, locationX: 25, locationY: 22 } });
  day(10).props.onPressIn(event(100, 200));
  assert.equal(grid().props.onStartShouldSetResponder(), false, 'ordinary taps stay with accessible day buttons');
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(102, 230)), false, 'vertical swipe stays with ScrollView');
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(104, 202)), false, 'small movement stays a tap');
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(150, 201)), true);
  grid().props.onResponderGrant(event(150, 201));
  tree = h.render();
  assert.equal(h.getGuard().value.slotDraft.selectedDates.length, 2, 'drag selects starting and next dates');
  grid().props.onResponderMove(event(150, 201));
  grid().props.onResponderMove(event(150, 245));
  grid().props.onResponderMove(event(-1000, 245));
  tree = h.render();
  assert.equal(h.getGuard().value.slotDraft.selectedDates.length, 3, 'row height mapping, no duplicates or out-of-bounds selection');
  assert.equal(h.getGuard().value.slotDraft.currentEntry.recurringEndDate, '2026-12-31', 'drag preserves the chosen repeat end');
  grid().props.onResponderRelease();
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(180, 200)), false, 'release ends drag');
  day(10).props.onPressIn(event(100, 200));
  day(10).props.onPress();
  tree = h.render();
  assert.equal(day(10).props.accessibilityState.selected, false, 'accessible press can deselect after dragging');
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(150, 200)), false, 'a completed tap cannot seed another drag');
  day(10).props.onPressIn(event(100, 200));
  grid().props.onResponderTerminate();
  assert.equal(grid().props.onMoveShouldSetResponderCapture(event(150, 200)), false, 'termination ends drag');
});

for (const rows of [4, 5]) {
  test(`calendar drag maps actual row height in a ${rows}-week month`, async () => {
    const h = createTestHarness(undefined, false, '2026-11-07T12:00:00');
    h.render(); await h.runEffects();
    let tree = h.render();
    const grid = () => h.find(tree, n => typeof n.props?.onMoveShouldSetResponderCapture === 'function');
    let months = 0;
    while (grid().props.children.length !== rows * 7 && months++ < 24) {
      h.find(tree, n => n.props?.accessibilityLabel === 'Next month').props.onPress();
      tree = h.render();
    }
    assert.equal(grid().props.children.length, rows * 7);
    grid().props.onLayout({ nativeEvent: { layout: { width: 350, height: rows * 44 } } });
    grid().props.children[8].props.onPressIn({ nativeEvent: { pageX: 100, pageY: 200, locationX: 25, locationY: 22 } });
    grid().props.onResponderGrant({ nativeEvent: { pageX: 150, pageY: 200 } });
    tree = h.render();
    const start = h.getGuard().value.slotDraft.selectedDates[0];
    grid().props.onResponderMove({ nativeEvent: { pageX: 150, pageY: 244 } });
    tree = h.render();
    const dates = h.getGuard().value.slotDraft.selectedDates;
    const expectedDay = Number(start.slice(-2)) + 8;
    assert.equal(dates.length, 3);
    assert.equal(Number(dates[2].slice(-2)), expectedDay, 'moving down one actual row selects the following week');
  });
}

test('manual address callback updates screen draft and dirty guard', async () => {
  const h = createTestHarness();
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.accessibilityLabel?.startsWith('Location and travel settings:')).props.onPress();
  tree = h.render();
  h.find(tree, n => typeof n.props?.onPlaceSelected === 'function').props.onChangeText('42 New Street');
  h.render();
  assert.equal(h.getGuard().value.location.streetAddress, '42 New Street');
  assert.equal(h.getGuard().isDirty, true);
});

test('actual Places component allows manual entry when no key is configured', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../roles/shared/pharmacies/GooglePlacesInput.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const react = { useState: v => [v, () => {}], useRef: () => ({ current: null }), useEffect: () => {}, createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };
  const input = function Input() {};
  const mocks = {
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    react,
    'react-native': { View: 'View', StyleSheet: { create: s => s }, Platform: { OS: 'ios', select: x => x.ios }, LogBox: { ignoreLogs() {} } },
    'react-native-paper': { TextInput: input, HelperText: 'HelperText' },
    'react-native-google-places-autocomplete': {}, '@react-google-maps/api': {},
    './types': { surfaceTokens: {} },
  };
  const mod = { exports: {} };
  vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require: name => mocks[name], process: { env: {} }, console: { warn() {} }, __DEV__: false });
  let changed = '';
  const tree = mod.exports.default({ label: 'Address', value: 'Old', onPlaceSelected() {}, onChangeText: v => { changed = v; } });
  const field = tree.props.children.find(n => n?.type === input);
  assert.equal(field.props.editable, true);
  field.props.onChangeText('New street');
  assert.equal(changed, 'New street');
});



test('manual address changes clear saved geocoding and selection saves fresh coordinates', async () => {
  const h = createTestHarness();
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.accessibilityLabel?.startsWith('Location and travel settings:')).props.onPress();
  tree = h.render();
  let address = h.find(tree, n => typeof n.props?.onPlaceSelected === 'function');
  address.props.onChangeText('42 New Street');
  tree = h.render();
  assert.equal(h.getGuard().value.location.latitude, null);
  assert.equal(h.getGuard().value.location.longitude, null);
  assert.equal(h.getGuard().value.location.googlePlaceId, '');
  let sent;
  h.setUpdateLocation(async (_role, form) => { sent = form.fields; });
  await h.find(tree, n => n.props?.children === 'Save Location').props.onPress();
  assert.equal(sent.latitude, '');
  assert.equal(sent.longitude, '');
  assert.equal(sent.google_place_id, '');
  tree = h.render();
  address = h.find(tree, n => typeof n.props?.onPlaceSelected === 'function');
  address.props.onPlaceSelected({ street_address: '50 Selected St', latitude: -27.4, longitude: 153.0, place_id: 'new-place' });
  tree = h.render();
  await h.find(tree, n => n.props?.children === 'Save Location').props.onPress();
  assert.equal(sent.latitude, '-27.4');
  assert.equal(sent.longitude, '153');
  assert.equal(sent.google_place_id, 'new-place');
});

test('editing suburb clears existing coordinates', async () => {
  const h = createTestHarness();
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.accessibilityLabel?.startsWith('Location and travel settings:')).props.onPress();
  tree = h.render();
  h.find(tree, n => n.props?.label === 'Suburb').props.onChangeText('New suburb');
  h.render();
  assert.equal(h.getGuard().value.location.latitude, null);
  assert.equal(h.getGuard().value.location.googlePlaceId, '');
});

test('Places input syncs an empty value only for manual-edit callers', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../roles/shared/pharmacies/GooglePlacesInput.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const writes = [];
  const react = { useState: v => [v, () => {}], useRef: () => ({ current: { getAddressText: () => 'typed text', setAddressText: v => writes.push(v) } }), useEffect: fn => fn(), createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };
  const mocks = {
    '@/constants/tokens': require('./tokens-fixture.cjs'),
    react,
    'react-native': { View: 'View', StyleSheet: { create: s => s }, Platform: { OS: 'ios', select: x => x.ios }, LogBox: { ignoreLogs() {} } },
    'react-native-paper': { TextInput: 'TextInput', HelperText: 'HelperText' },
    'react-native-google-places-autocomplete': { GooglePlacesAutocomplete: 'GooglePlacesAutocomplete' }, '@react-google-maps/api': {}, './types': { surfaceTokens: {} },
  };
  const mod = { exports: {} };
  vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require: name => mocks[name], process: { env: { EXPO_PUBLIC_IOS_PLACES: 'test' } }, console, __DEV__: false });
  mod.exports.default({ label: 'Address', value: '', onPlaceSelected() {} });
  assert.deepEqual(writes, []);
  mod.exports.default({ label: 'Address', value: '', onPlaceSelected() {}, onChangeText() {} });
  assert.deepEqual(writes, ['']);
});

test('invalid repeat range blocks submit and accepts a corrected end date', async () => {
  const h = createTestHarness();
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.children === 'Repeating').props.onPress();
  tree = h.render();
  h.find(tree, n => n.props?.label === 'Start date').props.onChangeText('2027-02-25');
  tree = h.render();
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText('2027-02-20');
  tree = h.render();
  h.find(tree, n => n.props?.children === 'Mon').props.onPress();
  tree = h.render();
  await h.find(tree, n => n.props?.children === 'Add Time Slot').props.onPress();
  tree = h.render();
  assert.ok(h.find(tree, n => n.props?.type === 'error' && n.props?.children === 'Repeat end must be on or after the start date'));
  assert.equal(h.getGuard().value.slotDraft.currentEntry.date, '2027-02-25');
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText('2027-03-20');
  tree = h.render();
  assert.equal(h.find(tree, n => n.props?.type === 'error' && n.props?.children === 'Repeat end must be on or after the start date'), null);
  await h.find(tree, n => n.props?.children === 'Add Time Slot').props.onPress();
  h.render();
  assert.equal(h.getGuard().value.slotDraft.currentEntry.date, '');
});

test('offline availability uses the real encrypted safe queue when the initial live load fails', async () => {
  const h = createTestHarness(undefined, false, null, { enabled: true, offline: true });
  h.setFetchAvailability(async () => { throw Error('offline'); });
  h.render(); await h.runEffects();
  let tree = h.render();
  h.find(tree, n => n.props?.children === 'Repeating').props.onPress(); tree = h.render();
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  h.find(tree, n => n.props?.label === 'Start date').props.onChangeText(day); tree = h.render();
  h.find(tree, n => n.props?.label === 'End Date').props.onChangeText(end); tree = h.render();
  h.find(tree, n => n.props?.children === 'Mon').props.onPress(); tree = h.render();
  h.find(tree, n => n.props?.label === 'Notes').props.onChangeText('Available after training'); tree = h.render();
  const save = h.find(tree, n => n.props?.children === 'Save time slot for sync');
  assert.equal(save.props.disabled, false);
  await save.props.onPress(); tree = h.render();
  const [draft] = await h.getQueued();
  assert.equal(draft.state, 'pending');
  assert.equal(draft.action.kind, 'availability');
  assert.equal(draft.action.payload.operation, 'create');
  assert.equal(draft.action.payload.values.notes, 'Available after training');
  assert.equal(draft.action.payload.values.start_time, '09:00');
  assert.equal('startTime' in draft.action.payload.values, false, 'Only the canonical server payload is stored.');
  assert.equal(h.createCalls.length, 0, 'An offline save never uses the ordinary live create endpoint.');
  assert.equal(h.getGuard().value.slotDraft.currentEntry.date, '');
});

test('native edits and offline deletes keep the original row/version without claiming the server already changed', async () => {
  const h = createTestHarness(undefined, false, null, { enabled: true, offline: true });
  const row = { id: 41, date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    startTime: '09:00', endTime: '17:00', isAllDay: false, isRecurring: false, recurringDays: [],
    recurringEndDate: '', notifyNewShifts: false, notes: 'Original note', updatedAt: new Date().toISOString() };
  h.setFetchAvailability(async () => [row]);
  h.render(); await h.runEffects(); let tree = h.render();
  h.find(tree, n => n.props?.children === 'Edit').props.onPress(); tree = h.render();
  h.find(tree, n => n.props?.label === 'Notes').props.onChangeText('My offline edit'); tree = h.render();
  await h.find(tree, n => n.props?.children === 'Save slot changes').props.onPress(); tree = h.render();
  const [edited] = await h.getQueued();
  assert.equal(edited.action.payload.operation, 'update');
  assert.equal(edited.action.payload.id, row.id);
  assert.equal(edited.action.payload.expected_updated_at, row.updatedAt);
  assert.equal(edited.action.payload.values.notes, 'My offline edit');
  assert.ok(h.find(tree, n => n.props?.children === 'Original note'), 'Live row stays authoritative until reconciliation.');
  h.find(tree, n => n.props?.testID === 'availability-slot-delete-41').props.onPress(); tree = h.render();
  await h.find(tree, n => n.props?.confirmTestID === 'availability-delete-confirm').props.onConfirm(); tree = h.render();
  const queued = await h.getQueued();
  assert.equal(queued[1].action.payload.operation, 'delete');
  assert.equal(queued[1].action.payload.expected_updated_at, row.updatedAt);
  assert.ok(h.find(tree, n => n.props?.testID === 'availability-slot-delete-41'), 'Queued delete does not hide the current slot.');
});

test('legacy availability without a server version cannot enable an offline replacement edit', async () => {
  const h = createTestHarness(undefined, false, null, { enabled: true, offline: true });
  h.setFetchAvailability(async () => [{ id: 41, date: '2027-01-01', startTime: '09:00', endTime: '17:00',
    isAllDay: false, isRecurring: false, recurringDays: [], notes: 'Legacy slot' }]);
  h.render(); await h.runEffects(); const tree = h.render();
  assert.equal(h.find(tree, n => n.props?.children === 'Edit').props.disabled, true);
  assert.equal((await h.getQueued()).length, 0);
});
