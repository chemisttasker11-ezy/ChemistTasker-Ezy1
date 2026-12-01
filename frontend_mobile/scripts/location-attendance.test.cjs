const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? [node.props?.title, node.props?.body, node.props?.error, text(node.props?.children)].filter(Boolean).join(' ') : '';
const policy = { radius_m: 100, max_accuracy_m: 30, max_age_seconds: 60, challenge_max_age_seconds: 60 };
const assignment = { assignment_id: 8, shift_id: 2, slot_id: 3, work_date: '2026-12-01', pharmacy_id: 4,
  pharmacy_name: 'Synthetic Pharmacy', timezone: 'Australia/Brisbane', starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-01T08:00:00Z', available: true, code: null, detail: '' };
const fix = () => ({ coords: { latitude: -27.9, longitude: 153.3, accuracy: 10 }, timestamp: Date.now(), mocked: false });

function harness() {
  const hooks = createHookScheduler();
  hooks.focus();
  const state = { user: { id: 7, role: 'PHARMACIST' }, generation: 0, params: { assignment_id: '8' }, prompts: 0, permissionReads: 0, fixes: 0,
    calls: [], permission: true, readFix: async () => fix(), error: null,
    status: { enabled: true, code: null, detail: '', policy, assignments: [assignment], active_session: null, history: [] } };
  const location = { Accuracy: { High: 4 },
    getForegroundPermissionsAsync: async () => { state.permissionReads++; return { granted: state.permission }; },
    requestForegroundPermissionsAsync: async () => { state.prompts++; return { granted: state.permission }; },
    getCurrentPositionAsync: async options => { state.fixes++; assert.deepEqual(plain(options), { accuracy: 4 }); return state.readFix(); } };
  const capture = load('features/attendance/locationCapture.ts', { 'expo-location': location });
  const attendance = {
    getLocationStatus: async id => { state.calls.push(['status', id]); return plain(state.status); },
    createLocationChallenge: async data => { state.calls.push(['challenge', plain(data)]); return { challenge: 'signed-test-challenge', observed_session_id: data.observed_session_id ?? 9 }; },
    clockByLocation: async data => { state.calls.push(['clock', plain(data)]); if (state.error) throw state.error;
      state.status.active_session = data.action === 'CLOCK_IN' ? { has_active_session: true, session_id: 9, assignment_id: 8, pharmacy_id: 4, pharmacy_name: 'Synthetic Pharmacy', started_at: new Date().toISOString(), is_on_break: false } : null;
      return { status: data.action === 'CLOCK_IN' ? 'CLOCKED_IN' : 'CLOCKED_OUT', session_id: 9, pharmacy_id: 4, event_id: 11, replayed: false }; },
  };
  const native = { AppState: { currentState: 'active', addEventListener: (_event, listener) => { state.appListener = listener; return { remove: () => { state.appListener = null; } }; } }, Linking: { openSettings: async () => state.calls.push(['settings']) }, Platform: { OS: 'android' }, View: 'View' };
  const screen = load('features/attendance/LocationAttendanceScreen.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native,
    'react-native-paper': { Button: 'Button', Text: 'Text' }, 'expo-crypto': { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    'expo-router': { useFocusEffect: hooks.useFocusEffect, useLocalSearchParams: () => state.params, useRouter: () => ({ push: route => state.calls.push(['route', route]) }) },
    '@chemisttasker/shared-core': { attendance }, '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/utils/authSession': { getSessionGeneration: () => state.generation }, './locationCapture': capture,
    './displayTime': load('features/attendance/displayTime.ts', {}),
    '../parity/ParityUI': Object.fromEntries(['ActionButtons', 'DataRow', 'EmptyState', 'Field', 'InfoNote', 'ParityPage', 'ScreenLink', 'Section'].map(name => [name, name])),
    '../parity/utils': { dateLabel: value => value || '—', replaceUnderscore: value => String(value).replaceAll('_', ' ') },
  }).default;
  const settle = async () => { await new Promise(setImmediate); return hooks.settle(screen); };
  const button = async label => { const row = (await settle()).find(node => node.type === 'Button' && text(node) === label); assert.ok(row, label); return row; };
  const press = async label => { const row = await button(label); assert.notEqual(row.props.disabled, true, label); row.props.onPress(); return settle(); };
  return { state, attendance, native, capture, location, hooks, settle, button, press };
}

test('GPS screen loads own booking/history without location permission or an attendance write', async () => {
  const h = harness(), tree = await h.settle();
  assert.equal(h.state.prompts, 0); assert.deepEqual(h.state.calls, [['status', 8]]);
  assert.match(text(tree), /optional/); assert.match(text(tree), /invoicing/); assert.match(text(tree), /Synthetic Pharmacy/);
  assert.equal((await h.button('Clock in with location')).props.disabled, false); h.hooks.unmount();
});
test('actual clock action uses a fresh foreground fix and signed challenge in canonical request', async () => {
  const h = harness(); const tree = await h.press('Clock in with location');
  const request = h.state.calls.find(row => row[0] === 'clock')[1];
  assert.equal(h.state.prompts, 0); assert.equal(h.state.permissionReads, 1); assert.equal(h.state.fixes, 1);
  assert.equal(request.assignment_id, 8); assert.equal(request.action, 'CLOCK_IN'); assert.equal(request.challenge, 'signed-test-challenge');
  assert.equal(request.observed_session_id, 9); assert.equal(request.latitude, -27.9); assert.equal(request.pharmacy_id, undefined);
  assert.match(text(tree), /Clock-in recorded/); h.hooks.unmount();
});
test('uncertain network failure retries exact request without taking another fix or creating another challenge', async () => {
  const h = harness(); h.state.error = Error('Network unavailable'); await h.press('Clock in with location');
  assert.equal((await h.button('Refresh attendance')).props.disabled, true);
  h.state.error = null; await h.press('Retry attendance request');
  const sends = h.state.calls.filter(row => row[0] === 'clock'); assert.equal(sends.length, 2); assert.deepEqual(sends[0], sends[1]);
  assert.equal(h.state.fixes, 1); assert.equal(h.state.calls.filter(row => row[0] === 'challenge').length, 1); h.hooks.unmount();
});
test('rapid taps only send one attendance mutation', async () => {
  const h = harness(), wait = deferred(); h.state.readFix = () => wait.promise;
  const button = await h.button('Clock in with location'); button.props.onPress(); button.props.onPress();
  await h.settle(); assert.equal(h.state.prompts, 0); assert.equal(h.state.permissionReads, 1); wait.resolve(fix()); await h.settle();
  assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 1); h.hooks.unmount();
});
test('permission denial does not request a fix or mutate attendance', async () => {
  const h = harness(); h.state.permission = false; const tree = await h.press('Clock in with location');
  assert.match(text(tree), /permission was not granted/); assert.equal(h.state.prompts, 1); assert.equal(h.state.fixes, 0); assert.equal(h.state.calls.length, 1); h.hooks.unmount();
});
test('an already granted Android permission does not launch its background Activity before mocked-fix refusal', async () => {
  const h = harness();
  h.location.requestForegroundPermissionsAsync = async () => {
    h.state.prompts++;
    h.native.AppState.currentState = 'background'; h.state.appListener('background');
    h.native.AppState.currentState = 'active'; h.state.appListener('active');
    return { granted: true };
  };
  h.state.readFix = async () => ({ ...fix(), mocked: true });
  const tree = await h.press('Clock in with location');
  assert.equal(h.state.prompts, 0); assert.match(text(tree), /simulated location/);
  assert.equal(h.state.fixes, 1); assert.equal(h.state.calls.filter(row => row[0] !== 'status').length, 0); h.hooks.unmount();
});
test('a real Android permission background transition still requires a new explicit foreground tap', async () => {
  const h = harness(); h.state.permission = false;
  h.location.requestForegroundPermissionsAsync = async () => {
    h.state.prompts++; h.state.permission = true;
    h.native.AppState.currentState = 'background'; h.state.appListener('background');
    h.native.AppState.currentState = 'active'; h.state.appListener('active');
    return { granted: true };
  };
  const first = await h.press('Clock in with location');
  assert.match(text(first), /screen changed/); assert.equal(h.state.fixes, 0);
  assert.equal(h.state.calls.filter(row => row[0] !== 'status').length, 0);
  await h.press('Clock in with location'); assert.equal(h.state.prompts, 1); assert.equal(h.state.permissionReads, 2);
  assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 1); h.hooks.unmount();
});
test('changing account during the asynchronous permission read cannot request a permission or fix', async () => {
  const h = harness(), wait = deferred(); h.location.getForegroundPermissionsAsync = () => wait.promise;
  await h.press('Clock in with location'); h.state.generation++; wait.resolve({ granted: false }); await h.settle();
  assert.equal(h.state.prompts, 0); assert.equal(h.state.fixes, 0);
  assert.equal(h.state.calls.filter(row => row[0] !== 'status').length, 0); h.hooks.unmount();
});
for (const [label, mutate, expected] of [
  ['poor accuracy', value => { value.coords.accuracy = 300; }, /not accurate enough/],
  ['mocked GPS', value => { value.mocked = true; }, /simulated/],
  ['stale GPS', value => { value.timestamp -= 120000; }, /out of date/],
  ['invalid coordinates', value => { value.coords.latitude = 100; }, /usable location/],
]) test(`${label} is explained without a clock request`, async () => {
  const h = harness(); h.state.readFix = async () => { const value = fix(); mutate(value); return value; };
  const tree = await h.press('Clock in with location'); assert.match(text(tree), expected);
  assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 0); h.hooks.unmount();
});
test('account switching during location permission/fix cannot send the prior account request', async () => {
  const h = harness(), wait = deferred(); h.state.readFix = () => wait.promise;
  await h.press('Clock in with location'); h.state.user = { id: 99, role: 'PHARMACIST' }; h.state.generation++;
  await h.settle(); wait.resolve(fix()); await h.settle();
  assert.equal(h.state.calls.filter(row => row[0] === 'challenge' || row[0] === 'clock').length, 0); h.hooks.unmount();
});
test('server location rejection allows a fresh retry and explains outside-area recovery', async () => {
  const h = harness(); h.state.error = { status: 400, payload: { code: 'LOCATION_OUTSIDE_AREA' } };
  assert.match(text(await h.press('Clock in with location')), /outside the permitted pharmacy area/);
  h.state.error = null; await h.press('Clock in with location'); assert.equal(h.state.fixes, 2); h.hooks.unmount();
});
test('recent opposite action requires explicit confirmation and keeps the challenge session binding', async () => {
  const h = harness(); h.state.error = { status: 409, payload: { code: 'CONFIRM_OPPOSITE_ACTION', observed_session_id: 9 } };
  await h.press('Clock in with location'); h.state.error = null; await h.press('Confirm clock action');
  const sends = h.state.calls.filter(row => row[0] === 'clock'); assert.equal(sends.length, 2);
  assert.equal(sends[1][1].confirm_opposite, true); assert.equal(sends[1][1].observed_session_id, 9);
  assert.equal(sends[1][1].request_id, sends[0][1].request_id); assert.equal(h.state.fixes, 1); h.hooks.unmount();
});
test('unconfigured policy, unavailable coordinates and another session never open location capture', async () => {
  for (const scenario of ['policy', 'coordinates', 'session']) {
    const h = harness();
    if (scenario === 'policy') { h.state.status.enabled = false; h.state.status.policy = null; }
    if (scenario === 'coordinates') h.state.status.assignments = [{ ...assignment, available: false, code: 'PHARMACY_LOCATION_UNAVAILABLE' }];
    if (scenario === 'session') h.state.status.active_session = { has_active_session: true, assignment_id: 99, session_id: 2 };
    assert.equal((await h.button(scenario === 'session' ? 'Clock out with location' : 'Clock in with location')).props.disabled, true);
    assert.equal(h.state.prompts, 0); h.hooks.unmount();
  }
});
test('malformed assignment, Explorer and web cannot initialize location attendance', async () => {
  for (const scenario of ['assignment', 'explorer', 'web']) {
    const h = harness();
    if (scenario === 'assignment') h.state.params.assignment_id = ['8', '9'];
    if (scenario === 'explorer') h.state.user.role = 'EXPLORER';
    if (scenario === 'web') h.native.Platform.OS = 'web';
    await h.settle(); assert.equal(h.state.calls.length, 0); assert.equal(h.state.prompts, 0); h.hooks.unmount();
  }
});

