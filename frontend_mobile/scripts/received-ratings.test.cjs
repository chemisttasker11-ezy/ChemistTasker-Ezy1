const test = require('node:test');
const assert = require('node:assert/strict');
const { createHookScheduler, createInbox, deferred, load, jsx } = require('./m4-notification-harness.cjs');
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : '';
const plain = value => JSON.parse(JSON.stringify(value));
const navigation = load('utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': load('roles/shared/shifts/shiftSurface.ts', {}),
  '@/features/explore/publicHubRoutes': load('features/explore/publicHubRoutes.ts', {}),
});
const resolve = navigation.resolveRatingNotificationRoute;
const payload = { kind: 'rating_received' };

test('rating notices map only canonical self or pharmacy receipts; malformed destinations cannot fall through', () => {
  for (const kind of ['rating_received', 'rating_updated', 'repeat_feedback_received']) {
    for (const base of ['', 'https://chemisttasker.com.au', 'https://www.chemisttasker.com.au']) {
      assert.equal(resolve({ actionUrl: base + '/dashboard/ratings', payload: { kind } }), '/ratings');
      assert.equal(resolve({ actionUrl: base + '/dashboard/ratings?pharmacy_id=7', payload: { kind } }), '/ratings?pharmacy_id=7');
    }
  }
  for (const url of [null, [], {}, '//chemisttasker.com.au/dashboard/ratings', 'https://evil.test/dashboard/ratings', '/dashboard/ratings?target_id=8',
    '/dashboard/ratings?pharmacy_id=1&pharmacy_id=2', '/dashboard/ratings?pharmacy_id=01', '/dashboard/ratings?pharmacy_id=0',
    '/dashboard/ratings?pharmacy_id=9007199254740992', '/dashboard/ratings#secret', '/dashboard/ratings?access_token=secret', '/dashboard/ratings ',
    'http://chemisttasker.com.au/dashboard/ratings', 'https://user:pass@chemisttasker.com.au/dashboard/ratings', '/dashboard/calendar?pharmacy_id=7']) {
    assert.equal(resolve({ actionUrl: url, payload }), null, String(url));
  }
  assert.equal(resolve({ actionUrl: '/dashboard/ratings?pharmacy_id=7', payload: { ...payload, pharmacy_id: 8 } }), null);
  assert.equal(resolve({ actionUrl: '/dashboard/calendar?pharmacy_id=7', payload: {} }), undefined);
});

test('actual native inbox opens a rating receipt and does not turn a malformed rating notice into calendar navigation', async () => {
  for (const [action_url, expected] of [['/dashboard/ratings?pharmacy_id=7', ['/ratings?pharmacy_id=7']], ['https://evil.test/dashboard/ratings?pharmacy_id=7', []]]) {
    const h = createInbox();
    h.scope.user = { id: 1001, role: 'OWNER' };
    h.waitFor(1, { results: [{ id: 701, title: 'Rating received', body: 'Review feedback', type: 'system', action_url, payload: { ...payload, pharmacy_id: 7 }, created_at: '2026-11-30T00:00:00Z', read_at: null }], next: null, count: 1 });
    await h.focus(); await h.press(701);
    assert.deepEqual(h.routes, expected);
    assert.equal(h.calls.filter(call => call[0] === 'POST').length, 1);
    h.unmount();
  }
});

