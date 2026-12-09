process.env.TZ = 'UTC';
// M4-01: mount complete Expo source modules; assertions inspect rendered actions/real API calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../node_modules/typescript');
const root = path.resolve(__dirname, '..');
const jsx = (type, props, key) => ({ type, props: { ...(props || {}), key } });

function load(relative, modules) {
  const file = (relative === 'features/parity/attendance.tsx' && process.env.M4_ATTENDANCE_SOURCE) ||
    (relative === 'app/admin/_layout.tsx' && process.env.M4_LAYOUT_SOURCE) || path.join(root, relative);
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, Date, URL, URLSearchParams, console,
    setTimeout, clearTimeout,
    require(name) {
      if (!(name in modules)) throw Error('Unmocked import ' + name + ' from ' + relative);
      return modules[name];
    },
  }, { filename: relative });
  return module.exports;
}

function hooks() {
  const fibers = new Map(), effects = [];
  let active = null, cursor = 0;
  const take = () => cursor++;
  const depsChanged = (a, b) => !a || !b || a.length !== b.length ||
    a.some((v, i) => v !== b[i]);
  const react = {
    useState(initial) {
      const i = take(), slot = active.slots;
      if (!(i in slot)) slot[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slot[i].value, update => {
        slot[i].value = typeof update === 'function' ? update(slot[i].value) : update;
      }];
    },
    useRef(value) {
      const i = take(), slot = active.slots;
      if (!(i in slot)) slot[i] = { current: value };
      return slot[i];
    },
    useMemo(fn, deps) {
      const i = take(), slot = active.slots;
      if (!(i in slot) || depsChanged(slot[i].deps, deps)) slot[i] = { value: fn(), deps };
      return slot[i].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useSyncExternalStore(_subscribe, snapshot) { return snapshot(); },
    useEffect(fn, deps) {
      const i = take(), fiber = active, prior = fiber.effects.get(i);
      if (!prior || depsChanged(prior.deps, deps)) {
        effects.push(() => {
          if (prior?.cleanup) prior.cleanup();
          const cleanup = fn();
          fiber.effects.set(i, { deps, cleanup });
        });
      }
    },
  };
  react.default = react;
  let visited;
  function walk(node, location = 'root', output = []) {
    if (location === 'root') visited = new Set();
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, location + '.' + i, output));
    } else if (node && typeof node === 'object') {
      if (typeof node.type === 'function') {
        const id = location + ':' + String(node.props.key ?? '') + ':' + node.type.name;
        visited.add(id);
        if (!fibers.has(id)) fibers.set(id, { slots: [], effects: new Map() });
        const previous = active, previousCursor = cursor;
        active = fibers.get(id);
        cursor = 0;
        const child = node.type(node.props);
        active = previous; cursor = previousCursor;
        walk(child, id, output);
      } else {
        output.push(node);
        walk(node.props?.children, location + '.children', output);
      }
    }
    if (location === 'root') {
      for (const [id, fiber] of fibers) if (!visited.has(id)) {
        for (const value of fiber.effects.values()) value.cleanup?.();
        fibers.delete(id);
      }
    }
    return output;
  }
  async function settle() {
    while (effects.length) effects.shift()();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  function unmount() {
    const disposed = [...fibers.values()];
    for (const fiber of fibers.values()) for (const value of fiber.effects.values()) {
      value.cleanup?.();
    }
    fibers.clear(); effects.length = 0;
    return disposed;
  }
  return { react, walk, settle, unmount };
}

function screenHarness() {
  const env = { screen: 'reviews', user: { id: 5, role: 'PHARMACIST', admin_assignments: [
    { pharmacy_id: 11, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] },
  ] }, pharmacy: 11, adminPharmacy: 11, params: {}, identityGeneration: 0, pathname: '/attendance/reviews' };
  const io = { pending: [], pendingRows: [], pendingReplies: [], timeline: [],
    timelineReplies: [], correct: [], approve: [], reject: [],
    approveReply: null, rejectReply: null, missing: [], comments: [], navigations: [], workerReads: [], workerReplies: [], workerActions: [], cameraRequests: [] };
  const engine = hooks();
  const focusListeners = new Set();
  let focused = true, sessionGeneration = 0;
  // Inject the actual shared-core policy, not a test-owned permission algorithm.
  const capabilityPolicy = load('../shared-core/src/policy/accessPolicy.ts', {
    '../constants/capabilities': load('../shared-core/src/constants/capabilities.ts', {}),
    '../constants/roles': load('../shared-core/src/constants/roles.ts', {}),
  }).hasAdminCapability;
  const capability = (name, pharmacy) =>
    capabilityPolicy(env.user, name, { pharmacyId: pharmacy });
  const auth = { useAuth: () => ({ user: env.user, identityGeneration: env.identityGeneration, hasCapability: capability }) };
  const router = { push: url => io.navigations.push(url), replace: url => io.navigations.push(url) };
  const expo = { useRouter: () => router, useLocalSearchParams: () => env.params,
    usePathname: () => env.pathname,
    useFocusEffect: callback => engine.react.useEffect(() => {
      let cleanup;
      const listener = value => {
        if (value) cleanup = callback();
        else { cleanup?.(); cleanup = undefined; }
      };
      focusListeners.add(listener);
      if (focused) listener(true);
      return () => { focusListeners.delete(listener); cleanup?.(); };
    }, [callback]),
  };
  const timeUtils = fs.existsSync(path.join(root, '../shared-core/src/utils/correctionTimestamp.ts'))
    ? load('../shared-core/src/utils/correctionTimestamp.ts', {})
    : {};
  const api = {
    attendance: {
      getManagerPending: async id => {
        io.pending.push(id);
        const next = io.pendingReplies.shift();
        return next ? await next.promise : io.pendingRows;
      },
      getManagerTimeline: async id => {
        io.timeline.push(id);
        const reply = io.timelineReplies.shift();
        if (reply) return await reply.promise;
        return { session_id: id, pharmacy_id: env.pharmacy,
          pharmacy_timezone: 'Australia/Perth', timeline: [
            { event_id: 22, effective_timestamp: '2026-07-10T00:00:00.000Z' },
          ] };
      },
      correct: async (...args) => { io.correct.push(args); return { status: 'CORRECTED' }; },
      approve: async (...args) => {
        io.approve.push(args);
        return io.approveReply ? await io.approveReply.promise : { status: 'APPROVED', assignment_id: 100, shift_id: 101, slot_id: 102 };
      },
      reject: async (...args) => {
        io.reject.push(args);
        return io.rejectReply ? await io.rejectReply.promise : { status: 'REJECTED', provisional_id: args[0] };
      },
      getWorkerStatus: async () => {
        io.workerReads.push({account:env.user?.id,generation:sessionGeneration});
        const reply=io.workerReplies.shift();
        if(reply instanceof Error)throw reply;
        return reply?.promise ?? reply ?? { has_active_session:false, session_id:null, is_on_break:false };
      },
      clockIn: async () => { io.workerActions.push('clock in'); },
      clockOut: async () => { io.workerActions.push('clock out'); },
      breakStart: async () => { io.workerActions.push('start break'); },
      breakEnd: async () => { io.workerActions.push('end break'); },
      getWorkerCoverTerms: async () => [], getPinPharmacies: async () => ({ pharmacies: [] }),
    },
    workforce: {
      getMyHours: async () => [{ id: 31, pharmacy: { id: env.pharmacy, name: 'A' },
        start_date: '2026-07-10', end_date: '2026-07-10', status: 'OPEN' }],
      addMissingPunch: async (...args) => { io.missing.push(args); },
      addTimesheetComment: async (...args) => { io.comments.push(args); },
    },
    canManageKioskDevices: () => false,
    correctionTimestamp: timeUtils.correctionTimestamp ?? (() => {
      throw Error('Shared correction helper is absent on the red base');
    }),
    attendanceWallTime: timeUtils.attendanceWallTime,
    formatPharmacyShiftInstant: load('../shared-core/src/domains/shifts/postingWindow.ts', {}).formatPharmacyShiftInstant,
    isValidAttendanceLocal: timeUtils.isValidAttendanceLocal,
  };
  const widgets = Object.fromEntries(
    ['ActionButtons', 'DataRow', 'EmptyState', 'Field', 'InfoNote', 'MetricGrid',
      'ParityPage', 'PharmacyRequired', 'ScreenLink', 'Section'].map(name => [name, name]));
  widgets.palette = { danger: 'red', primary: 'blue' };
  const external = {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Alert: { alert() {} }, Linking: {}, View: 'View',
      StyleSheet: { create: x => x } },
    'react-native-paper': { Button: 'Button', Chip: 'Chip', Icon: 'Icon', Text: 'Text' },
    'expo-camera': { CameraView: 'CameraView', useCameraPermissions: () => [null, async () => { io.cameraRequests.push('camera permission'); return {}; }] },
    'expo-router': expo,
    '@chemisttasker/shared-core': api,
    '../../roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog': { default: 'TermsDialog' },
    '@/context/WorkspaceContext': { useWorkspace: () => ({ selectedPharmacyId: env.pharmacy }) },
    '@/context/AuthContext': auth,
    '@/utils/authSession': { getSessionGeneration: () => sessionGeneration, watchSessionGeneration: () => () => {} },
    '@/context/AdminWorkspaceContext': { useOptionalAdminWorkspace: () =>
      env.adminPharmacy == null ? null : { activePharmacyId: env.adminPharmacy, isLoading: false } },
    './ParityUI': widgets,
    './utils': { asArray: value => Array.isArray(value) ? value : [],
      dateLabel: value => String(value || ''), errorMessage: err => err?.message || 'Failed',
      replaceUnderscore: value => String(value || ''), toNumber: value => Number(value) },
  };
  const module = load('features/parity/attendance.tsx', external);
  const mountedRoutes = {};
  const find = (nodes, type, label) => nodes.find(node =>
    node.type === type && (!label || node.props.label === label));
  async function render() {
    const file = env.useRouteWrappers && {
      reviews: 'app/attendance/reviews/index.tsx',
      'review-detail': 'app/attendance/reviews/[id]/index.tsx',
      'review-decision': 'app/attendance/reviews/[id]/decision.tsx',
    }[env.screen];
    const rootNode = file
      ? jsx(mountedRoutes[file] ??= load(file, { ...external, '@/features/parity/attendance': module }).default, {})
      : jsx(module.AttendanceParityScreen, { screen: env.screen });
    const nodes = engine.walk(rootNode);
    await engine.settle();
    return nodes;
  }
  return { env, io, api, engine, render, find,
    replaceSession() { sessionGeneration += 1; },
    setFocused(value) {
      if (focused === value) return;
      focused = value;
      [...focusListeners].forEach(listener => listener(value));
    },
  };
}

