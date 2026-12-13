const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Candidate uses the active assembly's dependencies; the assembled copy uses its own.
const localTypescript = path.resolve(__dirname, fs.existsSync(path.resolve(__dirname, '../node_modules/typescript')) ? '../node_modules/typescript' : '../frontend_mobile/node_modules/typescript');
const assemblyTypescript = path.resolve(__dirname, '../node_modules/typescript');
const ts = require(fs.existsSync(localTypescript) ? localTypescript : assemblyTypescript);
const display = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
  '../../shared-core/src/utils/slotDisplay.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: display });
const timingExports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
  '../../shared-core/src/domains/roster/workerRequestTiming.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
  { exports: timingExports });

function createHarness() {
  const state = [];
  let cursor = 0;
  const effects = [];
  const cleanups = [];

  const reactMock = {
    useState(init) {
      const idx = cursor++;
      if (!(idx in state)) state[idx] = typeof init === 'function' ? init() : init;
      return [
        state[idx],
        (v) => {
          state[idx] = typeof v === 'function' ? v(state[idx]) : v;
        },
      ];
    },
    useRef(init) {
      const idx = cursor++;
      return (state[idx] ??= { current: init });
    },
    useMemo(fn, deps) {
      const idx = cursor++;
      const prev = state[idx];
      const changed = !prev || !deps || deps.some((d, i) => d !== prev.deps[i]);
      if (changed) {
        state[idx] = { value: fn(), deps };
      }
      return state[idx].value;
    },
    useCallback(fn, deps) {
      const idx = cursor++;
      const prev = state[idx];
      const changed = !prev || !deps || deps.some((d, i) => d !== prev.deps[i]);
      if (changed) {
        state[idx] = { fn, deps };
      }
      return state[idx].fn;
    },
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
  };

  const flush = () => {
    while (effects.length > 0) effects.shift()();
  };

  const unmount = () => {
    for (const cl of cleanups) {
      if (typeof cl === 'function') cl();
    }
    cleanups.length = 0;
  };

  return { reactMock, flush, unmount, reset: () => { cursor = 0; }, state };
}

function findTreeNodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((n) => findTreeNodes(n, predicate));
  const matched = predicate(node) ? [node] : [];
  const children = node.props?.children ? findTreeNodes(node.props.children, predicate) : [];
  return [...matched, ...children];
}