function screen() {
  const engine = createHookScheduler(), calls = [], routes = [];
  const scope = { user: { id: 4, role: 'PHARMACIST', memberships: [] }, params: {}, session: 0 };
  const component = load('app/ratings.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS: 'ios' }, ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'Card.Content' }), Text: 'Text' },
    'expo-router': { useFocusEffect: engine.useFocusEffect, useLocalSearchParams: () => scope.params, useRouter: () => ({ replace: route => routes.push(route) }) },
    '@chemisttasker/shared-core': { fetchReceivedRatingsService: params => { const next = deferred(); calls.push({ params: plain(params), ...next }); return next.promise; } },
    '@/context/AuthContext': { useAuth: () => ({ user: scope.user }) },
    '@/components/RootPageHeader': { RootPageHeader: 'RootPageHeader' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Loading' },
    '@/utils/authSession': { getSessionGeneration: () => scope.session },
    '@/utils/mobilePersona': { getRoleHome: role => `/home/${role}` },
    '@/constants/tokens': { colors: { pageBg: 'white' }, space: { lg: 16, '3xl': 32 } },
  }).default;
  const settle = () => engine.settle(component);
  const press = async label => { const button = (await settle()).find(n => n.type === 'Button' && text(n) === label); assert.ok(button); assert.notEqual(button.props.disabled, true); button.props.onPress(); await engine.flush(); return settle(); };
  return { scope, calls, routes, settle, press, unmount: engine.unmount, blur: engine.blur, async focus() { await settle(); engine.focus(); await engine.flush(); return settle(); } };
}
const page = (targetId = 4, extra = {}) => ({ targetType: 'worker', targetId, count: 1, next: null, previous: null,
  summary: { average: 4, count: 1, wouldWorkAgainYes: 2, wouldWorkAgainNo: 0 },
  results: [{ id: 5, stars: 4, comment: 'Account-specific feedback', createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T01:00:00Z' }], ...extra });

test('actual native receipt uses current-self API, paginates, and clears private rows when refreshed authority is denied', async () => {
  const h = screen(); await h.focus();
  assert.deepEqual(h.calls[0].params, { page: 1 });
  h.calls[0].resolve(page(4, { next: 'https://ignored-server-next.test/' }));
  assert.match(text(await h.settle()), /Account-specific feedback/);
  await h.press('Next'); assert.deepEqual(h.calls[1].params, { page: 2 });
  h.calls[1].resolve(page(4, { previous: '/ignored', results: [{ id: 6, stars: 5, comment: 'Older feedback', updatedAt: '2026-11-20T00:00:00Z' }] }));
  assert.match(text(await h.settle()), /Older feedback/);
  await h.press('Refresh');
  assert.doesNotMatch(text(await h.settle()), /Older feedback/);
  h.calls[2].reject(Object.assign(Error('Denied'), { status: 403 }));
  assert.match(text(await h.settle()), /cannot view this pharmacy rating inbox\. If you think this is a mistake, contact the pharmacy’s owner or admin\./);
  assert.doesNotMatch(text(await h.settle()), /Older feedback|out of 5|support|Request access/i);
  await h.press('Back to my dashboard');
  assert.deepEqual(h.routes.at(-1), '/home/PHARMACIST');
  h.unmount();
});

test('actual native self receipt separates reviews, repeat counts and public-booking reliability', async () => {
  const h = screen();
  await h.focus();
  assert.deepEqual(h.calls[0].params, { page: 1 });
  const reliability = { completedBookings: 9, qualifyingIncidents: 3, warningActive: true };
  const summary = { ...page().summary, reliability };
  h.calls[0].resolve(page(4, { summary }));
  const rendered = await h.settle();
  assert.match(text(rendered), /4\.0 out of 5/);
  assert.match(text(rendered), /Would work together again:\s+2\s+yes ·\s+0\s+no/);
  const heading = rendered.find(node => node.type === 'Text' && text(node) === 'Public booking reliability');
  assert.equal(heading?.props.accessibilityRole, 'header');
  const lines = rendered.filter(node => node.type === 'Text').map(node => text(node).replace(/\s+/g, ' ').trim());
  assert.ok(lines.includes('9 completed shifts from job posts.'));
  assert.ok(lines.includes('3 incidents confirmed after review in the past 6 months.'));
  assert.match(text(rendered), /A reliability warning is active/);

  h.scope.user = { ...h.scope.user, id: 9 };
  assert.doesNotMatch(text(await h.settle()), /Public booking reliability|Account-specific feedback/);
  h.calls[1].resolve(page(9));
  assert.match(text(await h.settle()), /Would work together again:\s+2\s+yes ·\s+0\s+no/);
  assert.doesNotMatch(text(await h.settle()), /Public booking reliability/);

  h.scope.params = { pharmacy_id: '7' };
  await h.settle();
  assert.deepEqual(h.calls[2].params, { pharmacyId: 7, page: 1 });
  h.calls[2].resolve(page(7, { targetType: 'pharmacy', summary }));
  const pharmacy = text(await h.settle());
  assert.match(pharmacy, /Would work together again:\s+2\s+yes ·\s+0\s+no/);
  assert.doesNotMatch(pharmacy.replace(/\s+/g, ' '), /Public booking reliability|9 completed shifts from job posts/);
  h.unmount();
});

test('actual native pharmacy receipt rechecks scope changes and rejects another target or a late old account response', async () => {
  const h = screen(); h.scope.params = { pharmacy_id: '7' }; await h.focus();
  assert.deepEqual(h.calls[0].params, { pharmacyId: 7, page: 1 });
  h.scope.user = { id: 9, role: 'OWNER', memberships: [] }; await h.settle();
  h.calls[0].resolve(page(7, { targetType: 'pharmacy' })); await h.settle();
  assert.doesNotMatch(text(await h.settle()), /Account-specific feedback/);
  h.calls[1].resolve(page(8, { targetType: 'pharmacy' }));
  assert.match(text(await h.settle()), /could not be loaded/);
  assert.doesNotMatch(text(await h.settle()), /Account-specific feedback/);
  await h.press('Retry'); h.calls[2].resolve(page(7, { targetType: 'pharmacy' }));
  assert.match(text(await h.settle()), /Account-specific feedback/);
  h.scope.user = { ...h.scope.user, memberships: [{ pharmacy_id: 7, is_active: false }] }; await h.settle();
  assert.equal(h.calls.length, 4);
  assert.doesNotMatch(text(await h.settle()), /Account-specific feedback/);
  h.unmount(); h.calls[3].resolve(page(7, { targetType: 'pharmacy' }));
});

test('invalid native pharmacy parameters do not issue a receipt request', async () => {
  for (const id of [['7', '8'], '0', '01', 'NaN', '9007199254740992']) {
    const h = screen(); h.scope.params = { pharmacy_id: id };
    assert.match(text(await h.focus()), /Choose a valid/);
    assert.equal(h.calls.length, 0); h.unmount();
  }
});

function pushGate(options = {}) {
  const engine = createHookScheduler();
  const state = { user: options.signedOut ? null : { id: 4 }, session: 0, routes: [], pending: [], requests: [], listeners: [], removed: 0, last: options.last || null, cleared: 0, reads: 0 };
  const router = { push: value => state.routes.push(value) };
  const registry = { requestNavigation: callback => {
    if (!options.defer) { callback(); return Promise.resolve(true); }
    const next = deferred(); state.pending.push({ callback, ...next }); return next.promise;
  } };
  const component = load('features/ratings/RatingNotificationGate.tsx', {
    react: engine.react,
    'expo-notifications': {
      addNotificationResponseReceivedListener: callback => { state.listeners.push(callback); return { remove: () => state.removed++ }; },
      getLastNotificationResponse: () => { state.reads++; return state.last; },
      clearLastNotificationResponse: () => { state.cleared++; state.last = null; },
    },
    'expo-router': { useRouter: () => router },
    '@chemisttasker/shared-core': { getAlertById: id => { const next = deferred(); state.requests.push({ id, ...next }); return next.promise; } },
    '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/roles/shared/forms/UnsavedChangesRegistryProvider': { useUnsavedChangesRegistry: () => registry },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
    '@/utils/notificationNavigation': navigation,
  }).default;
  return { state, settle: () => engine.settle(component), unmount: engine.unmount };
}
const response = (id = 901, action = '/dashboard/ratings') => ({ notification: { request: { content: { data: { ...payload, notification_id: id, action_url: action } } } } });
const ownedAlert = (id = 901, action = '/dashboard/ratings') => ({ id, payload, action_url: action });

test('cold-start rating response waits for restored authentication, verifies ownership and deduplicates the live event', async () => {
  const h = pushGate({ signedOut: true, last: response() }); await h.settle();
  assert.equal(h.state.listeners.length, 0); assert.equal(h.state.reads, 0);
  h.state.user = { id: 4 }; await h.settle();
  assert.equal(h.state.requests.length, 1); assert.equal(h.state.requests[0].id, 901);
  h.state.listeners[0](response()); await h.settle();
  assert.equal(h.state.requests.length, 1); assert.deepEqual(h.state.routes, []);
  h.state.requests[0].resolve(ownedAlert()); await h.settle();
  assert.deepEqual(h.state.routes, ['/ratings']); assert.equal(h.state.cleared, 1);
  h.state.listeners[0](response()); await h.settle();
  assert.equal(h.state.requests.length, 1); assert.equal(h.state.routes.length, 1);
  h.unmount();
});

test('retained rating from another account cannot navigate; a late previous-account detail response is ignored', async () => {
  const h = pushGate({ last: response() }); await h.settle();
  h.state.user = { id: 9 }; await h.settle();
  assert.equal(h.state.requests.length, 2);
  h.state.requests[0].resolve(ownedAlert());
  h.state.requests[1].reject(Object.assign(Error('Not found'), { status: 404 })); await h.settle();
  assert.deepEqual(h.state.routes, []); assert.equal(h.state.cleared, 0);
  h.unmount();
});

test('root rating push listener fences delayed unsaved navigation and allows a cancelled request to be retried', async () => {
  const h = pushGate({ defer: true }); await h.settle();
  h.state.listeners[0](response()); h.state.requests[0].resolve(ownedAlert()); await h.settle();
  assert.equal(h.state.pending.length, 1);
  h.state.pending[0].resolve(false); await h.settle();
  h.state.listeners[0](response()); assert.equal(h.state.requests.length, 2);
  h.state.requests[1].resolve(ownedAlert()); await h.settle();
  h.state.session++; await h.settle();
  h.state.pending[1].callback(); h.state.pending[1].resolve(true); await h.settle();
  assert.deepEqual(h.state.routes, []);
  h.state.listeners[0](response()); assert.equal(h.state.requests.length, 2);
  h.state.listeners[1](response(902, '/dashboard/ratings?pharmacy_id=7'));
  h.state.requests[2].resolve(ownedAlert(902, '/dashboard/ratings?pharmacy_id=7')); await h.settle();
  h.unmount(); h.state.pending[2].callback(); h.state.pending[2].resolve(true);
  assert.deepEqual(h.state.routes, []); assert.equal(h.state.removed, 2);
});

function reportScreen(rawId = '48') {
  const engine = createHookScheduler(), reads = [], posts = [], routes = [];
  const scope = { id: rawId, page: undefined, session: 0 };
  const component = load('features/ratings/ReportReceivedRatingScreen.tsx', {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-paper': { Button: 'Button', Card: Object.assign('Card', { Content: 'Card.Content' }), Text: 'Text', TextInput: 'TextInput' },
    'expo-router': { useLocalSearchParams: () => ({ id: scope.id, page: scope.page }), useRouter: () => ({ replace: route => routes.push(route) }) },
    '@chemisttasker/shared-core': {
      fetchReceivedRatingsService: query => { const pending = deferred(); reads.push({ query, ...pending }); return pending.promise; },
      reportRatingService: (id, reason) => { const pending = deferred(); posts.push({ id, reason, ...pending }); return pending.promise; },
    },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 7 }, isLoading: false }) },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Loading' },
    '@/utils/authSession': { getSessionGeneration: () => scope.session },
    '@/constants/tokens': { colors: { status: { red: {} } }, font: { outfit: {} }, radius: {}, space: {}, touch: { min: 44 } },
  }).default;
  return { scope, reads, posts, routes, settle: () => engine.settle(component), unmount: engine.unmount };
}
const ownedRating = { id: 48, stars: 4, rateeUserId: 7, direction: 'OWNER_TO_WORKER', comment: 'Fixture feedback' };
const reportPage = rating => ({ targetType: 'worker', targetId: 7, results: rating ? [rating] : [] });