test('R assignment at A cannot call attendance manager endpoints while B is selected', async () => {
  const h = screenHarness();
  h.env.pharmacy = 12;
  await h.render();
  const rows = await h.render();
  assert.deepEqual(h.io.pending, []);
  assert.ok(rows.some(n => n.type === 'InfoNote' || n.type === 'ContentState' ||
    (n.type === 'ParityPage' && /not authorised|not allowed/i.test(String(n.props.subtitle)))));
});

test('attendance review queue does not present stale rows, a false empty state or a raw error during a failed refresh', async () => {
  const h = screenHarness();
  const row = { provisional_id: 83, session_id: 48, worker_name: 'Synthetic worker',
    cover_type: 'CROSS_SITE_COVER', started_at: '2026-07-10T00:00:00Z', status: 'PENDING' };
  h.io.pendingRows = [row];
  await h.render();
  let view = await h.render();
  const original = h.find(view, 'DataRow');
  assert.match(original.props.subtitle, /^Cross-site cover · /);
  assert.equal(original.props.status, 'Pending');
  assert.equal(original.props.wrapText, true);
  assert.equal(original.props.statusBelow, true);
  original.props.onPress();
  assert.deepEqual(h.io.navigations, ['/attendance/reviews/83']);

  const refresh = deferred();
  h.io.pendingReplies.push(refresh);
  h.find(view, 'ParityPage').props.onRefresh();
  view = await h.render();
  assert.equal(h.find(view, 'ParityPage').props.loading, true);
  assert.ok(!view.some(n => n.type === 'EmptyState' || n.type === 'DataRow' || n.type === 'MetricGrid'));
  refresh.reject(new Error('Private response details'));
  await h.engine.settle();
  view = await h.render();
  assert.equal(h.find(view, 'ParityPage').props.error, 'Try again to check the attendance reviews for this pharmacy.');
  assert.ok(!view.some(n => n.type === 'EmptyState' || n.type === 'DataRow' || n.type === 'MetricGrid'));

  h.io.pendingRows = [];
  h.find(view, 'ParityPage').props.onRetry();
  await h.render(); view = await h.render();
  const empty = h.find(view, 'EmptyState');
  assert.equal(empty.props.title, 'No attendance to review');
  assert.equal(h.find(view, 'ParityPage').props.error, '');
  empty.props.onAction();
  assert.deepEqual(h.io.navigations, ['/attendance/reviews/83', '/attendance']);
  assert.deepEqual(h.io.pending, [11, 11, 11]);
  assert.deepEqual([...h.io.timeline, ...h.io.approve, ...h.io.reject, ...h.io.correct], []);
});

test('attendance review queue names denied access plainly and keeps a working exit without any manager read', async () => {
  const h = screenHarness();
  h.env.pharmacy = 12;
  await h.render();
  const view = await h.render();
  assert.match(h.find(view, 'ParityPage').props.subtitle, /Only people who manage the roster/);
  const button = h.find(view, 'Button');
  assert.equal(button.props.children, 'Back to attendance');
  button.props.onPress();
  assert.deepEqual(h.io.navigations, ['/attendance']);
  assert.deepEqual([...h.io.pending, ...h.io.timeline, ...h.io.approve, ...h.io.reject], []);
});

test('R Grace region coverage is scoped to A, and account changes cannot retain A reads', async () => {
  const h = screenHarness();
  h.env.user = { id: 18, role: 'REGION_ADMIN', memberships: [{
    organization_id: 4, role: 'REGION_ADMIN', admin_level: 'ROSTER_MANAGER',
    capabilities: ['MANAGE_ROSTER'], pharmacies: [{ id: 11 }],
    organization_pharmacies: [{ id: 11 }, { id: 12 }],
  }] };
  await h.render(); await h.render();
  assert.ok(h.io.pending.includes(11));
  h.env.pharmacy = 12; h.io.pending.length = 0;
  await h.render(); await h.render();
  assert.deepEqual(h.io.pending, []);
  h.engine.unmount(); h.env.user = { id: 77, role: 'OWNER', memberships: [{ pharmacy_id: 19, role: 'OWNER' }] };
  h.env.pharmacy = 11;
  await h.render(); await h.render();
  assert.deepEqual(h.io.pending, []);
});