function createRosterHarness({
  initialUser = { id: 42, email: 'worker@test.com' },
  initialSelectedPharmacyId = null,
  initialWorkspaceLoading = false,
  assignmentTiming = undefined,
  emptyWeek = false,
  released = false,
  mixedHistory = false,
  openShifts = [],
  requests = [],
  createdTiming = undefined,
  pharmaciesList = [
    { id: 10, name: 'Pharmacy Alpha' },
    { id: 20, name: 'Pharmacy Beta' },
  ],
} = {}) {
  const harness = createHarness();
  let currentUser = initialUser;
  let currentWorkspacePharmacyId = initialSelectedPharmacyId;
  let currentWorkspaceLoading = initialWorkspaceLoading;

  const rosterAssignmentCalls = [];
  const coverCalls = [];
  const writeCalls = [];
  const pharmaciesCalls = [];
  let pendingPharmaciesDeferred = null;
  let pendingSaveDeferred = null;
  let failRosterRead = false;

  const mockAssignment = {
    id: 101,
    coverReleasedAt: released ? '2026-11-01T12:00Z' : null,
    role: 'PHARMACIST',
    slotDate: '2026-11-02',
    startTime: '09:00',
    endTime: '17:00',
    requestTiming: assignmentTiming,
  };

  const workforceMock = { ...display,
    fetchRosterWorkerPharmaciesService: async () => {
      pharmaciesCalls.push(Date.now());
      if (pendingPharmaciesDeferred) return pendingPharmaciesDeferred.promise;
      return pharmaciesList;
    },
    fetchRosterWorkerAssignments: async (params) => {
      rosterAssignmentCalls.push(params);
      if (failRosterRead) throw new Error('Synthetic roster outage');
      return emptyWeek ? [] : mixedHistory ? [mockAssignment, { ...mockAssignment, id: 102, coverReleasedAt: "2026-11-01T12:00Z" }] : [mockAssignment];
    },
    fetchCommunityShifts: async () => openShifts,
    fetchWorkerShiftRequestsService: async () => requests,
    createLeaveRequestService: async (body) => {
      writeCalls.push('leave:create');
      if (pendingSaveDeferred) return pendingSaveDeferred.promise;
      return { id: 201, ...body };
    },
    updateLeaveRequestService: async (id, body) => {
      writeCalls.push('leave:update');
      if (pendingSaveDeferred) return pendingSaveDeferred.promise;
      return { id, ...body };
    },
    deleteLeaveRequestService: async () => { writeCalls.push('leave:delete'); },
    createWorkerShiftRequestService: async (body) => { writeCalls.push('cover:create'); coverCalls.push(body); return { requestTiming: createdTiming }; },
    updateWorkerShiftRequestService: async () => { writeCalls.push('cover:update'); },
    deleteWorkerShiftRequestService: async () => { writeCalls.push('cover:delete'); },
    claimShiftService: async () => { writeCalls.push('shift:claim'); },
    WORKFORCE_LEAVE_TYPE_OPTIONS: [{ value: 'ANNUAL', label: 'Annual' }],
    workerRequestTimingState: timingExports.workerRequestTimingState,
  };

  const exports = {};
  const context = {
    exports,
    module: { exports },
    require(id) {
      if (id === 'react') return harness.reactMock;
      if (id === 'react/jsx-runtime') {
        return {
          jsx: (t, p) => (typeof t === 'function' ? t(p) : { type: t, props: p }),
          jsxs: (t, p) => (typeof t === 'function' ? t(p) : { type: t, props: p }),
          Fragment: 'Fragment',
        };
      }
      if (id === 'react-native') return { View: 'View', Platform: { OS: 'ios' } };
      if (id === 'react-native-paper' || id === '@/components/ui/Dialog') {
        return {
          Button: (p) => ({ type: 'Button', props: p }),
          Chip: (p) => ({ type: 'Chip', props: p }),
          Dialog: Object.assign((p) => ({ type: 'Dialog', props: p }), {
            Title: 'DialogTitle',
            ScrollArea: 'DialogScrollArea',
            Content: 'DialogContent',
            Actions: 'DialogActions',
          }),
          Portal: (p) => ({ type: 'Portal', props: p }),
          Text: 'Text',
        };
      }
      if (id === '@/components/security/GuardedModal') {
        return { GuardedDatePickerInput: (p) => ({ type: 'DatePickerInput', props: p }) };
      }
      if (id === '@/context/AuthContext') return { useAuth: () => ({ user: currentUser }) };
      if (id === '@/context/WorkspaceContext') {
        return {
          useWorkspace: () => ({
            selectedPharmacyId: currentWorkspacePharmacyId,
            isLoading: currentWorkspaceLoading,
          }),
        };
      }
      if (id === '@/features/parity/PublishedRosterNotice') return { PublishedRosterNotice: (p) => ({ type: 'PublishedRosterNotice', props: p }) };
      if (id === '@/features/workforce/PharmacyUnavailability') return { PharmacyUnavailability: (p) => ({ type: 'PharmacyUnavailability', props: p }) };
      if (id === '@/features/workforce/TeamCover') return { TeamCover: (p) => ({ type: 'TeamCover', props: p }) };
      if (id === '@/components/ui') return { ContentState: (p) => ({ type: 'ContentState', props: p }) };
      if (id === '@/roles/shared/dashboard/workerHomeLogic') return { ownRosterAssignments: (arr) => arr };
      if (id === '@/roles/shared/dashboard/managerHomeLogic') return { roleWord: (role) => role, timeRange: (start, end) => `${start}-${end}` };
      if (id === '@/features/parity/utils') {
        return {
          asArray: (a) => (Array.isArray(a) ? a : a ? [a] : []),
          dateFromIso: (d) => (d ? new Date(d) : null),
          errorMessage: (e) => e?.message || 'Error',
          isoDate: (d) => d.toISOString().slice(0, 10),
          replaceUnderscore: (s) => String(s || '').replaceAll('_', ' '),
          startOfWeek: () => '2026-11-02',
        };
      }
      if (id === '@/features/parity/ParityUI') {
        return {
          ActionButtons: (p) => ({ type: 'ActionButtons', props: p }),
          ChoiceChips: (p) => ({ type: 'ChoiceChips', props: p }),
          DataRow: (p) => ({ type: 'DataRow', props: p }),
          EmptyState: (p) => ({ type: 'EmptyState', props: p }),
          Field: (p) => ({ type: 'Field', props: p }),
          InfoNote: (p) => ({ type: 'InfoNote', props: p }),
          MetricGrid: (p) => ({ type: 'MetricGrid', props: p }),
          ParityPage: (p) => ({ type: 'ParityPage', props: p }),
          Section: (p) => ({ type: 'Section', props: p }),
        };
      }
      if (id === '@chemisttasker/shared-core') return workforceMock;
      if (id === '@/roles/shared/forms/useUnsavedChangesGuard') return { useUnsavedChangesGuard: () => ({}) };
      if (id === '@/constants/tokens') return require('./tokens-fixture.cjs');
      throw new Error(`Unmocked dependency ${id}`);
    },
    console,
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Promise,
    Set,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Error,
  };

  const sourcePath = path.resolve(__dirname, fs.existsSync(path.resolve(__dirname, '../app/my-roster.tsx')) ? '../app/my-roster.tsx' : '../frontend_mobile/app/my-roster.tsx');
  const source = fs.readFileSync(sourcePath, 'utf8');

  const { outputText } = ts.transpileModule(
    source +
      '\nexports._MyRosterScreenInner = MyRosterScreenInner;\nexports.MyRosterScreen = MyRosterScreen;\nexports.ShellRosterScreen = ShellRosterScreen;',
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }
  );

  vm.runInNewContext(outputText, context);

  return {
    harness,
    MyRosterScreen: exports.default || exports.MyRosterScreen,
    ShellRosterScreen: exports.ShellRosterScreen,
    MyRosterScreenInner: exports._MyRosterScreenInner,
    setUser: (u) => { currentUser = u; },
    setSelectedPharmacyId: (id) => { currentWorkspacePharmacyId = id; },
    setWorkspaceLoading: (l) => { currentWorkspaceLoading = l; },
    rosterAssignmentCalls,
    pharmaciesCalls,
    coverCalls,
    writeCalls,
    setPendingPharmaciesDeferred: (d) => { pendingPharmaciesDeferred = d; },
    setPendingSaveDeferred: (d) => { pendingSaveDeferred = d; },
    setFailRosterRead: (flag) => { failRosterRead = flag; },
  };
}

