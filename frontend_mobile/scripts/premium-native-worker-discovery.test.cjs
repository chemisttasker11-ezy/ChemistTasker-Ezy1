const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');

const timing = load('../shared-core/src/domains/shifts/remainingWork.ts', {});
const worker = load('roles/shared/dashboard/workerHomeLogic.ts', {});
const manager = load('roles/shared/dashboard/managerHomeLogic.ts', {});

function fixture(role = 'PHARMACIST', now = '2026-12-11T20:30Z') {
  const FixedDate = class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } };
  const engine = createHookScheduler();
  const routes = [], rosterQueries = [];
  const state = { scopeLoading: false, workspace: 'platform', response: { recommended_shifts: [] }, failure: false, requests: 0, roster: [] };
  const common = {
    react: engine.react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: style => style }, View: 'View' },
  };
  const design = load('constants/tokens.ts', common);
  const fetchDashboard = async () => {
    state.requests++;
    if (state.failure) throw new Error('Synthetic offline dashboard');
    return state.response;
  };
  const empty = async () => [];
  const WorkerHome = load('roles/shared/dashboard/WorkerHome.tsx', {
    ...common,
    'react-native-paper': { Button: 'PaperButton' },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }), useFocusEffect: effect => engine.react.useEffect(effect, [effect]) },
    '@/constants/tokens': design,
    '@/components/ui/DestinationSpot': { __esModule: true, default: 'DestinationSpot' },
    'lucide-react-native': new Proxy({}, { get: (_, name) => String(name) }),
    '@chemisttasker/shared-core': {
      attendance: { getWorkerStatus: async () => ({ has_active_session: false }) },
      ...timing,
      fetchMyConfirmedShifts: empty, fetchShiftOffersService: empty,
      fetchRosterWorkerAssignments: async (query) => { rosterQueries.push(query); return state.roster; },
      fetchWorkerShiftRequestsService: empty, getLeaveRequests: empty, workforce: { getMyHours: empty },
      getOnboardingDetail: async () => ({ progress_percent: 100 }),
    },
    '@/components/ui': { ContentState: 'ContentState', SectionCard: 'SectionCard', ViewAllLink: 'ViewAllLink' },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 41 } }) },
    '@/features/parity/statusTone': { statusToneFor: () => 'blue' },
    '@/roles/shared/shifts/WorkerBookedShifts': {},
    '@/roles/shared/shifts/utils/getShiftPharmacyName': { default: shift => shift.pharmacy_name, __esModule: true },
    './dashboardScope': {
      useScopedDashboard: () => ({
        fetchDashboard, isLoading: state.scopeLoading, workspace: state.workspace,
        selectedPharmacyId: state.workspace === 'internal' ? 71 : null,
      }),
    },
    './WorkerNextAction': { WorkerNextAction: 'WorkerNextAction' },
    './ManagerHome': {
      HomeScroll: 'HomeScroll', NextStepCard: 'NextStepCard', BlockLoading: 'BlockLoading',
      BlockNote: 'BlockNote', ItemRow: 'ItemRow', Rows: 'Rows',
    },
    './managerHomeLogic': manager,
    './workerHomeLogic': worker,
  }, { Date: FixedDate }).default;
  const render = () => engine.settle(() => jsx(WorkerHome, { role }));
  const card = (nodes, title = 'Shifts for you') => nodes.find(n => n.type === 'SectionCard' && n.props.title === title);
  return { routes, rosterQueries, state, render, card };
}

for (const [role, persona] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff']]) {
  test(`${role}: empty Home recommendations have one direct public-board action, not a promise`, async () => {
    const h = fixture(role);
    const n = h.card(await h.render());
    assert.equal(n.props.action, undefined, 'do not repeat the empty action in the card heading');
    assert.equal(n.props.children.type, 'BlockNote');
    assert.equal(n.props.children.props.text, 'No recommended shifts right now.');
    assert.equal(n.props.children.props.action, 'Browse public shifts');
    n.props.children.props.onAction();
    assert.deepEqual(h.routes, [`/${persona}/shifts?section=public`]);
  });
}

test('worker Home separates loading and unavailable recommendations from a verified empty list, then recovers on retry', async () => {
  const h = fixture();
  h.state.scopeLoading = true;
  assert.equal(h.card(await h.render()).props.children.type, 'BlockLoading');
  assert.equal(h.state.requests, 0);
  h.state.scopeLoading = false;
  h.state.failure = true;
  const failed = h.card(await h.render());
  assert.equal(failed.props.action, undefined);
  assert.equal(failed.props.children.props.children[0].props.text, 'Recommendations could not load.');
  assert.equal(failed.props.children.props.children[0].props.action, 'Try again');
  assert.equal(failed.props.children.props.children[1].props.action, 'Browse public shifts');
  h.state.failure = false;
  h.state.response = {};
  await failed.props.children.props.children[0].props.onAction();
  assert.equal(h.card(await h.render()).props.children.props.children[0].props.action, 'Try again', 'omitted recommendations are not a verified empty list');
  h.state.response = { recommended_shifts: [] };
  await h.card(await h.render()).props.children.props.children[0].props.onAction();
  assert.equal(h.card(await h.render()).props.children.props.action, 'Browse public shifts');
  assert.equal(h.state.requests, 3);
  assert.deepEqual(h.routes, []);
});