for (const [name, role] of [['Omar', 'PHARMACIST'], ['Ali', 'OTHER_STAFF'], ['Mia', 'OTHER_STAFF'], ['Jack', 'OTHER_STAFF'], ['Sara', 'PHARMACIST']]) {
test('R ' + name + ' correction opens the own timesheet for verified shift context, never a freehand event write', async () => {
  const h = screenHarness();
  h.env.screen = 'correction';
  h.env.user = { id: 91, role, admin_assignments: [] };
  h.env.params = { timesheetId: '31', sessionId: '78' };
  let tree = await h.render(); tree = await h.render();
  const entry = tree.find(node => node.type === 'DataRow' && node.props.title === 'A');
  assert.ok(entry); entry.props.onPress(); await h.engine.settle();
  assert.equal(h.io.missing.length, 0);
  assert.equal(h.io.correct.length, 0);
  assert.equal(h.io.comments.length, 0);
  assert.deepEqual(h.io.navigations, ['/my-hours/31']);
  assert.equal(tree.some(n => n.type === 'Field' && /ID/.test(n.props.label || '')), false);
});
}

test('C Zoe cannot request correction for a timesheet she does not own', async () => {
  const h = screenHarness();
  h.env.screen = 'correction'; h.env.user = { id: 99, role: 'EXPLORER' };
  h.api.workforce.getMyHours = async () => [];
  h.env.params = { timesheetId: '31' };
  let tree = await h.render(); tree = await h.render();
  assert.equal(tree.some(n => n.type === 'DataRow' && n.props.onPress), false);
  assert.deepEqual(h.io.comments, []);
  assert.deepEqual(h.io.navigations, []);
  assert.ok(tree.some(n => n.type === 'EmptyState' && n.props.title === 'No timesheets available'));
  assert.equal(tree.some(n => n.type === 'Section' && n.props.title === 'Your timesheets'), false);
});

test('worker correction shows a failed read instead of an empty list and retries the same read only', async () => {
  const h = screenHarness();
  h.env.screen = 'correction';
  h.env.user = { id: 61, role: 'OTHER_STAFF' };
  const originalRead = h.api.workforce.getMyHours;
  const retry = deferred();
  let reads = 0;
  h.api.workforce.getMyHours = async () => {
    if (++reads === 1) throw new Error('Internal transport details');
    await retry.promise;
    return originalRead();
  };
  let tree = await h.render(); tree = await h.render();
  const page = h.find(tree, 'ParityPage');
  assert.equal(page.props.error, 'Try again to load your timesheets.');
  assert.equal(tree.some(n => n.type === 'EmptyState' || n.type === 'Section'), false);
  assert.equal(typeof page.props.onRetry, 'function');
  page.props.onRetry();
  tree = await h.render();
  assert.equal(h.find(tree, 'ParityPage').props.loading, true);
  assert.equal(tree.some(n => n.type === 'EmptyState' || n.type === 'Section'), false);
  retry.resolve();
  await h.engine.settle();
  tree = await h.render();
  assert.equal(h.find(tree, 'ParityPage').props.error, '');
  const rows = tree.filter(n => n.type === 'DataRow');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props.title, 'A');
  assert.equal(rows[0].props.wrapText, true);
  assert.equal(rows[0].props.subtitle.includes('2026-07-10'), true);
  rows[0].props.onPress();
  assert.equal(reads, 2);
  assert.deepEqual(h.io.navigations, ['/my-hours/31']);
  assert.deepEqual([...h.io.timeline, ...h.io.correct, ...h.io.missing, ...h.io.comments], []);
});

test('worker correction does not treat a malformed timesheet response as a successful empty list', async () => {
  const h = screenHarness();
  h.env.screen = 'correction';
  h.env.user = { id: 61, role: 'PHARMACIST' };
  h.api.workforce.getMyHours = async () => ({ data: null });
  await h.render();
  const tree = await h.render();
  assert.equal(h.find(tree, 'ParityPage').props.error, 'Try again to load your timesheets.');
  assert.equal(tree.some(n => n.type === 'EmptyState' || n.type === 'Section'), false);
});

test('worker kiosk status keeps PIN care separate from manager device controls', async () => {
  const h = screenHarness();
  h.env.screen = 'kiosk-status';
  h.env.user = { id: 61, role: 'OTHER_STAFF' };
  let devices = 0;
  h.api.attendance.getManagerKioskDevices = async () => { devices++; return []; };
  h.api.attendance.getPinPharmacies = async () => ({ pharmacies: [
    { id: 13, name: 'Community Pharmacy on the Hill', has_pin: true },
    { id: 14, name: 'Early Shift Pharmacy', has_pin: false },
  ] });
  await h.render(); const tree = await h.render();
  assert.equal(h.find(tree, 'ParityPage').props.title, 'Your attendance PINs');
  assert.equal(tree.some(n => n.props?.title === 'Registered kiosk devices' || n.props?.title === 'Device lifecycle'), false);
  const rows = tree.filter(n => n.type === 'DataRow');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(n => n.props.status), ['Ready','Set up PIN']);
  for (const row of rows) {
    assert.equal(row.props.wrapText, true);
    assert.equal(row.props.statusBelow, true);
    row.props.onPress();
  }
  assert.equal(devices, 0);
  assert.deepEqual(h.io.navigations, ['/attendance-pin','/attendance-pin']);
});

test('worker kiosk status failure is not an empty membership claim, and retry is read only', async () => {
  const h = screenHarness();
  h.env.screen = 'kiosk-status';
  h.env.user = { id: 61, role: 'PHARMACIST' };
  const retry = deferred();
  let reads = 0;
  h.api.attendance.getPinPharmacies = async () => {
    if (++reads === 1) return { pharmacies: null };
    return retry.promise;
  };
  await h.render(); let tree = await h.render();
  const failed = h.find(tree, 'ParityPage');
  assert.equal(failed.props.error, 'Try again to check your pharmacy PINs.');
  assert.equal(tree.some(n => n.type === 'EmptyState' || n.type === 'DataRow'), false);
  failed.props.onRetry();
  tree = await h.render();
  assert.equal(h.find(tree, 'ParityPage').props.loading, true);
  assert.equal(tree.some(n => n.type === 'EmptyState'), false);
  retry.resolve({ pharmacies: [] });
  await h.engine.settle(); tree = await h.render();
  const empty = tree.find(n => n.type === 'EmptyState');
  assert.equal(empty.props.title, 'No pharmacies for PIN setup');
  assert.equal(empty.props.actionLabel, 'View pending invitations');
  empty.props.onAction();
  assert.deepEqual(h.io.navigations, ['/admin-invitations']);
  assert.equal(reads, 2);
  assert.deepEqual([...h.io.correct,...h.io.workerActions], []);
});

