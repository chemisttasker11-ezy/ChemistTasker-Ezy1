const test = require('node:test');
const assert = require('node:assert/strict');
const { createInbox, deferred } = require('./m4-notification-harness.cjs');

const notice = (id, opts = {}) => ({
  id, type: opts.type || 'message', title: opts.title || 'Notification ' + id,
  body: opts.body || 'A new task is available',
  created_at: '2026-11-07T01:00:00Z',
  read_at: opts.unread ? null : '2026-11-07T01:10:00Z',
  payload: opts.payload || {}, action_url: opts.actionUrl || '',
});
const page = (records, next = null) => ({
  count: records.length + (next ? 20 : 0),
  next: next ? 'https://api.example.test/api/v1/notifications/?page=' + next : null,
  previous: null, results: records,
});
const twenty = (start = 1) => Array.from({ length: 20 }, (_, i) => notice(start + i));

test('C malformed list results preserve rows and show retryable errors', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(), 2)); await h.focus();
  const badFirst = deferred(); h.waitFor(1, badFirst);
  await h.refresh();
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  badFirst.resolve({ results: null, next: null }); await h.flush();
  let nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), twenty().map(r => r.id));
  assert.match(h.readError(nodes), /Unexpected notifications response/);
  assert.equal(h.list().props.refreshControl.props.refreshing, false);
  h.waitFor(1, page(twenty(), 2)); nodes = await h.refresh();
  assert.doesNotMatch(h.readError(nodes), /Unexpected notifications response/);
  const badOlder = deferred(); h.waitFor(2, badOlder);
  await h.loadOlder(); badOlder.resolve({ results: {}, next: null }); await h.flush();
  nodes = await h.settle();
  assert.equal(h.rows(nodes).length, 20);
  assert.match(h.readError(nodes), /Unexpected notifications response/);
  assert.match(h.readError(nodes), /Retry older notifications/);
  h.waitFor(2, page([notice(21)])); nodes = await h.loadOlder();
  assert.equal(h.rows(nodes).length, 21);
  assert.doesNotMatch(h.readError(nodes), /Unexpected notifications response/);
  h.unmount();
});

test('C denied admin capability falls back to the account role on notification tap', async () => {
  const h = createInbox();
  h.scope.pathname = '/admin/notifications';
  const response = deferred(); h.waitFor(1, response);
  await h.focus(); response.resolve(page([notice(1, { actionUrl: '/dashboard/calendar?date=2026-11-07' })]));
  await h.flush(); let nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), [1]);
  nodes = await h.press(1);
  assert.equal(h.routes.at(-1), '/pharmacist/calendar?date=2026-11-07');
  assert.equal(h.rows(nodes)[0].id, 1);
  h.unmount();
});

test('C old account refresh completion leaves new account refresh pending', async () => {
  const h = createInbox();
  h.waitFor(1, page([notice(1)])); await h.focus();
  const oldRefresh = deferred(); h.waitFor(1, oldRefresh); await h.refresh();
  h.waitFor(1, page([notice(200)]));
  h.scope.user = { id: 2002, role: 'PHARMACIST' };
  let nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), [200]);
  const newRefresh = deferred(); h.waitFor(1, newRefresh); await h.refresh();
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  oldRefresh.resolve(page([notice(50)])); await h.flush(); nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), [200]);
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  newRefresh.resolve(page([notice(201)])); await h.flush(); nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), [201]);
  assert.equal(h.list().props.refreshControl.props.refreshing, false);
  h.unmount();
});

test('R same_account_refocus_failure_keeps_rows and retry obtains updated same-account data', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(), 2));
  let nodes = await h.focus();
  assert.equal(h.rows(nodes).length, 20);
  h.waitFor(1, Error('Network unavailable'));
  nodes = await h.refocus();
  assert.equal(h.rows(nodes).length, 20, 'same-user refocus must never erase loaded rows');
  assert.match(h.readError(nodes), /Network unavailable|Could not load notifications/i);
  assert.equal(h.rows(nodes)[0].id, 1);
  h.waitFor(1, page(twenty(100), null));
  nodes = await h.refresh();
  assert.deepEqual(Array.from(h.rows(nodes), row => row.id), twenty(100).map(row => row.id));
  assert.equal(h.readError(nodes).includes('Network unavailable'), false);
  h.unmount();
});

