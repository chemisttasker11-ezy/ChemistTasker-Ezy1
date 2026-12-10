const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketplace, deferred } = require('./m4-marketplace-harness.cjs');

const empty = nodes => nodes.find(node => node.type === 'EmptyState');
const page = nodes => nodes.find(node => node.type === 'ParityPage');

test('mounted Marketplace keeps search available during loading and retries an error instead of showing false empty results', async () => {
  const h = createMarketplace();
  h.env.screen = 'browse';
  h.env.params = { search: 'uniforms', category: 'workwear', mode: 'SELL' };
  const waiting = deferred();
  h.queue('listings', waiting);
  let nodes = await h.render();
  assert.ok(nodes.some(node => node.type === 'Searchbar' && node.props.value === 'uniforms'));
  assert.ok(nodes.some(node => node.type === 'ContentState' && node.props.kind === 'loading'));
  assert.equal(empty(nodes), undefined);

  waiting.reject(Error('Synthetic service outage'));
  nodes = await h.render();
  assert.equal(page(nodes).props.error, 'Marketplace listings could not load.');
  assert.equal(empty(nodes), undefined);
  h.queue('listings', { results: [], count: 0, next: null });
  page(nodes).props.onRetry();
  nodes = await h.render();
  assert.equal(page(nodes).props.error, '');
  assert.equal(empty(nodes)?.props.title, 'No listings match your filters');
  assert.equal(h.callsOf('listings').length, 2);
  assert.deepEqual(h.callsOf('listings').map(call => ({ ...call.query })), [
    { search: 'uniforms', category: 'workwear', mode: 'SELL' },
    { search: 'uniforms', category: 'workwear', mode: 'SELL' },
  ]);
  h.unmount();
});

test('mounted Marketplace clear filters leads back to the unfiltered goods list without creating a listing', async () => {
  const h = createMarketplace();
  h.env.screen = 'browse';
  h.env.params = { search: 'not a match', category: 'books', mode: 'FREE' };
  let nodes = await h.render();
  const emptyResults = empty(nodes);
  assert.equal(emptyResults.props.title, 'No listings match your filters');
  assert.equal(emptyResults.props.actionLabel, 'Clear filters');

  emptyResults.props.onAction();
  nodes = await h.render();
  assert.equal(empty(nodes)?.props.title, 'No listings yet');
  assert.equal(empty(nodes)?.props.actionLabel, 'Add item');
  assert.equal(nodes.find(node => node.type === 'Searchbar').props.value, '');
  assert.deepEqual({ ...h.callsOf('listings').at(-1).query }, {});
  assert.equal(h.callsOf('listings').length, 2);
  assert.equal(h.callsOf('create').length, 0);
  assert.deepEqual(h.nav, [['replace', '/marketplace', 1001]]);
  h.unmount();
});

test('mounted Marketplace does not label a new search empty while its response is pending', async () => {
  const h = createMarketplace();
  h.env.screen = 'browse';
  let nodes = await h.render();
  assert.equal(empty(nodes)?.props.title, 'No listings yet');
  const waiting = deferred();
  h.queue('listings', waiting);
  nodes.find(node => node.type === 'Searchbar').props.onChangeText('pharmacy books');
  nodes = await h.render();
  assert.equal(empty(nodes), undefined);
  assert.ok(nodes.some(node => node.type === 'ContentState' && node.props.kind === 'loading'));
  waiting.resolve({ results: [], count: 0, next: null });
  nodes = await h.render();
  assert.equal(empty(nodes)?.props.title, 'No listings match your filters');
  assert.equal(h.callsOf('listings').length, 2);
  h.unmount();
});

test('exact seller listings route keeps outage, malformed data and verified empty distinct', async () => {
  const h = createMarketplace();
  h.env.screen = 'mine';
  h.queue('dashboard', Error('Synthetic upstream diagnostic'));
  h.queue('dashboard', { unexpected: true });
  h.queue('dashboard', []);
  let nodes = await h.render();
  assert.equal(page(nodes).props.error, 'We couldn’t check your listings right now.');
  assert.equal(empty(nodes), undefined);
  assert.equal(page(nodes).props.right, undefined);
  assert.ok(nodes.some(node => node.type === 'Button' && node.props.children === 'Browse Marketplace'));
  page(nodes).props.onRetry();
  nodes = await h.render();
  assert.equal(page(nodes).props.error, 'We couldn’t check your listings right now.');
  assert.equal(empty(nodes), undefined);
  page(nodes).props.onRetry();
  nodes = await h.render();
  assert.equal(page(nodes).props.error, '');
  assert.equal(empty(nodes).props.title, 'No listings yet');
  assert.deepEqual(h.calls.map(call => [call.step, call.owner]), Array(3).fill(['dashboard',1001]));
});

test('seller denial offers browse without empty, retry or add and ignores old account responses', async () => {
  const h = createMarketplace();
  h.env.screen = 'mine';
  const old = deferred();
  h.queue('dashboard', old);
  let nodes = await h.render();
  assert.equal(page(nodes).props.loading, true);
  h.env.generation = 1;
  h.env.user = { id: 1002, role: 'OWNER' };
  h.queue('dashboard', Object.assign(Error('Private error'), { status: 403 }));
  nodes = await h.render();
  old.resolve([{ id: 1, title: 'Old account listing' }]);
  nodes = await h.render();
  assert.equal(nodes.some(node => node.props.title === 'Old account listing'), false);
  assert.equal(page(nodes).props.onRetry, undefined);
  assert.equal(empty(nodes), undefined);
  assert.equal(page(nodes).props.right, undefined);
  const blocked = nodes.find(node => node.type === 'ContentState');
  assert.equal(blocked.props.kind, 'forbidden');
  blocked.props.onAction();
  assert.deepEqual(h.nav, [['replace', '/marketplace', 1002]]);
  assert.deepEqual(h.calls.map(call => [call.step, call.owner]), [['dashboard',1001],['dashboard',1002]]);
});

test('seller cards distinguish an unpublished draft from an available or reserved published listing', async () => {
  const h = createMarketplace();
  h.env.screen = 'mine';
  h.queue('dashboard', [
    { id: 1, title: 'Draft books', publication_status: 'DRAFT', availability_status: 'AVAILABLE' },
    { id: 2, title: 'Published fixture', publication_status: 'PUBLISHED', availability_status: 'AVAILABLE' },
    { id: 3, title: 'Reserved equipment', publication_status: 'PUBLISHED', availability_status: 'RESERVED' },
  ]);
  const nodes = await h.render();
  assert.deepEqual(nodes.filter(n => n.type === 'DataRow').map(n => n.props.status), [
    'Draft', 'Published · Available', 'Published · Reserved',
  ]);
  nodes.find(n => n.type === 'DataRow' && n.props.title === 'Reserved equipment').props.onPress();
  assert.deepEqual(h.nav, [['push','/marketplace/mine/3',1001]]);
  assert.deepEqual(h.calls.map(call => call.step), ['dashboard']);
});
