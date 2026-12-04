import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import ts from 'typescript';

// Reuse the existing React lifecycle runner; both clients execute their real component source.
const {createScheduler, createLoader, deferred} = createRequire(import.meta.url)('../../../../frontend_mobile/scripts/m4-marketplace-harness.cjs');
const load = createLoader(ts);
const jsx = (type, props, key) => ({type, props: props || {}, key});
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join(' ') : node?.props ? text(node.props.children) : '';
const transfer = {id: 8, listing_title: 'Protected cabinet', source_pharmacy: {id: 1, label: 'Source'},
  destination_pharmacy: {id: 2, label: 'Receiving'}, state: 'PROPOSED', version: 4,
  transport_terms: {instructions: 'Private receiving desk'}, allowed_actions: ['authorise', 'decline']};

function app() {
  const scheduler = createScheduler(), calls = [], reads = [], writes = [];
  const env = {generation: 1, user: {id: 10}, status: 'authenticated', rows: [transfer]};
  const take = async (queue, fallback) => {
    if (!queue.length) return fallback;
    const value = queue.shift(); if (value instanceof Error) throw value;
    return value?.promise ?? value;
  };
  const api = {
    listInternalTransfers: async page => {calls.push(['read', env.user.id, page]); return take(reads, {results: env.rows, next: null});},
    actOnInternalTransfer: async (...args) => {calls.push(['act', ...args]); return take(writes, {});},
    createInternalTransfer: async (...args) => {calls.push(['create', ...args]); return {};},
  };
  const module = load('frontend_web/landing_next/features/marketplace/internal-transfers.tsx', {
    react: scheduler.react, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'},
    'next/link': {__esModule: true, default: 'Link'},
    '@/shared/session-provider': {useSession: () => env},
    '@/shared/browser-session': {getSessionGeneration: () => env.generation, loginHref: path => '/login?returnTo=' + path},
    './api': {marketplaceApi: api},
  }, {window: {addEventListener() {}, removeEventListener() {}}, crypto: {randomUUID: () => '11111111-1111-4111-8111-111111111111'}});
  const render = () => scheduler.settled(module.default, {});
  const nodes = () => scheduler.render(module.default, {});
  const button = label => nodes().find(node => node.type === 'button' && text(node) === label);
  return {scheduler, module, env, calls, reads, writes, render, nodes, button};
}

test('actual Next receiving inbox offers only authorized actions and prevents duplicate decisions', async () => {
  const h = app(); await h.render();
  assert.equal(h.button('Confirm dispatched'), undefined);
  const pending = deferred(); h.writes.push(pending);
  const click = h.button('Approve receiving').props.onClick;
  click(); click(); await h.scheduler.flush();
  assert.equal(h.calls.filter(call => call[0] === 'act').length, 1);
  assert.deepEqual(h.calls.find(call => call[0] === 'act').slice(1, 4), [8, 'authorise', 4]);
  pending.resolve({}); await h.scheduler.flush();
});

test('actual Next receiving inbox clears protected details after refusal and fences old-account responses', async () => {
  const h = app(); await h.render();
  h.writes.push(Error('PRIVATE_DATABASE_TRACE'));
  h.button('Decline transfer').props.onClick(); await h.scheduler.flush();
  const failed = await h.render();
  assert.equal(failed.some(node => node.type === 'h2' && text(node) === 'Protected cabinet'), false);
  assert.equal(failed.some(node => text(node).includes('PRIVATE_DATABASE_TRACE')), false);
  const pending = deferred(); h.reads.push(pending); h.button('Refresh').props.onClick(); await h.scheduler.flush();
  h.env.user = {id: 20}; h.env.generation++; h.env.rows = []; await h.render();
  pending.resolve({results: [transfer], next: null}); await h.scheduler.flush();
  assert.equal((await h.render()).some(node => node.type === 'h2' && text(node) === 'Protected cabinet'), false);
});

test('actual Next proposal excludes source pharmacy and refuses a removed destination choice', async () => {
  const h = app();
  let props = {listing: {id: 'listing', pharmacy: {id: 1}}, pharmacies: [{id: 1, label: 'Source'}, {id: 2, label: 'Receiving'}]};
  let nodes = await h.scheduler.settled(h.module.InternalTransferProposal, props);
  assert.equal(nodes.some(node => node.type === 'option' && node.props.value === 1), false);
  nodes.find(node => node.type === 'select').props.onChange({target: {value: '2'}});
  props = {...props, pharmacies: [{id: 1, label: 'Source'}, {id: 3, label: 'Changed scope'}]};
  nodes = await h.scheduler.settled(h.module.InternalTransferProposal, props);
  nodes.find(node => node.type === 'form').props.onSubmit({preventDefault() {}});
  await h.scheduler.flush();
  assert.equal(h.calls.filter(call => call[0] === 'create').length, 0);
});
