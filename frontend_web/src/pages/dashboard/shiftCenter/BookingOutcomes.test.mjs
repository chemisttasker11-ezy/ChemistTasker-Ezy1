import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, deferred, jsx } from '../../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const fixture = (key, outcome, extra = {}) => ({
  key, outcome, state: 'PRIVATE_INTERNAL_CODE', workDates: ['2026-12-04'],
  pharmacyName: null, workerName: null, caseId: null, ...extra,
});
const page = (results = [], next = null) => ({ results, next });
const caseId = '89369db1-aa69-4375-8bad-ec823647bc11';
const plain = tree => JSON.stringify(tree);
const buttons = tree => tree.filter(node => node.type === 'Button');
const press = (tree, label) => {
  const action = buttons(tree).find(node => node.props.children === label);
  assert.ok(action, label);
  assert.ok(!action.props.disabled);
  action.props.onClick();
};

function run(file, modules) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, URLSearchParams, window: { location: { reload() {} } },
    require(id) { assert.ok(id in modules, `${file}: ${id}`); return modules[id]; } }, { filename: file });
  return module.exports;
}

function mount(initial = {}) {
  const h = createHookScheduler();
  h.react.useLayoutEffect = h.react.useEffect;
  const state = { account: 11, generation: 1, site: null, canManage: true, adminSite: 31, activeAdminSite: 31,
    persona: 'staff', role: 'PHARMACIST', workspace: 'platform', search: '?workspace=platform', ...initial };
  const reads = [], shiftReads = [], nav = [], sessions = new Set();
  const session = {
    getSessionGeneration: () => state.generation,
    watchSession(fn) { sessions.add(fn); return () => sessions.delete(fn); },
  };
  const auth = { useAuth: () => ({ user: { id: state.account, role: state.role }, activePersona: state.persona,
    activeAdminPharmacyId: state.activeAdminSite, hasCapability: (_cap, id) => state.canManage && id === state.site }) };
  const router = {
    Link: 'RouterLink', useLocation: () => ({ pathname: state.pathname ?? '/dashboard/pharmacist/shifts/history', search: state.search }),
    useNavigate: () => path => {
      nav.push(path);
      const target = new URL(path, 'https://fixtures.invalid');
      state.pathname = target.pathname;
      state.search = target.search;
    },
  };
  const workspace = { useWorkspace: () => ({ selectedPharmacyId: state.site, workspace: state.workspace }) };
  const core = {
    fetchBookingHistoryOutcomes(options) { const req = deferred(); reads.push({ ...req, options: JSON.parse(JSON.stringify(options)), owner: state.account }); return req.promise; },
    fetchMyHistoryShifts() {
      if (!state.controlPastShifts) return Promise.resolve([]);
      const request = deferred();
      shiftReads.push({ ...request, search: state.search, owner: state.account });
      return request.promise;
    },
    fetchRatingsSummaryService: async () => ({ count: 0 }),
    fetchHistoryShifts: async () => [],
  };
  const mocks = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': new Proxy({}, { get: (_, key) => String(key) }), '@mui/utils': { visuallyHidden: {} },
    '@chemisttasker/shared-core': core, 'react-router-dom': router,
    '../../../contexts/AuthContext': auth, '../../../contexts/WorkspaceContext': workspace,
    '../../../../landing_next/shared/browser-session': session,
  };
  const panel = run('./BookingOutcomes.tsx', {
    ...mocks, '../../../features/cancellations/links': run('../../../features/cancellations/links.ts', {}),
    '../../../components/dashboard/DashboardContentState': { __esModule: true, default: 'Feedback' },
  });
  const sharedHost = { ...mocks, '../shiftCenter/BookingOutcomes': panel };
  const worker = run('../sidebar/MyHistoryShiftsPage.tsx', {
    ...sharedHost, '../../../components/ui/PageHeader': 'PageHeader',
    '../../../components/dashboard/DashboardContentState': 'Feedback',
    '../shiftCenter/StaffShiftCentreTabs': { STAFF_SECTION_COPY: { history: 'History' }, StaffShiftCentreTabs: 'StaffShiftCentreTabs' },
    '../shiftCenter/WorkerBookedShifts': { ACTION_ICONS: {}, PharmacyDetailsDialog: 'DetailsDialog', WorkerBookedShiftBoard: 'WorkerBoard' },
    '../shiftCenter/ShiftCentreParts': { RowAction: 'RowAction' },
  });
  const manager = run('../sidebar/HistoryShiftsPage.tsx', {
    ...sharedHost, '@mui/icons-material/Close': 'CloseIcon',
    '../../../constants/brandTheme': { BRAND_COLORS: new Proxy({}, { get: () => '#421CAD' }) },
    '../../../components/dashboard/DashboardContentState': 'Feedback',
    './OwnerAssignedShiftBoard': 'OwnerBoard',
    './ActiveShiftsPage/components/Dialogs/WorkerProfileDialog': { WorkerProfileDialog: 'WorkerProfileDialog' },
    '../../../features/ratings/PharmacyWorkerBlockControl': 'PharmacyWorkerBlockControl',
  });
  const admin = run('../admin/AdminHistoryShiftsPage.tsx', {
    ...mocks, '../../../contexts/AdminScopeContext': { useAdminScope: () => ({ pharmacyId: state.adminSite }) },
    '../sidebar/HistoryShiftsPage': manager,
  });
  const screens = { worker, manager, admin };
  return { state, reads, shiftReads, nav, h, render(screen = 'worker') { return h.settle(() => jsx(screens[screen].default, {})); },
    rotate() { state.generation++; for (const listener of sessions) listener('login', true); } };
}

