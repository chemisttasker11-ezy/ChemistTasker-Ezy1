const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketplace, deferred } = require('./m4-marketplace-harness.cjs');

const id = 'a1111111-1111-4111-8111-111111111111';
const listing = (values = {}) => ({id, owner: 1001, title: 'Cabinet', category: {name: 'Fixtures'},
  mode: 'SELL', amount: '20.00', version: 2, seller_context: 'PHARMACY',
  publication_status: 'PUBLISHED', availability_status: 'AVAILABLE',
  current_circle: 'PLATFORM', maximum_circle: 'PLATFORM', ...values});

async function ready(values = {}) {
  const h = createMarketplace();
  h.env.screen = 'mine-detail'; h.env.params = {id};
  h.server.set(id, listing(values));
  await h.render();
  return h;
}
const price = h => h.currentNodes().find(node => node.type === 'Field' && node.props.label === 'Price (AUD)');
async function refresh(h) {
  await h.currentNodes().find(node => node.type === 'ParityPage' && node.props.title === 'Manage listing').props.onRetry();
  await h.render();
}

test('price draft survives same-account refetch and retains the version being edited', async () => {
  const h = await ready();
  price(h).props.onChangeText('25.00'); await h.render();
  h.server.set(id, listing({amount: '22.00', version: 3})); await refresh(h);
  assert.equal(price(h).props.value, '25.00');
  h.queue('update', Error('STALE_VERSION'));
  h.click('Save price'); await h.flush(); await h.render();
  assert.equal(h.callsOf('update').length, 1);
  assert.equal(JSON.stringify(h.callsOf('update')[0].body), JSON.stringify({amount: '25.00', expected_version: 2}));
  assert.equal(price(h).props.value, '25.00');
  h.click('Use current saved price'); await h.render();
  assert.equal(price(h).props.value, '22.00');
});

test('double save produces one update and an old-account completion cannot refresh a new account', async () => {
  const h = await ready(), pending = deferred();
  price(h).props.onChangeText('25.00'); await h.render();
  h.queue('update', pending); h.clickSameRender('Save price'); await h.flush();
  assert.equal(h.callsOf('update').length, 1);
  h.env.user = {id: 2002, role: 'OWNER'}; await h.render();
  const reads = h.callsOf('dashboard').length;
  pending.resolve({id, amount: '25.00', version: 3}); await h.flush(); await h.render();
  assert.equal(h.callsOf('dashboard').length, reads);
  assert.equal(price(h), undefined);
});

test('accepted or free listings do not expose a price editor', async () => {
  for (const values of [{availability_status: 'RESERVED'}, {availability_status: 'COMPLETED'}, {mode: 'FREE', amount: '0.00'}]) {
    const h = await ready(values);
    assert.equal(price(h), undefined);
    assert.equal(h.currentNodes().some(node => node.type === 'Button' && node.props.children === 'Save price'), false);
  }
});

test('a new session for the same seller resets private drafts and suppresses the prior session completion', async () => {
  const h = await ready(), pending = deferred();
  price(h).props.onChangeText('25.00'); await h.render();
  h.queue('update', pending); h.click('Save price'); await h.flush();
  h.env.generation = 1; await h.render();
  assert.equal(price(h).props.value, '20.00');
  const reads = h.callsOf('dashboard').length;
  pending.resolve({id, amount: '25.00', version: 3}); await h.flush(); await h.render();
  assert.equal(h.callsOf('dashboard').length, reads);
  assert.equal(price(h).props.value, '20.00');
});

test('invalid price remains local and sends no mutation', async () => {
  const h = await ready();
  for (const value of ['0', '-1', '1.234', 'not a number']) {
    price(h).props.onChangeText(value); await h.render();
    h.click('Save price'); await h.flush(); await h.render();
  }
  assert.equal(h.callsOf('update').length, 0);
});
