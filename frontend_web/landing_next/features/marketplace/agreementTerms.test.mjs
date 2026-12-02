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

function enquiryApp() {
  const scheduler = createScheduler(), calls = [], writes = [], reports = [], reportResponses = [];
  const env = {generation: 1, session: {status: 'authenticated', user: {id: 1}}};
  let keys = 0;
  class ApiError extends Error {constructor(message, status) {super(message); this.status = status;}}
  const api = {
    reportListing: async (...args) => {
      reports.push(args);
      const response = reportResponses.shift();
      if (response instanceof Error) throw response;
      return response?.promise ?? {reference: 'fixture-report-reference'};
    },
    getListing: async () => {if (env.missing) throw new ApiError('synthetic private error', 404); return {id: 'listing', title: 'Cabinet', mode: 'SELL', item_amount: '125.00'};},
    getAccess: async () => ({eligible_pharmacies: [{id: 17, label: 'Buying pharmacy'}]}),
    createEnquiry: async (...args) => {
      calls.push(JSON.parse(JSON.stringify(args)));
      const response = writes.shift();
      if (response instanceof Error) throw response;
      return response?.promise ?? {id: 'exchange', state: 'ENQUIRY'};
    },
  };
  const module = load('frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx', {
    react: {...scheduler.react, useId: () => 'fixture-report-panel'}, 'react/jsx-runtime': {jsx, jsxs: jsx}, 'next/link': {default: 'a', __esModule: true},
    'lucide-react': {ArrowLeft: 'Icon', ArrowRight: 'Icon', MapPin: 'Icon', PackageOpen: 'Icon', RefreshCw: 'Icon', ShieldCheck: 'Icon', Truck: 'Icon'},
    '@/shared/session-provider': {useSession: () => env.session},
    '@/shared/browser-session': {loginHref: path => path, getSessionGeneration: () => env.generation},
    '@/lib/chemisttasker-api': {chemistTaskerApi: {marketplace: api}},
    '@/lib/marketplace-image-url': {marketplaceImageUrl: value => value},
    '@chemisttasker/shared-core': {ApiError},
  }, {crypto: {randomUUID: () => `10000000-0000-4000-8000-${String(++keys).padStart(12, '0')}`},
    FormData: class {constructor(values) {this.values = values;} get(name) {return this.values[name];}}});
  const props = {id: 'listing'}, render = () => scheduler.settled(module.default, props);
  const nodes = () => scheduler.render(module.default, props);
  const open = async () => {
    await render();
    nodes().find(node => node.type === 'button' && text(node).includes('Check eligibility and enquire')).props.onClick();
    await render();
  };
  const form = () => nodes().find(node => node.type === 'form');
  const event = (message = 'Please arrange pickup.', buying_pharmacy = '17') => ({preventDefault() {}, currentTarget: {message, buying_pharmacy}});
  const submit = (...args) => form().props.onSubmit(event(...args));
  return {scheduler, calls, writes, env, props, render, nodes, open, form, event, submit, reports, reportResponses, ApiError};
}

test('Next item enquiry leaves initial agreement terms to the canonical server snapshot', async () => {
  const h = enquiryApp(); await h.open(); await h.submit(); await h.render();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0], ['listing', {
    client_request_id: '10000000-0000-4000-8000-000000000001', buying_pharmacy: 17, message: 'Please arrange pickup.',
  }]);
});

test('Next enquiry serializes rapid submissions and ignores a stale completed submit handler', async () => {
  const h = enquiryApp(), pending = deferred(); h.writes.push(pending); await h.open();
  const handler = h.form().props.onSubmit;
  const first = handler(h.event()), second = handler(h.event());
  await h.scheduler.flush(); const inflightCalls = h.calls.length;
  pending.resolve({id: 'exchange', state: 'ENQUIRY'});
  await Promise.all([first, second]);
  assert.equal(inflightCalls, 1);
  await handler(h.event());
  assert.equal(h.calls.length, 1);
  await h.render();
  assert.match(h.nodes().map(text).join(' '), /Enquiry sent/);
});