test('bare Platform History for each worker offers deliberate canonical navigation before the account-wide GET', async () => {
  for (const [role, segment] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff']]) {
    const a = mount({ role, pathname: `/dashboard/${segment}/shifts/history`, search: '?ref=notice' });
    let tree = await a.render();
    const previous = buttons(tree).find(row => row.props.children === 'Show my booking outcomes');
    assert.ok(previous, 'normal bare History has a real discoverable action');
    assert.equal(a.reads.length, 0);
    a.state.search = '?workspace=internal&pharmacy_id=31';
    a.state.workspace = 'internal'; a.state.site = 31;
    tree = await a.render();
    assert.ok(!buttons(tree).some(row => row.props.children === 'Show my booking outcomes'));
    previous.props.onClick();
    assert.deepEqual(a.nav, []);
    assert.equal(a.reads.length, 0);
    a.state.search = '?ref=notice'; a.state.workspace = 'platform'; a.state.site = null;
    tree = await a.render();
    press(tree, 'Show my booking outcomes');
    assert.deepEqual(a.nav, [`/dashboard/${segment}/shifts/history?ref=notice&workspace=platform`]);
    await a.render();
    assert.deepEqual(a.reads.map(read => read.options), [{ side: 'worker' }]);
    a.reads[0].resolve(page());
    assert.match(plain(await a.render()), /No booking outcomes yet/);
    a.h.unmount();
  }
});

test('old or malformed bare History cannot use the optional account-wide action', async () => {
  const a = mount({ search: '' });
  const tree = await a.render();
  a.rotate();
  press(tree, 'Show my booking outcomes');
  assert.deepEqual(a.nav, []);
  for (const search of ['?workspace=', '?workspace=platform&workspace=platform', '?pharmacy_id=', '?pharmacy=31', '?pharmacyId=31']) {
    a.state.search = search;
    const current = await a.render();
    assert.ok(!buttons(current).some(row => row.props.children === 'Show my booking outcomes'));
  }
  assert.equal(a.reads.length, 0);
  a.h.unmount();
});

