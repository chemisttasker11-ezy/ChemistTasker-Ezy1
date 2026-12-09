const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createHookScheduler,load,jsx,deferred}=require('./m4-notification-harness.cjs');
const text = node => typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props?.children):'';
const model=load('features/personalCalendar/model.ts',{});
const {calendarZonedTime}=load('../shared-core/src/domains/calendar/presentation.ts',{});
const formatLocal=value=>new Intl.DateTimeFormat('en-AU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
const plain=value=>JSON.parse(JSON.stringify(value));
function harness(){
 const hooks=createHookScheduler();
 const state={user:{id:7},session:0,permission:false,grant:true,choices:[{id:'private',title:'My personal calendar',writable:true}],prompts:0,calls:[],busy:[],conflicts:0,fail:null,busyReads:0,busyFailure:null};
 const saved=id=>({version:1,accountId:id,deviceId:'33333333-3333-4333-8333-333333333333',scopeId:'11111111-1111-4111-8111-111111111111',consentId:null,enabled:false,exportEnabled:true,importEnabled:false,selectedCalendarIds:[],outputCalendarId:null,events:{},recoveryWindow:null});
 state.saved=saved(7);
 state.read=async id=>id===state.saved.accountId?plain(state.saved):saved(id);
 const engine={connect:async options=>{state.calls.push(['connect',options]);if(state.fail)throw Error(state.fail);state.saved={...state.saved,...options,enabled:true,consentId:'consent',lastSyncAt:new Date().toISOString()};return plain(state.saved);},
  sync:async()=>{state.calls.push(['sync']);if(state.fail)throw Error(state.fail);return plain(state.saved);},
  disconnect:async()=>{state.calls.push(['disconnect']);return {...state.saved,enabled:false,lastError:''};}};
 const paper=Object.fromEntries(['Button','Switch','Text'].map(name=>[name,name]));paper.Card=Object.assign(new String('Card'),{Content:'Card.Content'});paper.Checkbox={Item:'Checkbox.Item'};
 const appListeners=new Set();
 const native={AppState:{addEventListener:(_,callback)=>{appListeners.add(callback);return{remove:()=>appListeners.delete(callback)};}},
  Linking:{openSettings:async()=>state.calls.push(['settings'])},Platform:{OS:'android'},View:'View',ScrollView:'ScrollView',StyleSheet:{create:value=>value}};
 const modules={react:hooks.react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':native,'react-native-paper':paper,
  'expo-router':{useRouter:()=>({back:()=>state.calls.push(['back']),replace:destination=>state.calls.push(['replace',destination])})},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
  '@/components/ui/BrandActivityIndicator':{BrandActivityIndicator:'Loading'},'@/components/ui':{ContentState:'ContentState'},'@/context/AuthContext':{useAuth:()=>({user:state.user})},
  '@/utils/authSession':{getSessionGeneration:()=>state.session},'@/constants/tokens':{colors:{pageBg:'white',status:{red:{fg:'red'}}},space:{lg:24,md:16,'3xl':48}},
  '@chemisttasker/shared-core':{calendarZonedTime,personalCalendar:{busy:async id=>{state.busyReads++;if(state.busyFailure)throw Error(state.busyFailure);return{account_id:id,busy:state.busy};},work:async id=>({account_id:id,work:Array.from({length:state.conflicts},()=>({busy_conflict:true}))})}},
  './device':{nativeCalendar:{permission:async()=>state.permission,requestPermission:async()=>{state.prompts++;state.permission=state.grant;return state.grant;},calendars:async()=>state.choices}},
  './runtime':{calendarEngine:()=>engine},'./storage':{readCalendarState:id=>state.read(id)},'./model':model};
 const screen=load('features/personalCalendar/PersonalCalendarScreen.tsx',modules).default;
 const settle=()=>hooks.settle(screen);
 const button=async label=>{const node=(await settle()).find(row=>row.type==='Button'&&text(row)===label);assert.ok(node,label);return node;};
 const press=async label=>{const node=await button(label);assert.notEqual(node.props.disabled,true,label+' disabled');node.props.onPress();return settle();};
 return{state,native,engine,hooks,screen,settle,button,press,appListeners,resume:async()=>{for(const callback of appListeners)callback('active');return settle();},unmount:hooks.unmount};
}
test('actual screen explains separate consent and never requests OS access on load',async()=>{
 const h=harness();const tree=await h.settle();assert.match(text(tree),/Only start and end times/);assert.match(text(tree),/Imported busy time is separate from your manual availability\. It doesn’t change confirmed bookings\./);
 assert.ok(tree.some(row=>row.type==='SafeAreaView'&&row.props.testID==='personal-calendar-screen'));
 assert.equal(h.state.prompts,0);assert.equal(h.state.calls.length,0);assert.equal((await h.button('Save and synchronize')).props.disabled,true);
 const toggles=tree.filter(row=>row.type==='Switch');assert.equal(toggles[0].props.value,true);assert.equal(toggles[1].props.value,false);h.unmount();
});
test('actual consent interaction requires a selected personal calendar and shows private intervals plus conflicts',async()=>{
 const h=harness();await h.press('Allow calendar access');assert.equal(h.state.prompts,1);
 (await h.settle()).find(row=>row.type==='Switch'&&row.props.accessibilityLabel==='Import private busy times').props.onValueChange(true);
 assert.equal((await h.button('Save and synchronize')).props.disabled,true);
 (await h.settle()).find(row=>row.type==='Checkbox.Item'&&row.props.label==='My personal calendar').props.onPress();
 const start='2026-12-03T13:30:00Z',end='2026-12-03T14:15:00Z';
 h.state.busy=[{start_at:start,end_at:end,title:'Do not display private event title'}];h.state.conflicts=1;
 const tree=await h.press('Save and synchronize');assert.deepEqual(plain(h.state.calls[0]),['connect',{exportEnabled:true,importEnabled:true,selectedCalendarIds:['private']}]);
 assert.match(text(tree),/choices saved and synchronized/);
 assert.ok(tree.some(row=>row.props.accessibilityRole==='alert'&&text(row)==='Your calendar overlaps with 1 scheduled work period. Your work schedule hasn’t changed.'));
 const range=tree.find(node=>node.type==='Text'&&text(node).startsWith('Unavailable ·'));
 assert.equal(text(range).replace(/\s+/g,' '),`Unavailable · ${formatLocal(start)} – ${formatLocal(end)}`.replace(/\s+/g,' '));
 assert.doesNotMatch(text(tree),/Do not display private event title/);h.unmount();
});
test('reopening an enabled link loads saved private busy times and existing work conflicts without a new consent',async()=>{
 const h=harness();h.state.permission=true;h.state.saved.enabled=true;h.state.saved.consentId='consent';
 const synchronized='2026-12-03T13:15:00Z';h.state.saved.lastSyncAt=synchronized;
 h.state.busy=[{start_at:'Not a timestamp',end_at:'2026-12-04T01:00:00Z'}];h.state.conflicts=2;
 const tree=await h.settle();assert.equal(h.state.busyReads,1);assert.match(text(tree),/Unavailable/);
 assert.ok(tree.some(row=>row.props.accessibilityRole==='alert'&&text(row)==='Your calendar overlaps with 2 scheduled work periods. Your work schedule hasn’t changed.'));
 assert.match(text(tree),/Time unavailable/);assert.doesNotMatch(text(tree),/Not a timestamp/);
 const status=tree.find(node=>node.type==='Text'&&node.props.testID==='personal-calendar-status');
 assert.ok(text(status).includes(formatLocal(synchronized)));
 assert.doesNotMatch(text(tree),/No imported busy times/);assert.equal(h.state.prompts,0);assert.deepEqual(h.state.calls,[]);h.unmount();
});
test('an initial private busy read failure shows retry guidance instead of a false empty state',async()=>{
 const h=harness();h.state.permission=true;h.state.saved.enabled=true;h.state.saved.consentId='consent';h.state.busyFailure='Connection unavailable';
 let tree=await h.settle();assert.match(text(tree),/Connection unavailable/);assert.match(text(tree),/Private busy times have not been refreshed/);assert.doesNotMatch(text(tree),/No imported busy times/);
 h.state.busyFailure=null;tree=await h.press('Synchronize now');assert.match(text(tree),/No imported busy times/);assert.match(text(tree),/up to date/);h.unmount();
});
test('returning from device settings rechecks permission without a prompt and preserves unsaved choices',async()=>{
 const h=harness();await h.settle();h.state.permission=true;let tree=await h.resume();
 assert.equal(h.state.prompts,0);assert.equal((await h.button('Save and synchronize')).props.disabled,false);
 tree.find(row=>row.type==='Switch'&&row.props.accessibilityLabel==='Import private busy times').props.onValueChange(true);
 (await h.settle()).find(row=>row.type==='Checkbox.Item'&&row.props.label==='My personal calendar').props.onPress();
 await h.resume();await h.press('Save and synchronize');assert.deepEqual(plain(h.state.calls[0]),['connect',{exportEnabled:true,importEnabled:true,selectedCalendarIds:['private']}]);
 h.unmount();assert.equal(h.appListeners.size,0);
});
test('permission withdrawal on resume hides personal choices and prevents misleading enabled sync actions',async()=>{
 const h=harness();h.state.permission=true;h.state.saved.enabled=true;h.state.saved.consentId='consent';h.state.saved.importEnabled=true;h.state.saved.selectedCalendarIds=['private'];
 await h.settle();h.state.permission=false;const tree=await h.resume();
 assert.equal((await h.button('Synchronize now')).props.disabled,true);assert.equal((await h.button('Save and synchronize')).props.disabled,true);
 assert.match(text(tree),/Calendar access unavailable/);assert.equal(tree.some(row=>row.type==='Checkbox.Item'),false);assert.equal(h.state.prompts,0);h.unmount();
});
test('failed refresh retains the displayed private busy times and does not announce complete synchronization',async()=>{
 const h=harness();h.state.permission=true;h.state.saved.enabled=true;h.state.saved.consentId='consent';
 h.state.busy=[{start_at:'2026-12-04T00:00:00Z',end_at:'2026-12-04T01:00:00Z'}];await h.settle();h.state.busyFailure='Refresh unavailable';
 const tree=await h.press('Synchronize now');assert.match(text(tree),/Refresh unavailable/);assert.match(text(tree),/Unavailable/);assert.doesNotMatch(text(tree),/up to date|No imported busy times/);h.unmount();
});
test('denied OS permission offers settings and cannot enable sync',async()=>{
 const h=harness();h.state.grant=false;const tree=await h.press('Allow calendar access');assert.match(text(tree),/access was not allowed/);
 assert.equal((await h.button('Save and synchronize')).props.disabled,true);assert.equal(h.state.calls.length,0);await h.press('Open device settings');assert.deepEqual(h.state.calls,[['settings']]);h.unmount();
});
test('empty native calendar list has clear recovery and cannot import arbitrary calendars',async()=>{
 const h=harness();h.state.choices=[];await h.press('Allow calendar access');
 (await h.settle()).find(row=>row.type==='Switch'&&row.props.accessibilityLabel==='Import private busy times').props.onValueChange(true);
 assert.match(text(await h.settle()),/No visible personal calendars/);assert.equal((await h.button('Save and synchronize')).props.disabled,true);assert.equal(h.state.calls.length,0);h.unmount();
});
test('a device calendar read failure is observable even after permission has been granted',async()=>{
 const h=harness();h.state.permission=true;h.state.choices=null;
 const tree=await h.settle();const error=tree.find(row=>row.type==='Text'&&row.props.testID==='personal-calendar-error');
 assert.ok(error,'The installed flow must reject device-module errors, not only inspect permission.');
 assert.ok(tree.some(row=>row.type==='SafeAreaView'&&row.props.testID==='personal-calendar-screen-error'),'The error observation stays in the viewport when its text is scrolled away.');
 assert.equal(error.props.accessibilityRole,'alert');assert.ok(text(error));assert.equal(h.state.calls.length,0);h.unmount();
});
test('offline failure is displayed without success and can be retried',async()=>{
 const h=harness();await h.press('Allow calendar access');h.state.fail='A connection is needed. Existing busy times were kept.';
 let tree=await h.press('Save and synchronize');assert.match(text(tree),/A connection is needed/);assert.doesNotMatch(text(tree),/choices saved and synchronized/);
 h.state.fail=null;tree=await h.press('Save and synchronize');assert.match(text(tree),/choices saved and synchronized/);assert.equal(h.state.calls.filter(row=>row[0]==='connect').length,2);h.unmount();
});
test('late saved settings from another account never reveal its calendar selection',async()=>{
 const h=harness(),pending=deferred();h.state.permission=true;h.state.read=id=>id===7?pending.promise:Promise.resolve({...h.state.saved,accountId:id});
 await h.settle();h.state.user={id:8};h.state.session++;h.state.choices=[{id:'new',title:'Current account calendar',writable:true}];await h.settle();
 pending.resolve({...h.state.saved,enabled:true,selectedCalendarIds:['private'],lastError:'Old account private error'});
 const tree=await h.settle();assert.doesNotMatch(text(tree),/Old account private error/);assert.equal(h.state.calls.length,0);h.unmount();
});
test('StrictMode effect replay keeps consent controls active',async()=>{
 const h=harness();await h.settle();h.hooks.replayEffects();await h.settle();await h.press('Allow calendar access');await h.press('Save and synchronize');
 assert.equal(h.state.calls.filter(row=>row[0]==='connect').length,1);h.unmount();
});
test('web and signed-out screens never initialize native calendar integration',async()=>{
 const h=harness();h.native.Platform.OS='web';
 const web=(await h.settle()).find(row=>row.type==='ContentState');
 assert.equal(web.props.title,'Link calendars in the mobile app');assert.match(web.props.description,/iPhone or Android/);
 assert.equal(h.state.prompts,0);assert.equal(h.state.busyReads,0);assert.equal(h.state.calls.length,0);
 web.props.onAction();assert.deepEqual(plain(h.state.calls),[['replace','/settings/mobile']]);
 h.state.user=null;
 const guest=(await h.settle()).find(row=>row.type==='ContentState');
 assert.match(guest.props.title,/Sign in/);guest.props.onAction();
 assert.deepEqual(plain(h.state.calls.at(-1)),['replace',{pathname:'/login',params:{returnTo:'/personal-calendar'}}]);
 assert.equal(h.state.prompts,0);assert.equal(h.state.busyReads,0);h.unmount();
});
test('a pending sync cannot complete into a newly signed-in account UI',async()=>{
 const h=harness(),pending=deferred();await h.press('Allow calendar access');h.engine.connect=async()=>pending.promise;
 await h.press('Save and synchronize');h.state.user={id:9};h.state.session++;await h.settle();
 pending.resolve({...h.state.saved,enabled:true,lastError:'Previous account error'});const tree=await h.settle();assert.doesNotMatch(text(tree),/Previous account error|choices saved and synchronized/);h.unmount();
});
test('foreground gate synchronizes on resume and reconnection but never claims background delivery',async()=>{
 const hooks=createHookScheduler(),calls=[],listeners={},timers=[];let user={id:7};
 const app={currentState:'background',addEventListener:(_,callback)=>{listeners.app=callback;return{remove:()=>{delete listeners.app;}};}};
 const gate=load('features/personalCalendar/PersonalCalendarSyncGate.tsx',{
  react:hooks.react,'react-native':{AppState:app,Platform:{OS:'android'}},
  '@react-native-community/netinfo':{addEventListener:callback=>{listeners.net=callback;return()=>{delete listeners.net;};}},
  '@/context/AuthContext':{useAuth:()=>({user})},'./runtime':{calendarEngine:id=>({sync:async()=>calls.push(id)})},
 },{setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:id=>{timers[id-1]=null;}}).default;
 await hooks.settle(gate);assert.deepEqual(calls,[]);listeners.net({isConnected:true});await hooks.flush();assert.deepEqual(calls,[]);
 app.currentState='active';listeners.app('active');await hooks.flush();assert.deepEqual(calls,[7]);
 listeners.net({isConnected:true,isInternetReachable:true});await hooks.flush();assert.deepEqual(calls,[7,7]);
 const stale=timers[0];user={id:8};await hooks.settle(gate);await stale();assert.deepEqual(calls,[7,7,8]);
 hooks.unmount();assert.equal(timers.filter(Boolean).length,0);assert.equal(listeners.app,undefined);
});