test('C account_change_clears_before_network and old page1 completion cannot cross identities', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(1)));
  await h.focus();
  const previousRequest = deferred();
  h.waitFor(1, previousRequest);
  await h.refresh();
  const nextRequest = deferred();
  h.waitFor(1, nextRequest);
  h.scope.user = { id: 2002, role: 'EXPLORER' };
  let nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes)), [], 'new account must never show previous account rows');
  previousRequest.resolve(page(twenty(50)));
  await h.flush();
  nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes)), [], 'stale page must not restore old data');
  nextRequest.resolve(page([notice(8001)]));
  await h.flush();
  nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), row => row.id), [8001]);
  h.scope.user = null;
  nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes)), [], 'signout clears all private list rows');
  const networkCount = h.calls.filter(([method]) => method === 'GET').length;
  await h.settle();
  assert.equal(h.calls.filter(([method]) => method === 'GET').length, networkCount,
    'signed-out screen must not make an authenticated request');
  h.unmount();
});

for (const outcome of ['resolve', 'reject']) {
  test('R individual_receipt_after_account_switch_is_ignored (' + outcome + ')', async () => {
    const h = createInbox();
    h.waitFor(1, page([notice(101, { unread: true })]));
    let nodes = await h.focus();
    assert.equal(h.rows(nodes)[0].readAt, null);
    const late = deferred();
    h.waitForMark(late);
    await h.press(101, true);
    h.waitFor(1, page([notice(7001)]));
    h.scope.user = { id: 2003, role: 'OTHER_STAFF' };
    nodes = await h.settle();
    assert.equal(h.rows(nodes).some(row => row.id === 101), false);
    if (outcome === 'resolve') late.resolve({ marked: 1, unread: 0 });
    else late.reject(Error('Stale receipt refused'));
    await h.flush();
    nodes = await h.settle();
    assert.deepEqual(Array.from(h.rows(nodes), row => row.id), [7001]);
    assert.equal(h.events.length, 0, 'a previous-account receipt must not emit a badge update');
    assert.equal(h.readError(nodes).includes('Stale receipt refused'), false);
    h.unmount();
  });
}

test('C failed current receipt stays unread, successful retry marks and emits once', async () => {
  const h = createInbox();
  h.waitFor(1, page([notice(45, { unread: true })]));
  let nodes = await h.focus();
  assert.equal(h.rows(nodes)[0].readAt, null);
  h.waitForMark(Error('Still offline'));
  nodes = await h.press(45, true);
  assert.equal(h.rows(nodes)[0].readAt, null);
  assert.match(h.readError(nodes), /Still offline|read status/i);
  assert.equal(h.events.length, 0);
  h.waitForMark({ marked: 1, unread: 0 });
  nodes = await h.press(45, true);
  assert.ok(h.rows(nodes)[0].readAt, 'read_at only after server confirms');
  assert.equal(h.events.length, 1);
  assert.equal(h.calls.filter(([method, ids]) => method === 'POST' && ids.length === 0).length, 0,
    'never submit empty IDs: server treats this as mark-all');
  h.unmount();
});

test('C full page2 de-duplication, failed page2 retry and retained read receipt', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(1).map(n => ({ ...n, read_at: null })), 2));
  let nodes = await h.focus();
  assert.equal(h.rows(nodes)[19].readAt, null, 'viewing a list does not claim an alert was read');
  nodes = await h.press(20, true);
  assert.ok(h.rows(nodes)[19].readAt);
  h.waitFor(2, Error('Page 2 interrupted'));
  nodes = await h.loadOlder();
  assert.equal(h.rows(nodes).length, 20);
  assert.match(h.readError(nodes), /Page 2 interrupted/i);
  h.waitFor(2, page([notice(20, { unread: true }), notice(21)]));
  nodes = await h.loadOlder();
  assert.equal(h.rows(nodes).length, 21);
  assert.ok(h.rows(nodes).find(row => row.id === 20).readAt);
  assert.equal(new Set(Array.from(h.rows(nodes), row => row.id)).size, 21);
  assert.deepEqual(Array.from(h.rows(nodes)).slice(-2).map(row => row.id), [20, 21]);
  const olderCalls = h.calls.filter(([method, pageNum]) => method === 'GET' && pageNum === 2);
  assert.equal(olderCalls.length, 2);
  h.unmount();
});