test('R manager correction refuses a freehand unknown event rather than using device timezone', async () => {
  const h = screenHarness();
  h.env.user = { id: 11, role: 'OWNER', memberships: [{ pharmacy_id: 11, role: 'OWNER' }] };
  h.env.screen = 'correction';
  h.env.params = { eventId: '22', sessionId: '78' };
  let tree = await h.render(); tree = await h.render();
  h.find(tree, 'Field', 'Corrected date/time').props.onChangeText('2026-07-10T09:00');
  h.find(tree, 'Field', 'Reason').props.onChangeText('Verify Perth wall time');
  tree = await h.render();
  const submit = tree.find(node => node.type === 'Button' && /Save correction/.test(
    String(node.props.children)));
  assert.ok(submit);
  await submit.props.onPress(); await h.engine.settle();
  assert.equal(h.io.correct.length, 1);
  assert.deepEqual(h.io.correct[0], [22, '2026-07-10T01:00:00.000Z', 'Verify Perth wall time']);
});

test('R roster-only admin has actionable Attendance approvals and Roster entries', () => {
  const current = { staff: false, roster: true };
  const callbacks = [];
  const react = { useCallback: f => f, useMemo: f => f() };
  react.default = react;
  const layout = load('app/admin/_layout.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-router': { useRouter: () => ({ push: url => callbacks.push(url),
      canGoBack: () => false, replace() {} }), usePathname: () => '/admin/more' },
    'react-native': { StyleSheet: { create: x => x }, View: 'View' },
    'react-native-paper': { Text: 'Text' },
    'lucide-react-native': new Proxy({}, { get: (_obj, key) => String(key) }),
    '@/context/AuthContext': { useAuth: () => ({
      user: { role: 'PHARMACIST', id: 11 }, isLoading: false,
      hasCapability: cap => cap === 'MANAGE_STAFF' ? current.staff : current.roster,
    }) },
    '@/context/AdminWorkspaceContext': { AdminWorkspaceProvider: 'Provider',
      useAdminWorkspace: () => ({ activePharmacyId: 11, isLoading: false }) },
    '@/constants/tokens': { colors: { surfaceBg: 'white' } },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => null },
    '@/roles/shared/dashboard/dashboardScope': { usePersonaSwitch: () => ({
      roleLabel: 'Pharmacist', openRoleWorkspace() {},
    }) },
    '@/components/ui': { BrandLoader: 'BrandLoader' },
    '@/components/shell': { PersonaShell: 'PersonaShell' },
  });
  const child = layout.default().props.children;
  const shell = child.type(child.props);
  const visible = shell.props.more.flatMap(group => group.items.filter(item => !item.hidden));
  for (const label of ['Attendance approvals', 'Roster']) {
    const entry = visible.find(item => item.label === label);
    assert.ok(entry, 'roster-only admin needs ' + label);
    shell.props.navigate(entry.route);
    assert.equal(callbacks.at(-1), entry.route);
  }
  current.staff = true; current.roster = false;
  const staffOnly = child.type(child.props);
  const staffVisible = staffOnly.props.more.flatMap(group => group.items.filter(item => !item.hidden));
  assert.equal(staffVisible.some(item => item.label === 'Attendance approvals'), false);
});


const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
function approvedReview(h) {
  h.env.user = { id: 11, role: 'OWNER',
    memberships: [{ pharmacy_id: 11, role: 'OWNER' }] };
  h.env.pharmacy = 11;
  h.env.screen = 'review-decision';
  h.env.params = { id: '7', sessionId: '78' };
  h.io.pendingRows = [{ provisional_id: 7, session_id: 78,
    worker_name: 'Ali', worker_email: 'ali@example.test',
    cover_type: 'UNROSTERED_LOCAL', status: 'PENDING',
    started_at: '2026-07-10T00:00:00Z', ended_at: '2026-07-10T08:00:00Z' }];
}
async function reviewTree(h) { await h.render(); return await h.render(); }
const action = (tree, label) => {
  const button = tree.find(node => node.type === 'Button' &&
    String(node.props.children).includes(label));
  assert.ok(button, 'real review decision action ' + label);
  return button;
};

test('Expo manager review shows summary and chronology in the same pharmacy timezone, not the device clock', async () => {
  const effective = '2026-12-03T13:30:00Z';
  const original = '2026-12-03T11:15:00Z';
  const zones = ['Australia/Sydney', 'Australia/Brisbane'];
  const stamp = (value, timeZone) => new Intl.DateTimeFormat('en-AU', {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  }).format(new Date(value));
  assert.notEqual(stamp(effective, zones[0]), stamp(effective, zones[1]));
  for (const zone of zones) {
    const h = screenHarness();
    approvedReview(h);
    h.env.params = { id: '7' };
    h.io.pendingRows[0].started_at = original;
    h.io.pendingRows[0].ended_at = effective;
    const reply = deferred();
    h.io.timelineReplies.push(reply);
    await reviewTree(h);
    assert.deepEqual(h.io.timeline, [78]);
    reply.resolve({ session_id: 78, pharmacy_id: 11,
      pharmacy_timezone: zone, timeline: [
        { event_id: 22, event_type: 'CLOCK_IN', original_timestamp: original,
          effective_timestamp: effective, is_corrected: true },
        { event_id: 23, event_type: 'BREAK_START', break_kind: 'PAID',
          original_timestamp: original, is_corrected: false },
      ] });
    const tree = await reviewTree(h);
    assert.deepEqual(h.io.timeline, [78]);
    const corrected = tree.find(node => node.type === 'DataRow' && node.props.status === 'Corrected');
    const uncorrected = tree.find(node => node.type === 'DataRow' && node.props.status === 'Original');
    assert.equal(corrected.props.subtitle, stamp(effective, zone) + ' · corrected');
    assert.notEqual(corrected.props.subtitle, stamp(effective, 'UTC') + ' · corrected');
    assert.equal(uncorrected.props.subtitle, stamp(original, zone));
    const metrics = tree.find(node => node.type === 'MetricGrid').props.items;
    assert.equal(metrics.find(item => item.label === 'Started').value, stamp(original, zone));
    assert.equal(metrics.find(item => item.label === 'Ended').value, stamp(effective, zone));
    assert.match(uncorrected.props.title, /Paid/);
    corrected.props.onPress();
    assert.deepEqual(h.io.navigations, ['/attendance/corrections/new?eventId=22&sessionId=78']);
    assert.equal(h.io.correct.length, 0);
    h.engine.unmount();
  }
});

test('Expo manager review with missing zone or instant never falls back to the device and keeps open status', async () => {
  const effective = '2026-12-03T13:30:00Z';
  for (const [zone, value, expected, started, ended] of [
    [undefined, effective, 'Recorded time unavailable', effective, effective],
    ['Invalid/Zone', effective, 'Recorded time unavailable', effective, null],
    ['Australia/Sydney', '2026-12-03T13:30:00', 'Recorded time unavailable', null, null],
  ]) {
    const h = screenHarness();
    approvedReview(h);
    h.env.params = { id: '7' };
    h.io.pendingRows[0].started_at = started;
    h.io.pendingRows[0].ended_at = ended;
    const reply = deferred();
    h.io.timelineReplies.push(reply);
    await reviewTree(h);
    assert.deepEqual(h.io.timeline, [78]);
    reply.resolve({ session_id: 78, pharmacy_id: 11,
      pharmacy_timezone: zone, timeline: [{ event_id: 22, event_type: 'CLOCK_IN',
        effective_timestamp: value }] });
    const tree = await reviewTree(h);
    assert.deepEqual(h.io.timeline, [78]);
    const event = tree.find(node => node.type === 'DataRow' && node.props.status === 'Original');
    assert.equal(event.props.subtitle, expected);
    const metrics = tree.find(node => node.type === 'MetricGrid').props.items;
    assert.equal(metrics.find(item => item.label === 'Started').value, started ? expected : '—');
    assert.equal(metrics.find(item => item.label === 'Ended').value, ended ? expected : 'In progress');
    assert.equal(typeof event.props.onPress, 'function');
    h.engine.unmount();
  }
});