// 1. Eligible global beyond first selected
test('my-roster: eligible global pharmacy beyond first is selected when present in authorized pharmacies', async () => {
  const env = createRosterHarness({
    initialSelectedPharmacyId: 20, // Pharmacy Beta (second in list)
    initialWorkspaceLoading: false,
  });

  // Mount unscoped root route
  env.harness.reset();
  let tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  // Re-render after fetch
  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Verify: roster was fetched for pharmacy 20 (not defaulted to rows[0] = 10)
  assert.ok(env.rosterAssignmentCalls.length > 0, 'Must have made roster assignment call');
  const matchingCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 20);
  assert.ok(matchingCalls.length > 0, 'Preferred global pharmacy 20 must be requested');
  const firstRowCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 10);
  assert.equal(firstRowCalls.length, 0, 'Must not request first row 10 when global 20 is eligible');

  // Verify UI Chip states: 20 is selected, 10 is unselected
  const chips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  assert.equal(chips.length, 2, 'Must render chips for both authorized pharmacies');
  const chip10 = chips.find((c) => c.props?.children === 'Pharmacy Alpha');
  const chip20 = chips.find((c) => c.props?.children === 'Pharmacy Beta');
  assert.equal(chip20?.props?.selected, true, 'Chip for global pharmacy 20 must be selected');
  assert.equal(chip10?.props?.selected, false, 'Chip for pharmacy 10 must not be selected');
});

// 2. Unauthorized global fallback
test('my-roster: unauthorized global falls back safely to first authorized pharmacy', async () => {
  const env = createRosterHarness({
    initialSelectedPharmacyId: 999, // Unauthorized pharmacy ID
    initialWorkspaceLoading: false,
  });

  env.harness.reset();
  let tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Verify: unauthorized 999 is ignored, falls back to rows[0] = 10
  assert.ok(env.rosterAssignmentCalls.length > 0, 'Must have made roster assignment call');
  const fallbackCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 10);
  assert.ok(fallbackCalls.length > 0, 'Must fall back to first authorized pharmacy 10');
  const unauthorizedCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 999);
  assert.equal(unauthorizedCalls.length, 0, 'Must NEVER request unauthorized pharmacy 999');

  // Verify UI Chip states: 10 is selected
  const chips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  const chip10 = chips.find((c) => c.props?.children === 'Pharmacy Alpha');
  assert.equal(chip10?.props?.selected, true, 'Fallback chip 10 must be selected');
});

