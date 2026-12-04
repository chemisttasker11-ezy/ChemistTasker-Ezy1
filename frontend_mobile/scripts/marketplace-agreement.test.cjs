const test = require('node:test');
const assert = require('node:assert/strict');
const {createMarketplace, deferred} = require('./m4-marketplace-harness.cjs');
const proposal = () => ({schema_version: 1, mode: 'SELL', amount: '20.00', desired_swap: '', quantity: 1, notes: 'Current private proposal',
  delivery: {method: 'POSTAGE', postage_payer: 'BUYER', postage_organiser: 'SELLER', known_cost: '8.25', quote_required: false, notes: 'Loading bay'}});

async function enquiryApp(eligibility = {can_enquire: true}) {
  const h = createMarketplace(), calls = [], checks = [];
  h.env.screen = 'item'; h.env.params = {id: 'listing'};
  h.api.getListing = async () => ({id: 'listing', title: 'Cabinet', mode: 'SELL', item_amount: '125.00'});
  h.api.getAccess = async () => ({can_trade_personally: true, can_trade_for_pharmacy: true, blockers: [], eligible_pharmacies: [{id: 17, label: 'Buying pharmacy'}]});
  h.api.getEligibility = async (...args) => {checks.push(args); return eligibility.promise ?? eligibility;};
  h.api.createEnquiry = async (...args) => {calls.push(args); return {id: 'exchange', state: 'ENQUIRY'};};
  await h.render(); h.click('Check eligibility & enquire'); await h.render();
  h.currentNodes().find(node => node.type === 'Field' && node.props.label === 'Message to seller').props.onChangeText('Please arrange pickup.');
  h.currentNodes().find(node => node.type === 'Chip' && node.props.children === 'Buying pharmacy').props.onPress();
  await h.render();
  return {...h, enquiryCalls: calls, eligibilityChecks: checks};
}

