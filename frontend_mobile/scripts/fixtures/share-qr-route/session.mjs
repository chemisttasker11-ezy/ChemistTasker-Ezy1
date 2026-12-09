import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'worker-empty';
const account=id=>({id,role:'PHARMACIST',is_active:true,is_mobile_verified:true});
let user=scenario.includes('guest')?null:account(66);
let generation=1,identity=1;
const listeners=new Set();
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
const snapshot=()=>JSON.stringify([generation,user,identity]);
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=subscribe;
export const useAuth=()=>{useSyncExternalStore(subscribe,snapshot);return {user,isLoading:false,identityGeneration:identity,hasCapability:()=>false};};
export const useWorkspace=()=>({selectedPharmacyId:null});
window.replaceFixtureAccount=()=>{
  generation++;user=account(67);identity=generation;listeners.forEach(fn=>fn());
};
window.calls=[];window.unexpected=[];window.deviceCalls=[];
let reads=0;
const publicRow={id:12,author_user_id:66,reference_code:'SYNTH-66',headline:'Synthetic public pharmacist',location_suburb:'Robina',location_state:'QLD'};
const otherRow={id:13,author_user_id:90,reference_code:'SYNTH-90',headline:'Other fixture account'};
const facets={roles:[],states:[],work_types:[],role_skills:{},software:[]};
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const baseURL='https://fixture.invalid/api/v1';
const transport=async(input,init={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=init.method??'GET',path=url.pathname,authorization=new Headers(init.headers).get('authorization');
 window.calls.push({method,path,authorization,search:url.search});
 if(url.origin===new URL(baseURL).origin&&method==='GET'){
  if(path==='/api/v1/explorer-posts/public-feed/'&&!authorization){
   const attempt=++reads;
   if(scenario==='worker-retry'&&attempt===1)return json(503,{detail:'Synthetic private transport diagnostic'});
   if(scenario==='worker-switch'&&attempt===1)await new Promise(resolve=>{window.releasePriorRead=resolve;});
   return json(200,{count:2,results:scenario==='worker-empty'||(scenario==='worker-switch'&&attempt>1)?[otherRow]:[otherRow,publicRow],next:null});
  }
  if(path==='/api/v1/explorer-posts/feed/'&&authorization==='Bearer synthetic-66')
    return json(200,{count:0,results:[],facets});
  if(path==='/api/v1/pharmacist/onboarding/me/'&&authorization==='Bearer synthetic-66')
    return json(200,{id:66,verified:true,ahpra_verified:true,ahpra_expiry_date:'2027-12-01'});
 }
 window.unexpected.push({method,path});return json(500,{detail:'Unexpected QR fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=>user?'synthetic-'+user.id:null,getSessionGeneration});