// 3. Explicit local choice retained when hydration or global updates
test('my-roster: explicit valid local chooser choice is retained when hydration or global updates', async () => {
  const env = createRosterHarness({
    initialSelectedPharmacyId: 20, // Global is 20
    initialWorkspaceLoading: false,
  });

  env.harness.reset();
  let tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // User explicitly taps Chip 10 (Pharmacy Alpha)
  const chips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  const chip10 = chips.find((c) => c.props?.children === 'Pharmacy Alpha');
  assert.ok(chip10, 'Must find Chip for Pharmacy Alpha');
  chip10.props.onPress();

  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Selection is now 10
  const postClickChips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  const postClickChip10 = postClickChips.find((c) => c.props?.children === 'Pharmacy Alpha');
  assert.equal(postClickChip10?.props?.selected, true, 'Pharmacy 10 is now selected');

  // A real loading transition triggers a fresh authorized-pharmacy fetch.
  const callsBeforeReload = env.pharmaciesCalls.length;
  env.setWorkspaceLoading(true);
  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  env.setWorkspaceLoading(false);
  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();
  assert.equal(env.pharmaciesCalls.length, callsBeforeReload + 1, 'Reload must refetch pharmacies');
  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Explicit choice (10) must remain selected after global update, NOT reset to global 20!
  const refreshedChips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  const refreshedChip10 = refreshedChips.find((c) => c.props?.children === 'Pharmacy Alpha');
  const refreshedChip20 = refreshedChips.find((c) => c.props?.children === 'Pharmacy Beta');
  assert.equal(refreshedChip10?.props?.selected, true, 'Explicit choice 10 must be retained after hydration update');
  assert.equal(refreshedChip20?.props?.selected, false, 'Global 20 must NOT override explicit choice on hydration update');
});

// 4. Delayed hydration shouldn't fetch wrong pharmacy first
test('my-roster: delayed hydration does not fetch wrong pharmacy first', async () => {
  const env = createRosterHarness({
    initialSelectedPharmacyId: null, // Hydration not finished yet
    initialWorkspaceLoading: true, // Workspace is hydrating
  });

  env.harness.reset();
  let tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  // Verify: while workspace is loading, NO roster calls have been dispatched
  assert.equal(env.rosterAssignmentCalls.length, 0, 'Must NOT fetch roster while workspace hydration is in flight');

  // ParityPage indicates loading
  env.harness.reset();
  tree = env.MyRosterScreen({});
  const parityPages = findTreeNodes(tree, (n) => String(n.type) === 'ParityPage');
  assert.ok(parityPages.length > 0, 'Found ParityPage');
  assert.equal(parityPages[0].props.loading, true, 'Screen must show loading state during workspace hydration');

  // Hydration finishes: workspaceLoading becomes false, selectedPharmacyId becomes 20
  env.setWorkspaceLoading(false);
  env.setSelectedPharmacyId(20);

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Verify: roster was fetched for pharmacy 20 directly, and NEVER for pharmacy 10!
  assert.ok(env.rosterAssignmentCalls.length > 0, 'Must fetch roster once hydrated');
  const callsFor20 = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 20);
  assert.ok(callsFor20.length > 0, 'Roster requested for hydrated global pharmacy 20');
  const callsFor10 = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 10);
  assert.equal(callsFor10.length, 0, 'Delayed hydration must NEVER fetch wrong pharmacy 10 first');
});

// 5. Preceding in-flight fetch invalidated when workspaceLoading flips true
test('my-roster: preceding in-flight fetch invalidated when workspaceLoading flips true, ensuring only hydrated pharmacy requested', async () => {
  // Step A: Mount with old global A (10) and loading false. Request starts but is deferred.
  let resolvePharmacies;
  const pharmaciesPromise = new Promise((res) => { resolvePharmacies = res; });

  const env = createRosterHarness({
    initialSelectedPharmacyId: 10,
    initialWorkspaceLoading: false,
  });
  env.setPendingPharmaciesDeferred({ promise: pharmaciesPromise });

  env.harness.reset();
  let tree = env.MyRosterScreen({});
  env.harness.flush();
  assert.equal(env.pharmaciesCalls.length, 1, 'Old preferred pharmacy request must be in flight');

  // Step B: Workspace reloads/flips loading to true BEFORE the old request resolves
  env.setWorkspaceLoading(true);

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  // Invalidation effect runs: pharmaciesRequestRef.current += 1 (seq bumped to 2)

  // Step C: Old deferred response resolves in background
  resolvePharmacies([
    { id: 10, name: 'Pharmacy Alpha' },
    { id: 20, name: 'Pharmacy Beta' },
  ]);
  for (let i = 0; i < 15; i++) await Promise.resolve();

  // Verify: the old response was discarded; zero roster assignment calls dispatched so far
  assert.equal(env.rosterAssignmentCalls.length, 0, 'Stale pre-hydration response must be discarded without dispatching roster calls');

  // Step D: Workspace finishes reloading and hydrates to new global 20
  env.setPendingPharmaciesDeferred(null); // subsequent fetch resolves normally
  env.setWorkspaceLoading(false);
  env.setSelectedPharmacyId(20);

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({});

  // Verify: ONLY roster for 20 was requested; pharmacy 10 was NEVER requested
  assert.ok(env.rosterAssignmentCalls.length > 0, 'Must have requested roster for hydrated pharmacy');
  const callsFor20 = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 20);
  assert.ok(callsFor20.length > 0, 'Must request hydrated global pharmacy 20');
  const callsFor10 = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 10);
  assert.equal(callsFor10.length, 0, 'Must NEVER dispatch roster request for old pre-hydration pharmacy 10');
});