test('actual worker History only adds account-wide outcomes on explicit Platform History; labels and case links stay read-only', async () => {
  const a = mount({ workspace: 'internal', site: 31, search: '?workspace=internal&pharmacy_id=31' });
  let tree = await a.render();
  assert.equal(a.reads.length, 0);
  assert.match(plain(tree), /Booking outcomes across pharmacies aren’t shown/);
  a.state.workspace = 'platform'; a.state.site = null;
  await a.render();
  assert.equal(a.reads.length, 0, 'old site locator prevents a provisional Platform read');
  a.state.search = '?workspace=platform';
  tree = await a.render();
  assert.equal(a.reads.length, 1);
  assert.deepEqual(a.reads[0].options, { side: 'worker' });
  assert.match(plain(tree), /Loading booking outcomes/);
  a.reads[0].resolve(page([
    fixture('cancel', 'cancelled', { pharmacyName: 'Fictional Pharmacy', workerName: 'DON’T SHOW', caseId,
      workDates: ['2026-12-03', '2026-12-04'], reason: 'UNPROJECTED CANCELLATION EVIDENCE', amount: 'PRIVATE AMOUNT' }),
    fixture('expired', 'offer_expired', { caseId, pharmacyName: 'HIDE EXPIRED PHARMACY', workDates: ['not a date', '2026-02-30'] }),
    fixture('reported', 'no_show_reported'),
    fixture('confirmed', 'no_show_confirmed'),
    fixture('dismissed', 'no_show_dismissed', { caseId: '//unexpected.invalid' }),
    fixture('neutral', 'no_show_reviewed'),
  ]));
  tree = await a.render();
  assert.match(plain(tree), /Fictional Pharmacy · 3 Dec 2026, 4 Dec 2026/);
  for (const label of ['Booking cancelled', 'Offer expired · No booking confirmed', 'No-show reported', 'No-show confirmed', 'No-show report dismissed', 'No-show report reviewed', 'Work date unavailable']) assert.ok(plain(tree).includes(label), label);
  assert.doesNotMatch(plain(tree), /DON’T SHOW|PRIVATE_INTERNAL_CODE|unexpected\.invalid|HIDE EXPIRED PHARMACY|not a date|2026-02-30|UNPROJECTED CANCELLATION EVIDENCE|PRIVATE AMOUNT/);
  const actions = buttons(tree).filter(row => row.props.children === 'View case details');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].props.to, '/dashboard/booking-cancellations/' + caseId);
  assert.ok(tree.some(row => row.type === 'WorkerBoard'), 'existing finished-shift history remains mounted separately');
  a.rotate();
  let prevented = false;
  actions[0].props.onClick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  tree = await a.render();
  assert.doesNotMatch(plain(tree), /Fictional Pharmacy/);
  assert.match(plain(tree), /Your sign-in changed/);
  assert.equal(a.reads.length, 1, 'do not dispatch a read under a replacement session with old auth props');
  a.h.unmount();
});