test('native enquiry uses current buying scope and leaves initial agreement terms to the server', async () => {
  const h = await enquiryApp();
  h.clickSameRender('Send gated enquiry'); await h.flush(); await h.render();
  assert.equal(h.enquiryCalls.length, 1);
  const [listing, body] = h.enquiryCalls[0];
  assert.equal(listing, 'listing');
  assert.match(body.client_request_id, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(JSON.parse(JSON.stringify(body)), {
    client_request_id: body.client_request_id, buying_pharmacy: 17, message: 'Please arrange pickup.',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(h.eligibilityChecks)), [['listing', {pharmacy: 17}]]);
});

test('native rejected or superseded eligibility never creates an enquiry', async () => {
  const denied = await enquiryApp({can_enquire: false, blocker: {message: 'Current pharmacy authority is required.'}});
  denied.click('Send gated enquiry'); await denied.flush(); await denied.render();
  assert.equal(denied.enquiryCalls.length, 0);
  const pending = deferred(), switched = await enquiryApp(pending);
  switched.click('Send gated enquiry'); await switched.flush();
  switched.env.user = {id: 2002, role: 'OWNER'}; await switched.render();
  pending.resolve({can_enquire: true}); await switched.flush(); await switched.render();
  assert.equal(switched.enquiryCalls.length, 0);
});

function app() {
  const h = createMarketplace(), calls = [], writes = [], reads = [];
  h.env.screen = 'exchange-detail'; h.env.params = {id: 'exchange'};
  let row = {id: 'exchange', listing_title: 'Cabinet', listing_mode: 'SELL', quantity: 1, state: 'TERMS_PROPOSED', version: 4,
    messages: [], proposed_terms: proposal(), agreed_terms: {}, terms_defaults: proposal(), allowed_actions: ['propose-terms', 'accept', 'message']};
  h.api.listExchanges = async () => [row]; h.api.getExchange = async () => {reads.push(h.env.user.id); return row;}; h.api.listExchangeMessages = async () => [];
  h.api.actOnExchange = async (...args) => {calls.push(args); const response = writes.shift(); if (response instanceof Error) throw response;
    if (response?.promise) return response.promise;
    row = {...row, version: row.version + 1, proposed_terms: args[2].terms, terms_defaults: args[2].terms}; return {};};
  const field = label => h.currentNodes().find(node => node.type === 'Field' && node.props.label === label);
  const change = async (label, value) => {field(label).props.onChangeText(value); await h.render();};
  return {...h, row, calls, writes, reads, field, change};
}

test('native edits real proposal and retries the same request with independent payer/organiser', async () => {
  const h = app(); await h.render(); await h.change('Goods amount (AUD)', '18.50'); await h.change('Known postage cost (AUD)', '6.75');
  await h.change('Agreement notes', 'Meet on Tuesday'); h.writes.push(Error('response lost'));
  h.clickSameRender('Propose terms'); await h.flush(); await h.render();
  assert.equal(h.calls.length, 1); const request = h.calls[0][2];
  assert.equal(request.expected_version, 4); assert.equal(request.terms.amount, '18.50');
  assert.equal(request.terms.delivery.known_cost, '6.75'); assert.equal(request.terms.delivery.postage_payer, 'BUYER');
  assert.equal(request.terms.delivery.postage_organiser, 'SELLER'); assert.equal(request.terms.notes, 'Meet on Tuesday');
  h.click('Propose terms'); await h.flush(); await h.render(); assert.deepEqual(h.calls[0], h.calls[1]);
  assert.ok(h.currentNodes().some(node => node.type === 'DataRow' && node.props.subtitle === 'Meet on Tuesday'));
});

test('native validation blocks malformed values and a revised uncertain proposal gets a new key', async () => {
  const h = app(); await h.render(); await h.change('Known postage cost (AUD)', '-1'); h.click('Propose terms'); await h.render();
  assert.equal(h.calls.length, 0); assert.ok(h.currentNodes().some(node => node.type === 'InfoNote' && node.props.title === 'Check the proposal'));
  await h.change('Known postage cost (AUD)', '2.00'); h.writes.push(Error('lost response')); h.click('Propose terms'); await h.flush(); await h.render();
  await h.change('Goods amount (AUD)', '18.00'); h.writes.push(Error('lost response')); h.click('Propose terms'); await h.flush();
  assert.notEqual(h.calls[0][2].client_request_id, h.calls[1][2].client_request_id);
});

test('native agreed snapshot and delivery confirmation remain visible without mutable controls', async () => {
  const h = app(); h.row.state = 'ACCEPTED'; h.row.allowed_actions = ['confirm-completion'];
  h.row.agreed_terms = {...proposal(), amount: '16.00', notes: 'Accepted private agreement'};
  h.row.delivery_legs = [{id: 1, confirmed_by_buyer: true, confirmed_by_seller: false}]; await h.render();
  assert.ok(h.currentNodes().some(node => node.type === 'Section' && node.props.title === 'Agreed terms'));
  assert.ok(h.currentNodes().some(node => node.type === 'DataRow' && node.props.subtitle === 'AUD 16.00'));
  assert.ok(h.currentNodes().some(node => node.type === 'DataRow' && node.props.subtitle === 'Buyer confirmed; seller pending.'));
  assert.equal(h.currentNodes().some(node => node.type === 'Button' && node.props.children === 'Propose terms'), false);
});

test('native late proposal result cannot reload private terms after account replacement', async () => {
  const h = app(), pending = deferred(); h.writes.push(pending); await h.render(); h.click('Propose terms'); await h.flush();
  h.env.user = {id: 2002, role: 'OWNER'}; h.env.generation = 1;
  h.api.listExchanges = async () => []; h.api.getExchange = async () => null; await h.render();
  const reads = h.reads.length; pending.resolve({}); await h.flush(); await h.render();
  assert.equal(h.reads.length, reads);
  assert.equal(h.currentNodes().some(node => node.type === 'DataRow' && node.props.subtitle === 'Current private proposal'), false);
});

test('native quote proposal clears a previous cost and displays server acceptance blocker', async () => {
  const h = app(); h.row.allowed_actions = ['propose-terms']; h.row.acceptance_blocker = 'Agree a known postage cost before accepting this exchange.';
  await h.render(); h.currentNodes().find(node => node.type === 'Chip' && node.props.children === 'Quote required before agreement').props.onPress(); await h.render();
  h.click('Propose terms'); await h.flush();
  assert.equal(h.calls[0][2].terms.delivery.known_cost, null); assert.equal(h.calls[0][2].terms.delivery.quote_required, true);
  assert.equal(h.currentNodes().some(node => node.type === 'Button' && node.props.children === 'Accept terms'), false);
});