// 6. Scoped wrapper isolation, explicit null scope, and busy existing guards preserved
test('my-roster: scoped wrapper isolation, explicit null scope, and busy existing guards preserved', async () => {
  // 6a. Scoped wrapper isolation: ShellRosterScreen / explicit scopedPharmacyId
  const env = createRosterHarness({
    initialSelectedPharmacyId: 20, // Global is 20
    initialWorkspaceLoading: false,
  });

  // Explicit scoped prop = 10 overrides global workspace 20
  env.harness.reset();
  let tree = env.MyRosterScreen({ scopedPharmacyId: 10 });
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({ scopedPharmacyId: 10 });
  env.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();

  env.harness.reset();
  tree = env.MyRosterScreen({ scopedPharmacyId: 10 });

  // Verify scoped 10 was requested, not global 20
  const scopedCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 10);
  assert.ok(scopedCalls.length > 0, 'Explicit scopedPharmacyId 10 must be used');
  const globalCalls = env.rosterAssignmentCalls.filter((c) => c.pharmacyId === 20);
  assert.equal(globalCalls.length, 0, 'Global pharmacy must NOT override explicit scopedPharmacyId');

  // In scoped mode, chips are NOT shown
  const chips = findTreeNodes(tree, (n) => String(n.type) === 'Chip');
  assert.equal(chips.length, 0, 'Scoped mode must not show local pharmacy selector chips');

  // 6b. A fresh explicit null scope must not request a roster.
  const nullEnv = createRosterHarness({ initialSelectedPharmacyId: 20 });
  nullEnv.harness.reset();
  const nullTree = nullEnv.MyRosterScreen({ scopedPharmacyId: null });
  nullEnv.harness.flush();
  for (let i = 0; i < 15; i++) await Promise.resolve();
  const infoNotes = findTreeNodes(nullTree, (n) => String(n.type) === 'InfoNote');
  assert.ok(infoNotes.some((n) => n.props?.title === 'Choose a pharmacy'));
  assert.equal(nullEnv.rosterAssignmentCalls.length, 0, 'Null scope must not request a roster');

  // 6c. Busy guards: actions disable back and inputs
  let deferredLeave;
  env.setPendingSaveDeferred({ promise: new Promise((res) => { deferredLeave = res; }) });

  const buttons = findTreeNodes(tree, (n) => String(n.type) === 'Button');
  const requestLeaveBtn = buttons.find((b) => b.props?.children === 'Request leave');
  assert.ok(requestLeaveBtn, 'Must find Request leave button');
  requestLeaveBtn.props.onPress();

  env.harness.reset();
  tree = env.MyRosterScreen({ scopedPharmacyId: 10 });

  const saveBtns = findTreeNodes(tree, (n) => String(n.type) === 'Button');
  const saveBtn = saveBtns.find((b) => b.props?.children === 'Save');
  assert.ok(saveBtn, 'Must find Save button');
  saveBtn.props.onPress();

  // Re-render during pending write
  env.harness.reset();
  tree = env.MyRosterScreen({ scopedPharmacyId: 10 });

  const busyParityPage = findTreeNodes(tree, (n) => String(n.type) === 'ParityPage')[0];
  assert.equal(busyParityPage.props.backDisabled, true, 'backDisabled must be true while busy');

  const busyDatePickers = findTreeNodes(tree, (n) => String(n.type) === 'DatePickerInput');
  assert.equal(busyDatePickers[0].props.disabled, true, 'DatePickerInput must be disabled while busy');

  // Cleanup
  deferredLeave({ id: 999 });
  env.harness.unmount();
});