test('actual manager History rejects unsettled site scope, ignores late past-site rows, and pages the exact same site', async () => {
  const a = mount({ role: 'OWNER', workspace: 'internal', site: 31, search: '?workspace=internal&pharmacy_id=32',
    pathname: '/dashboard/owner/shift-center/history' });
  await a.render('manager');
  assert.equal(a.reads.length, 0);
  a.state.search = '?workspace=internal&pharmacy_id=31';
  await a.render('manager');
  assert.deepEqual(a.reads[0].options, { side: 'pharmacy', pharmacyId: 31 });
  a.state.search = '?workspace=internal&pharmacy_id=32'; a.state.site = 32;
  await a.render('manager');
  a.reads[0].resolve(page([fixture('old', 'cancelled', { workerName: 'OLD SITE' })]));
  let tree = await a.render('manager');
  assert.doesNotMatch(plain(tree), /OLD SITE/);
  a.reads[1].resolve(page([fixture('current', 'cancelled', { workerName: 'CURRENT WORKER', pharmacyName: 'DO NOT REPEAT SITE', caseId })], 'opaque:2'));
  tree = await a.render('manager');
  assert.match(plain(tree), /CURRENT WORKER/);
  assert.doesNotMatch(plain(tree), /DO NOT REPEAT SITE/);
  assert.equal(buttons(tree).find(row => row.props.children === 'View case details').props.to, '/dashboard/booking-cancellations/' + caseId + '?pharmacy_id=32');
  press(tree, 'Load older outcomes'); press(tree, 'Load older outcomes');
  assert.equal(a.reads.length, 3);
  assert.deepEqual(a.reads[2].options, { side: 'pharmacy', pharmacyId: 32, cursor: 'opaque:2' });
  a.reads[2].reject(Error('Untrusted raw error'));
  tree = await a.render('manager');
  assert.match(plain(tree), /CURRENT WORKER/);
  assert.match(plain(tree), /couldn’t load older booking outcomes/);
  assert.doesNotMatch(plain(tree), /Untrusted raw error/);
  press(tree, 'Try again');
  a.reads[3].resolve(page([fixture('current', 'cancelled', { workerName: 'CURRENT WORKER' }), fixture('older', 'offer_expired')]));
  tree = await a.render('manager');
  assert.equal(tree.filter(row => row.type === 'ListItem').length, 2);
  assert.match(plain(tree), /No booking confirmed/);
  assert.ok(tree.some(row => row.type === 'OwnerBoard'));
  a.state.canManage = false;
  tree = await a.render('manager');
  assert.doesNotMatch(plain(tree), /CURRENT WORKER/);
  assert.equal(a.reads.length, 4);
  a.h.unmount();
});

test('manager History drops previously loaded private details when a later page denies access', async () => {
  const a = mount({ role: 'OWNER', workspace: 'internal', site: 31,
    search: '?workspace=internal&pharmacy_id=31', pathname: '/dashboard/owner/shifts/history' });
  await a.render('manager');
  a.reads[0].resolve(page([fixture('one', 'cancelled', { workerName: 'PRIVATE WORKER', caseId })], 'opaque:old-scope'));
  let tree = await a.render('manager');
  assert.match(plain(tree), /PRIVATE WORKER/);
  press(tree, 'Load older outcomes');
  a.reads[1].reject(Object.assign(Error('Untrusted denial'), { status: 403 }));
  tree = await a.render('manager');
  assert.doesNotMatch(plain(tree), /PRIVATE WORKER|View case details|Load older outcomes|Untrusted denial/);
  const feedback = tree.find(row => row.type === 'Feedback');
  assert.equal(feedback.props.kind, 'error');
  feedback.props.onAction();
  assert.deepEqual(a.reads[2].options, { side: 'pharmacy', pharmacyId: 31 });
  a.reads[2].resolve(page());
  assert.match(plain(await a.render('manager')), /No booking outcomes yet/);
  a.h.unmount();
});

test('delegated Admin must match the verified active assignment; empty, failure and replacement account stay distinct', async () => {
  const a = mount({ role: 'PHARMACIST', persona: 'admin', workspace: 'internal', site: 31,
    search: '', adminSite: 31, activeAdminSite: 32, pathname: '/dashboard/admin/31/shift-center/history' });
  await a.render('admin'); assert.equal(a.reads.length, 0);
  a.state.activeAdminSite = 31;
  await a.render('admin');
  a.reads[0].reject(Object.assign(Error('Hidden'), { status: 403 }));
  let tree = await a.render('admin');
  const feedback = tree.find(row => row.type === 'Feedback');
  assert.equal(feedback.props.kind, 'error');
  feedback.props.onAction();
  a.state.account = 22;
  await a.render('admin');
  a.reads[1].resolve(page([fixture('old', 'no_show_reported', { workerName: 'OLD ACCOUNT' })]));
  a.reads[2].resolve(page());
  tree = await a.render('admin');
  assert.match(plain(tree), /No booking outcomes yet/);
  assert.doesNotMatch(plain(tree), /OLD ACCOUNT|Hidden/);
  assert.deepEqual(a.reads.map(read => [read.owner, read.options]), [
    [11, { side: 'pharmacy', pharmacyId: 31 }],
    [11, { side: 'pharmacy', pharmacyId: 31 }],
    [22, { side: 'pharmacy', pharmacyId: 31 }],
  ]);
  a.h.unmount();
});