test('leaving and returning during a GPS fix cannot resume the old clock action', async () => {
  const h = harness(), wait = deferred(); h.state.readFix = () => wait.promise;
  await h.press('Clock in with location'); h.hooks.blur(); h.hooks.focus(); wait.resolve(fix());
  const tree = await h.settle(); assert.equal(h.state.calls.filter(row => row[0] === 'challenge' || row[0] === 'clock').length, 0);
  assert.match(text(tree), /screen changed/); h.hooks.unmount();
});
test('leaving while a challenge is issued prevents the later attendance mutation', async () => {
  const h = harness(), wait = deferred(); h.attendance.createLocationChallenge = async data => { h.state.calls.push(['challenge', plain(data)]); return wait.promise; };
  await h.press('Clock in with location'); h.hooks.blur();
  wait.resolve({ challenge: 'late-challenge', observed_session_id: 9 }); await h.settle();
  assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 0); h.hooks.unmount();
});
test('already sent attendance retains the exact unknown request across route blur and return', async () => {
  const h = harness(), wait = deferred(); const send = h.attendance.clockByLocation;
  h.attendance.clockByLocation = async data => { h.state.calls.push(['uncertain', plain(data)]); return wait.promise; };
  await h.press('Clock in with location'); h.hooks.blur(); wait.reject(Error('network outcome unknown')); await h.settle(); h.hooks.focus();
  h.attendance.clockByLocation = send; await h.press('Retry attendance request');
  assert.deepEqual(h.state.calls.find(row => row[0] === 'uncertain')[1], h.state.calls.find(row => row[0] === 'clock')[1]); h.hooks.unmount();
});
test('pharmacy times stay in the accepted Queensland or New South Wales zone with explicit labels', () => {
  const { pharmacyTime } = load('features/attendance/displayTime.ts', {});
  const instant = '2026-12-01T00:00:00Z';
  assert.match(pharmacyTime(instant, 'Australia/Brisbane'), /10:00.*(?:AEST|GMT\+10)/);
  assert.match(pharmacyTime(instant, 'Australia/Sydney'), /11:00.*(?:AEDT|GMT\+11)/);
  assert.match(pharmacyTime(instant, 'invalid-zone'), /(?:UTC|GMT)/);
  assert.equal(pharmacyTime('invalid', 'Australia/Brisbane'), '—');
});