test('C stale pagination and refresh-finally do not clear a newer account loading state', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(), 2));
  await h.focus();
  const oldPage2 = deferred();
  h.waitFor(2, oldPage2);
  await h.loadOlder();
  const oldRefresh = deferred();
  h.waitFor(1, oldRefresh);
  await h.refresh();
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  const newFirstPage = deferred();
  h.waitFor(1, newFirstPage);
  h.scope.user = { id: 2004, role: 'EXPLORER' };
  let nodes = await h.settle();
  assert.deepEqual(h.rows(nodes), []);
  oldPage2.resolve(page([notice(21)]));
  oldRefresh.resolve(page([notice(50)]));
  await h.flush();
  nodes = await h.settle();
  assert.deepEqual(h.rows(nodes), []);
  newFirstPage.resolve(page([notice(3001)]));
  await h.flush();
  nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), row => row.id), [3001]);
  h.unmount();
});

test('C authorized public shift and chat notification tap preserves persona-aware navigation', async () => {
  const h = createInbox();
  h.scope.user = { id: 2005, role: 'EXPLORER' };
  h.scope.pathname = '/explorer/notifications';
  h.waitFor(1, page([
    notice(71, { type: 'shift_application',
      actionUrl: '/dashboard/explorer/shifts/public?ref=notice' }),
    notice(72, { type: 'message', payload: { room_id: 200 } }),
  ]));
  await h.focus();
  await h.press(71);
  assert.ok(h.routes.at(-1).startsWith('/explorer/shifts'));
  await h.press(72);
  assert.ok(h.routes.at(-1).includes('/messages/200'));
  h.unmount();
});


test('R account switch invalidates receipt before passive cleanup', async () => {
  const h = createInbox();
  const receipt = deferred();
  h.waitFor(1, page([notice(1, { unread: true })]));
  h.waitForMark(receipt);
  await h.focus();
  await h.press(1, true);
  h.scope.user = { id: 2002, role: 'PHARMACIST' };
  h.list();
  receipt.resolve({ marked: 1, unread: 0 });
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(h.events.length, 0, 'old receipt emitted before passive cleanup');
  h.unmount();
});

test('R first render after account switch hides old errors and paging', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(), 2));
  await h.focus();
  h.waitFor(2, Error('Old account page error'));
  await h.loadOlder();
  h.scope.user = { id: 2002, role: 'PHARMACIST' };
  const list = h.list();
  assert.ok(!list || !h.text(list.props.ListFooterComponent).includes('Old account page error'));
  assert.ok(!list || !h.text(list.props.ListFooterComponent).includes('Load older notifications'));
  h.unmount();
});

test('C double older load and overlapping refreshes honor pending requests', async () => {
  const h = createInbox();
  h.waitFor(1, page(twenty(), 2)); await h.focus();
  const older = deferred(); h.waitFor(2, older);
  const sameList = h.list(); sameList.props.onEndReached(); sameList.props.onEndReached();
  assert.equal(h.calls.filter(c => c[0] === 'GET' && c[1] === 2).length, 1);
  older.resolve(page([notice(21)])); await h.flush(); await h.settle();
  const first = deferred(), second = deferred();
  h.waitFor(1, first); h.waitFor(1, second);
  await h.refresh(); await h.refresh();
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  first.resolve(page([notice(51)])); await h.flush(); await h.settle();
  assert.equal(h.list().props.refreshControl.props.refreshing, true);
  second.resolve(page([notice(52)])); await h.flush();
  const nodes = await h.settle();
  assert.deepEqual(Array.from(h.rows(nodes), r => r.id), [52]);
  assert.equal(h.list().props.refreshControl.props.refreshing, false);
  h.unmount();
});

