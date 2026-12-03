const test = require('node:test');
const assert = require('node:assert/strict');
const {createMarketplace, deferred} = require('./m4-marketplace-harness.cjs');

function listingApp(actions = ['relist']) {
  const h = createMarketplace(); h.env.screen = 'mine-detail'; h.env.params = {id: 'listing'};
  h.server.set('listing', {id: 'listing', owner: h.env.user.id, title: 'Cabinet', seller_context: 'PERSONAL',
    category: {name: 'Fixtures'}, publication_status: 'WITHDRAWN', availability_status: 'WITHDRAWN', version: 3,
    allowed_actions: actions});
  return h;
}

test('native relist has a current version and stable key on interrupted retry, with no double tap', async () => {
  const h = listingApp(); await h.render();
  h.queue('submit', Error('lost response'));
  h.clickSameRender('Relist and make available'); await h.flush(); await h.render();
  assert.equal(h.callsOf('submit').length, 1);
  h.click('Relist and make available'); await h.flush();
  const [first, second] = h.callsOf('submit');
  assert.equal(first.action, 'relist'); assert.equal(first.version, 3);
  assert.equal(first.key, second.key); assert.match(first.key, /^[a-f\d-]{36}$/);
});

test('native committed or moderated listings expose no relist, and account swap fences a pending response', async () => {
  const locked = listingApp([]); await locked.render();
  assert.equal(locked.currentNodes().some(node => node.type === 'Button' && node.props.children === 'Relist and make available'), false);
  const h = listingApp(), pending = deferred(); h.queue('submit', pending); await h.render();
  h.click('Relist and make available'); await h.flush();
  h.env.user = {id: 2002, role: 'OWNER'}; h.env.generation = 1; await h.render();
  const count = h.callsOf('dashboard').length;
  pending.resolve({publication_status: 'PUBLISHED', version: 4}); await h.flush(); await h.render();
  assert.equal(h.callsOf('dashboard').length, count);
  assert.equal(h.currentNodes().some(node => node.type === 'DataRow' && node.props.title === 'Cabinet'), false);
});

function exchangeApp(actions) {
  const h = createMarketplace(), calls = [], writes = [];
  h.env.screen = 'exchange-detail'; h.env.params = {id: 'exchange'};
  const row = {id: 'exchange', listing_title: 'Cabinet', state: 'ENQUIRY', version: 2,
    messages: [], proposed_terms: {pickup: 'Agreed note'}, agreed_terms: {}, allowed_actions: actions};
  h.api.listExchanges = async () => [row]; h.api.getExchange = async () => row;
  h.api.listExchangeMessages = async () => [];
  h.api.actOnExchange = async (...args) => {calls.push(args); const result = writes.shift(); if (result instanceof Error) throw result; return result?.promise ?? {};};
  return {...h, row, calls, writes};
}

test('native accept includes its required request receipt and message never becomes a fake exchange action', async () => {
  const h = exchangeApp(['message', 'accept', 'decline']); await h.render();
  assert.equal(h.currentNodes().some(node => node.type === 'Button' && node.props.children === 'message'), false);
  h.clickSameRender('Accept terms'); await h.flush();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][1], 'accept');
  assert.equal(h.calls[0][2].expected_version, 2);
  assert.match(h.calls[0][2].client_request_id, /^[a-f\d-]{36}$/);
});

test('native pending buyer cancel retries its original receipt; accepted state has no cancel affordance', async () => {
  const h = exchangeApp(['message', 'cancel']); h.writes.push(Error('lost response')); await h.render();
  h.click('Cancel interest or offer'); await h.flush(); await h.render();
  h.click('Cancel interest or offer'); await h.flush();
  assert.deepEqual(h.calls[0], h.calls[1]);
  const accepted = exchangeApp(['message', 'confirm-completion']); accepted.row.state = 'ACCEPTED'; await accepted.render();
  assert.equal(accepted.currentNodes().some(node => node.type === 'Button' && node.props.children === 'Cancel interest or offer'), false);
});

test('native seller detail displays only persisted pending audience steps for the current account', async () => {
  const h = listingApp([]);
  const id = h.env.params.id;
  const due = '2027-09-12T12:30:00.000Z';
  const pending = {id: 1, target_circle: 'PLATFORM', due_at: due, status: 'PENDING'};
  const processed = {id: 2, target_circle: 'OWNED_CHAIN', due_at: due, status: 'PROCESSED'};
  const paused = {id: 3, target_circle: 'ORGANISATION', due_at: due, status: 'PAUSED'};
  h.server.set(id, {...h.server.get(id), seller_context: 'PHARMACY', current_circle: 'PLATFORM',
    maximum_circle: 'PLATFORM', publication_status: 'PUBLISHED', availability_status: 'AVAILABLE',
    escalation_steps: [pending, processed, paused]});
  const getOptions = h.api.getListingOptions;
  h.api.getListingOptions = async () => ({...(await getOptions()), new_listings_enabled: false});
  await h.render();
  const readPending = app => app.currentNodes().find(node =>
    node.type === 'Section' && node.props.title === 'Scheduled widening');
  const rows = section => [section.props.children].flat(Infinity).filter(node => node?.type === 'DataRow');
  const section = readPending(h);
  assert.ok(section, 'show stored schedule even without a next editing action');
  assert.equal(rows(section).length, 1);
  assert.equal(rows(section)[0].props.title, 'Platform owners');
  assert.equal(rows(section)[0].props.subtitle, new Date(due).toLocaleString('en-AU', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }));
  assert.equal(h.callsOf('audience').length, 0);

  h.env.screen = 'seller';
  await h.render();
  assert.ok(h.currentNodes().some(node => node.props?.title === "New listings aren't open yet"));
  h.env.screen = 'mine-detail';
  await h.render();
  assert.ok(readPending(h), 'remount reads the saved dashboard state without needing the creation switch');

  h.server.set(id, {...h.server.get(id), escalation_steps: [{...pending, status: 'PROCESSED'}, processed, paused]});
  await h.currentNodes().find(node => node.type === 'ParityPage').props.onRetry();
  await h.render();
  assert.equal(readPending(h), undefined);
  h.server.set(id, {...h.server.get(id), escalation_steps: undefined});
  await h.currentNodes().find(node => node.type === 'ParityPage').props.onRetry();
  await h.render();
  assert.equal(readPending(h), undefined, 'legacy dashboard rows have no misleading schedule');

  h.server.set(id, {...h.server.get(id), escalation_steps: [pending]});
  await h.currentNodes().find(node => node.type === 'ParityPage').props.onRetry();
  await h.render();
  assert.ok(readPending(h));
  h.env.user = {id: 2002, role: 'OWNER'};
  h.env.generation = 1;
  await h.render();
  assert.equal(readPending(h), undefined, 'private schedule does not follow the prior seller');
});