test('a confirmed request with an unknown result cannot be cancelled or lose its exact retry identity', async () => {
  const h = harness(); h.state.error = { status: 409, payload: { code: 'CONFIRM_OPPOSITE_ACTION' } };
  await h.press('Clock in with location'); const staleCancel = await h.button('Cancel action');
  h.state.error = Error('confirmation response lost'); await h.press('Confirm clock action');
  staleCancel.props.onPress(); const tree = await h.settle();
  assert.equal(tree.some(row => row.type === 'Button' && text(row) === 'Cancel action'), false);
  assert.equal((await h.button('Refresh attendance')).props.disabled, true);
  h.state.error = null; await h.press('Retry attendance request');
  const sends = h.state.calls.filter(row => row[0] === 'clock');
  assert.equal(sends.length, 3); assert.equal(sends[1][1].confirm_opposite, true); assert.deepEqual(sends[1], sends[2]); h.hooks.unmount();
});
test('rapid confirmation then retained cancellation cannot clear an in-flight request', async () => {
  const h = harness(); h.state.error = { status: 409, payload: { code: 'CONFIRM_OPPOSITE_ACTION' } };
  await h.press('Clock in with location'); const cancel = await h.button('Cancel action'), confirm = await h.button('Confirm clock action');
  const wait = deferred(); h.attendance.clockByLocation = async data => { h.state.calls.push(['confirm-pending', plain(data)]); return wait.promise; };
  confirm.props.onPress(); cancel.props.onPress(); await h.settle(); wait.reject(Error('lost')); await h.settle();
  assert.ok(await h.button('Retry attendance request')); assert.equal((await h.button('Refresh attendance')).props.disabled, true); h.hooks.unmount();
});