test('R: live pharmacy switch while A timeline is pending cannot load or reveal A data at B', async () => {
  const h = screenHarness();
  approvedReview(h);
  h.env.screen = 'review-detail';
  // The current scoped pending record, not supplied URL session metadata,
  // identifies which timeline to request.
  h.env.params = { id: '7', sessionId: '9000' };
  const old = deferred();
  h.io.timelineReplies.push(old);
  await reviewTree(h);
  assert.deepEqual(h.io.timeline, [78], 'A timeline must have started before switching');
  // No unmount: the actual mounted screen changes workspace to unauthorized B.
  h.env.pharmacy = 12;
  h.env.adminPharmacy = 12;
  let tree = await h.render();
  assert.deepEqual(h.io.pending, [11], 'the B branch must not contact manager endpoints');
  assert.deepEqual(h.io.timeline, [78], 'B must never start a manager timeline');
  assert.ok(tree.some(node => node.type === 'InfoNote' &&
    node.props.title === 'No attendance management access'), 'B displays scoped access denial');
  old.resolve({ session_id: 78, pharmacy_id: 11,
    pharmacy_timezone: 'Australia/Perth', timeline: [
      { event_id: 9001, event_type: 'CLOCK_IN', effective_timestamp: '2026-07-10T00:00:00Z' },
    ] });
  await h.engine.settle();
  tree = await h.render();
  assert.ok(!tree.some(node => node.type === 'DataRow' &&
    String(node.props.title).includes('CLOCK_IN')), 'late A event must not appear in B');
  assert.deepEqual(h.io.pending, [11]);
  h.env.pharmacy = 11; h.env.adminPharmacy = 11;
  h.env.screen = 'review-decision'; h.env.params = { id: '7', sessionId: '78' };
  await h.render(); tree = await h.render();
  assert.deepEqual(h.io.pending, [11, 11], 'switching back reloads A');
  action(tree, 'Approve & backfill'); action(tree, 'Reject');
  h.engine.unmount();
});

for (const [name, role, memberships, assignments] of [
  ['Ali', 'OTHER_STAFF', [{ pharmacy_id: 11, role: 'TECHNICIAN' }], []],
  ['Mia', 'OTHER_STAFF', [{ pharmacy_id: 11, role: 'ASSISTANT' }], []],
  ['Jack', 'OTHER_STAFF', [{ pharmacy_id: 11, role: 'INTERN' }], []],
  ['Zoe', 'EXPLORER', [], []],
]) {
  test('R: ' + name + ' does not acquire manager pending or timeline authority', async () => {
    const h = screenHarness();
    h.env.user = { id: 100 + name.length, role,
      memberships, admin_assignments: assignments };
    h.env.screen = 'review-detail';
    h.env.params = { id: '7', sessionId: '78' };
    await h.render();
    const tree = await h.render();
    assert.deepEqual(h.io.pending, []);
    assert.deepEqual(h.io.timeline, []);
    h.engine.unmount();
  });
  test('C: ' + name + ' has no manager decision buttons', async () => {
    const h = screenHarness();
    h.env.user = { id: 100 + name.length, role, memberships, admin_assignments: assignments };
    h.env.screen = 'review-detail'; h.env.params = { id: '7', sessionId: '78' };
    await h.render(); const tree = await h.render();
    assert.equal(tree.some(node => node.type === 'Button' &&
      /Approve & backfill|Reject/.test(String(node.props.children))), false,
      'worker and Explorer personas cannot render actionable manager decisions');
    h.engine.unmount();
  });
}
test('R: Sara communications-only delegate has no MANAGE_ROSTER access', async () => {
  const h = screenHarness();
  h.env.user = { id: 106, role: 'PHARMACIST', admin_assignments: [{
    pharmacy_id: 11, admin_level: 'COMMUNICATION_MANAGER',
    capabilities: ['MANAGE_COMMUNICATIONS'],
  }] };
  h.env.screen = 'review-detail';
  h.env.params = { id: '7', sessionId: '78' };
  await h.render();
  const tree = await h.render();
  assert.deepEqual(h.io.pending, [], 'a communications delegation cannot call manager pending');
  assert.deepEqual(h.io.timeline, [], 'a communications delegation cannot call manager timeline');
  assert.ok(tree.some(node => node.type === 'InfoNote' &&
    node.props.title === 'No attendance management access'));
  h.engine.unmount();
});

test('R: blank rejection is refused by real decision handler without a server call', async () => {
  const h = screenHarness();
  approvedReview(h);
  let tree = await reviewTree(h);
  const button = action(tree, 'Reject');
  assert.equal(button.props.disabled, true, 'blank reject reason blocks the action');
  button.props.onPress();
  await h.engine.settle();
  tree = await h.render();
  assert.deepEqual(h.io.reject, [], 'even a programmatic press cannot bypass blank-reason validation');
  assert.ok(tree.some(node => node.type === 'ParityPage' &&
    /rejection reason is required/i.test(String(node.props.error))),
    'render the rejection explanation');
  h.engine.unmount();
});

test('R: invalid date shows recoverable feedback', async () => {
  const h = screenHarness();
  h.env.user = { id: 11, role: 'OWNER',
    memberships: [{ pharmacy_id: 11, role: 'OWNER' }] };
  h.env.screen = 'correction';
  h.env.params = { eventId: '22', sessionId: '78' };
  let tree = await h.render(); tree = await h.render();
  h.find(tree, 'Field', 'Corrected date/time').props.onChangeText('2026-13-40T09:00');
  h.find(tree, 'Field', 'Reason').props.onChangeText('Confirmed offline correction');
  tree = await h.render();
  action(tree, 'Save correction').props.onPress();
  await h.engine.settle();
  tree = await h.render();
  assert.deepEqual(h.io.correct, [], 'invalid date cannot be converted or posted');
  assert.ok(tree.some(node => node.type === 'ParityPage' &&
    /valid pharmacy-local date/i.test(String(node.props.error))),
    'invalid date reports recoverable validation feedback');
  h.engine.unmount();
});

test('R: same-render double tap makes exactly one approve call and one navigation', async () => {
  const h = screenHarness();
  approvedReview(h);
  const pending = deferred();
  h.io.approveReply = pending;
  const tree = await reviewTree(h);
  const button = action(tree, 'Approve & backfill');
  button.props.onPress();
  button.props.onPress();
  assert.equal(h.io.approve.length, 1, 'synchronous mutex prevents two writes from same render');
  pending.resolve({ status: 'APPROVED' });
  await new Promise(setImmediate);
  await h.render();
  assert.deepEqual(h.io.navigations, ['/attendance/reviews']);
  h.engine.unmount();
});

