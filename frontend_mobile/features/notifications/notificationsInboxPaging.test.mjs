// M4-03: executing replacement for the former regexp/source-string paging assertions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createInbox, deferred } = require('../../scripts/m4-notification-harness.cjs');
const note = (id, unread = false) => ({
  id, type: 'message', title: 'Message ' + id, body: 'Work notification',
  read_at: unread ? null : '2026-11-07T01:10:00Z',
  created_at: '2026-11-07T01:00:00Z', payload: {},
});
const button = (h, nodes, label) => {
  const result = nodes.find(node => node.type === 'Button' && h.text(node) === label);
  assert.ok(result, `Expected rendered button: ${label}`);
  return result;
};
const page = (results, next = null) => ({
  count: results.length, next: next ? '/api/v1/notifications/?page=2' : null,
  results, previous: null,
});

test('real inbox renders subsequent pages without duplicate items and never posts empty read IDs', async () => {
  const h = createInbox();
  h.waitFor(1, page(Array.from({ length: 20 }, (_, index) => note(index + 1)), true));
  await h.focus();
  h.waitFor(2, page([note(20), note(21)]));
  const nodes = await h.loadOlder();
  assert.deepEqual(Array.from(h.rows(nodes), row => row.id),
    Array.from({ length: 21 }, (_, index) => index + 1));
  assert.equal(h.calls.filter(c => c[0] === 'POST').length, 0);
  h.unmount();
});

test('exact admin inbox keeps cached rows and retries without exposing response details', async () => {
  const h = createInbox({ entry: 'app/admin/notifications.tsx' });
  h.scope.pathname = '/admin/notifications';
  try {
    h.waitFor(1, page([note(1), note(2)]));
    await h.focus();
    h.waitFor(1, Error('Private response detail'));
    let nodes = await h.refresh();
    assert.deepEqual(Array.from(h.rows(nodes), row => row.id), [1, 2]);
    assert.match(h.readError(nodes), /You can still see the alerts that were already loaded/);
    assert.doesNotMatch(h.readError(nodes), /Private response detail/);
    h.waitFor(1, page([]));
    button(h, nodes, 'Try again').props.onPress();
    nodes = await h.settle();
    assert.equal(h.rows(nodes).length, 0);
    assert.match(h.text(h.list().props.ListEmptyComponent), /No notifications/);
    assert.doesNotMatch(h.readError(nodes), /Could not load notifications/);
    assert.deepEqual(h.calls.map(([method, pageNum]) => [method, pageNum]), [['GET', 1], ['GET', 1], ['GET', 1]]);
  } finally { h.unmount(); }
});

test('exact admin inbox never shows a confirmed empty state for a failed first load', async () => {
  const h = createInbox({ entry: 'app/admin/notifications.tsx' });
  h.scope.pathname = '/admin/notifications';
  try {
    h.waitFor(1, { error: 'malformed response' });
    const nodes = await h.focus();
    assert.match(h.readError(nodes), /Try again to see your latest alerts/);
    assert.equal(h.list().props.ListEmptyComponent, undefined);
    assert.equal(h.calls.filter(([method]) => method === 'POST').length, 0);
  } finally { h.unmount(); }
});

test('exact admin inbox retains the good first page and waits for one explicit older-page retry', async () => {
  const h = createInbox({ entry: 'app/admin/notifications.tsx' });
  h.scope.pathname = '/admin/notifications';
  try {
    h.waitFor(1, page([note(1)], true));
    await h.focus();
    h.waitFor(2, { error: 'malformed response' });
    let nodes = await h.loadOlder();
    assert.deepEqual(Array.from(h.rows(nodes), n => n.id), [1]);
    assert.match(h.readError(nodes), /Could not load older notifications/);
    assert.doesNotMatch(h.readError(nodes), /Unexpected notifications response/);
    assert.equal(h.list().props.onEndReached, undefined, 'scroll must not retry automatically');
    const receipt = deferred();
    h.waitFor(2, receipt);
    const retry = button(h, nodes, 'Retry older notifications').props.onPress;
    retry(); retry();
    await h.settle();
    assert.deepEqual(h.calls.map(([method, pageNum]) => [method, pageNum]), [['GET', 1], ['GET', 2], ['GET', 2]]);
    receipt.resolve(page([note(2)]));
    nodes = await h.settle();
    assert.deepEqual(Array.from(h.rows(nodes), n => n.id), [1, 2]);
    assert.doesNotMatch(h.readError(nodes), /Could not load older notifications/);
  } finally { h.unmount(); }
});