test('Next enquiry retries the exact uncertain body and locks edited fields until confirmed', async () => {
  const h = enquiryApp(); h.writes.push(Error('response lost')); await h.open();
  await h.submit(); await h.render();
  const before = h.calls[0];
  const locked = h.nodes().filter(node => ['message', 'buying_pharmacy'].includes(node.props.name)).map(node => node.props.disabled);
  await h.submit('Changed message must not replace an uncertain request', '99'); await h.render();
  assert.equal(h.calls.length, 2);
  assert.deepEqual(h.calls[1], before);
  assert.deepEqual(locked, [true, true]);
  assert.match(h.nodes().map(text).join(' '), /Enquiry sent/);
});

test('Next uncertain enquiry keeps its original request through later authority or visibility refusals', async () => {
  for (const status of [403, 404]) {
    const h = enquiryApp(); h.writes.push(Error('response lost'), Object.assign(Error('temporarily refused'), {status}));
    await h.open(); await h.submit(); await h.render();
    const original = h.calls[0];
    await h.submit('Cannot replace unknown result', '99'); await h.render();
    const locked = h.nodes().filter(node => ['message', 'buying_pharmacy'].includes(node.props.name)).map(node => node.props.disabled);
    await h.submit('Still the same request', '18'); await h.render();
    assert.equal(h.calls.length, 3);
    assert.deepEqual(h.calls[1], original);
    assert.deepEqual(h.calls[2], original);
    assert.deepEqual(locked, [true, true]);
    assert.match(h.nodes().map(text).join(' '), /Enquiry sent/);
  }
});

test('Next enquiry preserves an outcome received while the same account is temporarily unavailable', async () => {
  for (const outcome of ['confirmed', 'lost']) {
    const h = enquiryApp(), pending = deferred();
    h.writes.push(pending, Object.assign(Error('temporarily refused'), {status: 403}));
    await h.open(); const flight = h.submit(); await h.scheduler.flush();
    const original = h.calls[0];
    h.env.session = {...h.env.session, status: 'unavailable'}; await h.render();
    if (outcome === 'confirmed') pending.resolve({id: 'exchange', state: 'ENQUIRY'});
    else pending.reject(Error('response lost'));
    await flight; await h.render();
    assert.doesNotMatch(h.nodes().map(text).join(' '), /Enquiry sent/);
    h.env.session = {...h.env.session, status: 'authenticated'}; await h.render();
    await h.submit('Cannot change a hidden outcome', '99'); await h.render();
    const locked = h.nodes().filter(node => ['message', 'buying_pharmacy'].includes(node.props.name)).map(node => node.props.disabled);
    await h.submit('Still cannot replace it', '18'); await h.render();
    assert.equal(h.calls.length, 3);
    assert.deepEqual(h.calls[1], original);
    assert.deepEqual(h.calls[2], original);
    assert.deepEqual(locked, [true, true]);
    assert.match(h.nodes().map(text).join(' '), /Enquiry sent/);
  }
});

test('Next enquiry definitive refusal permits a corrected body with a new request identity', async () => {
  for (const status of [400, 401, 403, 404, 409]) {
    const h = enquiryApp(); h.writes.push(Object.assign(Error('refused'), {status})); await h.open();
    await h.submit(); await h.render();
    await h.submit('Corrected message', '18'); await h.render();
    assert.equal(h.calls.length, 2);
    assert.notEqual(h.calls[1][1].client_request_id, h.calls[0][1].client_request_id);
    assert.equal(h.calls[1][1].message, 'Corrected message');
    assert.equal(h.calls[1][1].buying_pharmacy, 18);
  }
});

test('Next enquiry late response and old handler cannot cross a session generation', async () => {
  const h = enquiryApp(), pending = deferred(); h.writes.push(pending); await h.open();
  const handler = h.form().props.onSubmit, flight = handler(h.event());
  await h.scheduler.flush(); h.env.generation++;
  pending.resolve({id: 'exchange', state: 'ENQUIRY'}); await flight;
  await handler(h.event()); await h.render();
  assert.equal(h.calls.length, 1);
  assert.doesNotMatch(h.nodes().map(text).join(' '), /Enquiry sent/);
});

