import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import ts from 'typescript';

const {createScheduler, createLoader, deferred} = createRequire(import.meta.url)('../../../../frontend_mobile/scripts/m4-marketplace-harness.cjs');
const load = createLoader(ts);
const jsx = (type, props, key) => ({type, props: props ?? {}, key});
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children ?? '');

function app(mode = 'listing') {
  const scheduler = createScheduler(), calls = [], writes = [], env = {generation: 1}, refreshed = [];
  let counter = 0;
  const row = mode === 'listing' ? {id: 'listing', version: 3, allowed_actions: ['relist']} : {
    id: 'exchange', listing: 'listing', listing_title: 'Private cabinet', state: 'ENQUIRY', version: 2,
    messages: [], proposed_terms: {}, agreed_terms: {}, allowed_actions: ['message', 'cancel'],
  };
  const api = {
    actOnListing: async (...args) => {calls.push(args); const result = writes.shift(); if (result instanceof Error) throw result; return result?.promise ?? {};},
    actOnExchange: async (...args) => {calls.push(args); const result = writes.shift(); if (result instanceof Error) throw result; return result?.promise ?? {};},
    getExchange: async () => ({...row, state: 'CANCELLED', version: 3, allowed_actions: ['message']}),
  };
  const module = load(`frontend_web/landing_next/features/marketplace/${mode === 'listing' ? 'listing-lifecycle-actions' : 'goods-exchange-manager'}.tsx`, {
    react: scheduler.react, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'},
    '@/shared/browser-session': {getSessionGeneration: () => env.generation}, './api': {marketplaceApi: api},
    '@chemisttasker/shared-core': load('shared-core/src/marketplaceAgreement.ts', {}),
  }, {crypto: {randomUUID: () => `10000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`}});
  const props = mode === 'listing' ? {row, onSaved: async () => refreshed.push(true)} : {initial: [row]};
  const render = () => scheduler.settled(module.default, props);
  const button = label => scheduler.render(module.default, props).find(node => node.type === 'button' && text(node) === label);
  return {scheduler, calls, writes, env, refreshed, row, props, render, button};
}

test('Next relist uses server permissions, current version and one stable receipt across an interrupted retry', async () => {
  const h = app(); await h.render();
  assert.equal(h.button('Withdraw'), undefined);
  h.writes.push(Error('lost response'));
  const click = h.button('Relist and make available').props.onClick;
  click(); click(); await h.scheduler.flush(); await h.render();
  assert.equal(h.calls.length, 1);
  h.button('Relist and make available').props.onClick(); await h.scheduler.flush();
  assert.deepEqual(h.calls[0], h.calls[1]);
  assert.deepEqual(h.calls[0].slice(0, 3), ['listing', 'relist', 3]);
  assert.match(h.calls[0][3], /^[a-f\d-]{36}$/);
  assert.equal(h.refreshed.length, 1);
});

test('Next stale account relist response cannot refresh another account and no unavailable action is rendered', async () => {
  const h = app(), pending = deferred(); h.writes.push(pending); await h.render();
  h.button('Relist and make available').props.onClick(); await h.scheduler.flush();
  h.env.generation++; pending.resolve({}); await h.scheduler.flush();
  assert.equal(h.refreshed.length, 0);
  h.row.allowed_actions = []; await h.render();
  assert.equal(h.button('Relist and make available'), undefined);
});

test('Next buyer cancellation is keyed once and refreshed server actions remove the button', async () => {
  const h = app('exchange'); await h.render();
  assert.equal(h.button('Accept terms'), undefined);
  const pending = deferred(); h.writes.push(pending);
  const click = h.button('Cancel interest or offer').props.onClick;
  click(); click(); await h.scheduler.flush();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][1], 'cancel');
  assert.equal(h.calls[0][2].expected_version, 2);
  assert.match(h.calls[0][2].client_request_id, /^[a-f\d-]{36}$/);
  pending.resolve({}); await h.scheduler.flush(); await h.render();
  assert.equal(h.button('Cancel interest or offer'), undefined);
});

test('Next accepted exchanges show completion without pending-interest cancellation', async () => {
  const h = app('exchange');
  h.row.state = 'ACCEPTED'; h.row.allowed_actions = ['message', 'confirm-completion'];
  await h.render();
  assert.equal(h.button('Cancel interest or offer'), undefined);
  assert.ok(h.button('Confirm completion'));
});
