import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import ts from 'typescript';

const {createScheduler, createLoader, deferred} = createRequire(import.meta.url)('../../../../frontend_mobile/scripts/m4-marketplace-harness.cjs');
const load = createLoader(ts), jsx = (type, props, key) => ({type, props: props ?? {}, key});
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children ?? '');
const shared = load('shared-core/src/marketplaceAgreement.ts', {});
const proposal = () => ({schema_version: 1, mode: 'SELL', amount: '20.00', desired_swap: '', quantity: 1, notes: 'Current private proposal',
  delivery: {method: 'POSTAGE', postage_payer: 'BUYER', postage_organiser: 'SELLER', known_cost: '8.25', quote_required: false, notes: 'Loading bay'}});
function app() {
  const scheduler = createScheduler(), calls = [], writes = [], reads = [], env = {generation: 1}; let keys = 0;
  const row = {id: 'exchange', listing_title: 'Cabinet', listing_mode: 'SELL', quantity: 1, state: 'TERMS_PROPOSED', version: 4,
    messages: [], proposed_terms: proposal(), agreed_terms: {}, terms_defaults: proposal(), allowed_actions: ['propose-terms', 'accept', 'message']};
  const api = {actOnExchange: async (...args) => {calls.push(args); const response = writes.shift(); if (response instanceof Error) throw response; return response?.promise ?? {};},
    getExchange: async () => {reads.push(true); return {...row, version: 5, state: 'TERMS_PROPOSED', proposed_terms: calls.at(-1)[2].terms, terms_defaults: calls.at(-1)[2].terms};},
  };
  const module = load('frontend_web/landing_next/features/marketplace/goods-exchange-manager.tsx', {
    react: scheduler.react, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'}, '@chemisttasker/shared-core': shared,
    '@/shared/browser-session': {getSessionGeneration: () => env.generation}, './api': {marketplaceApi: api},
  }, {crypto: {randomUUID: () => `10000000-0000-4000-8000-${String(++keys).padStart(12, '0')}`}});
  const props = {initial: [row]}, nodes = () => scheduler.render(module.default, props), render = () => scheduler.settled(module.default, props);
  const field = label => nodes().find(node => node.props['aria-label'] === label);
  const change = async (label, value) => {field(label).props.onChange({target: {value, checked: value}}); await render();};
  const submit = () => nodes().find(node => node.type === 'form' && text(node).includes('Goods and delivery agreement')).props.onSubmit({preventDefault() {}});
  return {row, scheduler, calls, writes, reads, env, nodes, render, field, change, submit};
}

test('Next edits actual terms, keeps independent payer/organiser and reuses the same uncertain receipt', async () => {
  const h = app(); await h.render();
  assert.match(h.nodes().map(text).join(' '), /Current private proposal/);
  await h.change('Goods amount (AUD)', '18.50'); await h.change('Known postage cost (AUD)', '6.75');
  await h.change('Agreement notes', 'Meet on Tuesday');
  h.writes.push(Error('response lost')); h.submit(); h.submit(); await h.scheduler.flush(); await h.render();
  assert.equal(h.calls.length, 1);
  const request = h.calls[0][2];
  assert.equal(request.expected_version, 4); assert.equal(request.terms.amount, '18.50');
  assert.equal(request.terms.delivery.known_cost, '6.75');
  assert.equal(request.terms.delivery.postage_payer, 'BUYER'); assert.equal(request.terms.delivery.postage_organiser, 'SELLER');
  assert.equal(request.terms.notes, 'Meet on Tuesday');
  h.submit(); await h.scheduler.flush(); await h.render();
  assert.deepEqual(h.calls[0], h.calls[1]);
  assert.match(h.nodes().map(text).join(' '), /Meet on Tuesday/);
});

test('Next rejects invalid goods/postage data before sending and gives changed proposals a new request key', async () => {
  const h = app(); await h.render(); await h.change('Goods amount (AUD)', '-1'); h.submit(); await h.render();
  assert.equal(h.calls.length, 0); assert.match(h.nodes().map(text).join(' '), /positive goods amount/);
  await h.change('Goods amount (AUD)', '19.00'); h.writes.push(Error('response lost')); h.submit(); await h.scheduler.flush(); await h.render();
  await h.change('Goods amount (AUD)', '17.00'); h.writes.push(Error('response lost')); h.submit(); await h.scheduler.flush();
  assert.notEqual(h.calls[0][2].client_request_id, h.calls[1][2].client_request_id);
});

test('Next renders the immutable agreed snapshot and delivery confirmation without a terms editor', async () => {
  const h = app(); h.row.state = 'ACCEPTED'; h.row.allowed_actions = ['confirm-completion'];
  h.row.agreed_terms = {...proposal(), amount: '16.00', notes: 'Accepted private agreement'};
  h.row.delivery_legs = [{id: 1, confirmed_by_buyer: true, confirmed_by_seller: false}]; await h.render();
  const content = h.nodes().map(text).join(' ');
  assert.match(content, /Agreed terms/); assert.match(content, /AUD 16.00/); assert.match(content, /Accepted private agreement/);
  assert.match(content, /buyer confirmed; seller pending/);
  assert.equal(h.nodes().some(node => node.type === 'button' && text(node) === 'Propose terms'), false);
});

test('Next late proposal response cannot refresh or repopulate the next account', async () => {
  const h = app(), pending = deferred(); h.writes.push(pending); await h.render(); h.submit(); await h.scheduler.flush();
  h.env.generation++; pending.resolve({}); await h.scheduler.flush(); await h.render();
  assert.equal(h.calls.length, 1);
  // The next account is keyed/unmounted by GoodsWorkspace; the old closure cannot fetch or commit.
  assert.equal(h.calls[0][2].expected_version, 4); assert.equal(h.reads.length, 0);
  h.submit(); await h.scheduler.flush(); assert.equal(h.calls.length, 1);
});

test('Next quote-required proposal stays explicit and the server acceptance blocker is visible', async () => {
  const h = app(); h.row.allowed_actions = ['propose-terms']; h.row.acceptance_blocker = 'Agree a known postage cost before accepting this exchange.';
  await h.render(); await h.change('Quote required before agreement', true); h.submit(); await h.scheduler.flush();
  assert.equal(h.calls[0][2].terms.delivery.known_cost, null);
  assert.equal(h.calls[0][2].terms.delivery.quote_required, true);
  assert.match(h.nodes().map(text).join(' '), /Agree a known postage cost/);
  assert.equal(h.nodes().some(node => node.type === 'button' && text(node) === 'Accept terms'), false);
});