test('Next enquiry does not submit from a currently unavailable account', async () => {
  const h = enquiryApp(); await h.open(); const handler = h.form().props.onSubmit;
  h.env.session = {...h.env.session, status: 'unavailable'}; await h.render();
  await handler(h.event()); await h.render();
  assert.equal(h.calls.length, 0);
  assert.equal(h.nodes().some(node => node.type === 'form'), false);
});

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

const reportEvent = () => ({preventDefault() {}});
const button = (h, label) => h.nodes().find(node => node.type === 'button' && text(node) === label);
const reportForm = h => h.nodes().find(node => node.type === 'form' && text(node).includes('Why are you reporting this listing?'));
async function readyReport(h, reason) {
  await h.render();
  button(h, 'Report listing').props.onClick();
  await h.render();
  h.nodes().find(node => node.type === 'textarea' && node.props.name === 'reason').props.onChange({target: {value: reason}});
  await h.render();
}

test('a public goods listing can be reported with a trimmed reason and an opaque receipt, signed in or out', async () => {
  for (const session of [{status: 'anonymous', user: null}, {status: 'authenticated', user: {id: 1}}]) {
    const h = enquiryApp(); h.env.session = session;
    await readyReport(h, '  Misleading goods description.  ');
    assert.match(h.nodes().map(text).join(' '), /No photo available/);
    const handle = reportForm(h).props.onSubmit, pending = deferred();
    h.reportResponses.push(pending);
    const first = handle(reportEvent()), second = handle(reportEvent());
    await h.scheduler.flush();
    assert.deepEqual(h.reports, [['listing', 'Misleading goods description.']]);
    pending.resolve({reference: 'fixture-report-reference'});
    await Promise.all([first, second]); await h.render(); await handle(reportEvent());
    assert.equal(h.reports.length, 1);
    assert.equal(h.nodes().find(node => node.props.role === 'status' && text(node).startsWith('Report submitted')).props.children.join(''), 'Report submitted. Reference: fixture-report-reference');
  }
});

test('report validates locally, gives rate limit guidance, and is not offered when a listing is no longer public', async () => {
  const h = enquiryApp();
  await readyReport(h, '   ');
  assert.equal(button(h, 'Submit report').props.disabled, true);
  await reportForm(h).props.onSubmit(reportEvent());
  assert.equal(h.reports.length, 0);
  const reason = () => h.nodes().find(node => node.type === 'textarea' && node.props.name === 'reason');
  reason().props.onChange({target: {value: 'Reportable concern'}}); await h.render();
  h.reportResponses.push(new h.ApiError('raw throttling response', 429));
  await reportForm(h).props.onSubmit(reportEvent()); await h.render();
  assert.match(h.nodes().map(text).join(' '), /Too many reports/);
  assert.doesNotMatch(h.nodes().map(text).join(' '), /raw throttling response/);
  assert.equal(button(h, 'Submit report').props.disabled, false);
  const missing = enquiryApp(); missing.env.missing = true; await missing.render();
  assert.equal(button(missing, 'Report listing'), undefined);
  assert.match(missing.nodes().map(text).join(' '), /This listing is no longer public/);
});

test('an unconfirmed report is not resubmitted; a late receipt is not shown to the next account', async () => {
  const h = enquiryApp();
  await readyReport(h, 'First report.');
  h.reportResponses.push(Error('simulated response loss'));
  const handle = reportForm(h).props.onSubmit;
  await handle(reportEvent()); await h.render(); await handle(reportEvent());
  assert.equal(h.reports.length, 1);
  assert.match(h.nodes().map(text).join(' '), /could not confirm this report/);
  assert.equal(button(h, 'Submit report'), undefined);

  const changed = enquiryApp(), pending = deferred();
  changed.reportResponses.push(pending); await readyReport(changed, 'Account one report.');
  const request = reportForm(changed).props.onSubmit(reportEvent());
  changed.env.generation++; changed.env.session = {status: 'authenticated', user: {id: 9}};
  await changed.render(); pending.resolve({reference: 'old-account-reference'});
  await request; await changed.render();
  assert.doesNotMatch(changed.nodes().map(text).join(' '), /old-account-reference/);
  assert.ok(button(changed, 'Report listing'));
});

