const test = require('node:test');
const assert = require('node:assert/strict');
const {createScheduler, load, deferred} = require('./m4-marketplace-harness.cjs');

const jsx = (type, props, key) => ({type, props: props || {}, key});
const row = (extra = {}) => ({id: 8, listing_id: 'listing', listing_title: 'Receiving cabinet',
  source_pharmacy: {id: 1, label: 'Source'}, destination_pharmacy: {id: 2, label: 'Receiving'},
  transport_terms: {instructions: 'Receiving desk'}, state: 'PROPOSED', version: 1,
  allowed_actions: ['authorise', 'decline'], ...extra});

function app() {
  const scheduler = createScheduler(), calls = [], queuedReads = [], queuedActions = [];
  const env = {user: {id: 10, role: 'PHARMACIST'}, generation: 1, focused: true, rows: [row()]};
  const take = async (queue, fallback) => {
    if (!queue.length) return fallback;
    const value = queue.shift(); if (value instanceof Error) throw value;
    return value?.promise ?? value;
  };
  const api = {
    listInternalTransfers: async page => {calls.push(['read', env.user?.id, page]); return take(queuedReads, {results: env.rows, next: null});},
    actOnInternalTransfer: async (...args) => {calls.push(['act', env.user?.id, ...args]); return take(queuedActions, {});},
  };
  const widget = Object.fromEntries(['ActionButtons', 'DataRow', 'EmptyState', 'ParityPage', 'Section'].map(name => [name, name]));
  const module = load('frontend_mobile/app/marketplace/transfers.tsx', {
    react: scheduler.react, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'},
    'react-native-paper': {Button: 'Button'},
    'expo-router': {useFocusEffect: callback => scheduler.react.useEffect(() => env.focused ? callback() : undefined, [callback, env.focused])},
    '@/context/AuthContext': {useAuth: () => ({user: env.user})},
    '@/config/api': {chemistTaskerApi: {marketplace: api}},
    '@/utils/authSession': {getSessionGeneration: () => env.generation},
    '@/features/parity/ParityUI': widget,
    '@/features/parity/utils': {idempotencyKey: () => '11111111-1111-4111-8111-111111111111', replaceUnderscore: value => value.replaceAll('_', ' ')},
  });
  const render = () => scheduler.settled(module.default, {});
  const nodes = () => scheduler.render(module.default, {});
  const button = label => nodes().find(node => node.type === 'Button' && node.props.children === label);
  return {scheduler, calls, queuedReads, queuedActions, env, render, nodes, button};
}

test('receiving screen displays only server-authorized actions and submits current transfer version once', async () => {
  const h = app(); await h.render();
  assert.equal(h.button('Confirm dispatched'), undefined);
  const pending = deferred(); h.queuedActions.push(pending);
  const approve = h.button('Approve receiving').props.onPress;
  approve(); approve(); await h.scheduler.flush();
  const writes = h.calls.filter(call => call[0] === 'act');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].slice(2, 5), [8, 'authorise', 1]);
  pending.resolve({}); await h.scheduler.flush(); await h.render();
});

test('scope denial after acting clears protected rows and never renders raw provider or permission payload', async () => {
  const h = app(); await h.render();
  h.queuedActions.push(Error('SECRET_INTERNAL_PATH example.invalid manager token'));
  h.button('Approve receiving').props.onPress();
  await h.scheduler.flush(); const nodes = await h.render();
  assert.equal(nodes.some(node => node.type === 'Section' && node.props.title === 'Receiving cabinet'), false);
  assert.equal(JSON.stringify(nodes).includes('SECRET_INTERNAL_PATH'), false);
  assert.match(nodes.find(node => node.type === 'ParityPage').props.error, /changed|access/);
});

test('late account response and late previous-account action cannot populate or reload another inbox', async () => {
  const h = app(), lateRead = deferred(); h.queuedReads.push(lateRead);
  await h.render();
  h.env.user = {id: 20, role: 'PHARMACIST'}; h.env.generation++; h.env.rows = [];
  await h.render(); lateRead.resolve({results: [row()], next: null}); await h.scheduler.flush();
  assert.equal((await h.render()).some(node => node.type === 'Section'), false);
  h.env.rows = [row()]; h.button('Refresh').props.onPress(); await h.render();
  const lateAction = deferred(); h.queuedActions.push(lateAction); h.button('Approve receiving').props.onPress(); await h.scheduler.flush();
  h.env.user = {id: 30, role: 'PHARMACIST'}; h.env.generation++; h.env.rows = []; await h.render();
  const reads = h.calls.filter(call => call[0] === 'read').length;
  lateAction.resolve({}); await h.scheduler.flush(); await h.render();
  assert.equal(h.calls.filter(call => call[0] === 'read').length, reads);
});

test('leaving and reopening the screen removes prior data and rechecks current receiving scope', async () => {
  const h = app(); await h.render();
  h.env.focused = false; await h.render();
  h.env.rows = []; h.env.focused = true;
  const nodes = await h.render();
  assert.equal(nodes.some(node => node.type === 'Section'), false);
  assert.ok(nodes.some(node => node.type === 'EmptyState' && node.props.title === 'No transfers'));
  assert.equal(h.calls.filter(call => call[0] === 'read').length, 2);
});
