import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHookScheduler,jsx,deferred,load} from '../../../../frontend_mobile/scripts/m4-notification-harness.cjs';
const {formatSlotHours,formatSlotDate,formatSlotLabel}=load('../shared-core/src/utils/slotDisplay.ts', {}, {}, ts);
const source=readFileSync(new URL('./WorkerAttendancePage.tsx',import.meta.url),'utf8');
const text=(node)=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props?.children):'';
const button=tree=>tree.find(n=>n.type==='Button'&&text(n)==='Acknowledge week');
const V1='2026-12-02T20:02:03.123456+00:00', V2='2026-12-02T20:08:43.123456+00:00';
const row=(assignment,period,publishedAt,more={})=>({assignment_id:assignment,period_id:period,pharmacy_id:10,pharmacy_name:'Fixture Pharmacy',slot_date:'2026-12-04',start_time:'08:00',end_time:'16:00',role:'PHARMACIST',can_acknowledge:true,is_acknowledged:false,published_at:publishedAt,...more});
function mount({holdClockStatus=false}={}){
 const h=createHookScheduler(),exports={},reads=[],posts=[],statusReads=[];
 let id=101,generation=1;
 const generic=new Proxy({},{get:(_,name)=>String(name)});
 const mocked={react:h.react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@mui/material':generic,'lucide-react':generic,moment:()=>({format:()=>''}),
 'react-router-dom':{useNavigate:()=>()=>{}},'../../constants/brandTheme':{BRAND_COLORS:new Proxy({},{get:()=>'#421CAD'})},'../../contexts/AuthContext':{useAuth:()=>({user:{id,role:'PHARMACIST'}})},
 '../../../landing_next/shared/browser-session':{getSessionGeneration:()=>generation},
 '@chemisttasker/shared-core':{formatSlotHours,formatSlotDate,formatSlotLabel,attendance:{getWorkerStatus:()=>{
  if(!holdClockStatus)return Promise.resolve({has_active_session:false});
  const d=deferred();statusReads.push(d);return d.promise;
 },getWorkerCoverTerms:async()=>[]},formatAttendanceMinutes:()=>'',rosterV2:{
 getWorkerRoster(){const d=deferred();reads.push(d);return d.promise;},acknowledge(body){const d=deferred();posts.push({body:JSON.parse(JSON.stringify(body)),...d});return d.promise;}}},
 '../dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog':generic,'../../components/ui/PageHeader':'PageHeader','../../components/ui/IconTile':'IconTile','../../components/dashboard/DashboardContentState':'DashboardContentState','../../components/ui/Hint':{Hint:'Hint'},'../../components/ui/Pill':{Pill:'Pill'},'../../utils/labels':{ humanizeEnum:value=>value }};
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText;
 vm.runInNewContext(code,{exports,console,setInterval:()=>1,clearInterval:()=>{},require(specifier){assert.ok(specifier in mocked,specifier);return mocked[specifier];}});
 return {reads,posts,statusReads,render:()=>h.settle(exports.default),switchAccount(next){id=next;generation++;},unmount:h.unmount};
}
test('Attendance uses the exact displayed week timestamp after a 409 and never automatically acknowledges a changed week',async()=>{
 const app=mount();
 await app.render();
 app.reads[0].resolve({worker_id:101,shifts:[row(1,4,V1),row(2,4,V1),row(3,5,V1,{can_acknowledge:false}),row(4,6,null),row(5,7,V1),row(6,7,V2)]});
 let tree=await app.render();
 assert.equal(tree.filter(n=>n.type==='Button'&&text(n)==='Acknowledge week').length,1);
 const old=button(tree).props.onClick;
 old();old();
 assert.equal(app.posts.length,1);
 assert.deepEqual(app.posts[0].body,{period_id:4,published_at:V1});
 app.posts[0].reject({status:409,payload:{published_at:V2}});
 tree=await app.render();
 assert.ok(tree.some(n=>n.type==='Alert'&&text(n).includes('Review the updated shifts')));
 old();
 assert.equal(app.posts.length,1);
 app.reads[1].resolve({worker_id:101,shifts:[row(7,4,V2,{start_time:'10:00'})]});
 tree=await app.render();
 old();
 assert.equal(app.posts.length,1);
 assert.ok(tree.some(n=>text(n).includes('10:00 AM')));
 button(tree).props.onClick();
 assert.deepEqual(app.posts[1].body,{period_id:4,published_at:V2});
 app.posts[1].resolve({status:'ACKNOWLEDGED',period_id:4});
 tree=await app.render();
 assert.ok(!tree.some(n=>n.type==='Alert'&&text(n).includes('Roster acknowledged.')));
 app.reads[2].resolve({worker_id:101,shifts:[row(7,4,V2,{is_acknowledged:true})]});
 tree=await app.render();
 assert.equal(button(tree),undefined);
 assert.ok(tree.some(n=>n.type==='Alert'&&text(n).includes('Roster acknowledged.')));
 app.unmount();
});
test('Attendance ignores a pending acknowledgement from the replaced account and never trusts its captured action',async()=>{
 const app=mount();
 await app.render();
 app.reads[0].resolve({worker_id:101,shifts:[row(1,4,V1)]});
 let tree=await app.render();
 const old=button(tree).props.onClick;
 old();
 app.switchAccount(102);
 await app.render();
 app.posts[0].resolve({status:'ACKNOWLEDGED',period_id:4});
 tree=await app.render();
 old();
 assert.equal(app.posts.length,1);
 assert.equal(app.reads.length,2);
 assert.ok(!tree.some(n=>n.type==='Alert'&&text(n).includes('Roster acknowledged.')));
 app.reads[1].resolve({worker_id:102,shifts:[row(8,8,V2)]});
 tree=await app.render();
 button(tree).props.onClick();
 assert.deepEqual(app.posts[1].body,{period_id:8,published_at:V2});
 app.unmount();
});