test('a retained confirmation handler cannot initiate another action after known cancellation', async () => {
  const h = harness(); h.state.error = { status: 409, payload: { code: 'CONFIRM_OPPOSITE_ACTION' } };
  await h.press('Clock in with location'); const stale = await h.button('Confirm clock action');
  await h.press('Cancel action'); h.state.error = null; stale.props.onPress(); await h.settle();
  assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 1); assert.equal(h.state.fixes, 1); h.hooks.unmount();
});

for (const stage of ['fix', 'challenge']) test(`background then foreground during ${stage} requires a new explicit clock tap`, async () => {
  const h = harness(), wait = deferred();
  if (stage === 'fix') h.state.readFix = () => wait.promise;
  else h.attendance.createLocationChallenge = async data => { h.state.calls.push(['challenge', plain(data)]); return wait.promise; };
  await h.press('Clock in with location');
  h.native.AppState.currentState = 'background'; h.state.appListener('background');
  h.native.AppState.currentState = 'active'; h.state.appListener('active');
  wait.resolve(stage === 'fix' ? fix() : { challenge: 'late-challenge', observed_session_id: 9 });
  await h.settle(); assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 0);
  if (stage === 'fix') assert.equal(h.state.calls.filter(row => row[0] === 'challenge').length, 0);
  h.hooks.unmount();
});
test('a foreground permission-sheet inactive cycle does not cancel the explicit action', async () => {
  const h = harness(), wait = deferred(); h.state.readFix = () => wait.promise;
  await h.press('Clock in with location'); h.native.AppState.currentState = 'inactive'; h.state.appListener('inactive');
  h.native.AppState.currentState = 'active'; h.state.appListener('active'); wait.resolve(fix());
  await h.settle(); assert.equal(h.state.calls.filter(row => row[0] === 'clock').length, 1); h.hooks.unmount();
});

test('malformed or mismatched success responses keep the existing request for confirmation', async () => {
  for (const response of [null, { status: 'CLOCKED_OUT', pharmacy_id: 4, session_id: 9, event_id: 11, replayed: false },
    { status: 'CLOCKED_IN', pharmacy_id: 99, session_id: 9, event_id: 11, replayed: false },
    { status: 'CLOCKED_IN', pharmacy_id: 4, session_id: 9, event_id: 0, replayed: false }]) {
    const h = harness(), original = h.attendance.clockByLocation;
    h.attendance.clockByLocation = async data => { h.state.calls.push(['invalid-response', plain(data)]); return response; };
    const tree = await h.press('Clock in with location'); assert.doesNotMatch(text(tree), /Clock-in recorded/);
    assert.equal((await h.button('Refresh attendance')).props.disabled, true);
    h.attendance.clockByLocation = original; await h.press('Retry attendance request');
    assert.deepEqual(h.state.calls.find(row => row[0] === 'invalid-response')[1], h.state.calls.find(row => row[0] === 'clock')[1]); h.hooks.unmount();
  }
});