test('C confirmed receipt remains read across refocus with stale server data', async () => {
  const h = createInbox();
  h.waitFor(1, page([notice(1, { unread: true })])); await h.focus();
  assert.equal(h.calls.filter(c => c[0] === 'POST').length, 0);
  await h.press(1, true);
  assert.ok(h.rows(await h.settle())[0].readAt);
  h.waitFor(1, page([notice(1, { unread: true })]));
  const nodes = await h.refocus();
  assert.ok(h.rows(nodes)[0].readAt);
  assert.equal(h.calls.filter(c => c[0] === 'POST').length, 1);
  h.unmount();
});

for (const [name, url, route] of [
  ['calendar', '/dashboard/calendar?date=2026-11-07', '/pharmacist/calendar'],
  ['hub', '/dashboard/pharmacy-hub?scope=platform', '/explore/hubs'],
  ['membership', '/dashboard/memberships', '/pharmacist/memberships'],
]) {
  test('C ' + name + ' tap navigates when receipt fails', async () => {
    const h = createInbox();
    h.waitFor(1, page([notice(1, { unread: true, actionUrl: url })]));
    await h.focus();
    h.waitForMark(Error('Still offline')); const nodes = await h.press(1);
    assert.equal(h.rows(nodes)[0].readAt, null);
    assert.match(h.readError(nodes), /Still offline/);
    assert.ok(h.routes.at(-1).startsWith(route));
    assert.equal(h.events.length, 0);
    h.unmount();
  });
}

const preferences = (email, app = true) => ({
  categories: { messages: { app_enabled: app, email_enabled: email } },
});
const preferenceSwitch = (nodes, channel = 'email') => nodes.find(
  node => node.type === 'Switch' && node.props.accessibilityLabel === 'messages ' + channel,
);
const preferenceRetry = nodes => nodes.find(
  node => node.type === 'Button' && node.props.children === 'Retry preferences',
);
const preferenceError = nodes => nodes.find(
  node => node.type === 'Text' && node.props.accessibilityRole === 'alert',
)?.props.children ?? '';
async function focusPreferences(h, initial) {
  h.scope.pathname = '/alert-settings';
  h.preferenceGets.push(initial);
  h.waitFor(1, page([]));
  return h.focus();
}

test('Expo preference lost save response requires one read-only reload before more changes', async t => {
  const h = createInbox();
  t.after(h.unmount);
  let nodes = await focusPreferences(h, preferences(false));
  const initialEmail = preferenceSwitch(nodes);
  const unknown = deferred();
  h.preferencePatches.push(unknown);
  initialEmail.props.onValueChange(true);
  // Both native switches can be tapped before the busy prop is committed.
  preferenceSwitch(nodes, 'in app').props.onValueChange(false);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH']);
  unknown.reject(Error('Connection dropped after the save'));
  nodes = await h.settle();
  assert.match(preferenceError(nodes), /confirm your change.*reload/i);
  assert.equal(preferenceSwitch(nodes).props.disabled, true);
  assert.equal(preferenceSwitch(nodes).props.value, false);
  initialEmail.props.onValueChange(true);
  assert.equal(h.preferenceCalls.filter(([method]) => method === 'PATCH').length, 1);

  const reload = deferred();
  h.preferenceGets.push(reload);
  const retry = preferenceRetry(nodes);
  retry.props.onPress();
  retry.props.onPress();
  nodes = await h.settle();
  assert.equal(preferenceRetry(nodes).props.disabled, true);
  assert.equal(preferenceSwitch(nodes).props.disabled, true);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH', 'GET']);

  reload.resolve(preferences(true));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, true, 'reload shows that the first save went through');
  assert.equal(preferenceSwitch(nodes).props.disabled, false);
  assert.equal(preferenceRetry(nodes), undefined);
  h.preferencePatches.push(preferences(false));
  preferenceSwitch(nodes).props.onValueChange(false);
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH', 'GET', 'PATCH']);
});

