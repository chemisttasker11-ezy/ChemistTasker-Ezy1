const test = require('node:test');
const assert = require('node:assert/strict');
const {createMarketplace, deferred} = require('./m4-marketplace-harness.cjs');
const id = 'cabinet-exchange';
const control = {id, listing: 'cabinet', buying_pharmacy: 17, listing_title: 'Oak cabinet', version: 4,
  state: 'ACCEPTED', allowed_actions: ['message', 'confirm-completion'], quantity: 1,
  buyer_confirmed: false, seller_confirmed: false, messages: [{id: 1, author_label: 'Buyer', body: 'Private pickup details'}],
  agreed_terms: {}, proposed_terms: {}};

function setup(h = createMarketplace()){
  const writes = [], reads = [], generic = [], messages = [];
  let result = control;
  let response = async () => {throw Error('lost response');};
  h.env.screen = 'exchange-detail';h.env.params = {id};
  h.api.listExchanges = async () => assert.fail('Read one exchange, not the entire list');
  h.api.getExchange = async requested => {
    reads.push(requested); if(result instanceof Error)throw result;
    return result?.promise?result.promise:result;
  };
  h.api.listExchangeMessages = async requested => {messages.push(requested);return control.messages;};
  h.api.actOnExchange = async (...args) => {generic.push(args);assert.fail('Completion must not use the replayable generic mutation');};
  h.api.confirmExchangeCompletion = async (...args) => {
    writes.push(args);
    assert.ok([...h.storage.values()].includes('4'), 'The read-only fence is saved before writing');
    return response();
  };
  return {...h,writes,reads,generic,messages,setResult: value => {result=value;},setResponse: value => {response=value;}};
}
const exists = (h,type,label)=>h.currentNodes().find(n=>n.type===type&&(n.props.children===label||n.props.title===label));
const verifyPending = h => {
  assert.ok(exists(h,'Section','Status not yet verified'));
  assert.equal(exists(h,'Button','Confirm completion'),undefined);
  assert.equal(exists(h,'Button','Send message'),undefined);
  assert.equal(h.currentNodes().some(n=>n.type==='DataRow'&&n.props.subtitle==='Private pickup details'),false);
};
const run = async (h,label)=> {h.click(label); await h.flush(); await h.render();};
const fresh = (extra={}) => ({...control, version: 5, buyer_confirmed: true, allowed_actions: ['message'], ...extra});
const failure = (status,code)=>Object.assign(Error('Synthetic error'),{status,payload:{code}});

test('buyer: lost response never repeats completion; unchanged, wrong scope and other-party reads cannot clear the fence', async () => {
  const h=setup(); await h.render();
  h.clickSameRender('Confirm completion'); await h.flush(); await h.render();
  verifyPending(h);assert.equal(h.writes.length,1);assert.deepEqual(h.reads,[id,id]);
  assert.equal(h.writes[0][0],id);assert.equal(h.writes[0][1].expected_version,4);
  assert.match(h.writes[0][1].client_request_id,/^[0-9a-f-]{36}$/i);
  assert.deepEqual(h.generic,[]);
  h.setResult(fresh({buying_pharmacy: 99}));await run(h,'Check status');verifyPending(h);
  h.setResult(fresh({id:'other'}));await run(h,'Check status');verifyPending(h);
  h.setResult(fresh({buyer_confirmed:false,seller_confirmed:true,allowed_actions: control.allowed_actions}));await run(h,'Check status');verifyPending(h);
  h.setResult(fresh());await run(h,'Check status');
  assert.ok(exists(h,'Text','Exchange status updated.'));
  assert.ok(exists(h,'InfoNote','Accepted exchange'), 'The other participant has not completed handover');
  assert.equal(exists(h,'Button','Confirm completion'),undefined);
  assert.equal(h.storage.size,0);assert.equal(h.writes.length,1);
  assert.ok(h.reads.every(route => route===id));
});

