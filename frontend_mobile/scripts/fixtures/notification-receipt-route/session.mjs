import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
import { router } from '../manager-roster-route/navigation';
const opts=new URLSearchParams(location.search);
const scenario=opts.get('scenario')??'healthy';
const initialOrg=location.pathname.startsWith('/organization/');
let state=scenario==='inbox-signed-out' ? null :
  location.pathname.startsWith('/explorer/') ? {id:67,role:'EXPLORER'} :
  location.pathname.startsWith('/otherstaff/') ? {id:76,role:'OTHER_STAFF'} :
  location.pathname.startsWith('/admin/')?{id:99,role:'PHARMACIST'}:{id:initialOrg?88:77, role:initialOrg?'ORG_ADMIN':'OWNER'};
let identityGeneration=state ? 1 : null;
let generation=1;
const listeners=new Set();
const subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
const snapshot=()=>state;
export const useAuth=()=>({user:useSyncExternalStore(subscribe,snapshot),identityGeneration,isLoading:false,hasCapability:()=>false});
export const RootPageHeader=()=>null;
export const useRootBackAction=()=>({handleBack:()=>router.back()});
window.beginInboxAccountSwitch=()=>{ generation+=1; listeners.forEach(fn=>fn()); };
window.commitInboxAccountSwitch=()=>{
  identityGeneration=generation;
  state={id:68,role:'EXPLORER'};
  listeners.forEach(fn=>fn());
};
export const useAdminCan=()=>()=>false;
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=subscribe;
window.openPillFixtureRoute=path=>router.replace(path);
window.beginPillAccountSwitch=()=>{
  generation+=1;
  listeners.forEach(fn=>fn());
};
window.commitPillAccountSwitch=()=>{
  identityGeneration=generation;
  state={id:81,role:'OWNER'};
  listeners.forEach(fn=>fn());
};
export const fetchWsTicket=async()=>null;
export const useUnsavedChangesRegistry=()=>null;
export const useGuardedNavigation=()=>run=>run();
window.switchToOrganisation=()=>{
  generation+=1;identityGeneration=generation;
  state={id:88,role:'ORG_ADMIN'};
  router.replace('/organization/notifications');
  listeners.forEach(fn=>fn());
};
const baseURL='https://fixture.invalid/api/v1';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const inboxRow=(id, title)=>({id,title,body:'A scoped synthetic update, already read.',
  created_at:'2027-01-11T03:00:00Z',read_at:'2027-01-11T03:15:00Z',type:'system'});
const receipt={id:42,title:'Pill balance changed',body:'See your updated rewards in your account.',created_at:'2027-01-11T03:00:00Z',
  read_at:'2027-01-11T03:15:00Z',type:'system',action_url:'/dashboard/rewards/pills',payload:{kind:'pill_balance_changed'}};
const ordinary={id:80,title:'Organisation inbox only',body:'A new neutral update.',created_at:'2027-01-11T03:00:00Z',read_at:'2027-01-11T03:15:00Z',type:'system'};
window.calls=[];window.unexpected=[];
let exact=0, lists=0, pillReads=0;
let release;
const held=new Promise(resolve=>{release=resolve;});
window.releaseCheck=release;
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const method=options.method??'GET';const captured=state;const path=url.pathname;
  const authorised=new Headers(options.headers).get('Authorization')==='Bearer synthetic-'+captured?.id;
  window.calls.push({method,path,scope:captured?.id,authorised,url:url.pathname+url.search});
  if(captured&&url.origin==='https://fixture.invalid'&&method==='GET'&&authorised){
    if(scenario.startsWith('pill-')&&path.startsWith('/api/v1/pill-rewards/')){
      const readNumber=path.endsWith('/balance/')?++pillReads:pillReads;
      if(path.endsWith('/balance/') && scenario==='pill-retry'&&readNumber===1)
        return json(503,{detail:'private upstream fixture diagnostic'});
      if(path.endsWith('/balance/') && scenario==='pill-forbidden')return json(403,{detail:'private permission fixture diagnostic'});
      if(path.endsWith('/balance/') && scenario==='pill-expired')return json(401,{detail:'private authentication fixture diagnostic'});
      if((scenario==='pill-inflight-switch' && captured.id===77)||(scenario==='pill-scope'&&readNumber===1))await held;
      if(path.endsWith('/balance/'))return json(200,{balance:captured.id+readNumber,shift_post_cost:2});
      if(path.endsWith('/history/'))return json(200,{results:[{id:1,delta:3,balance_after:captured.id+readNumber,
        description:'Synthetic ledger '+captured.id+'-'+readNumber,source:'PILL_ACTIVITY',created_at:'2027-01-11T03:00:00Z'}]});
      if(path.endsWith('/referrals/'))return json(200,{results:[{id:2,status:'CLAIMED',referral_type:'FRIEND',
        referred_user_email:'referral-'+captured.id+'@example.test',created_at:'2027-01-11T03:00:00Z'}]});
      if(path.endsWith('/referral-code/'))return json(200,{referral_code:'synthetic-code'});
    }
    if(path==='/api/v1/alerts/'&&url.search==='?page=1'){
      lists++;
      if(scenario==='inbox-empty') { await held; return json(200,{results:[],next:null}); }
      if(scenario==='inbox-retry'){
        if(lists===1)return json(503,{detail:'Private synthetic server diagnostic'});
        await held;
        return json(200,{results:[inboxRow(76,'Team update restored')],next:null});
      }
      if(scenario==='inbox-older')return json(200,{results:[inboxRow(76,'Recent team update')],next:'/alerts/?page=2'});
      if(scenario==='inbox-switch'||scenario==='inbox-held-switch'){
        if(scenario==='inbox-held-switch'&&captured.id===67)await held;
        const row=captured.id===67?inboxRow(67,'First Explorer account update'):inboxRow(68,'Second Explorer account update');
        return json(200,{results:[row],next:null});
      }
      if(scenario==='switch'&&captured.id===88)return json(200,{results:[ordinary],next:null});
      return json(200,{results:scenario==='unavailable'&&lists>1?[]:[receipt],next:null});
    }
    if(path==='/api/v1/alerts/'&&url.search==='?page=2'&&scenario==='inbox-older'){
      const attempts=window.calls.filter(call=>call.url==='/api/v1/alerts/?page=2').length;
      if(attempts===1)return json(503,{detail:'Private synthetic server diagnostic'});
      await held;
      return json(200,{results:[inboxRow(75,'Older team update')],next:null});
    }
    if(path==='/api/v1/alerts/42/'){
      exact++;
      if(scenario==='retry'&&exact===1)return json(503,{detail:'Simulated check interrupted'});
      if(scenario==='unavailable')return json(404,{detail:'No alert'});
      if(scenario==='switch'||scenario==='retry')await held;
      return json(200,receipt);
    }
    if(path==='/api/v1/pill-rewards/balance/')return json(200,{balance:17,shift_post_cost:2});
    if(path==='/api/v1/pill-rewards/referral-code/')return json(200,{referral_code:'synthetic-code'});
    if(['/api/v1/pill-rewards/history/','/api/v1/pill-rewards/referrals/'].includes(path))return json(200,{results:[]});
  }
  window.unexpected.push({method,path,scope:captured?.id});
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> state ? 'synthetic-'+state.id : null,getSessionGeneration});