test('Expo preference recovery stays read-only when the recovery read fails', async t => {
  const h = createInbox();
  t.after(h.unmount);
  let nodes = await focusPreferences(h, preferences(false));
  h.preferencePatches.push(Error('Unconfirmed save'));
  preferenceSwitch(nodes).props.onValueChange(true);
  nodes = await h.settle();
  h.preferenceGets.push(Error('Still offline'));
  preferenceRetry(nodes).props.onPress();
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.disabled, true);
  assert.match(preferenceError(nodes), /couldn.t load your alert settings/i);
  assert.equal(preferenceRetry(nodes).props.disabled, false);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH', 'GET']);
});

test('Expo preference save and retry from a previous session cannot update the new display', async t => {
  const h = createInbox();
  t.after(h.unmount);
  let nodes = await focusPreferences(h, preferences(false));
  const first = deferred();
  h.preferencePatches.push(first);
  const oldSwitch = preferenceSwitch(nodes);
  oldSwitch.props.onValueChange(true);

  // Reauthentication can preserve the account ID. Do not expose old controls or results.
  const second = deferred();
  h.preferenceGets.push(second);
  h.scope.sessionGeneration = 1;
  oldSwitch.props.onValueChange(false);
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes), undefined);
  second.resolve(preferences(false));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  first.resolve(preferences(true));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH', 'GET']);

  h.preferencePatches.push(Error('Unconfirmed second-session save'));
  preferenceSwitch(nodes).props.onValueChange(true);
  nodes = await h.settle();
  const oldRetry = preferenceRetry(nodes);
  const lateReload = deferred();
  h.preferenceGets.push(lateReload);
  oldRetry.props.onPress();

  h.preferenceGets.push(preferences(false));
  h.waitFor(1, page([]));
  h.scope.user = { id: 2002, role: 'PHARMACIST' };
  h.scope.sessionGeneration = 2;
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  assert.equal(preferenceRetry(nodes), undefined);
  oldRetry.props.onPress();
  lateReload.resolve(preferences(true));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  assert.deepEqual(h.preferenceCalls.map(([method, account]) => [method, account]), [
    ['GET', 1001], ['PATCH', 1001], ['GET', 1001], ['PATCH', 1001], ['GET', 1001], ['GET', 2002],
  ]);
});

test('Expo alert settings load without waiting for inbox and discard old reads after route exit', async t => {
  const h = createInbox();
  t.after(h.unmount);
  h.scope.pathname = '/alert-settings';
  const inbox = deferred();
  const oldRead = deferred();
  h.waitFor(1, inbox);
  h.preferenceGets.push(oldRead);
  let nodes = await h.focus();
  assert.equal(nodes.some(node => node.props.children === 'Loading alert settings…'), true);

  h.scope.pathname = '/pharmacist/notifications';
  await h.settle();
  h.scope.pathname = '/alert-settings';
  h.preferenceGets.push(preferences(false));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  oldRead.resolve(preferences(true));
  nodes = await h.settle();
  assert.equal(preferenceSwitch(nodes).props.value, false);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'GET']);
  inbox.resolve(page([]));
});

const eventPreferences = email => ({
  categories: { offers: { app_enabled: true, email_enabled: false } },
  mandatory: ['confirmations'],
  events: {
    public_shift_availability_match: { category: 'offers', label: 'Matching public shift', channels: { email_enabled: email } },
    offer_declined: { category: 'offers', label: 'Offer declined', channels: { app_enabled: null, email_enabled: null } },
  },
});
const preferenceControl = (nodes, label) => nodes.find(
  node => node.type === 'Pressable' && node.props.accessibilityLabel === label,
);
async function chooseAvailabilityPreference(h, nodes) {
  preferenceControl(nodes, 'Individual alerts: Offers').props.onPress();
  nodes = await h.settle();
  preferenceControl(nodes, 'Settings for: Matching public shift').props.onPress();
  return h.settle();
}

