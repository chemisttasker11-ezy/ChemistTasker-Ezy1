const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, load, jsx } = require('./m4-notification-harness.cjs');

const timing = load('../shared-core/src/domains/shifts/remainingWork.ts', {});
const worker = load('roles/shared/dashboard/workerHomeLogic.ts', {});
const manager = load('roles/shared/dashboard/managerHomeLogic.ts', {});

const publishedRoster = (shifts = [], workerId = 41) => ({ worker_id: workerId, total_shifts: shifts.length, shifts });
const rosterRow = (changes = {}) => ({
  assignment_id: 3, pharmacy_id: 71, pharmacy_name: 'QLD Pharmacy', slot_date: '2026-12-12',
  request_timing: { timezone: 'Australia/Brisbane', starts_at: '2026-12-12T09:00:00+10:00', ends_at: '2026-12-12T17:00:00+10:00' },
  ...changes,
});

function fixture(role = 'PHARMACIST', now = '2026-12-11T20:30Z') {
  const FixedDate = class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } };
  const engine = createHookScheduler();
  const routes = [], rosterQueries = [], teamRosterQueries = [];
  const state = {
    scopeLoading: false, workspace: 'platform', pharmacyId: 71, response: { recommended_shifts: [] },
    failure: false, requests: 0, roster: publishedRoster(), booked: [], leave: [],
    status: { has_active_session: false }, awaiting: [], progress: 100,
  };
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
    '@chemisttasker/shared-core': { ...load('../shared-core/src/utils/slotDisplay.ts', {}),
      attendance: { getWorkerStatus: async () => state.status },
      ...timing,
      fetchMyConfirmedShifts: async () => state.booked, fetchShiftOffersService: async () => state.awaiting,
      fetchRosterWorkerAssignments: async query => { teamRosterQueries.push(query); return []; },
      rosterV2: { getWorkerRoster: async query => { rosterQueries.push(query); return state.roster; } },
      fetchWorkerShiftRequestsService: empty, getLeaveRequests: async () => state.leave, workforce: { getMyHours: empty },
      getOnboardingDetail: async () => ({ progress_percent: state.progress }),
    },
    '@/components/ui': { ContentState: 'ContentState', SectionCard: 'SectionCard', ViewAllLink: 'ViewAllLink' },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 41 } }) },
    '@/features/parity/statusTone': { statusToneFor: () => 'blue' },
    '@/roles/shared/shifts/WorkerBookedShifts': {},
    '@/roles/shared/shifts/utils/getShiftPharmacyName': { default: shift => shift.pharmacy_name, __esModule: true },
    './dashboardScope': {
      useScopedDashboard: () => ({
        fetchDashboard, isLoading: state.scopeLoading, workspace: state.workspace,
        selectedPharmacyId: state.workspace === 'internal' ? state.pharmacyId : null,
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
  return { routes, rosterQueries, teamRosterQueries, state, render, card };
}

for (const [role, persona] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff']]) {
  test(`${role}: My week follows pharmacy dates, including overnight work, and routes to the booking`, async () => {
    const h = fixture(role, '2026-12-11T15:30Z'); // 01:30 on 12 Dec in Brisbane
    const occurrence = (slotId, date, startTime, endTime) => ({ slotId, date, startTime, endTime, displayTimezone: 'Australia/Brisbane' });
    h.state.booked = [{ id: 22, pharmacyName: 'River Pharmacy', assignedOccurrences: [
      occurrence(1, '2026-12-11', '21:00', '02:00'),
      occurrence(2, '2026-12-18', '09:00', '17:00'),
      occurrence(3, '2026-12-19', '09:00', '17:00'),
    ] }];
    const nodes = await h.render();
    assert.ok(h.card(nodes, 'My week'));
    const rows = nodes.filter(n => n.type === 'ItemRow' && n.props.label === 'River Pharmacy');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].props.pill.label, 'On now');
    assert.match(rows[1].props.detail, /18 Dec/);
    rows[1].props.onPress();
    assert.deepEqual(h.routes, [`/${persona}/shifts/22`]);
  });

  test(`${role}: later booking stays in Next shift without an empty week`, async () => {
    const h = fixture(role);
    h.state.booked = [{ id: 22, pharmacyName: 'River Pharmacy', assignedOccurrences: [
      { slotId: 1, date: '2026-12-19', startTime: '09:00', endTime: '17:00', displayTimezone: 'Australia/Brisbane' },
    ] }];
    const nodes = await h.render();
    assert.equal(h.card(nodes, 'My week'), undefined);
    assert.match(nodes.find(n => n.type === 'WorkerNextAction').props.step.title, /River Pharmacy/);
    nodes.find(n => n.type === 'ViewAllLink' && n.props.children === 'Confirmed shifts').props.onPress();
    assert.deepEqual(h.routes, [`/${persona}/shifts?section=confirmed`]);
  });

  test(`${role}: empty Home recommendations have one direct public-board action, not a promise`, async () => {
    const h = fixture(role);
    const n = h.card(await h.render());
    assert.equal(n.props.action, undefined, 'do not repeat the empty action in the card heading');
    assert.equal(n.props.children.type, 'BlockNote');
    assert.equal(n.props.children.props.text, 'No matching shifts right now.');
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

test('recommendation uses the pharmacy wall date and time, including overnight, not the device date', async () => {
  const h = fixture('PHARMACIST', '2026-12-11T12:30Z');
  h.state.response = { recommended_shifts: [{
    id: 37, pharmacy_name: 'Sydney Pharmacy', date: '2026-12-12',
    start_time: '22:30:00', end_time: '06:00:00', start_datetime: '2026-12-12T11:30:00Z',
  }] };
  const row = h.card(await h.render()).props.children.props.children[0];
  assert.match(row.props.detail, /Sat, 12 Dec 2026 · 10:30 PM – 6:00 AM \(next day\)/);
});

test('Expo Worker Home uses scoped roster timing for its card and attendance shortcut', async () => {
  const overnight = rosterRow({ assignment_id: 8, slot_date: '2026-10-03', pharmacy_name: 'NSW Pharmacy',
    request_timing: { timezone: 'Australia/Sydney', starts_at: '2026-10-03T22:00:00+10:00', ends_at: '2026-10-04T06:00:00+11:00' } });
  const day = rosterRow();
  for (const [at, row, action, destination] of [
    ['2026-12-11T20:30Z', day, 'View shift', '/pharmacist/roster'],
    ['2026-12-11T21:00Z', day, 'Clock in', '/attendance/clock'],
    ['2026-10-03T16:00Z', overnight, 'Clock in', '/attendance/clock'],
  ]) {
    const h = fixture('PHARMACIST', at);
    h.state.workspace = 'internal';
    h.state.roster = publishedRoster([row]);
    const nodes = await h.render();
    const hero = nodes.find(node => node.type === 'WorkerNextAction');
    assert.deepEqual(Object.keys(h.rosterQueries[0]).sort(), ['end_date', 'start_date']);
    assert.ok(h.rosterQueries[0].start_date <= row.slot_date && h.rosterQueries[0].end_date >= row.slot_date);
    assert.deepEqual(h.teamRosterQueries, []);
    assert.equal(hero.props.step.action, action);
    assert.match(hero.props.step.body, /pharmacy time/);
    hero.props.step.onPress();
    assert.deepEqual(h.routes, [destination]);
  }
});

test('Expo Worker Home keeps My roster available without guessing timing from a template', async () => {
  const h = fixture();
  h.state.workspace = 'internal';
  h.state.roster = publishedRoster([rosterRow({ request_timing: null, start_time: '09:00', end_time: '17:00' })]);
  const nodes = await h.render();
  const note = nodes.find(node => node.type === 'BlockNote' && node.props.action === 'Open my roster');
  assert.match(note.props.text, /can’t verify the pharmacy time/);
  note.props.onAction();
  assert.deepEqual(h.routes, ['/pharmacist/roster']);
  assert.notEqual(nodes.find(node => node.type === 'WorkerNextAction').props.step.action, 'Clock in');
});

test('Expo Worker Home only shows the selected pharmacy’s published shifts and keeps the leave lookup', async () => {
  const h = fixture();
  h.state.workspace = 'internal';
  h.state.roster = publishedRoster([
    rosterRow(),
    rosterRow({ assignment_id: 4, pharmacy_id: 72, pharmacy_name: 'Other pharmacy' }),
    rosterRow({ assignment_id: 5, pharmacy_name: 'Released shift', cover_released_at: '2026-12-10T00:00Z' }),
  ]);
  h.state.leave = [{ id: 6, user: 41, leave_type: 'ANNUAL', status: 'APPROVED', slot_assignment: 3 }];
  const nodes = await h.render();
  const week = JSON.stringify(h.card(nodes, 'My week'));
  assert.match(week, /QLD Pharmacy/);
  assert.doesNotMatch(week, /Other pharmacy|Released shift/);
  const requests = JSON.stringify(h.card(nodes, 'Requests'));
  assert.match(requests, /QLD Pharmacy/);
  assert.doesNotMatch(requests, /Pharmacy not supplied/);

  h.state.pharmacyId = 72;
  const switched = JSON.stringify(h.card(await h.render(), 'My week'));
  assert.match(switched, /Other pharmacy/);
  assert.doesNotMatch(switched, /QLD Pharmacy/);
  assert.deepEqual(h.teamRosterQueries, []);
});

test('Expo Worker Home treats another worker’s response or malformed roster as unavailable, not empty', async () => {
  const h = fixture();
  h.state.workspace = 'internal';
  h.state.roster = publishedRoster([rosterRow()], 99);
  const failure = await h.render();
  const note = h.card(failure, 'My week').props.children;
  assert.equal(note.props.text, 'Your roster could not load.');
  assert.doesNotMatch(JSON.stringify(failure), /QLD Pharmacy/);

  h.state.roster = { worker_id: 41, total_shifts: 1, shifts: [] };
  await note.props.onAction();
  assert.equal(h.card(await h.render(), 'My week').props.children.props.text, 'Your roster could not load.');

  h.state.roster = publishedRoster();
  await h.card(await h.render(), 'My week').props.children.props.onAction();
  const recovered = await h.render();
  assert.equal(h.card(recovered, 'My week'), undefined);
  recovered.find(n => n.type === 'ViewAllLink' && n.props.children === 'My roster').props.onPress();
  assert.deepEqual(h.routes, ['/pharmacist/roster']);
});

test('Expo Worker Home still routes a genuine confirmed booking separately from personal roster work', async () => {
  const h = fixture();
  h.state.workspace = 'internal';
  h.state.roster = publishedRoster([rosterRow()]);
  h.state.booked = [{
    id: 22, pharmacyName: 'Locum Pharmacy',
    assignedOccurrences: [{ slotId: 12, date: '2026-12-12', startTime: '08:45', endTime: '16:00', displayTimezone: 'Australia/Brisbane' }],
  }];
  const nodes = await h.render();
  const hero = nodes.find(node => node.type === 'WorkerNextAction');
  assert.match(hero.props.step.title, /Locum Pharmacy/);
  assert.equal(hero.props.step.action, 'View shift');
  hero.props.step.onPress();
  assert.deepEqual(h.routes, ['/pharmacist/shifts/22']);
  assert.match(JSON.stringify(h.card(nodes, 'My week')), /QLD Pharmacy/);

  h.state.workspace = 'platform';
  const count = h.rosterQueries.length;
  const platformNodes = await h.render();
  const publicHero = platformNodes.find(node => node.type === 'WorkerNextAction');
  assert.match(publicHero.props.step.title, /Locum Pharmacy/);
  assert.equal(h.rosterQueries.length, count, 'platform Home never requests the roster');
  assert.deepEqual(h.teamRosterQueries, []);
});

test('Expo Worker Home distinguishes break from active shift clock-in and navigates to attendance clock', async () => {
  const hBreak = fixture();
  hBreak.state.status = {
    has_active_session: true,
    is_on_break: true,
    pharmacy_name: 'QLD Pharmacy',
    started_at: '2026-12-11T22:00:00Z',
  };
  const breakHero = (await hBreak.render()).find(node => node.type === 'WorkerNextAction');
  assert.equal(breakHero.props.step.key, 'clockedIn');
  assert.equal(breakHero.props.step.title, 'On break at QLD Pharmacy');
  assert.match(breakHero.props.step.body, /^Clocked in at \S+/);
  assert.doesNotMatch(breakHero.props.step.body, /Clock out|Since/i);
  assert.equal(breakHero.props.step.action, 'Open clock');
  breakHero.props.step.onPress();
  assert.deepEqual(hBreak.routes, ['/attendance/clock']);

  const hBreakNoTime = fixture();
  hBreakNoTime.state.status = { has_active_session: true, is_on_break: true, started_at: 'not-a-date' };
  const breakNoTimeHero = (await hBreakNoTime.render()).find(node => node.type === 'WorkerNextAction');
  assert.equal(breakNoTimeHero.props.step.title, 'On break');
  assert.equal(breakNoTimeHero.props.step.body, '');
  assert.equal(breakNoTimeHero.props.step.action, 'Open clock');

  const hActive = fixture();
  hActive.state.status = {
    has_active_session: true,
    is_on_break: false,
    pharmacy_name: 'QLD Pharmacy',
    started_at: '2026-12-11T22:00:00Z',
  };
  const activeHero = (await hActive.render()).find(node => node.type === 'WorkerNextAction');
  assert.equal(activeHero.props.step.key, 'clockedIn');
  assert.equal(activeHero.props.step.title, 'Clocked in at QLD Pharmacy');
  assert.match(activeHero.props.step.body, /^Clocked in at \S+/);
  assert.doesNotMatch(activeHero.props.step.body, /Clock out/i);
  assert.equal(activeHero.props.step.action, 'Clock out');
  activeHero.props.step.onPress();
  assert.deepEqual(hActive.routes, ['/attendance/clock']);
});

for (const [role, persona] of [['PHARMACIST', 'pharmacist'], ['OTHER_STAFF', 'otherstaff']]) {
  test(`${role}: private roster availability is distinct from publishing to pharmacies`, async () => {
    const h = fixture(role);
    h.state.workspace = 'internal';
    const privateHero = (await h.render()).find(node => node.type === 'WorkerNextAction');
    assert.equal(privateHero.props.step.key, 'availability');
    assert.equal(privateHero.props.step.action, 'Set availability');
    assert.match(privateHero.props.step.title, /when can you work/i);
    assert.match(privateHero.props.step.body, /manager/i);
    privateHero.props.step.onPress();

    h.state.workspace = 'platform';
    const publishHero = (await h.render()).find(node => node.type === 'WorkerNextAction');
    assert.equal(publishHero.props.step.key, 'publish');
    assert.equal(publishHero.props.step.action, 'Publish availability');
    assert.match(publishHero.props.step.title, /more shifts/i);
    assert.match(publishHero.props.step.body, /pharmacies/i);
    assert.notEqual(privateHero.props.step.title, publishHero.props.step.title);
    assert.notEqual(privateHero.props.step.body, publishHero.props.step.body);
    publishHero.props.step.onPress();

    assert.deepEqual(h.routes, [`/${persona}/availability`, `/${persona}/publish-availability`]);
  });
}