const coverTiming = (state) => ({ state, canSubmit: state !== 'CLOSED', message: '',
  timezone: 'Australia/Sydney', lateAt: '2099-10-03T14:00:00Z', closesAt: '2099-10-05T06:00:00Z' });
async function openCoverDialog(env) {
  let tree;
  for (let round = 0; round < 3; round += 1) {
    env.harness.reset(); tree = env.MyRosterScreen({ scopedPharmacyId: 10 }); env.harness.flush();
    for (let tick = 0; tick < 15; tick += 1) await Promise.resolve();
  }
  findTreeNodes(tree, node => node.type === 'Button' && node.props.children === 'Request cover')[0].props.onPress();
  env.harness.reset(); tree = env.MyRosterScreen({ scopedPharmacyId: 10 }); env.harness.flush();
  return findTreeNodes(tree, node => node.type === 'Dialog' && node.props.visible)[0];
}
test('my-roster: same-day cover remains possible with manager warning and single-flight save', async () => {
  const env = createRosterHarness({ assignmentTiming: coverTiming('LATE'), createdTiming: coverTiming('LATE') });
  try {
    const dialog = await openCoverDialog(env);
    assert.match(JSON.stringify(dialog), /Contact your pharmacy manager directly/);
    const save = findTreeNodes(dialog, node => node.type === 'Button' && node.props.children === 'Save')[0];
    assert.equal(save.props.disabled, false);
    save.props.onPress(); save.props.onPress();
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    assert.equal(env.coverCalls.length, 1);
    assert.equal(env.coverCalls[0].shift, 101);
    env.harness.reset();
    assert.match(JSON.stringify(env.MyRosterScreen({ scopedPharmacyId: 10 })), /Contact your pharmacy manager directly/);
  } finally { env.harness.unmount(); }
});
test('my-roster: closed cover dialog disables save and rejects a stale callback without a mutation', async () => {
  const env = createRosterHarness({ assignmentTiming: coverTiming('CLOSED') });
  try {
    const dialog = await openCoverDialog(env);
    assert.match(JSON.stringify(dialog), /24 hours after the shift ends/);
    const save = findTreeNodes(dialog, node => node.type === 'Button' && node.props.children === 'Save')[0];
    assert.equal(save.props.disabled, true);
    save.props.onPress();
    for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
    assert.equal(env.coverCalls.length, 0);
  } finally { env.harness.unmount(); }
});
test('my-roster: a same-day server response displays its warning even after an earlier open projection', async () => {
  const env = createRosterHarness({ assignmentTiming: coverTiming('OPEN'), createdTiming: coverTiming('LATE') });
  try {
    const dialog = await openCoverDialog(env);
    findTreeNodes(dialog, node => node.type === 'Button' && node.props.children === 'Save')[0].props.onPress();
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    env.harness.reset();
    assert.match(JSON.stringify(env.MyRosterScreen({ scopedPharmacyId: 10 })), /Contact your pharmacy manager directly/);
    assert.equal(env.coverCalls.length, 1);
  } finally { env.harness.unmount(); }
});


async function settleRoster(env, props = {}, entry = env.MyRosterScreen) {
  let tree;
  for (let phase = 0; phase < 3; phase += 1) {
    env.harness.reset();
    tree = entry(props);
    env.harness.flush();
    for (let i = 0; i < 15; i++) await Promise.resolve();
  }
  return tree;
}

const findContentState = (tree, kind) => findTreeNodes(tree, (node) =>
  node.type === 'ContentState' && node.props.kind === kind)[0];

test('my-roster: initial directory outage hides weekly zeroes and reloads eligible pharmacies before the chosen week', async () => {
  const env = createRosterHarness({ initialSelectedPharmacyId: 20 });
  env.setPendingPharmaciesDeferred({
    promise: { then: (_resolve, reject) => reject(new Error('Synthetic directory outage')) },
  });

  const failed = await settleRoster(env);
  const recovery = findContentState(failed, 'error');
  assert.equal(recovery.props.actionLabel, 'Reload pharmacies');
  assert.equal(findContentState(failed, 'empty'), undefined);
  assert.equal(env.rosterAssignmentCalls.length, 0);

  env.setPendingPharmaciesDeferred(null);
  await recovery.props.onAction();
  const loaded = await settleRoster(env);
  assert.equal(env.pharmaciesCalls.length, 2);
  assert.equal(env.rosterAssignmentCalls.length, 1);
  assert.equal(env.rosterAssignmentCalls[0].pharmacyId, 20);
  assert.equal(findTreeNodes(loaded, node => node.type === 'DataRow' && node.props.status === 'Assigned').length, 1);
  assert.equal(env.coverCalls.length, 0);
});