for (const kind of ['approve', 'reject']) {
  test(`J07: confirmed ${kind} returns to the selected review queue without waiting on a redundant detail read`, async () => {
    const h = screenHarness();
    approvedReview(h);
    h.env.useRouteWrappers = true;
    // Submit through the actual decision wrapper, then mount the actual destination.
    const view = await reviewWithReason(h);
    const button = action(view, kind === 'approve' ? 'Approve & backfill' : 'Reject');
    const decision = deferred();
    h.io[`${kind}Reply`] = decision;
    button.props.onPress();
    assert.deepEqual(h.io[kind], [[7, 'Reviewed the recorded hours.']]);
    assert.deepEqual(h.io.navigations, [], 'a held result is not success');

    const queueRead = deferred();
    h.io.pendingReplies.push(queueRead);
    decision.resolve(kind === 'approve'
      ? { status: 'APPROVED', assignment_id: 100, shift_id: 101, slot_id: 102 }
      : { status: 'REJECTED', provisional_id: 7 });
    await new Promise(setImmediate);
    assert.deepEqual(h.io.navigations, ['/attendance/reviews']);
    assert.deepEqual(h.io.pending, [11], 'the mounted queue, not the old detail, owns its fresh read');
    button.props.onPress();
    assert.equal(h.io[kind].length, 1, 'a retained decision callback cannot resubmit');

    h.env.screen = 'reviews';
    h.env.params = {};
    await h.render();
    const loading = await h.render();
    assert.equal(loading.some(node => node.type === 'ParityPage' && node.props.loading), true);
    assert.equal(loading.some(node => node.type === 'DataRow'), false, 'a held queue has no stale rows');
    assert.deepEqual(h.io.pending, [11, 11]);
    queueRead.resolve([{ ...h.io.pendingRows[0], provisional_id: 8, session_id: 79, worker_name: 'Next pending worker' }]);
    await new Promise(setImmediate);
    const queue = await h.render();
    const next = queue.find(node => node.type === 'DataRow' && node.props.title === 'Next pending worker');
    assert.ok(next);
    next.props.onPress();
    assert.deepEqual(h.io.navigations, ['/attendance/reviews', '/attendance/reviews/8']);
    assert.deepEqual(h.io.timeline, [78]);
    assert.equal(h.io[kind].length, 1);
    h.engine.unmount();
  });
}

test('J07: an unexpected decision result keeps the current route and forces a readback', async () => {
  const h = screenHarness();
  approvedReview(h);
  const decision = deferred();
  h.io.approveReply = decision;
  const view = await reviewTree(h);
  action(view, 'Approve & backfill').props.onPress();
  decision.resolve({ status: 'UNKNOWN' });
  await new Promise(setImmediate);
  assert.deepEqual(h.io.pending, [11, 11]);
  assert.deepEqual(h.io.navigations, []);
  assert.match(JSON.stringify(await h.render()), /decision was not confirmed/i);
  assert.equal(h.io.approve.length, 1);
  h.engine.unmount();
});

test('an open unbooked locum session explains clock-out, blocks approval and retains a reasoned rejection', async () => {
  const h = screenHarness();
  approvedReview(h);
  h.io.pendingRows = h.io.pendingRows.map(row => ({ ...row, cover_type: 'UNBOOKED_LOCUM_COVER', ended_at: null }));
  let tree = await reviewTree(h);
  assert.match(JSON.stringify(tree), /worker needs to clock out before you can approve/i);
  const approve = action(tree, 'Approve & backfill');
  assert.equal(approve.props.disabled, true);
  approve.props.onPress();
  assert.equal(h.io.approve.length, 0);

  const note = tree.find(node => node.type === 'Field' && /rejection reason/i.test(node.props.label));
  note.props.onChangeText('Manager confirmed this was recorded at the wrong site.');
  tree = await h.render();
  assert.equal(action(tree, 'Reject').props.disabled, false);
  action(tree, 'Reject').props.onPress();
  assert.equal(h.io.reject.length, 1);
  await new Promise(setImmediate);
  h.engine.unmount();
});

test('a held approval tap cannot write while refresh is pending or after the same session reads open', async () => {
  const h = screenHarness();
  approvedReview(h);
  const start = h.io.pendingRows[0];
  const tree = await reviewTree(h);
  const held = action(tree, 'Approve & backfill');
  const refresh = tree.find(node => node.type === 'ParityPage').props.onRefresh;
  assert.equal(typeof refresh, 'function');
  h.io.pendingRows = [{ ...start, ended_at: null }];
  const pending = deferred();
  h.io.pendingReplies.push(pending);
  refresh();
  held.props.onPress();
  assert.equal(h.io.approve.length, 0);
  pending.resolve(h.io.pendingRows);
  await new Promise(setImmediate);
  const fresh = await h.render();
  held.props.onPress();
  assert.equal(h.io.approve.length, 0);
  assert.equal(action(fresh, 'Approve & backfill').props.disabled, true);
  h.io.pendingRows = [start];
  fresh.find(node => node.type === 'ParityPage').props.onRefresh();
  await new Promise(setImmediate);
  const closed = await h.render();
  held.props.onPress();
  assert.equal(h.io.approve.length, 0, 'A fresh closed read does not reinstate an old control');
  const approve = action(closed, 'Approve & backfill');
  assert.equal(approve.props.disabled, false);
  approve.props.onPress();
  assert.equal(h.io.approve.length, 1);
  await new Promise(setImmediate);
  h.engine.unmount();
});

async function reviewWithReason(h) {
  const tree = await reviewTree(h);
  tree.find(node => node.type === 'Field' && /rejection reason/i.test(node.props.label)).props.onChangeText('Reviewed the recorded hours.');
  return h.render();
}

test('held approval and rejection cannot adopt a replacement session for the same manager', async () => {
  const h = screenHarness();
  approvedReview(h);
  const view = await reviewWithReason(h);
  const oldApprove = action(view, 'Approve & backfill'), oldReject = action(view, 'Reject');
  assert.equal(oldReject.props.disabled, false);
  h.replaceSession(); // Same User and selected site, no render since replacement.
  oldApprove.props.onPress();
  await new Promise(setImmediate);
  oldReject.props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual([h.io.approve.length, h.io.reject.length, h.io.navigations.length], [0, 0, 0]);

  const current = await reviewWithReason(h);
  assert.equal(h.io.pending.length, 2, 'The same manager’s new session has an independent queue read');
  oldApprove.props.onPress();
  oldReject.props.onPress();
  assert.deepEqual([h.io.approve.length, h.io.reject.length], [0, 0]);
  action(current, 'Approve & backfill').props.onPress();
  assert.equal(h.io.approve.length, 1);
  await new Promise(setImmediate);
  h.engine.unmount();
});

