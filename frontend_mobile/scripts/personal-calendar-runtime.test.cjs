const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {load,deferred}=require('./m4-notification-harness.cjs');
const model=load('features/personalCalendar/model.ts',{});
const plain=value=>JSON.parse(JSON.stringify(value));
const scope='11111111-1111-4111-8111-111111111111',device='33333333-3333-4333-8333-333333333333';
const window={start:'2026-11-23T00:00:00Z',end:'2027-05-29T00:00:00Z'};
function storageFixture(){
 const data=new Map(),secure=new Map(),writes=[],removed=[],events=new Map();
 const native={permission:async()=>true,calendars:async()=>[{id:'output'}],events:async()=>[...events.values()],
  event:async id=>events.get(id)||null,remove:async id=>{removed.push(id);events.delete(id);}};
 const asyncStorage={getItem:async key=>data.get(key)||null,setItem:async(key,value)=>{data.set(key,value);}};
 const storage=load('features/personalCalendar/storage.ts',{
  '@react-native-async-storage/async-storage':asyncStorage,'react-native':{Platform:{OS:'android'}},
  'expo-crypto':{randomUUID},'expo-secure-store':{WHEN_UNLOCKED_THIS_DEVICE_ONLY:7,
   getItemAsync:async key=>secure.get(key)||null,setItemAsync:async(key,value,options)=>{writes.push({key,value,options});secure.set(key,value);}},
  './device':{nativeCalendar:native},'./model':model,
 });
 return{storage,data,secure,writes,removed,events,native,asyncStorage};
}
async function enabled(f,accountId=7){
 const state=await f.storage.readCalendarState(accountId);
 Object.assign(state,{scopeId:scope,enabled:true,consentId:randomUUID(),importEnabled:true,selectedCalendarIds:['private'],outputCalendarId:'output',recoveryWindow:window,events:{'work-1-0':'own'}});
 f.events.set('own',{id:'own',calendarId:'output',marker:model.eventMarker(scope,'work-1-0'),start:'2026-12-04T00:00:00Z',end:'2026-12-04T02:00:00Z'});
 await f.storage.writeCalendarState(accountId,state,0);return state;
}
test('device identity uses device-only secure storage and is stable for simultaneous callers',async()=>{
 const f=storageFixture();const values=await Promise.all([f.storage.calendarDeviceId(),f.storage.calendarDeviceId()]);
 assert.equal(values[0],values[1]);assert.equal(f.writes.length,1);assert.equal(f.writes[0].options.keychainAccessible,7);
 assert.equal(f.data.has('ct.personal-calendar.device.v1'),false);
});
test('restored settings from another device cannot import or touch previous device event IDs',async()=>{
 const f=storageFixture();const state=await enabled(f);state.deviceId=device;f.data.set('ct.personal-calendar.v1.7',JSON.stringify(state));
 const restored=await f.storage.readCalendarState(7);assert.equal(restored.enabled,false);assert.equal(restored.consentId,null);assert.deepEqual(plain(restored.events),{});
 assert.notEqual(restored.deviceId,device);assert.notEqual(restored.scopeId,scope);assert.match(restored.lastError,/another device/);
 await f.storage.stopCalendarSession(7);assert.deepEqual(f.removed,[]);
});
test('logout invalidates synchronously and removes only own exports before another read can reconnect',async()=>{
 const f=storageFixture();await enabled(f);f.events.set('personal',{id:'personal',calendarId:'output',start:'2026-12-04T00:00:00Z',end:'2026-12-04T02:00:00Z'});
 const entered=deferred(),release=deferred(),remove=f.native.remove;
 f.native.remove=async id=>{entered.resolve();await release.promise;return remove(id);};
 const pending=f.storage.stopCalendarSession(7);assert.equal(f.storage.calendarEpoch(7),1);await entered.promise;
 let finished=false;const read=f.storage.readCalendarState(7).then(value=>{finished=true;return value;});
 for(let n=0;n<20;n++)await Promise.resolve();assert.equal(finished,false);
 release.resolve();await pending;const state=await read;
 assert.equal(state.enabled,false);assert.equal(state.pendingDisconnect,true);assert.deepEqual(plain(state.events),{});assert.deepEqual(f.removed,['own']);assert.equal(f.events.has('personal'),true);
});
test('delayed state save cannot restore enabled consent after logout fence',async()=>{
 const f=storageFixture(),state=await enabled(f),entered=deferred(),release=deferred(),write=f.asyncStorage.setItem;
 let delay=true;f.asyncStorage.setItem=async(...args)=>{if(delay){delay=false;entered.resolve();await release.promise;}return write(...args);};
 const stale=f.storage.writeCalendarState(7,state,0);await entered.promise;const stop=f.storage.stopCalendarSession(7);release.resolve();
 await assert.rejects(stale,/session ended/);await stop;
 assert.equal((await f.storage.readCalendarState(7)).enabled,false);assert.deepEqual(f.removed,['own']);
});
test('logout without OS permission preserves a cleanup tombstone and never reads personal events',async()=>{
 const f=storageFixture();await enabled(f);f.native.permission=async()=>false;f.native.events=async()=>{throw Error('must not read');};
 await f.storage.stopCalendarSession(7);const state=await f.storage.readCalendarState(7);
 assert.equal(state.enabled,false);assert.equal(state.pendingDisconnect,true);assert.equal(state.events['work-1-0'],'own');assert.deepEqual(f.removed,[]);
});
test('other account settings and imported calendar choices are isolated',async()=>{
 const f=storageFixture();await enabled(f,7);const other=await f.storage.readCalendarState(8);
 assert.equal(other.enabled,false);assert.deepEqual(plain(other.selectedCalendarIds),[]);assert.equal(other.consentId,null);
 await assert.rejects(f.storage.writeCalendarState(8,await f.storage.readCalendarState(7),0),/different account/);
 assert.equal(f.data.has('ct.personal-calendar.v1.8'),false);
});
test('corrupt saved recovery bounds and event ledgers are preserved instead of silently resetting consent',async()=>{
 for(const patch of [{events:[]},{recoveryWindow:{start:'invalid',end:'invalid'}},{accountId:8}]){
  const f=storageFixture(),state=await enabled(f);Object.assign(state,patch);const raw=JSON.stringify(state);f.data.set('ct.personal-calendar.v1.7',raw);
  await assert.rejects(f.storage.readCalendarState(7),/preserved/);assert.equal(f.data.get('ct.personal-calendar.v1.7'),raw);assert.deepEqual(f.removed,[]);
 }
});
function adapterFixture(platform='android'){
 const calls=[],items=[],calendars=[{id:'private',title:'Private notes',allowsModifications:true,timeZone:'Australia/Sydney',isVisible:true,isSynced:true}];
 const native={
  Availability:{FREE:'free',BUSY:'busy'},EventStatus:{CANCELED:'canceled'},EntityTypes:{EVENT:'event'},SourceType:{LOCAL:'local'},CalendarAccessLevel:{OWNER:'owner'},
  getCalendarPermissions:async writeOnly=>{calls.push(['permission',writeOnly]);return{granted:true};},requestCalendarPermissions:async writeOnly=>{calls.push(['request',writeOnly]);return{granted:false};},
  getCalendars:async entity=>{calls.push(['calendars',entity]);return calendars;},getDefaultCalendarSync:()=>({source:{id:'icloud',type:'caldav'}}),
  createCalendar:async options=>{calls.push(['createCalendar',options]);const row={...options,id:'created-calendar',allowsModifications:true};calendars.push(row);return row;},
  listEvents:async(ids,start,end)=>{calls.push(['listEvents',ids,start.toISOString(),end.toISOString()]);return items;},
  ExpoCalendarEvent:{get:async id=>items.find(row=>row.id===id)||null},ExpoCalendar:{get:async id=>({...calendars.find(row=>row.id===id),createEvent:async value=>{calls.push(['createEvent',id,value]);return{id:'created-event'};}})},
 };
 const adapter=load('features/personalCalendar/device.ts',{'react-native':{Platform:{OS:platform}},'expo-calendar':native,'./model':model}).nativeCalendar;
 return{adapter,native,items,calendars,calls};
}
test('current native SDK requests full calendar access explicitly and never requests reminders',async()=>{
 const f=adapterFixture();assert.equal(await f.adapter.permission(),true);assert.equal(await f.adapter.requestPermission(),false);
 assert.deepEqual(f.calls,[['permission',false],['request',false]]);
});
test('visible selected calendars only; recurrence expansion strips titles, locations and private notes',async()=>{
 const f=adapterFixture();f.calendars.push({id:'hidden',title:'Hidden',isVisible:false},{id:'unsynced',title:'Not synced',isSynced:false});
 assert.deepEqual(plain(await f.adapter.calendars()).map(row=>row.id),['private']);
 f.items.push({id:'series',calendarId:'private',startDate:new Date('2026-12-04T09:00:00+11:00'),endDate:new Date('2026-12-04T10:00:00+11:00'),
  title:'Medical appointment',notes:'personal',location:'doctor',recurrenceRule:{frequency:'daily'}});
 const events=plain(await f.adapter.events(['private'],{start:'2026-12-01T00:00:00Z',end:'2027-04-01T00:00:00Z'}));
 assert.equal(events.length,1);assert.equal(events[0].recurring,true);assert.equal(JSON.stringify(events).includes('Medical'),false);assert.equal(JSON.stringify(events).includes('doctor'),false);
 assert.equal(f.calls.filter(row=>row[0]==='listEvents').length,2);for(const call of f.calls.filter(row=>row[0]==='listEvents'))assert.deepEqual(call[1],['private']);
});
test('Android all-day UTC provider dates become civil-day private busy intervals across DST',async()=>{
 const f=adapterFixture();f.items.push({id:'all-day',calendarId:'private',startDate:new Date('2026-10-04T00:00:00Z'),endDate:new Date('2026-10-05T00:00:00Z'),allDay:true});
 const bounds={start:'2026-10-02T00:00:00Z',end:'2026-10-07T00:00:00Z'};
 const events=await f.adapter.events(['private'],bounds),busy=plain(model.privateBusyIntervals(events,bounds));
 assert.deepEqual(busy,[{start_at:'2026-10-03T14:00:00.000Z',end_at:'2026-10-04T13:00:00.000Z'}]);
});
test('iOS output uses the default source and generic work details without reminders or private data',async()=>{
 const f=adapterFixture('ios');await f.adapter.ensureOutputCalendar(scope,null);
 const options=f.calls.find(row=>row[0]==='createCalendar')[1];assert.equal(options.sourceId,'icloud');assert.equal(options.entityType,'event');
 await f.adapter.create('created-calendar',{start:'2026-12-04T00:00:00Z',end:'2026-12-04T08:00:00Z',timeZone:'Australia/Sydney',marker:model.eventMarker(scope,'work-1-0')});
 const details=f.calls.find(row=>row[0]==='createEvent')[2];assert.equal(details.title,'ChemistTasker work shift');assert.equal(details.location,'');assert.deepEqual(plain(details.alarms),[]);assert.equal(details.recurrenceRule,null);
});
test('hidden or read-only output calendar is not replaced with a duplicate calendar',async()=>{
 for(const flags of [{isVisible:false},{isSynced:false},{allowsModifications:false}]){
  const f=adapterFixture();f.calendars.push({id:'output',title:`ChemistTasker work ${scope}`,allowsModifications:true,...flags});
  await assert.rejects(f.adapter.ensureOutputCalendar(scope,'output'),/hidden or read-only/);assert.equal(f.calls.some(row=>row[0]==='createCalendar'),false);
 }
});
test('a recycled calendar ID never adopts an unrelated personal calendar',async()=>{
 const f=adapterFixture();f.calendars.push({id:'output',title:'Family calendar',allowsModifications:true});
 await assert.rejects(f.adapter.ensureOutputCalendar(scope,'output'),/saved work calendar changed/);
 assert.equal(f.calls.some(row=>row[0]==='createCalendar'),false);
 f.calendars[1].title=`ChemistTasker work ${scope}`;assert.equal(await f.adapter.ensureOutputCalendar(scope,'output'),'output');
 f.calendars[1].title='Family calendar';
 await assert.rejects(f.adapter.create('output',{start:'2026-12-04T00:00:00Z',end:'2026-12-04T08:00:00Z',timeZone:'UTC',marker:model.eventMarker(scope,'work-1-0')}),/saved work calendar changed/);
 assert.equal(f.calls.some(row=>row[0]==='createEvent'),false);
 f.calendars[1].title=`ChemistTasker work ${scope}`;
 await f.adapter.create('output',{start:'2026-12-04T00:00:00Z',end:'2026-12-04T08:00:00Z',timeZone:'UTC',marker:model.eventMarker(scope,'work-1-0')});
 assert.equal(f.calls.filter(row=>row[0]==='createEvent').length,1);
});
test('provider lookup permission errors propagate instead of being mistaken for deleted work',async()=>{
 const f=adapterFixture();f.native.ExpoCalendarEvent.get=async()=>{throw Object.assign(Error('denied'),{code:'ERR_PERMISSION_DENIED'});};
 await assert.rejects(f.adapter.event('own'),/denied/);
 f.native.ExpoCalendarEvent.get=async()=>{throw Object.assign(Error('gone'),{code:'ERR_EVENT_NOT_FOUND'});};assert.equal(await f.adapter.event('own'),null);
});
test('late provider-ID reuse never overwrites or deletes a personal event',async()=>{
 const f=adapterFixture();let mutations=0;
 f.items.push({id:'reused',calendarId:'private',startDate:new Date('2026-12-04T00:00:00Z'),endDate:new Date('2026-12-04T01:00:00Z'),notes:'Personal notes',update:async()=>mutations++,delete:async()=>mutations++});
 const marker=model.eventMarker(scope,'work-1-0');
 await assert.rejects(f.adapter.update('reused',{start:'2026-12-04T00:00:00Z',end:'2026-12-04T08:00:00Z',timeZone:'UTC',marker}),/personal changes/);
 await f.adapter.remove('reused',marker);assert.equal(mutations,0);
 f.items[0].notes=marker;await f.adapter.update('reused',{start:'2026-12-04T00:00:00Z',end:'2026-12-04T08:00:00Z',timeZone:'UTC',marker});await f.adapter.remove('reused',marker);assert.equal(mutations,2);
});
test('calendar hiding during provider expansion fails closed before sending an empty busy snapshot',async()=>{
 const f=adapterFixture();f.native.listEvents=async()=>{f.calendars[0].isVisible=false;return[];};
 await assert.rejects(f.adapter.events(['private'],window),/changed during synchronization/);
});