test('my-roster: same-week recovery keeps independent pharmacy tools and never submits a write', async () => {
  const env = createRosterHarness();
  env.setFailRosterRead(true);
  const scoped = { scopedPharmacyId: 20 };

  const failed = await settleRoster(env, scoped);
  const recovery = findContentState(failed, 'error');
  assert.equal(recovery.props.actionLabel, 'Reload this week');
  assert.equal(findContentState(failed, 'empty'), undefined);
  assert.equal(findTreeNodes(failed, (n) => n.type === 'PublishedRosterNotice').length, 1);
  for (const name of ['PharmacyUnavailability', 'TeamCover']) {
    assert.equal(findTreeNodes(failed, (n) => n.type === name)[0].props.pharmacyId, 20);
  }

  env.setFailRosterRead(false);
  await recovery.props.onAction();
  const loaded = await settleRoster(env, scoped);
  assert.equal(env.pharmaciesCalls.length, 1);
  assert.equal(env.rosterAssignmentCalls.length, 2);
  assert.deepEqual(env.rosterAssignmentCalls[0], env.rosterAssignmentCalls[1]);
  assert.equal(findTreeNodes(loaded, node => node.type === 'DataRow' && node.props.status === 'Assigned').length, 1);
  assert.equal(env.coverCalls.length, 0);
});

for (const [persona, role] of [['pharmacist', 'PHARMACIST'], ['otherstaff', 'OTHER_STAFF']]) {
  test(`exact /${persona}/roster shell entry waits for its own pharmacy and retries the same week without writes`, async () => {
    const env = createRosterHarness({
      initialUser: { id: 42, role },
      initialSelectedPharmacyId: 10,
      initialWorkspaceLoading: true,
    });
    const { load } = require('./m4-notification-harness.cjs');
    const Entry = load(`app/${persona}/roster.tsx`, {
      '../my-roster': { ShellRosterScreen: env.ShellRosterScreen },
    }).default;
    const waiting = await settleRoster(env, {}, Entry);
    assert.ok(findContentState(waiting, 'loading'));
    assert.equal(env.rosterAssignmentCalls.length, 0, 'hydration must not read the previous selection');

    env.setSelectedPharmacyId(20);
    env.setWorkspaceLoading(false);
    env.setFailRosterRead(true);
    const failed = await settleRoster(env, {}, Entry);
    const recovery = findContentState(failed, 'error');
    assert.equal(recovery.props.actionLabel, 'Reload this week');
    assert.equal(findContentState(failed, 'empty'), undefined);
    assert.deepEqual(env.rosterAssignmentCalls.map(call => call.pharmacyId), [20]);

    env.setFailRosterRead(false);
    await recovery.props.onAction();
    const loaded = await settleRoster(env, {}, Entry);
    assert.equal(env.rosterAssignmentCalls.length, 2);
    assert.deepEqual(env.rosterAssignmentCalls[0], env.rosterAssignmentCalls[1]);
    assert.equal(findTreeNodes(loaded, node => node.type === 'DataRow' && node.props.status === 'Assigned').length, 1);
    assert.deepEqual(env.writeCalls, []);
    env.harness.unmount();

    const unselected = createRosterHarness({ initialUser: { id: 42, role }, initialSelectedPharmacyId: null });
    const NoSite = load(`app/${persona}/roster.tsx`, {
      '../my-roster': { ShellRosterScreen: unselected.ShellRosterScreen },
    }).default;
    const empty = await settleRoster(unselected, {}, NoSite);
    assert.ok(findTreeNodes(empty, node => node.type === 'InfoNote' && node.props.title === 'Choose a pharmacy').length);
    assert.equal(unselected.rosterAssignmentCalls.length, 0);
    assert.deepEqual(unselected.writeCalls, []);
    unselected.harness.unmount();
  });
}