test('seller: a receipt does not imply completion; restart restores the fence and only fresh evidence clears it', async () => {
  const h=setup();h.setResponse(async()=>({id,version:5,state:'COMPLETED'}));await h.render();
  h.setResult(failure(503));await run(h,'Confirm completion');verifyPending(h);
  assert.ok(exists(h,'Text','Your confirmation was received. Check the exchange for the latest status.'));
  const next=setup(h.restart());await next.render();verifyPending(next);
  assert.ok(exists(next,'Button','My exchanges'));
  const read=deferred();next.setResult(read);next.clickSameRender('Check status');await next.flush();
  assert.equal(next.reads.length,2);verifyPending(next);
  read.resolve(fresh({state:'COMPLETED',seller_confirmed:true}));await next.flush();await next.render();
  assert.ok(exists(next,'Text','Exchange status updated.'));
  assert.equal(exists(next,'InfoNote','Accepted exchange'),undefined);
  assert.equal(next.writes.length,0);
});

test('definitively refused version: requires exact status read before a fresh user-selected action', async () => {
  const h=setup();h.setResponse(async()=>{throw failure(409,'STALE_VERSION');});await h.render();
  h.setResult(failure(503));await run(h,'Confirm completion');verifyPending(h);
  assert.ok(exists(h,'Text','The confirmation wasn’t recorded. Check the exchange before taking another action.'));
  h.setResult(fresh({buyer_confirmed:false,seller_confirmed:true,allowed_actions:control.allowed_actions}));
  await run(h,'Check status');assert.ok(exists(h,'Button','Confirm completion'));assert.equal(h.writes.length,1);
});

test('lost authority removes the exchange and offers the direct exchanges destination', async () => {
  const h=setup();await h.render();h.setResult(failure(403));await run(h,'Confirm completion');
  const unavailable=exists(h,'EmptyState','This exchange is no longer available');
  assert.ok(unavailable);assert.equal(unavailable.props.actionLabel,'Back to my exchanges');
  unavailable.props.onAction();
  assert.equal(h.nav.at(-1)?.[0],'replace');assert.equal(h.nav.at(-1)?.[1],'/marketplace/exchanges');
  assert.equal(exists(h,'Button','Check status'),undefined);assert.equal(h.writes.length,1);
});

test('account change during completion cannot start a read under the next account', async () => {
  const h=setup(), pending=deferred();h.setResponse(()=>pending.promise);await h.render();h.click('Confirm completion');await h.flush();
  h.env.user={id:2002,role:'OWNER'};h.env.generation=1;h.setResult(failure(404));await h.render();
  const reads=h.reads.length;pending.resolve({id,version:5,state:'ACCEPTED'});await h.flush();await h.render();
  assert.equal(h.reads.length,reads);assert.ok(exists(h,'EmptyState','This exchange is no longer available'));
  assert.equal(exists(h,'Section','Status not yet verified'),undefined);assert.equal(h.writes.length,1);
});

test('unreadable local status does not permit a completion request', async () => {
  const h=setup();h.failReads('exchange_confirmation');await h.render();verifyPending(h);
  assert.ok(exists(h,'Text','We couldn’t read the saved exchange status on this device.'));
  assert.equal(h.writes.length,0);h.failingReads.delete('exchange_confirmation');await run(h,'Check again');
  assert.ok(exists(h,'Button','Confirm completion'));
});

test('queued storage operations read and update the same captured environment and account key', async () => {
  const h=setup();
  const {reserveMarketplaceCompletionCheck:reserve,loadMarketplaceCompletionCheck:load,
    clearMarketplaceCompletionCheck:clear}=h.draftModule;
  h.env.baseURL='https://scope-a.invalid/api';
  const barrier=h.pauseNextWrite(), first=reserve('1001',id,4), queued=reserve('1001',id,5), cleanup=clear('1001',id,4);
  await h.flush();
  h.env.baseURL='https://scope-b.invalid/api';
  await reserve('1001',id,9);await reserve('2002',id,10);
  barrier.resolve();
  assert.equal((await first).created,true);
  assert.equal((await queued).version,4);assert.equal((await queued).created,false);
  await cleanup;
  assert.equal(await load('1001',id),9);assert.equal(await load('2002',id),10);
  h.env.baseURL='https://scope-a.invalid/api';assert.equal(await load('1001',id),null);
});

test('a completion POST denied by authority does not trigger any further participant read or a replay', async () => {
  const h=setup();h.setResponse(async()=>{throw failure(401);});await h.render();await run(h,'Confirm completion');
  assert.ok(exists(h,'EmptyState','This exchange is no longer available'));
  assert.deepEqual(h.reads,[id]);assert.equal(h.writes.length,1);
});