test('Attendance needs a matching acknowledgement receipt and hides rows after access or data is invalid',async()=>{
 const app=mount();
 await app.render();
 app.reads[0].resolve({worker_id:101,shifts:[row(1,4,V1)]});
 let tree=await app.render();
 button(tree).props.onClick();
 app.posts[0].resolve({status:'ACKNOWLEDGED',period_id:99});
 tree=await app.render();
 assert.ok(!tree.some(n=>n.type==='Alert'&&text(n).includes('Roster acknowledged.')));
 app.reads[1].resolve({worker_id:101,shifts:[row(1,4,V1)]});
 tree=await app.render();
 button(tree).props.onClick();
 app.posts[1].reject({status:403});
 tree=await app.render();
 assert.equal(button(tree),undefined);
 const retry=tree.find(n=>n.type==='DashboardContentState'&&n.props.kind==='error');
 assert.ok(retry);
 retry.props.onAction();
 app.reads[2].resolve({worker_id:101});
 tree=await app.render();
 assert.ok(tree.some(n=>n.type==='DashboardContentState'&&n.props.kind==='error'));
 assert.ok(!tree.some(n=>n.type==='DashboardContentState'&&n.props.kind==='empty'));
 app.unmount();
});

test('Attendance does not claim a successful old receipt for a newer publication', async () => {
 const app=mount();
 await app.render();
 app.reads[0].resolve({worker_id:101,shifts:[row(1,4,V1)]});
 const old=button(await app.render()).props.onClick;
 old();
 app.posts[0].resolve({status:'ACKNOWLEDGED',period_id:4});
 await app.render();
 app.reads[1].resolve({worker_id:101,shifts:[row(2,4,V2,{start_time:'10:00'})]});
 const tree=await app.render();
 assert.ok(!tree.some(n=>n.type==='Alert'&&text(n).includes('Roster acknowledged.')));
 assert.ok(tree.some(n=>n.type==='Alert'&&text(n).includes('Review the updated shifts')));
 assert.equal(app.posts.length,1);
 assert.ok(button(tree));
 app.unmount();
});


test('A pending clock status stays with the current account and never enables an old clock action',async()=>{
 const app=mount({holdClockStatus:true});
 const label=(tree,value)=>tree.some(n=>n.type==='Pill'&&n.props.label===value);
 const clockOut=tree=>tree.some(n=>n.type==='Button'&&/^Clock out$/i.test(text(n)));
 await app.render();
 assert.equal(app.statusReads.length,1);
 app.switchAccount(102);
 let tree=await app.render();
 assert.equal(app.statusReads.length,2);
 assert.ok(!label(tree,'Not clocked in'));
 app.statusReads[0].resolve({has_active_session:true,session_id:41,pharmacy_name:'Earlier pharmacy'});
 tree=await app.render();
 assert.ok(!tree.some(n=>text(n).includes('Earlier pharmacy')));
 assert.ok(!clockOut(tree));
 assert.ok(!label(tree,'Not clocked in'));
 app.statusReads[1].resolve({has_active_session:false,session_id:null});
 tree=await app.render();
 assert.ok(label(tree,'Not clocked in'));
 assert.ok(!clockOut(tree));
 assert.equal(app.posts.length,0);
 app.unmount();
});
