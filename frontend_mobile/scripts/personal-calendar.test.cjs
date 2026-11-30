// Executes the complete production engine. The native/provider adapters are synthetic.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, deferred } = require('./m4-notification-harness.cjs');
const model=load('features/personalCalendar/model.ts',{});
const {createCalendarEngine}=load('features/personalCalendar/engine.ts',{'./model':model});
const plain=value=>JSON.parse(JSON.stringify(value));
const now=Date.parse('2026-11-30T12:00:00Z');
const window=model.synchronizationWindow(now);
const scope='11111111-1111-4111-8111-111111111111',consent='22222222-2222-4222-8222-222222222222',device='33333333-3333-4333-8333-333333333333';
const row=(key='work-1-0',start='2026-12-02T23:00:00+11:00',end='2026-12-03T07:00:00+11:00')=>({key,kind:'BOOKING',start_at:start,end_at:end,timezone:'Australia/Sydney',busy_conflict:false});
function fixture(){
  let state={version:1,accountId:7,deviceId:device,scopeId:scope,consentId:consent,enabled:true,exportEnabled:true,importEnabled:false,selectedCalendarIds:[],outputCalendarId:'work-calendar',events:{},recoveryWindow:window};
  let status={account_id:7,consent_id:consent,export_enabled:true,import_enabled:false,revoked:false,sequence:0,synced_at:null,busy_count:0};
  let snapshot={account_id:7,start:window.start,end:window.end,complete:true,work:[row()]};
  let current=true,online=true,permission=true,nextId=0;
  const events=new Map(),calls=[],uploads=[];
  const native={
    async permission(){return permission;},async requestPermission(){throw Error('Unexpected OS prompt');},
    async calendars(){return [{id:'personal',title:'Private calendar',writable:true},{id:'work-calendar',title:'ChemistTasker work',writable:true}];},
    async ensureOutputCalendar(){calls.push(['ensure']);return 'work-calendar';},
    async events(ids,bounds){calls.push(['read',ids]);return [...events.values()].filter(event=>ids.includes(event.calendarId)&&Date.parse(event.start)<Date.parse(bounds.end)&&Date.parse(event.end)>Date.parse(bounds.start));},
    async event(id){return events.get(id)||null;},
    async create(calendarId,details){const id='created-'+(++nextId);events.set(id,{id,calendarId,...details});calls.push(['create',id]);return id;},
    async update(id,details){events.set(id,{...events.get(id),...details});calls.push(['update',id]);},
    async remove(id){events.delete(id);calls.push(['remove',id]);},
  };
  const api={
    async status(accountId,deviceId){calls.push(['status',accountId,deviceId]);return {...status};},
    async work(accountId,start,end){calls.push(['work',accountId]);return {...snapshot,start,end};},
    async sync(deviceId,body){uploads.push(plain(body));calls.push(['upload']);status.sequence=body.sequence;status.busy_count=body.busy.length;return {...status};},
    async disconnect(){calls.push(['disconnect']);status.revoked=true;return {...status};},
    async connect(deviceId,body){calls.push(['connect',body]);status={...status,consent_id:body.consent_id,revoked:false,export_enabled:body.export_enabled,import_enabled:body.import_enabled,sequence:0};return {...status};},
  };
  const deps={accountId:7,native,api,load:async()=>plain(state),save:async value=>{state=plain(value);},current:()=>current,online:async()=>online,now:()=>now,uuid:()=>consent};
  return {deps,native,api,events,calls,uploads,engine:createCalendarEngine(deps),
    state:()=>state,status:()=>status,snapshot:()=>snapshot,patchState:value=>Object.assign(state,value),patchStatus:value=>Object.assign(status,value),
    setCurrent:value=>current=value,setOnline:value=>online=value,setPermission:value=>permission=value,
    own(id='existing',key='work-1-0'){const value={id,calendarId:'work-calendar',start:row().start_at,end:row().end_at,marker:model.eventMarker(scope,key)};events.set(id,value);return value;},
  };
}