const pastShiftFailure = tree => tree.find(node => node.type === 'Feedback' && node.props.title === 'Couldn’t load your past shifts');
const workerBoard = tree => tree.find(node => node.type === 'WorkerBoard');

test('personal Platform History retries only its past-shift GET; success-empty is independent of booking outcomes', async () => {
  const a = mount({ controlPastShifts: true });
  assert.equal(workerBoard(await a.render()).props.loading, true);
  a.reads[0].resolve(page([fixture('expired', 'offer_expired')]));
  a.shiftReads[0].reject(new Error('503'));
  let tree = await a.render();
  assert.ok(pastShiftFailure(tree));
  assert.match(plain(tree), /Offer expired · No booking confirmed/);
  assert.equal(workerBoard(tree), undefined);
  const staleRetry = pastShiftFailure(tree).props.onAction;
  staleRetry();
  staleRetry();
  tree = await a.render();
  assert.equal(workerBoard(tree).props.loading, true);
  assert.equal(a.reads.length, 1, 'the independent worker Outcomes GET was not repeated');
  assert.deepEqual(a.shiftReads.map(read => [read.owner, read.search]), [[11, '?workspace=platform'], [11, '?workspace=platform']]);
  a.shiftReads[1].resolve([]);
  tree = await a.render();
  assert.equal(workerBoard(tree).props.loading, false);
  assert.equal(workerBoard(tree).props.shifts.length, 0);
  assert.equal(pastShiftFailure(tree), undefined);
  assert.match(plain(tree), /Offer expired · No booking confirmed/);
  a.h.unmount();
});

test('past-shift retry and data cannot cross changed route scope, even if it returns to the same URL', async () => {
  const a = mount({ controlPastShifts: true });
  await a.render();
  a.shiftReads[0].reject(new Error('503'));
  const retry = pastShiftFailure(await a.render()).props.onAction;
  retry();
  await a.render();
  a.state.search = '?workspace=internal&pharmacy_id=31';
  a.state.workspace = 'internal'; a.state.site = 31;
  await a.render();
  a.state.search = '?workspace=platform';
  a.state.workspace = 'platform'; a.state.site = null;
  await a.render();
  const reads = a.shiftReads.length;
  retry();
  a.shiftReads[1].resolve([{ id: 500, pharmacyDetail: { name: 'STALE CARD' } }]);
  a.shiftReads[2].reject(new Error('STALE SCOPE ERROR'));
  let tree = await a.render();
  assert.equal(a.shiftReads.length, reads);
  assert.equal(workerBoard(tree).props.loading, true);
  assert.doesNotMatch(plain(tree), /STALE CARD|STALE SCOPE ERROR|Couldn’t load your past shifts/);
  a.shiftReads.at(-1).resolve([{ id: 501, pharmacyDetail: { name: 'CURRENT CARD' } }]);
  tree = await a.render();
  assert.equal(workerBoard(tree).props.shifts[0].id, 501);
  a.h.unmount();
});

test('past-shift retry fails closed across account or session invalidation', async () => {
  const a = mount({ controlPastShifts: true });
  await a.render();
  a.shiftReads[0].reject(new Error('503'));
  const retry = pastShiftFailure(await a.render()).props.onAction;
  retry();
  await a.render();
  a.rotate();
  retry();
  a.shiftReads[1].resolve([{ id: 500, pharmacyDetail: { name: 'PREVIOUS SIGN-IN CARD' } }]);
  const tree = await a.render();
  assert.equal(a.shiftReads.length, 2);
  assert.ok(tree.some(node => node.type === 'Feedback' && node.props.title === 'Your sign-in changed'));
  assert.equal(pastShiftFailure(tree), undefined);
  assert.doesNotMatch(plain(tree), /PREVIOUS SIGN-IN CARD/);
  a.h.unmount();
});
