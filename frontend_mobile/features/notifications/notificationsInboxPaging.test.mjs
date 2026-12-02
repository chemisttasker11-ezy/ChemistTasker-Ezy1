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

test('first-page failure displays retry, retains rows and never masquerades as a successful empty inbox', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1), note(2)]));
  await h.focus();
  h.waitFor(1, Error('Refresh offline'));
  let nodes = await h.refresh();
  assert.deepEqual(Array.from(h.rows(nodes), row => row.id), [1, 2]);
  assert.match(h.readError(nodes), /Refresh offline/);
  assert.equal(h.rows(nodes).length, 2);
  h.unmount();
});

test('malformed page two fails visibly but leaves good page one intact', async () => {
  const h = createInbox();
  h.waitFor(1, page([note(1)], true));
  await h.focus();
  h.waitFor(2, { error: 'malformed response' });
  const nodes = await h.loadOlder();
  assert.deepEqual(Array.from(h.rows(nodes), n => n.id), [1]);
  assert.match(h.readError(nodes), /Unexpected notifications response/i);
  h.unmount();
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
  assert.match(h.readError(nodes), /Manual mark offline/);
  assert.deepEqual(h.events, [], 'failed mutation emits no receipt event');

  const receipt = deferred();
  h.waitForMark(receipt);
  nodes = await h.press(1, true);
  assert.equal(h.rows(nodes)[0].readAt, null, 'an in-flight retry is not a successful read');
  assert.deepEqual(posted(), [[[1], 1001], [[1], 1001]]);
  assert.deepEqual(h.events, []);
  receipt.resolve({ marked: 1, unread: 0 });
  nodes = await h.settle();
  assert.ok(h.rows(nodes)[0].readAt);
  assert.doesNotMatch(h.readError(nodes), /Manual mark offline/);
  assert.deepEqual(h.events, [['ct-notifications-read']]);
  h.unmount();
});
