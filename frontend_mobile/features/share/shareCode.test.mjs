import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source=readFileSync(new URL('./shareCode.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const box={exports:{},URL,Set};
vm.runInNewContext(js,box);
const {parseChemistTaskerShareCode:parse}=box.exports;
test('scanned QR requires exact trusted HTTPS origin and bounded route',()=>{
 const good=[
 'https://chemisttasker.com.au/membership/apply/abcdefghi',
 'https://www.chemisttasker.com.au/talent/public-board?reference_code=ABCDE1',
 'https://chemisttasker.com.au/organization/western-group',
 ];
 for(const url of good)assert.notEqual(parse(url),null);
 for(const url of [
   'http://chemisttasker.com.au/organization/a1234',
   'https://chemisttasker.com.au.evil.example/membership/apply/abcdefghi',
   'https://evil.example/talent/public-board?reference_code=ABCDE1',
   'https://chemisttasker.com.au@evil.example/organization/example',
   'javascript:alert(1)','https://chemisttasker.com.au/api/v1/users/me/',
   'https://chemisttasker.com.au/membership/apply/abcdefghi?redirect=evil',
   'https://chemisttasker.com.au/talent/public-board?reference_code=ABCDE1&email=private',
 ])assert.equal(parse(url),null);
});
test('scanned tokens are not permissions and remain account scoped',()=>{
 const storage=readFileSync(new URL('./savedContacts.ts',import.meta.url),'utf8');
 const scopedStorage=readFileSync(new URL('./privateInviteStorage.ts',import.meta.url),'utf8');
 assert.match(scopedStorage,/encodeURIComponent\(String\(accountId\)\)/);
 assert.match(storage,/parseChemistTaskerShareCode\(row\.url\)/);
 const scan=readFileSync(new URL('../../app/share/scan.tsx',import.meta.url),'utf8');
 assert.match(scan,/No action was taken/);
 assert.match(scan,/requestPermission\(\)/);
 assert.match(scan,/user\?\.id == null \|\| !code/);
 assert.match(scan,/saveContact\(user\.id, code\)/);
 assert.doesNotMatch(scan,/approveMembership|createMembership|addFavorite|addFavourite/);
});

test('membership bearer invites use OS protected storage and public drafts stay separate',()=>{
 const source=readFileSync(new URL('./savedContacts.ts',import.meta.url),'utf8');
 assert.match(source,/SecureStore\.setItemAsync\(secureKey\(accountId\)/);
 assert.match(source,/contact\.kind==='pharmacy-invitation'/);
 assert.match(source,/const publicLocal=saved\.filter\(row=>row\.kind!=='pharmacy-invitation'\)/);
});

function savedContactHarness({plainRows=[],protectedRows=[],cloud=[]}={}){
 const plain=new Map([['ct.mobile.qr.saved.v1.7',JSON.stringify(plainRows)]]);
 const protectedStore=new Map([['ct.mobile.qr.invites.v1.7',JSON.stringify(protectedRows)]]);
 const mutations=[];
 let remote=cloud;
 let gen=0;
 const modules={
  '@react-native-async-storage/async-storage':{
   getItem: async k=>plain.get(k)||null,
   setItem: async (k,v)=>{mutations.push('plain');plain.set(k,v);},
   removeItem: async k=>{mutations.push('remove');plain.delete(k);}
  },
  'expo-secure-store':{
   getItemAsync: async k=>protectedStore.get(k)||null,
   setItemAsync: async (k,v)=>{mutations.push('secure');protectedStore.set(k,v);},
   deleteItemAsync: async k=>{mutations.push('secure-delete');protectedStore.delete(k);}
  },
  '@chemisttasker/shared-core':{
   listSavedProfessionalContacts: async()=>remote,
   getMagicMembershipInfo: async()=>({expires_at:new Date(Date.now()+86400000).toISOString()}),
   saveProfessionalContact: async()=>({}),
   deleteSavedProfessionalContact: async()=>({})
  },
  '../../utils/authSession':{getSessionGeneration:()=>gen},
  './shareCode':{parseChemistTaskerShareCode:parse}
 };
 const storageSource=readFileSync(new URL('./privateInviteStorage.ts',import.meta.url),'utf8');
 const storageCode=ts.transpileModule(storageSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const storageEnv={exports:{},require:name=>modules[name],JSON,String,Array,Promise,encodeURIComponent};
 vm.runInNewContext(storageCode,storageEnv);
 modules['./privateInviteStorage']=storageEnv.exports;
 const tsSource=readFileSync(new URL('./savedContacts.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(tsSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const env={exports:{},require:name=>{
  if(!(name in modules))throw new Error('Unexpected module '+name);
  return modules[name];
 },Date,Map,JSON,String,Array,Promise,encodeURIComponent};
 vm.runInNewContext(compiled,env);
 return {api:env.exports,plain,protectedStore,mutations,modules,switchSession:()=>{gen++;},setRemote:value=>{remote=value;}};
}
test('contact sync stops after an account switch and succeeds in the same session',async()=>{
 const url='https://chemisttasker.com.au/talent/public-board?reference_code=ABCDE1';
 const contact=parse(url);
 for(const switched of [true,false]){
  const h=savedContactHarness();
  let resolveSave;
  let lists=0;
  h.modules['@chemisttasker/shared-core'].saveProfessionalContact=()=>new Promise(resolve=>{resolveSave=resolve;});
  h.modules['@chemisttasker/shared-core'].listSavedProfessionalContacts=async()=>{lists++;return [];};
  const pending=h.api.saveContact(7,contact);
  if(switched)h.switchSession();
  resolveSave({});
  if(switched){
   await assert.rejects(pending,/Session changed/);
   assert.deepEqual(h.mutations,[]);
   assert.equal(lists,0);
  }else{
   await pending;
   assert.deepEqual(h.mutations,['plain']);
   assert.equal(lists,2);
  }
 }
});
test('contact removal stops after an account switch and succeeds in the same session',async()=>{
 const url='https://chemisttasker.com.au/talent/public-board?reference_code=ABCDE1';
 for(const switched of [true,false]){
  const h=savedContactHarness();
  let resolveList;
  let deletes=0;
  let lists=0;
  h.modules['@chemisttasker/shared-core'].listSavedProfessionalContacts=()=>++lists===1 ? new Promise(resolve=>{resolveList=resolve;}) : Promise.resolve([]);
  h.modules['@chemisttasker/shared-core'].deleteSavedProfessionalContact=async()=>{deletes++;};
  const pending=h.api.removeContact(7,url);
  if(switched)h.switchSession();
  resolveList([{id:9,kind:'WORKER_LISTING',reference:'ABCDE1'}]);
  if(switched){
   await assert.rejects(pending,/Session changed/);
   assert.equal(deletes,0);
   assert.deepEqual(h.mutations,[]);
  }else{
   await pending;
   assert.equal(deletes,1);
   assert.deepEqual(h.mutations,['plain','secure']);
  }
 }
});
test('legacy bearer invite migrates to SecureStore before plaintext is purged',async()=>{
 const h=savedContactHarness({plainRows:[
  {url:'https://chemisttasker.com.au/membership/apply/abcdefghijk',savedAt:'2026-11-05T00:00:00Z'},
  {url:'https://chemisttasker.com.au/organization/worker-group',savedAt:'2026-11-05T00:00:00Z'}
 ]});
 const rows=await h.api.listSavedContacts(7);
 assert.equal(rows.some(row=>row.kind==='pharmacy-invitation'),true);
 assert.deepEqual(h.mutations,['secure','plain']);
 assert.doesNotMatch(h.plain.get('ct.mobile.qr.saved.v1.7'),/abcdefghijk/);
 assert.match(h.protectedStore.get('ct.mobile.qr.invites.v1.7'),/abcdefghijk/);
});
test('contact writes and migration stop when the session changes during the local reload',async()=>{
 const url='https://chemisttasker.com.au/talent/public-board?reference_code=ABCDE1';
 for(const action of ['save','remove','migrate']){
  const h=savedContactHarness(action==='migrate'?{plainRows:[{url:'https://chemisttasker.com.au/membership/apply/abcdefghijk'}]}:{});
  let release,started; const waiting=new Promise(resolve=>{started=resolve;});
  let count=0;
  h.modules['@chemisttasker/shared-core'].listSavedProfessionalContacts=()=>{
   if(action==='remove' && ++count===1)return Promise.resolve([]);
   return new Promise(resolve=>{release=resolve;started();});
  };
  const pending=action==='save'?h.api.saveContact(7,parse(url)):action==='remove'?h.api.removeContact(7,url):h.api.listSavedContacts(7);
  await waiting; h.switchSession(); release([]);
  await assert.rejects(pending,/Session changed/);
  assert.deepEqual(h.mutations,[]);
 }
});
test('online list honours cloud deletion while offline keeps last synced bookmark',async()=>{
 const workerUrl='https://chemisttasker.com.au/talent/public-board?reference_code=ABCDE1';
 const h=savedContactHarness({plainRows:[{url:workerUrl,savedAt:'2026-11-05T00:00:00Z',synced:true}]});
 assert.equal((await h.api.listSavedContacts(7)).length,0);
 h.setRemote(null);
 assert.equal((await h.api.listSavedContacts(7)).length,1);
 h.setRemote([{id:9,kind:'WORKER_LISTING',reference:'ABCDE1',saved_at:'2026-11-05T00:00:00Z'}]);
 const restored=await h.api.listSavedContacts(7);
 assert.equal(restored.length,1);
 assert.equal(restored[0].synced,true);
});

test('expired or unverified private invitations never appear in saved contacts',async()=>{
 const invite='https://chemisttasker.com.au/membership/apply/abcdefghijk';
 const h=savedContactHarness({protectedRows:[{url:invite,expiresAt:'2000-01-01T00:00:00Z'},{url:invite+'2'}]});
 h.modules['@chemisttasker/shared-core'].getMagicMembershipInfo=async()=>{throw Error('offline');};
 assert.equal((await h.api.listSavedContacts(7)).length,0);
 assert.equal(h.protectedStore.get('ct.mobile.qr.invites.v1.7'),'[]');
 await assert.rejects(h.api.saveContact(7,parse(invite)),/offline/);
});
test('private invitation logout purge retains public contacts',async()=>{
 const invite='https://chemisttasker.com.au/membership/apply/abcdefghijk';
 const publicUrl='https://chemisttasker.com.au/organization/worker-group';
 const h=savedContactHarness({plainRows:[{url:invite},{url:publicUrl}],protectedRows:[{url:invite}]});
 await h.modules['./privateInviteStorage'].clearPrivateInvitations(7);
 assert.equal(h.protectedStore.has('ct.mobile.qr.invites.v1.7'),false);
 assert.equal(JSON.parse(h.plain.get('ct.mobile.qr.saved.v1.7'))[0].url,publicUrl);
 assert.doesNotMatch(h.plain.get('ct.mobile.qr.saved.v1.7'),/abcdefghijk/);
});

test('saved screen reads contact completeness without treating faults as an empty list',async()=>{
 const local='https://chemisttasker.com.au/organization/fixture-local-team';
 const h=savedContactHarness({plainRows:[{url:local,synced:true}]});
 h.setRemote(null);
 let result=await h.api.readSavedContacts(7);
 assert.equal(result.accountAvailable,false);
 assert.equal(result.deviceAvailable,true);
 assert.equal(result.contacts[0].url,local);
 assert.deepEqual(h.mutations,[]);
 h.setRemote([]);
 result=await h.api.readSavedContacts(7);
 assert.equal(result.accountAvailable,true);
 assert.equal(result.deviceAvailable,true);
 assert.equal(result.contacts.length,0,'known online deletion must not resurrect a formerly synced bookmark');
 assert.deepEqual(h.mutations,[]);
});

test('failed and malformed device sources cannot hide confirmed account contacts or create a false empty',async()=>{
 const h=savedContactHarness();
 const secure=h.modules['expo-secure-store'];
 h.setRemote([{id:8,kind:'ORGANIZATION',reference:'fixture-account-team',saved_at:'2026-12-03T15:25:00Z'}]);
 for(const malformed of [false,true]){
  secure.getItemAsync=async()=>{if(!malformed)throw Error('secure storage failed'); return '{}';};
  const result=await h.api.readSavedContacts(7);
  assert.equal(result.accountAvailable,true);
  assert.equal(result.deviceAvailable,false);
  assert.equal(result.contacts[0].url,'https://chemisttasker.com.au/organization/fixture-account-team');
 }
 assert.deepEqual(h.mutations,[]);
});

test('first screen load preserves existing secure migration; retry preserves valid secure history without provider or writes',async()=>{
 const invite='https://chemisttasker.com.au/membership/apply/abcdlegacymock';
 const h=savedContactHarness({plainRows:[{url:invite}]});
 let verify=0;
 h.modules['@chemisttasker/shared-core'].getMagicMembershipInfo=async()=>{verify++;return {expires_at:'2099-12-31T00:00:00Z'};};
 const first=await h.api.readSavedContacts(7,{initialize:true});
 assert.equal(first.contacts[0].url,invite);
 assert.equal(first.legacyInvitePending,false);
 assert.match(h.protectedStore.get('ct.mobile.qr.invites.v1.7'),/abcdlegacymock/);
 assert.doesNotMatch(h.plain.get('ct.mobile.qr.saved.v1.7'),/abcdlegacymock/);
 assert.deepEqual(h.mutations,['secure','plain']);
 assert.equal(verify,1);
 const retry=await h.api.readSavedContacts(7);
 assert.equal(retry.contacts[0].url,invite);
 assert.deepEqual(h.mutations,['secure','plain']);
 assert.equal(verify,1);
});

test('after failed device initialization, a pure retry exposes only nonsecret legacy recovery metadata',async()=>{
 const old='https://chemisttasker.com.au/membership/apply/abcdlegacyretry';
 const known='https://chemisttasker.com.au/membership/apply/abcdsafeexpiry';
 const h=savedContactHarness({plainRows:[{url:old}],protectedRows:[{url:known,expiresAt:'2099-12-31T00:00:00Z'}]});
 let verify=0;
 h.modules['@chemisttasker/shared-core'].getMagicMembershipInfo=async()=>{verify++;return {expires_at:'2099-12-31T00:00:00Z'};};
 const secure=h.modules['expo-secure-store'];
 const original=secure.getItemAsync;
 secure.getItemAsync=async()=>{throw Error('locked storage');};
 const incomplete=await h.api.readSavedContacts(7,{initialize:true});
 assert.equal(incomplete.deviceAvailable,false);
 assert.equal(incomplete.legacyInvitePending,true);
 assert.equal(incomplete.contacts.length,0);
 secure.getItemAsync=original;
 const pure=await h.api.readSavedContacts(7);
 assert.equal(pure.deviceAvailable,true);
 assert.equal(pure.legacyInvitePending,true);
 assert.equal(pure.contacts[0].url,known);
 assert.doesNotMatch(JSON.stringify(pure),/abcdlegacyretry/);
 assert.equal(verify,0);
 assert.deepEqual(h.mutations,[]);
});

test('changed session aborts detailed initialization before the old account legacy verification',async()=>{
 const invite='https://chemisttasker.com.au/membership/apply/abcdoldsession';
 const h=savedContactHarness({plainRows:[{url:invite}]});
 let verify=0,finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 h.modules['@chemisttasker/shared-core'].getMagicMembershipInfo=async()=>{verify++;return {expires_at:'2099-12-31T00:00:00Z'};};
 h.modules['@chemisttasker/shared-core'].listSavedProfessionalContacts=()=>pending;
 const report=h.api.readSavedContacts(7,{initialize:true});
 h.switchSession(); finish([]);
 await assert.rejects(report,/Session changed/);
 assert.equal(verify,0);
 assert.deepEqual(h.mutations,[]);
});