test('a definite consent or origin rejection is distinct from a withdrawn listing or an uncertain response', async () => {
  for (const status of [401, 403, 404]) {
    const h = enquiryApp(); await readyReport(h, 'A synthetic report.');
    h.reportResponses.push(new h.ApiError('Do not show internal rejection details.', status));
    await reportForm(h).props.onSubmit(reportEvent()); await h.render();
    const alert = text(h.nodes().find(node => node.props.role === 'alert'));
    assert.match(alert, status === 404 ? /listing can no longer be reported/ : /request could not be verified/);
    assert.doesNotMatch(alert, /could not confirm|internal rejection/);
    assert.equal(button(h, 'Submit report'), undefined);
    assert.equal(h.reports.length, 1);
  }
});

const reportPanel = h => h.nodes().find(node => node.props.id !== undefined && node.props.id === button(h, 'Report listing').props['aria-controls']);
const reasonField = h => h.nodes().find(node => node.type === 'textarea' && node.props.name === 'reason');

test('report disclosure moves focus to the reason and back after Escape or Cancel', async () => {
  const h = enquiryApp(), focus = [];
  await h.render();
  const before = button(h, 'Report listing');
  assert.equal(before.props['aria-expanded'], false);
  before.props.ref.current = {focus: () => focus.push('trigger')};
  assert.equal(reportPanel(h).props.hidden, true);
  before.props.onClick(); await h.render();
  const after = button(h, 'Report listing');
  assert.equal(after.props.ref, before.props.ref);
  assert.equal(after.props['aria-controls'], before.props['aria-controls']);
  assert.equal(after.props['aria-expanded'], true);
  assert.equal(reportPanel(h).props.hidden, false);
  reasonField(h).props.ref({focus: () => focus.push('reason')});
  reasonField(h).props.onChange({target: {value: 'Unsent revision.'}}); await h.render();
  const retainedSubmit = reportForm(h).props.onSubmit;
  let prevented = false, stopped = false;
  reportPanel(h).props.onKeyDown({key: 'Escape', preventDefault() {prevented = true;}, stopPropagation() {stopped = true;}});
  await retainedSubmit(reportEvent()); await h.render();
  assert.deepEqual(focus, ['reason', 'trigger']);
  assert.ok(prevented && stopped);
  assert.equal(button(h, 'Report listing').props['aria-expanded'], false);
  assert.equal(h.reports.length, 0);
  button(h, 'Report listing').props.onClick(); await h.render();
  assert.equal(reasonField(h).props.value, '');
  button(h, 'Cancel report').props.onClick(); await h.render();
  assert.equal(reportPanel(h).props.hidden, true);
  assert.deepEqual(focus, ['reason', 'trigger', 'trigger']);
});

test('an in-flight report cannot be canceled and focus moves to its receipt', async () => {
  const h = enquiryApp(), pending = deferred(), focus = [];
  await readyReport(h, 'Synthetic safety issue');
  const retainedCancel = button(h, 'Cancel report').props.onClick;
  h.reportResponses.push(pending);
  const sending = reportForm(h).props.onSubmit(reportEvent()); await h.render();
  assert.equal(button(h, 'Report listing').props.disabled, true);
  assert.equal(button(h, 'Cancel report').props.disabled, true);
  retainedCancel();
  reportPanel(h).props.onKeyDown({key: 'Escape', preventDefault() {assert.fail('Sending Escape should not act');}, stopPropagation() {assert.fail('Sending Escape should not act');}});
  await h.render();
  assert.equal(reportPanel(h).props.hidden, false);
  pending.resolve({reference: 'fixture-report-reference'});
  await sending; await h.render();
  assert.equal(h.reports.length, 1);
  assert.equal(button(h, 'Cancel report'), undefined);
  assert.equal(button(h, 'Report listing').props.disabled, true);
  const receipt = h.nodes().find(node => node.props.role === 'status' && text(node).startsWith('Report submitted'));
  assert.equal(receipt.props.tabIndex, -1);
  receipt.props.ref({focus: () => focus.push('receipt')});
  assert.deepEqual(focus, ['receipt']);
});