test('Expo email-only event overrides are independent, server-confirmed, and can inherit again', async t => {
  const h = createInbox();
  t.after(h.unmount);
  let nodes = await chooseAvailabilityPreference(h, await focusPreferences(h, eventPreferences(null)));
  assert.equal(preferenceControl(nodes, 'Email delivery: Use category setting (off)').props.accessibilityState.checked, true);
  assert.equal(preferenceControl(nodes, 'In-app delivery: On'), undefined);

  const pending = deferred();
  h.preferencePatches.push(pending);
  const on = preferenceControl(nodes, 'Email delivery: On');
  on.props.onPress();
  preferenceControl(nodes, 'Email delivery: Off').props.onPress();
  nodes = await h.settle();
  assert.equal(preferenceControl(nodes, 'Email delivery: On').props.disabled, true);
  assert.equal(preferenceControl(nodes, 'Email delivery: On').props.accessibilityState.checked, false);
  assert.deepEqual(JSON.parse(JSON.stringify(h.preferenceCalls[1])),
    ['PATCH_EVENT', 1001, 'public_shift_availability_match', { email_enabled: true }]);

  pending.resolve(eventPreferences(true));
  nodes = await h.settle();
  assert.equal(preferenceControl(nodes, 'Email delivery: On').props.accessibilityState.checked, true);
  assert.equal(nodes.find(node => node.type === 'Switch' && node.props.accessibilityLabel === 'offers email').props.value, false, 'category is untouched');

  h.preferencePatches.push(eventPreferences(null));
  preferenceControl(nodes, 'Email delivery: Use category setting (off)').props.onPress();
  nodes = await h.settle();
  assert.equal(preferenceControl(nodes, 'Email delivery: Use category setting (off)').props.accessibilityState.checked, true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.preferenceCalls[2])),
    ['PATCH_EVENT', 1001, 'public_shift_availability_match', { email_enabled: null }]);

  preferenceControl(nodes, 'Settings for: Offer declined').props.onPress();
  nodes = await h.settle();
  assert.equal(preferenceControl(nodes, 'In-app delivery: Use category setting (on)').props.accessibilityState.checked, true);
  assert.equal(preferenceControl(nodes, 'Email delivery: Use category setting (off)').props.accessibilityState.checked, true);
  assert.equal(h.preferenceCalls.length, 3);
});

test('Expo individual alert errors and session changes prevent stale preference writes', async t => {
  const h = createInbox();
  t.after(h.unmount);
  let nodes = await chooseAvailabilityPreference(h, await focusPreferences(h, eventPreferences(null)));
  const oldOn = preferenceControl(nodes, 'Email delivery: On');

  h.preferencePatches.push(Error('Disconnect after write'));
  oldOn.props.onPress();
  nodes = await h.settle();
  assert.match(preferenceError(nodes), /confirm your change.*reload/i);
  assert.equal(preferenceControl(nodes, 'Email delivery: On').props.disabled, true);
  oldOn.props.onPress();
  const reloaded = deferred();
  h.preferenceGets.push(reloaded);
  preferenceRetry(nodes).props.onPress();
  reloaded.resolve(eventPreferences(false));
  nodes = await h.settle();
  assert.equal(preferenceControl(nodes, 'Email delivery: Off').props.accessibilityState.checked, true);

  const stale = deferred();
  h.preferencePatches.push(stale);
  const on = preferenceControl(nodes, 'Email delivery: On');
  on.props.onPress();
  h.scope.sessionGeneration = 1;
  h.preferenceGets.push(eventPreferences(false));
  nodes = await h.settle();
  on.props.onPress();
  stale.resolve(eventPreferences(true));
  nodes = await chooseAvailabilityPreference(h, await h.settle());
  assert.equal(preferenceControl(nodes, 'Email delivery: Off').props.accessibilityState.checked, true);
  assert.deepEqual(h.preferenceCalls.map(([method]) => method), ['GET', 'PATCH_EVENT', 'GET', 'PATCH_EVENT', 'GET']);
});