test('current manual read failure preserves unread row until a successful server confirmation', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1, true)]));
  const posted = () => h.calls.filter(([method]) => method === 'POST')
    .map(([, ids, account]) => [Array.from(ids), account]);
  let nodes = await h.focus();
  assert.equal(h.rows(nodes)[0].readAt, null);
  assert.deepEqual(posted(), [], 'opening the inbox does not mark notifications read');
  assert.deepEqual(h.events, []);

  h.waitForMark(Error('Manual mark offline'));
  nodes = await h.press(1, true);
  assert.equal(h.rows(nodes)[0].readAt, null);
  assert.deepEqual(posted(), [[[1], 1001]], 'only the selected row is submitted for the current account');
  assert.match(h.readError(nodes), /We couldn’t mark this alert as read/);
  assert.doesNotMatch(h.readError(nodes), /Manual mark offline/);
  assert.deepEqual(h.events, [], 'failed mutation emits no receipt event');

  const receipt = deferred();
  h.waitForMark(receipt);
  const retry = button(h, nodes, 'Retry marking as read');
  retry.props.onPress();
  retry.props.onPress(); // double tap before the next render
  nodes = await h.settle();
  assert.equal(button(h, nodes, 'Retry marking as read').props.disabled, true);
  assert.equal(h.calls.filter(([method]) => method === 'GET').length, 1, 'retry repeats the read, not the inbox fetch');
  assert.equal(h.rows(nodes)[0].readAt, null, 'an in-flight retry is not a successful read');
  assert.deepEqual(posted(), [[[1], 1001], [[1], 1001]]);
  assert.deepEqual(h.events, []);
  receipt.resolve({ marked: 1, unread: 0 });
  nodes = await h.settle();
  assert.ok(h.rows(nodes)[0].readAt);
  assert.doesNotMatch(h.readError(nodes), /Read status not saved/);
  assert.deepEqual(h.events, [['ct-notifications-read']]);
  h.unmount();
});

test('bulk retry stays explicit and separate from refresh; eventual confirmation clears the banner', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1, true), note(2, true)]));
  let nodes = await h.focus();
  h.waitForMark(Error('Offline'));
  button(h, nodes, 'Mark all as read').props.onPress();
  nodes = await h.settle();
  assert.match(h.readError(nodes), /We couldn’t mark all alerts as read/);
  assert.deepEqual(h.events, []);
  h.waitFor(1, page([note(1, true), note(2, true)]));
  nodes = await h.refresh();
  assert.match(h.readError(nodes), /Read status not saved/);
  assert.deepEqual(h.calls.filter(([method]) => method === 'POST'), [['POST', null, 1001]]);
  h.waitForMark({ marked: 2, unread: 0 });
  h.waitFor(1, page([note(1), note(2)]));
  button(h, nodes, 'Retry mark all as read').props.onPress();
  nodes = await h.settle();
  assert.deepEqual(h.calls.filter(([method]) => method === 'POST'), [['POST', null, 1001], ['POST', null, 1001]]);
  assert.ok(h.rows(nodes).every(row => row.readAt));
  assert.doesNotMatch(h.readError(nodes), /Read status not saved/);
  assert.deepEqual(h.events, [['ct-notifications-read']]);
  h.unmount();
});

test('new session for the same account invalidates a pending read and old retry control', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1, true)]));
  await h.focus();
  h.waitForMark(Error('Offline'));
  let nodes = await h.press(1, true);
  const staleRetry = button(h, nodes, 'Retry marking as read').props.onPress;
  const receipt = deferred();
  h.waitForMark(receipt);
  staleRetry();
  await h.settle();

  h.scope.sessionGeneration = 1;
  h.waitFor(1, page([note(1, true)]));
  nodes = await h.settle();
  assert.doesNotMatch(h.readError(nodes), /Read status not saved/);
  staleRetry();
  receipt.resolve({ marked: 1, unread: 0 });
  nodes = await h.settle();
  assert.equal(h.rows(nodes)[0].readAt, null);
  assert.deepEqual(h.events, []);
  assert.equal(h.calls.filter(([method]) => method === 'POST').length, 2);
  h.unmount();
});

test('a refresh racing a pending read cannot restore unread after its receipt', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1, true)]));
  await h.focus();
  const receipt = deferred();
  h.waitForMark(receipt);
  await h.press(1, true);
  const refresh = deferred();
  h.waitFor(1, refresh);
  await h.refresh();
  receipt.resolve({ marked: 1, unread: 0 });
  refresh.resolve(page([note(1, true)]));
  const nodes = await h.settle();
  assert.ok(h.rows(nodes)[0].readAt);
  assert.deepEqual(h.events, [['ct-notifications-read']]);
  h.unmount();
});

test('one slow read does not block a different alert opening and recording its receipt', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1, true), note(2, true)]));
  await h.focus();
  const receipt = deferred();
  h.waitForMark(receipt);
  await h.press(1, true);
  const nodes = await h.press(2);
  assert.ok(h.rows(nodes)[1].readAt);
  assert.equal(h.rows(nodes)[0].readAt, null);
  assert.deepEqual(h.calls.filter(([method]) => method === 'POST').map(([, ids]) => Array.from(ids)), [[1], [2]]);
  receipt.resolve({ marked: 1, unread: 0 });
  await h.settle();
  h.unmount();
});