test('retained stack blur clears held actions before render; refocus reads a new queue snapshot', async () => {
  const h = screenHarness();
  approvedReview(h);
  const view = await reviewWithReason(h);
  const oldApprove = action(view, 'Approve & backfill'), oldReject = action(view, 'Reject');
  const delayed = deferred();
  h.io.pendingReplies.push(delayed);
  view.find(node => node.type === 'ParityPage').props.onRefresh();
  h.setFocused(false); // A retained Expo route remains mounted.
  oldApprove.props.onPress();
  oldReject.props.onPress();
  assert.deepEqual([h.io.approve.length, h.io.reject.length], [0, 0]);
  delayed.resolve([{ ...h.io.pendingRows[0], worker_name: 'Stale read after blur' }]);
  await new Promise(setImmediate);

  h.io.pendingRows = [{ ...h.io.pendingRows[0], worker_name: 'Fresh after refocus' }];
  h.setFocused(true);
  const fresh = await reviewWithReason(h);
  assert.match(JSON.stringify(fresh), /Fresh after refocus/);
  assert.doesNotMatch(JSON.stringify(fresh), /Stale read after blur/);
  assert.equal(h.io.pending.length, 3);
  oldApprove.props.onPress();
  oldReject.props.onPress();
  assert.deepEqual([h.io.approve.length, h.io.reject.length], [0, 0]);
  action(fresh, 'Reject').props.onPress();
  assert.equal(h.io.reject.length, 1);
  await new Promise(setImmediate);
  h.engine.unmount();
});

test('a decision in flight keeps both actions locked across refocus until its outcome is reread', async () => {
  const h = screenHarness();
  approvedReview(h);
  const reply = deferred();
  h.io.approveReply = reply;
  const view = await reviewTree(h);
  action(view, 'Approve & backfill').props.onPress();
  assert.equal(h.io.approve.length, 1);
  h.setFocused(false);
  h.setFocused(true);
  const fresh = await reviewWithReason(h);
  const approve = action(fresh, 'Approve & backfill'), reject = action(fresh, 'Reject');
  assert.equal(approve.props.disabled, true);
  assert.equal(reject.props.disabled, true);
  approve.props.onPress();
  reject.props.onPress();
  assert.deepEqual([h.io.approve.length, h.io.reject.length], [1, 0]);

  const readback = deferred();
  h.io.pendingReplies.push(readback);
  reply.resolve({ status: 'APPROVED' });
  await new Promise(setImmediate);
  assert.equal(h.io.pending.length, 3, 'The active focus must reread after the decision settles');
  approve.props.onPress();
  reject.props.onPress();
  assert.deepEqual([h.io.approve.length, h.io.reject.length], [1, 0]);
  assert.deepEqual(h.io.navigations, []);
  readback.resolve([]);
  await new Promise(setImmediate);
  const settled = await reviewTree(h);
  assert.match(JSON.stringify(settled), /Attendance record not found/);
  assert.equal(settled.some(node => node.type === 'Button' && /Approve & backfill|Reject/.test(String(node.props.children))), false);
  assert.deepEqual(h.io.navigations, []);
  h.engine.unmount();
});

test('a failed decision from the previous focus only unlocks the current pending row after its readback', async () => {
  const h = screenHarness();
  approvedReview(h);
  const write = deferred();
  h.io.rejectReply = write;
  const old = await reviewWithReason(h);
  action(old, 'Reject').props.onPress();
  assert.equal(h.io.reject.length, 1);
  h.setFocused(false);
  h.setFocused(true);
  const fresh = await reviewWithReason(h);
  const held = action(fresh, 'Approve & backfill');
  assert.equal(held.props.disabled, true);
  const readback = deferred();
  h.io.pendingReplies.push(readback);
  write.reject(new Error('Result from the previous review.'));
  await new Promise(setImmediate);
  held.props.onPress();
  assert.deepEqual([h.io.pending.length, h.io.approve.length, h.io.reject.length], [3, 0, 1]);
  readback.resolve(h.io.pendingRows);
  await new Promise(setImmediate);
  const latest = await reviewTree(h);
  assert.doesNotMatch(JSON.stringify(latest), /Result from the previous review/);
  held.props.onPress();
  assert.equal(h.io.approve.length, 0);
  const current = action(latest, 'Approve & backfill');
  assert.equal(current.props.disabled, false);
  current.props.onPress();
  assert.equal(h.io.approve.length, 1);
  await new Promise(setImmediate);
  h.engine.unmount();
});

test('C: failed approval exposes reason and retry succeeds on same review', async () => {
  const h = screenHarness();
  approvedReview(h);
  const refused = deferred();
  h.io.approveReply = refused;
  let tree = await reviewTree(h);
  action(tree, 'Approve & backfill').props.onPress();
  refused.reject(new Error('Temporary network failure'));
  await new Promise(setImmediate);
  tree = await h.render();
  assert.ok(tree.some(node => node.type === 'ParityPage' &&
    /temporary network failure/i.test(String(node.props.error))),
    'server rejection remains visible without leaving review');
  assert.deepEqual(h.io.navigations, []);
  h.io.approveReply = null;
  action(tree, 'Approve & backfill').props.onPress();
  await new Promise(setImmediate);
  await h.render();
  assert.equal(h.io.approve.length, 2);
  assert.deepEqual(h.io.navigations, ['/attendance/reviews']);
  h.engine.unmount();
});

test('R: old-account approval completion cannot navigate the new account', async () => {
  const h = screenHarness();
  approvedReview(h);
  const pending = deferred();
  h.io.approveReply = pending;
  let tree = await reviewTree(h);
  action(tree, 'Approve & backfill').props.onPress();
  assert.equal(h.io.approve.length, 1, 'old receipt must actually be pending');
  // Simulate React removing the old keyed child at the account boundary.
  h.engine.unmount();
  h.env.user = { id: 88, role: 'OTHER_STAFF', memberships: [] };
  h.env.pharmacy = 12;
  tree = await h.render();
  pending.resolve({ status: 'APPROVED' });
  await new Promise(setImmediate);
  tree = await h.render();
  assert.deepEqual(h.io.navigations, [], 'previous account must not navigate the current shell');
  assert.deepEqual(h.io.pending, [11], 'previous account must not reload into the current shell');
  assert.ok(tree.some(node => node.type === 'InfoNote' &&
    node.props.title === 'No attendance management access'));
  h.engine.unmount();
});

test('an in-flight decision does not refresh or navigate a replacement session for the same manager', async () => {
  const h = screenHarness();
  approvedReview(h);
  const reply = deferred();
  h.io.approveReply = reply;
  action(await reviewTree(h), 'Approve & backfill').props.onPress();
  assert.equal(h.io.approve.length, 1);
  h.replaceSession();
  await reviewTree(h);
  reply.resolve({ status: 'APPROVED' });
  await new Promise(setImmediate);
  assert.deepEqual(h.io.pending, [11, 11], 'only the independent initial reads for the two sessions');
  assert.deepEqual(h.io.navigations, []);
  h.engine.unmount();
});

