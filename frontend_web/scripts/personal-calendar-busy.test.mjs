import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, deferred, jsx } from '../../frontend_mobile/scripts/m4-notification-harness.cjs';
const rawText=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(rawText).join(' '):node&&typeof node==='object'?rawText(node.props?.children):'';
const text=node=>rawText(node).replace(/\s+/g,' ').trim();
const compilerOptions={module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX};
const presentation={exports:{}};
const presentationSource=fs.readFileSync(new URL('../../shared-core/src/domains/calendar/presentation.ts',import.meta.url),'utf8');
vm.runInNewContext(ts.transpileModule(presentationSource,{compilerOptions}).outputText,{exports:presentation.exports});
const displayedIntl={DateTimeFormat:()=>({resolvedOptions:()=>({timeZone:'Australia/Brisbane'})})};
function harness(){
 const hooks=createHookScheduler(),pending=[];let user={id:7},session=0,focus;
 const request=kind=>(id,start,end)=>{const gate=deferred();pending.push({kind,id,start,end,...gate});return gate.promise;};
 const modules={react:hooks.react,'react/jsx-runtime':{jsx,jsxs:jsx},
  '@mui/material':Object.fromEntries(['Alert','Button','Paper','Stack','Typography'].map(name=>[name,name])),
  '@chemisttasker/shared-core':{calendarZonedTime:presentation.exports.calendarZonedTime,personalCalendar:{busy:request('busy'),work:request('work')}},
  '../../contexts/AuthContext':{useAuth:()=>({user})},'../../../landing_next/shared/browser-session':{getSessionGeneration:()=>session}};
 const module={exports:{}};
 const src=fs.readFileSync(new URL('../src/features/talent/PersonalCalendarBusyPanel.tsx',import.meta.url),'utf8');
 const code=ts.transpileModule(src,{compilerOptions}).outputText;
 vm.runInNewContext(code,{module,exports:module.exports,Date,Intl:displayedIntl,Promise,window:{addEventListener:(_,handler)=>{focus=handler;},removeEventListener:()=>{focus=null;}},require:name=>{assert.ok(name in modules,name);return modules[name];}});
 const component=module.exports.default,settle=()=>hooks.settle(component);
 const respond=(id=7,busy=[],work=[])=>{for(const row of pending.filter(row=>!row.done)){row.done=true;row.resolve(row.kind==='busy'?{account_id:id,busy}:{account_id:id,work});}};
 return{hooks,pending,settle,respond,switchAccount(id){user={id};session++;},focus:()=>focus?.(),unmount:hooks.unmount,
  async press(){const button=(await settle()).find(row=>row.type==='Button');assert.ok(button);assert.notEqual(button.props.disabled,true);button.props.onClick();return settle();}};
}
test('real web panel uses own account and displays private times with a separate confirmed-work warning',async()=>{
 const h=harness();assert.match(text(await h.settle()),/Loading private busy times/);assert.deepEqual(h.pending.map(row=>row.id),[7,7]);
 h.respond(7,[{start_at:'2026-12-04T14:30:00Z',end_at:'2026-12-04T15:30:00Z'}],[{busy_conflict:true}]);
 const tree=await h.settle();assert.match(text(tree),/Unavailable · 5 Dec 2026,? 12:30\s*am – 5 Dec 2026,? 1:30\s*am/i);assert.match(text(tree),/separate from your manual availability/);
 assert.equal(text(tree.find(row=>row.type==='Alert'&&row.props.severity==='warning')),
  'Your calendar overlaps with 1 scheduled work period. Your work schedule hasn’t changed.');
 assert.equal(tree.some(row=>row.type==='Button'&&/Delete|Cancel|Change/.test(text(row))),false);h.unmount();
});
test('foreign-account payload and failed transport never render personal times and retry recovers',async()=>{
 const h=harness();await h.settle();h.respond(8,[{start_at:'1999-01-01T00:00:00Z',end_at:'1999-01-01T01:00:00Z'}]);
 let tree=await h.settle();assert.match(text(tree),/could not be loaded/);assert.doesNotMatch(text(tree),/1999/);
 await h.press();h.respond(7);tree=await h.settle();assert.match(text(tree),/No personal busy times/);assert.match(text(tree),/Private busy times refreshed/);
 await h.press();for(const row of h.pending.filter(row=>!row.done)){row.done=true;row.reject(Error('offline'));}
 assert.match(text(await h.settle()),/Retry when connected/);h.unmount();
});
test('account switch and superseding refresh discard delayed private data',async()=>{
 const h=harness();await h.settle();const old=h.pending.slice();h.switchAccount(8);await h.settle();
 for(const row of old){row.done=true;row.resolve(row.kind==='busy'?{account_id:7,busy:[{start_at:'1999-01-01T00:00:00Z',end_at:'1999-01-01T01:00:00Z'}]}:{account_id:7,work:[]});}
 assert.doesNotMatch(text(await h.settle()),/1999/);h.respond(8);assert.match(text(await h.settle()),/No personal busy times/);
 h.focus();await h.settle();const stale=h.pending.filter(row=>!row.done);h.focus();await h.settle();
 for(const row of stale){row.done=true;row.resolve(row.kind==='busy'?{account_id:8,busy:[{start_at:'1998-01-01T00:00:00Z',end_at:'1998-01-01T01:00:00Z'}]}:{account_id:8,work:[]});}
 h.respond(8);assert.doesNotMatch(text(await h.settle()),/1998/);h.unmount();
});
