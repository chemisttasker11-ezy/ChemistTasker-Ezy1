import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Extract pure hub routing policy with its existing parser and role helpers.
// Dependencies are local pure functions; strip external imports before running.
const source = readFileSync(new URL('./notificationNavigation.ts', import.meta.url), 'utf8');
const start=source.indexOf('const ADMIN_GUARDS =');
const end=source.indexOf('export const resolveMembershipNotificationRoute',start);
assert.ok(start>0 && end>start);
let code=source.slice(start,end);
// Only the hub routing section is relevant to this test; runtime stubs for
// shift-only exports allow loading the pure route module unchanged.
const js=ts.transpileModule(code, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const context={exports:{},URL,URLSearchParams,parseShiftLink:()=>null,shiftPersonaFromRole:(r)=>({OWNER:'owner',PHARMACIST:'pharmacist',OTHER_STAFF:'otherstaff',ORG_ADMIN:'organization'}[r]||null),shiftRoute:()=>null,isWorkerPersona:()=>false};
const routes = { exports: {} };
runInNewContext(ts.transpileModule(readFileSync(new URL('../features/explore/publicHubRoutes.ts', import.meta.url), 'utf8'), {
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText, routes);
context.publicHubNativeRoute = routes.exports.publicHubNativeRoute;
runInNewContext(js,context);
const route=context.exports.resolveHubNotificationRoute;
test('organization notifications open organization Hub',()=>{
 assert.equal(route({payload:{scope:'organization',post_id:7},userRole:'ORG_ADMIN'}),'/organization/hub?scope=organization&post=7');
});
test('delegated admin stays in /admin only with communications rights',()=>{
 const data={payload:{scope:'pharmacy',pharmacy_id:8},userRole:'PHARMACIST',persona:'admin'};
 assert.equal(route({...data,adminCan:(cap)=>cap==='MANAGE_COMMUNICATIONS'}),'/admin/hub?scope=pharmacy&pharmacy_id=8');
 assert.equal(route({...data,adminCan:()=>false}),'/pharmacist/hub?scope=pharmacy&pharmacy_id=8');
});
test('non-hub notifications never invent a Hub destination',()=>{
 assert.equal(route({payload:{foo:1},userRole:'OWNER'}),null);
});
test('public notifications route every persona directly to the browser handoff',()=>{
 for (const userRole of ['OWNER','PHARMACIST','OTHER_STAFF','EXPLORER','ORG_ADMIN',null]) {
  assert.equal(route({payload:{scope:'platform',platform_hub:'public',post_id:42},userRole}),'/explore/hubs/post/42');
  assert.equal(route({actionUrl:'/dashboard/pharmacy-hub?scope=platform&platform_hub=owner&post=7',userRole}),'/explore/hubs/post/7');
  assert.equal(route({payload:{scope:'platform',platform_hub:'explorer'},userRole}),'/explore/hubs/explorer');
 }
});
test('public website links use the same handoff and reject malformed targets',()=>{
 assert.equal(route({actionUrl:'https://chemisttasker.com.au/hubs/posts/42',userRole:'EXPLORER'}),'/explore/hubs/post/42');
 assert.equal(route({actionUrl:'/hubs/staff',userRole:'OTHER_STAFF'}),'/explore/hubs/staff');
 assert.equal(route({actionUrl:'/hubs',userRole:'OWNER'}),'/explore/hubs');
 for (const payload of [
  {scope:'platform',platform_hub:'../pharmacy'}, {scope:'platform',platform_hub:['owner']},
  {scope:'platform',platform_hub:'pharmacy',post_id:42}, {scope:'platform',post_id:'0'},
  {scope:'platform',post_id:'1?token=secret'}, {scope:'platform',post_id:'9007199254740992'},
 ]) assert.equal(route({payload,userRole:'OWNER'}),null);
});
test('internal pharmacy, organization and group notifications preserve native routing',()=>{
 for (const [scope,key] of [['pharmacy','pharmacy_id'],['organization','organization_id'],['group','group_id']]) {
  assert.equal(route({payload:{scope,[key]:8,post_id:42},userRole:'OWNER'}),`/owner/hub?scope=${scope}&${key}=8&post=42`);
 }
});
