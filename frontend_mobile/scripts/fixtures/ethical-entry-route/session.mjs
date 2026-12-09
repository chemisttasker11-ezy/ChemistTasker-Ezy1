import { useSyncExternalStore } from 'react';
import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';
let scenario='boot';
const listeners=new Set();
let generation=41, scope=7;
const user={id:45,role:'OWNER',is_mobile_verified:true};
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
const listen=()=>useSyncExternalStore(watchSessionGeneration,getSessionGeneration);
const unexpectedAction=(...args)=>{window.unexpected.push({action:args[0]});throw Error('No action in this fixture');};
export const useAuth=()=>({user:scenario==='guest'?null:user,isLoading:false,identityGeneration:listen()});
export const useWorkspace=()=>{listen();return {workspace:'internal',selectedPharmacyId:scope,setSelectedPharmacyId:()=>unexpectedAction('update workspace'),setSelectedPharmacyName:()=>unexpectedAction('update workspace')};};
window.calls=[];window.unexpected=[];
let release;
let held=new Promise(resolve=>{release=resolve;});
window.switchPharmacy=()=>{scope=8;generation+=1;listeners.forEach(fn=>fn());};
window.releaseAccess=()=>release();
const base='https://fixture.invalid/api/v1';
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const context=(pharmacyId,admitted=false)=>({admitted,action:'VIEW_CHAIN_ETHICAL',pharmacy_id:pharmacyId,is_owner:true,grant_actions:[],blockers:[],pharmacy:{id:pharmacyId,label:'Fixture pharmacy'}});
let accessReads=0,approvalReads=0;
window.resetEthicalFixture=(next,pathname)=>{
 scenario=next;scope=7;generation+=1;
 accessReads=0;approvalReads=0;
 window.calls=[];window.unexpected=[];
 held=new Promise(resolve=>{release=resolve;});
 history.replaceState({},'',pathname+'?scenario='+next+'&scale=1.4'+(pathname.endsWith('/import/review')?'&id=71':''));
 window.dispatchEvent(new PopStateEvent('popstate'));
 listeners.forEach(fn=>fn());
};
const transport=async(input,init={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=init.method??'GET';
 const query=Object.fromEntries(url.searchParams);
 const auth=new Headers(init.headers).get('authorization');
 const path=url.pathname, principal=scope;
 const record={method,path,query,principal};
 window.calls.push(record);
 const reject=()=>{window.unexpected.push(record);return json(500,{detail:'Unexpected in no-action fixture'});};
 if(url.origin!=='https://fixture.invalid'||method!=='GET')return reject();
 if(scenario==='closed'&&!auth&&!url.search&&path==='/api/v1/marketplace/listings/')return json(200,{results:[],count:0,next:null});
 if(scenario==='closed'&&!auth&&!url.search&&path==='/api/v1/marketplace/categories/')return json(200,[]);
 if(auth!=='Bearer synthetic-only')return reject();
 if(path==='/api/v1/ethical/me/access/'&&!url.search){
  accessReads+=1;
  if(scenario==='access-retry'&&accessReads===1)return json(503,{detail:'Fixture private diagnostic'});
  if(scenario==='access-malformed'&&accessReads===1)return json(200,{contexts:[]});
  if(scenario==='late'&&principal===7)await held;
  if(scenario==='closed')return json(200,{application_enabled:false,private_read_enabled:false,contexts:[context(principal)]});
  const contexts=scenario==='no-context'||scenario==='late'&&principal===8?[]:[context(principal,scenario==='healthy')];
  return json(200,{application_enabled:true,private_read_enabled:scenario!=='healthy',contexts});
 }
 if(path==='/api/v1/ethical/pharmacies/7/approval/'&&!url.search&&principal===7){
  approvalReads+=1;
  if(scenario==='approval-retry'&&approvalReads===1)return json(503,{detail:'Fixture private diagnostic'});
  if(scenario==='approval-denied')return json(403,{detail:'Fixture private diagnostic'});
  const pharmacy=scenario==='approval-mismatch'&&approvalReads===1?8:7;
  return json(200,{pharmacy,status:'NOT_SUBMITTED'});
 }
 if(scenario==='healthy'&&path==='/api/v1/ethical/inventory/lots/'&&query.pharmacy==='7'&&Object.keys(query).length===1)return json(200,[]);
 return reject();
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL:base,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
export const chemistTaskerApi=createChemistTaskerApi({baseUrl:base,fetchImpl:transport,getAuthToken:async()=> 'synthetic-only',getSessionGeneration});