test('rating report use requires a concrete rating received by this account', async () => {
  const invalid = reportScreen('4e1');
  let nodes = await invalid.settle();
  assert.deepEqual(invalid.reads, []);
  assert.ok(nodes.find(node => node.type === 'Button' && text(node) === 'Open rating history'));
  invalid.unmount();

  const report = reportScreen();
  await report.settle();
  report.reads[0].resolve(reportPage({ ...ownedRating, rateeUserId: 9 }));
  nodes = await report.settle();
  assert.doesNotMatch(text(nodes), /Fixture feedback/);
  assert.ok(!nodes.find(node => node.type === 'TextInput'));
  assert.deepEqual(report.posts, []);
  report.unmount();
});

test('report button suppresses duplicate taps and ignores a receipt from the previous link', async () => {
  const report = reportScreen();
  await report.settle();
  report.reads[0].resolve(reportPage(ownedRating));
  let nodes = await report.settle();
  const message = 'Please review this fixture';
  nodes.find(node => node.type === 'TextInput').props.onChangeText(message);
  nodes = await report.settle();
  const submit = nodes.find(node => node.type === 'Button' && text(node) === 'Send report');
  submit.props.onPress(); submit.props.onPress();
  assert.equal(report.posts.length, 1);
  assert.equal(report.posts[0].id, 48);
  assert.equal(report.posts[0].reason, message);
  report.scope.id = '49'; await report.settle();
  report.reads[1].resolve(reportPage({ ...ownedRating, id: 49 })); await report.settle();
  report.posts[0].resolve({ reference: 'RAT-5555' });
  nodes = await report.settle();
  assert.doesNotMatch(text(nodes), /RAT-5555/);
  assert.equal(nodes.find(node => node.type === 'TextInput').props.value, '');
  report.unmount();
});

test('a rating report opened from a later history page checks and returns to that same page', async () => {
  const report = reportScreen();
  report.scope.page = '2';
  await report.settle();
  assert.deepEqual(plain(report.reads[0].query), { page: 2 });
  report.reads[0].resolve(reportPage(ownedRating));
  const nodes = await report.settle();
  nodes.find(node => node.type === 'Button' && text(node) === 'Back to ratings').props.onPress();
  assert.deepEqual(plain(report.routes), [{ pathname: '/profile/ratings/history', params: { page: '2' } }]);
  assert.equal(report.posts.length, 0);
  report.unmount();
});