test('worker Home keeps the recommendation rows and guarded board context across workspace changes', async () => {
  const h = fixture();
  h.state.response = { recommended_shifts: [{ id: 37, pharmacy_name: 'Bay Pharmacy', reason: 'Matches availability' }] };
  const first = h.card(await h.render());
  assert.equal(first.props.action.props.children, 'Browse public shifts');
  first.props.action.props.onPress();
  const row = first.props.children.props.children[0];
  assert.equal(row.props.label, 'Bay Pharmacy');
  assert.equal(row.props.detail, 'Matches availability');
  row.props.onPress();
  assert.deepEqual(h.routes, ['/pharmacist/shifts?section=public', '/pharmacist/shifts/37']);
  h.state.workspace = 'internal';
  h.state.response = { recommended_shifts: [{ id: 72, pharmacy_name: 'Team Pharmacy' }] };
  const internal = await h.render();
  assert.equal(h.card(internal), undefined, 'internal workspace has no platform recommendations');
  const team = h.card(internal, 'Community matches');
  assert.equal(team.props.action.props.children, 'Browse community shifts');
  assert.equal(team.props.children.props.children[0].props.label, 'Team Pharmacy');
  team.props.action.props.onPress();
  assert.deepEqual(h.routes, ['/pharmacist/shifts?section=public', '/pharmacist/shifts/37', '/pharmacist/shifts?section=community']);
  h.state.response = { discoveryFallback: true, recommended_shifts: [{ id: 37, pharmacy_name: 'Bay Pharmacy' }] };
  h.state.workspace = 'platform';
  const fallback = h.card(await h.render());
  assert.equal(fallback.props.children.props.children[0].props.action, 'Try again');
  assert.doesNotMatch(JSON.stringify(fallback), /Bay Pharmacy/);
});

test('Expo Worker Home uses scoped roster timing for its card and attendance shortcut', async () => {
  const overnight = { id: 8, user: 41, slotDate: '2026-10-03', shiftDetail: { pharmacyName: 'NSW Pharmacy' },
    requestTiming: { timezone: 'Australia/Sydney', startsAt: '2026-10-03T22:00:00+10:00', endsAt: '2026-10-04T06:00:00+11:00' } };
  const day = { id: 3, user: 41, slotDate: '2026-12-12', shiftDetail: { pharmacyName: 'QLD Pharmacy' },
    requestTiming: { timezone: 'Australia/Brisbane', startsAt: '2026-12-12T09:00:00+10:00', endsAt: '2026-12-12T17:00:00+10:00' } };
  for (const [at, row, action, destination] of [
    ['2026-12-11T20:30Z', day, 'View shift', '/pharmacist/roster'],
    ['2026-12-11T21:00Z', day, 'Clock in', '/attendance/clock'],
    ['2026-10-03T16:00Z', overnight, 'Clock in', '/attendance/clock'],
  ]) {
    const h = fixture('PHARMACIST', at);
    h.state.workspace = 'internal';
    h.state.roster = [row];
    const nodes = await h.render();
    const hero = nodes.find(node => node.type === 'WorkerNextAction');
    assert.equal(h.rosterQueries[0].pharmacyId, 71);
    assert.ok(h.rosterQueries[0].startDate <= row.slotDate && h.rosterQueries[0].endDate >= row.slotDate);
    assert.equal(hero.props.step.action, action);
    assert.match(hero.props.step.body, /pharmacy time/);
    hero.props.step.onPress();
    assert.deepEqual(h.routes, [destination]);
  }
});

test('Expo Worker Home keeps My roster available without guessing timing from a template', async () => {
  const h = fixture();
  h.state.workspace = 'internal';
  h.state.roster = [{ id: 1, user: 41, slotDate: '2026-12-12', slotDetail: { startTime: '09:00', endTime: '17:00' } }];
  const nodes = await h.render();
  const note = nodes.find(node => node.type === 'BlockNote' && node.props.action === 'Open my roster');
  assert.match(note.props.text, /can’t verify the pharmacy time/);
  note.props.onAction();
  assert.deepEqual(h.routes, ['/pharmacist/roster']);
  assert.notEqual(nodes.find(node => node.type === 'WorkerNextAction').props.step.action, 'Clock in');
});