test('My roster shows one empty week and no placeholder sections', async () => {
  const env = createRosterHarness({ emptyWeek: true, openShifts: [{ id: 4, slots: [] }] });
  const screen = await settleRoster(env);
  assert.equal(findContentState(screen, 'empty').props.title, 'No shifts assigned this week');
  assert.equal(findTreeNodes(screen, n => ['MetricGrid', 'EmptyState', 'DataRow'].includes(n.type)).length, 0);
  assert.equal(findTreeNodes(screen, n => n.type === 'TeamCover' && n.props.embedded).length, 1);
  assert.deepEqual(env.writeCalls, []);
});

test('My roster keeps real offers and pending requests when no shifts are assigned', async () => {
  const env = createRosterHarness({ emptyWeek: true,
    openShifts: [{ id: 8, slots: [{ id: 9, date: '2026-12-07', startTime: '09:00', endTime: '17:00' }] }],
    requests: [{ id: 3, status: 'PENDING' }, { id: 7, status: 'CANCELLED' }],
  });
  const screen = await settleRoster(env);
  const rows = findTreeNodes(screen, n => n.type === 'DataRow');
  const summary = findTreeNodes(screen, n => n.type === 'MetricGrid')[0].props.items;
  assert.deepEqual(Array.from(summary, item => [item.label, item.value]), [['Open shifts', 1], ['My pending requests', 1]]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => typeof row.props.onPress === 'function'));
  assert.deepEqual(env.writeCalls, []);
});

test('the weekly summary counts active assignments only and retains released history', async () => {
  for (const released of [true, false]) {
    const screen = await settleRoster(createRosterHarness({ released }));
    const grids = findTreeNodes(screen, n => n.type === 'MetricGrid');
    assert.equal(grids.length, released ? 0 : 1);
    if (!released) assert.deepEqual(Array.from(grids[0].props.items, item => [item.label, item.value]), [['Assigned', 1]]);
    const row = findTreeNodes(screen, n => n.type === 'DataRow')[0];
    assert.equal(row.props.status, released ? 'Released for cover' : 'Assigned');
  }
});

test('released Expo assignments are read-only and separate from current work in the same week', async () => {
  const screen = await settleRoster(createRosterHarness({ mixedHistory: true }));
  const regions = findTreeNodes(screen, n => n.type === 'Section');
  const current = regions.find(n => n.props.title === 'My shifts');
  const history = regions.find(n => n.props.title === 'Shift history');
  assert.deepEqual(Array.from(findTreeNodes(current, n => n.type === 'DataRow'), row => row.props.status), ['Assigned']);
  assert.deepEqual(Array.from(findTreeNodes(history, n => n.type === 'DataRow'), row => row.props.status), ['Released for cover']);
  assert.equal(findTreeNodes(history, n => n.type === 'ActionButtons').length, 0);
});

test('embedded Team cover opens for requests and can be collapsed independently without a write', async () => {
  const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');
  for (const active of [false, true]) {
    const engine = createHookScheduler();
    let reads = 0;
    const scope = { activate() {}, dispose() {}, cancel() {}, begin: () => ({ isCurrent: () => true, run: fn => fn() }) };
    const { TeamCoverPanel } = load('features/workforce/TeamCover.tsx', {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      'react-native': { View: 'View', useWindowDimensions: () => ({ width: 320, fontScale: 1.6 }) },
      'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'CardContent' }), Text: 'Text' },
      '@react-native-community/netinfo': {}, '@/components/ui': { Button: 'KitButton' },
      '@/context/AuthContext': {}, '@/features/parity/ParityUI': { Section: 'Section' },
      '@chemisttasker/shared-core': { ...display, createAsyncScope: () => scope, teamCover: { list: async id => {
        reads++;
        return { pharmacy_id: id, pharmacy_name: 'River Pharmacy', requests: active ? [{
          id: 2, requester_name: 'Alex', role: 'PHARMACIST', date: '2026-12-07',
          start_time: '09:00', end_time: '17:00', timezone: 'Australia/Sydney', can_respond: true, candidates: [], invitations: [],
        }] : [] };
      } } },
    });
    const render = () => engine.settle(() => jsx(TeamCoverPanel, { pharmacyId: 11, embedded: true }));
    const section = nodes => nodes.find(n => n.type === 'Section').props;
    const first = section(await render());
    assert.equal(first.action.props.accessibilityState.expanded, active);
    assert.equal(first.title, active ? 'Team cover · 1' : 'Team cover');
    if (active) assert.match(first.description, /manager approves/);
    first.action.props.onPress();
    const toggled = section(await render());
    assert.equal(toggled.action.props.accessibilityState.expanded, !active);
    assert.equal(toggled.description, undefined);
    assert.equal(reads, 1);
  }
});