test('initial export and changed overnight work preserve external identity without duplicates',async()=>{
  const f=fixture();await f.engine.sync();const id=f.state().events['work-1-0'];
  assert.equal(f.events.size,1);assert.ok(id);
  f.snapshot().work=[row('work-1-0','2026-12-02T22:00:00+11:00','2026-12-03T08:00:00+11:00')];
  await f.engine.sync();assert.equal(f.events.size,1);assert.equal(f.state().events['work-1-0'],id);
  assert.equal(f.events.get(id).start,'2026-12-02T22:00:00+11:00');assert.equal(f.calls.filter(v=>v[0]==='create').length,1);
});
test('lost native creation response is recovered from its marker without a second event',async()=>{
  const f=fixture(),create=f.native.create;let fail=true;
  f.native.create=async(...args)=>{const id=await create(...args);if(fail){fail=false;throw Error('native response interrupted');}return id;};
  await assert.rejects(f.engine.sync(),/interrupted/);assert.equal(f.events.size,1);assert.deepEqual(f.state().events,{});
  await f.engine.sync();assert.equal(f.events.size,1);assert.equal(f.calls.filter(v=>v[0]==='create').length,1);
  assert.equal(f.state().events['work-1-0'],'created-1');
});
test('cancellation removes only owned nonrecurring exports and deduplicates surviving work',async()=>{
  const f=fixture();f.own('duplicate-one');f.own('duplicate-two');f.own('cancelled','work-2-0');
  const plainEvent={id:'personal-event',calendarId:'work-calendar',start:row().start_at,end:row().end_at};f.events.set(plainEvent.id,plainEvent);
  f.events.set('other-account',{...plainEvent,id:'other-account',marker:model.eventMarker('other-scope','work-2-0')});
  f.events.set('recurring',{...plainEvent,id:'recurring',marker:model.eventMarker(scope,'work-3-0'),recurring:true});
  f.patchState({events:{'work-1-0':'duplicate-one','work-2-0':'cancelled'}});
  await f.engine.sync();assert.deepEqual([...f.events.keys()].sort(),['duplicate-one','other-account','personal-event','recurring']);
  assert.deepEqual(f.state().events,{'work-1-0':'duplicate-one'});
});
for(const kind of ['other-account','partial','duplicate-key','bad-time','bad-timezone'])test(`${kind} work snapshot fails before changing native events`,async()=>{
  const f=fixture();f.own();f.patchState({events:{'work-1-0':'existing'}});
  if(kind==='other-account')f.snapshot().account_id=8;
  if(kind==='partial')f.snapshot().complete=false;
  if(kind==='duplicate-key')f.snapshot().work=[row(),row()];
  if(kind==='bad-time')f.snapshot().work=[row('work-1-0','not-a-date')];
  if(kind==='bad-timezone')f.snapshot().work=[{...row(),timezone:'Invalid/Zone'}];
  await assert.rejects(f.engine.sync());assert.equal(f.events.size,1);assert.equal(f.calls.some(v=>['create','update','remove'].includes(v[0])),false);
});
test('incomplete window cannot silently remove previous work',async()=>{
  const f=fixture();f.own();f.api.work=async()=>({...f.snapshot(),end:'2026-12-01T00:00:00Z',work:[]});
  await assert.rejects(f.engine.sync(),/verified/);assert.equal(f.events.size,1);
});
test('offline sync leaves local work and saved availability unchanged',async()=>{
  const f=fixture();f.setOnline(false);f.own();await assert.rejects(f.engine.sync(),/connection/);
  assert.equal(f.events.size,1);assert.equal(f.calls.length,0);assert.equal(f.uploads.length,0);
});
test('permission withdrawal disconnects busy import without trying to read device events',async()=>{
  const f=fixture();f.setPermission(false);f.own();await f.engine.sync();
  assert.equal(f.state().enabled,false);assert.equal(f.status().revoked,true);assert.equal(f.uploads.length,0);
  assert.equal(f.calls.some(v=>v[0]==='read'),false);assert.match(f.state().lastError,/Restore calendar permission/);
});
test('remote disconnection outage still removes local exports and persists a retry tombstone',async()=>{
  const f=fixture();f.own();f.api.disconnect=async()=>{throw Error('provider unavailable');};
  await f.engine.disconnect();assert.equal(f.state().enabled,false);assert.equal(f.events.size,0);assert.equal(f.state().pendingDisconnect,true);
  f.api.disconnect=async()=>({...f.status(),revoked:true});await f.engine.sync();assert.equal(f.state().pendingDisconnect,false);
});
test('offline logout fence removes local work now and revokes server busy times on reconnect',async()=>{
  const f=fixture();f.own();f.setOnline(false);await f.engine.disconnect();assert.equal(f.events.size,0);assert.equal(f.state().pendingDisconnect,true);
  f.setOnline(true);await f.engine.sync();assert.equal(f.state().pendingDisconnect,false);assert.equal(f.status().revoked,true);
});
test('a newer server consent is never revoked by a stale app session',async()=>{
  const f=fixture();f.own();f.patchStatus({consent_id:'newer-consent'});await f.engine.sync();
  assert.equal(f.state().enabled,false);assert.equal(f.events.size,0);assert.equal(f.calls.some(v=>v[0]==='disconnect'),false);
});
test('import sends only selected calendars merged UTC times and never repeats exported work',async()=>{
  const f=fixture();f.patchState({importEnabled:true,selectedCalendarIds:['personal','work-calendar']});f.patchStatus({import_enabled:true});
  const base={calendarId:'personal',start:'2026-12-04T09:00:00+11:00',end:'2026-12-04T10:00:00+11:00'};
  f.events.set('appointment',{...base,id:'appointment',title:'Personal health appointment',notes:'Private description'});
  f.events.set('overlap',{...base,id:'overlap',start:'2026-12-04T09:30:00+11:00',end:'2026-12-04T11:00:00+11:00'});
  f.events.set('other-export',{...base,id:'other-export',marker:model.eventMarker('other-device','work-99-0')});
  f.events.set('free',{...base,id:'free',free:true});f.events.set('cancelled',{...base,id:'cancelled',cancelled:true});
  await f.engine.sync();assert.equal(f.uploads.length,1);assert.deepEqual(f.uploads[0].busy,[{start_at:'2026-12-03T22:00:00.000Z',end_at:'2026-12-04T00:00:00.000Z'}]);
  assert.equal(JSON.stringify(f.uploads).includes('Personal health'),false);assert.equal(JSON.stringify(f.uploads).includes('Private'),false);
  assert.deepEqual(f.calls.find(v=>v[0]==='read')[1],['personal']);assert.equal(f.uploads[0].sequence,1);
  await f.engine.sync();assert.equal(f.uploads[1].sequence,2);
});
test('withdrawn selected calendar or unreadable occurrence keeps previous busy snapshot',async()=>{
  const f=fixture();f.patchState({importEnabled:true,selectedCalendarIds:['removed']});f.patchStatus({import_enabled:true});
  await assert.rejects(f.engine.sync(),/no longer available/);assert.equal(f.uploads.length,0);assert.equal(f.calls.some(v=>v[0]==='create'),false);
  f.patchState({selectedCalendarIds:['personal']});f.events.set('invalid',{id:'invalid',calendarId:'personal',start:'bad',end:'bad'});
  f.native.events=async()=>[...f.events.values()];await assert.rejects(f.engine.sync(),/unreadable/);assert.equal(f.uploads.length,0);
});
test('no import and no platform prompt occurs before explicit consent',async()=>{
  const f=fixture();f.patchState({enabled:false,consentId:null,outputCalendarId:null,recoveryWindow:null});await f.engine.sync();
  assert.equal(f.calls.length,0);assert.equal(f.uploads.length,0);
  await assert.rejects(f.engine.connect({exportEnabled:false,importEnabled:false,selectedCalendarIds:[]}),/Choose/);
  await assert.rejects(f.engine.connect({exportEnabled:false,importEnabled:true,selectedCalendarIds:[]}),/Choose the calendars/);
  assert.equal(f.calls.length,0);
});
test('lost consent response reuses persisted consent identity on retry',async()=>{
  const f=fixture();f.patchState({enabled:false,consentId:null,outputCalendarId:null,recoveryWindow:null});f.patchStatus({revoked:true,consent_id:null});
  const connect=f.api.connect;let fail=true;
  f.api.connect=async(...args)=>{const response=await connect(...args);if(fail){fail=false;throw Error('response lost');}return response;};
  const options={exportEnabled:true,importEnabled:false,selectedCalendarIds:[]};
  await assert.rejects(f.engine.connect(options),/lost/);assert.equal(f.state().pendingConsent.consentId,consent);
  await f.engine.connect(options);assert.equal(f.state().enabled,true);
  const bodies=f.calls.filter(v=>v[0]==='connect').map(v=>v[1]);assert.deepEqual(bodies[0],bodies[1]);
});
test('duplicate taps never run two native writes concurrently',async()=>{
  const f=fixture(),gate=deferred(),original=f.api.work;f.api.work=async(...args)=>{await gate.promise;return original(...args);};
  const first=f.engine.sync();await assert.rejects(f.engine.sync(),/already running/);gate.resolve();await first;
  assert.equal(f.calls.filter(v=>v[0]==='create').length,1);
});
test('late native creation after account switch is removed and cannot persist new-account state',async()=>{
  const f=fixture(),entered=deferred(),release=deferred(),create=f.native.create;
  f.native.create=async(...args)=>{entered.resolve();await release.promise;return create(...args);};
  const sync=f.engine.sync();await entered.promise;f.setCurrent(false);release.resolve();await assert.rejects(sync,/account changed/);
  assert.equal(f.events.size,0);assert.deepEqual(f.state().events,{});
});
test('late work response after logout cannot upload busy time or write calendar entries',async()=>{
  const f=fixture(),entered=deferred(),release=deferred(),work=f.api.work;
  f.api.work=async(...args)=>{entered.resolve();await release.promise;return work(...args);};
  const sync=f.engine.sync();await entered.promise;f.setCurrent(false);release.resolve();await assert.rejects(sync,/account changed/);
  assert.equal(f.events.size,0);assert.equal(f.uploads.length,0);
});
test('failed import rejects before mutating output and retry remains recoverable',async()=>{
  const f=fixture();f.patchState({importEnabled:true,selectedCalendarIds:['personal']});f.patchStatus({import_enabled:true});f.own();
  f.api.sync=async()=>{throw Error('stale sequence');};await assert.rejects(f.engine.sync(),/stale sequence/);
  assert.equal(f.events.size,1);assert.equal(f.calls.some(v=>['create','remove','update'].includes(v[0])),false);
});
test('full-day calendar occurrences follow DST civil days and clip to the approved window',()=>{
  const bounds={start:'2026-10-02T00:00:00Z',end:'2026-10-07T00:00:00Z'};
  const events=[{id:'all-day',calendarId:'personal',start:'2026-10-04T00:00:00Z',end:'2026-10-05T00:00:00Z',allDayDates:{start:'2026-10-04',end:'2026-10-05',timeZone:'Australia/Sydney'}}];
  const busy=plain(model.privateBusyIntervals(events,bounds));assert.deepEqual(busy,[{start_at:'2026-10-03T14:00:00.000Z',end_at:'2026-10-04T13:00:00.000Z'}]);
  assert.equal(Date.parse(busy[0].end_at)-Date.parse(busy[0].start_at),23*3600000);
  const clipped=plain(model.privateBusyIntervals(events,{start:'2026-10-03T16:00:00Z',end:'2026-10-04T10:00:00Z'}));
  assert.deepEqual(clipped,[{start_at:'2026-10-03T16:00:00.000Z',end_at:'2026-10-04T10:00:00.000Z'}]);
});
test('recurrence occurrences stay separate when free time exists and malformed all-day dates fail closed',()=>{
  const intervals=plain(model.privateBusyIntervals([{id:'series',calendarId:'personal',recurring:true,start:'2026-12-04T00:00:00Z',end:'2026-12-04T01:00:00Z'},
    {id:'series',calendarId:'personal',recurring:true,start:'2026-12-05T00:00:00Z',end:'2026-12-05T01:00:00Z'}],window));
  assert.equal(intervals.length,2);
  assert.throws(()=>model.privateBusyIntervals([{id:'bad',calendarId:'personal',allDayDates:{start:'2026-02-30',end:'2026-03-01',timeZone:'UTC'}}],window),/invalid/);
});