test('C: unmount invalidates an unresolved attendance timeline before a new scope mounts', async () => {
  const h = screenHarness();
  approvedReview(h);
  h.env.screen = 'review-detail';
  const old = deferred();
  h.io.timelineReplies.push(old);
  await reviewTree(h);
  assert.deepEqual(h.io.timeline, [78], 'original timeline must really be in flight');
  const disposed = h.engine.unmount();
  const content = disposed.find(fiber => fiber.slots[6]?.value === null && Array.isArray(fiber.slots[7]?.value));
  assert.ok(content, 'retain the disposed attendance content fiber');
  old.resolve({ session_id: 78, pharmacy_id: 11, pharmacy_timezone: 'Australia/Perth',
    timeline: [{ event_id: 9001, event_type: 'CLOCK_IN',
      effective_timestamp: '2026-07-10T00:00:00Z' }] });
  await h.engine.settle();
  assert.equal(content.slots[6].value, null, 'late response must not write to the disposed timeline');
  // Remount a distinct provisional record using its own, current queue row.
  h.env.params = { id: '8', sessionId: '78' };
  h.io.pendingRows = [{ ...h.io.pendingRows[0], provisional_id: 8, session_id: 79 }];
  const nodes = await reviewTree(h);
  assert.equal(nodes.some(node => node.type === 'DataRow' &&
    Number(node.props.key) === 9001), false,
    'no stale original event row may appear in the new session');
  assert.deepEqual(h.io.timeline, [78, 79],
    'the new session starts its own timeline and cannot inherit the former request');
  h.engine.unmount();
});

test('C: unresolved pending review proves no timeline read from untrusted URL metadata', async () => {
  const h = screenHarness();
  approvedReview(h);
  h.env.params = { id: '7', sessionId: '78' };
  const old = deferred();
  h.io.pendingReplies.push(old);
  let nodes = await reviewTree(h);
  assert.deepEqual(h.io.pending, [11], 'pending read must really be in flight');
  assert.deepEqual(h.io.timeline, [], 'a URL never identifies the timeline before the current queue');
  assert.ok(!nodes.some(node => node.type === 'Button' && node.props.children === 'Approve & backfill'));
  const disposed = h.engine.unmount();
  const content = disposed.find(fiber => fiber.slots[6]?.value === null && Array.isArray(fiber.slots[7]?.value));
  assert.ok(content, 'retain the disposed attendance content fiber');
  old.resolve(h.io.pendingRows);
  await h.engine.settle();
  assert.equal(content.slots[3].value.length, 0, 'late pending response must not write to disposed state');
  assert.deepEqual(h.io.timeline, [], 'late pending response must not start a timeline after unmount');
});

const activeWorkerClock={has_active_session:true,session_id:41,pharmacy_name:'Fixture pharmacy',started_at:'2030-10-12T23:00:00Z',is_on_break:false};
function workerClockHarness() {
  const h=screenHarness();h.env.screen='clock';h.env.pathname='/attendance/clock';
  return h;
}
async function settledClock(h) {
  await h.render();return h.render();
}
const workerButton=(nodes,label)=>nodes.find(node=>node.type==='Button'&&node.props.children===label);
const gpsLink=nodes=>nodes.find(node=>node.type==='ScreenLink'&&node.props.title==='Clock in or out with location');
function assertNoClockDirection(nodes) {
  assert.equal(nodes.some(node=>node.type==='MetricGrid'),false);
  assert.equal(nodes.some(node=>node.type==='Section'&&/^Scan to clock|Manual fallback|Breaks$/.test(node.props.title)),false);
  assert.equal(workerButton(nodes,'Open camera'),undefined);
  assert.equal(workerButton(nodes,'Clock in with token'),undefined);
  assert.equal(workerButton(nodes,'Clock out with token'),undefined);
  assert.equal(workerButton(nodes,'Paid break (10 min)'),undefined);
  assert.equal(nodes.some(node=>node.type==='Field'&&node.props.label==='Kiosk QR token'),false);
}

test('Expo clock distinguishes unreadable from idle, retries exactly one status GET and keeps the independently scoped GPS link', async()=>{
  const h=workerClockHarness(), request=deferred(), retry=deferred();
  h.io.workerReplies.push(request,retry);
  let nodes=await settledClock(h);
  assert.equal(h.find(nodes,'ParityPage').props.loading,true);assertNoClockDirection(nodes);
  request.reject(Object.assign(Error('Private API transport error'),{status:503}));
  nodes=await settledClock(h);
  assertNoClockDirection(nodes);
  assert.match(h.find(nodes,'ParityPage').props.error,/Could not check your current attendance status/);
  assert.doesNotMatch(h.find(nodes,'ParityPage').props.error,/Private API transport error/);
  gpsLink(nodes).props.onPress();assert.deepEqual(h.io.navigations,['/attendance/location']);
  const tryAgain=h.find(nodes,'ParityPage').props.onRetry;
  tryAgain();tryAgain();assert.equal(h.io.workerReads.length,2);
  nodes=await settledClock(h);assertNoClockDirection(nodes);
  retry.resolve(activeWorkerClock);
  nodes=await settledClock(h);
  assert.equal(h.find(nodes,'MetricGrid').props.items[0].value,'Clocked in');
  assert.ok(workerButton(nodes,'Open camera'));assert.ok(workerButton(nodes,'Clock out with token'));
  assert.ok(workerButton(nodes,'Paid break (10 min)'));
  assert.equal(h.find(nodes,'ParityPage').props.onRetry,undefined);
  assert.deepEqual(h.io.workerActions,[]);assert.deepEqual(h.io.cameraRequests,[]);
  h.engine.unmount();
});

test('Expo clock discards last verified direction on refocus, and old scanner and break callbacks cannot act',async()=>{
  const h=workerClockHarness(), pending=deferred();
  h.io.workerReplies.push(activeWorkerClock,pending);
  let nodes=await settledClock(h);
  const oldCamera=workerButton(nodes,'Open camera').props.onPress;
  const oldBreak=workerButton(nodes,'Paid break (10 min)').props.onPress;
  h.setFocused(false);h.setFocused(true);
  oldCamera();oldBreak();
  nodes=await settledClock(h);
  assertNoClockDirection(nodes);
  pending.reject(Error('Synthetic outage after focus'));
  nodes=await settledClock(h);
  assertNoClockDirection(nodes);
  oldCamera();oldBreak();
  assert.deepEqual(h.io.workerActions,[]);assert.deepEqual(h.io.cameraRequests,[]);
  h.find(nodes,'ParityPage').props.onRetry();
  nodes=await settledClock(h);
  assert.equal(h.find(nodes,'MetricGrid').props.items[0].value,'Not clocked in');
  assert.ok(workerButton(nodes,'Clock in with token'));
  oldCamera();oldBreak();
  assert.deepEqual(h.io.workerActions,[]);assert.deepEqual(h.io.cameraRequests,[]);
  assert.equal(h.io.workerReads.length,3);
  h.engine.unmount();
});

test('Expo clock malformed worker status and late signed-in responses cannot enable a direction',async()=>{
  const h=workerClockHarness(), previous=deferred();
  h.io.workerReplies.push(previous);
  await settledClock(h);
  h.replaceSession();
  let nodes=await settledClock(h);assertNoClockDirection(nodes);
  previous.resolve(activeWorkerClock);
  nodes=await settledClock(h);assertNoClockDirection(nodes);assert.equal(h.io.workerReads.length,1);
  h.io.workerReplies.push({has_active_session:true,session_id:null,is_on_break:false});
  h.env.identityGeneration=1;
  nodes=await settledClock(h);assertNoClockDirection(nodes);
  assert.match(h.find(nodes,'ParityPage').props.error,/Could not check your current attendance status/);
  h.find(nodes,'ParityPage').props.onRetry();
  nodes=await settledClock(h);
  assert.equal(h.find(nodes,'MetricGrid').props.items[0].value,'Not clocked in');
  assert.deepEqual(h.io.workerReads.map(row=>row.generation),[0,1,1]);
  h.engine.unmount();
});
