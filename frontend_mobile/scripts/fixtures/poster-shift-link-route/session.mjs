import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'healthy';
const persona=location.pathname.split('/')[1];
const user={id:77,role:persona==='owner'?'OWNER':persona==='organization'?'ORG_ADMIN':'PHARMACY_ADMIN',
  memberships:persona==='organization'?[{organization_id:33,role:'ORG_ADMIN',capabilities:['manage_roster']}]:[]};
const hasCapability=(name,pharmacyId)=>name==='MANAGE_ROSTER'&&pharmacyId===11&&scenario!=='no-access';
const session={user,hasCapability,isLoading:false,identityGeneration:1};
export const useAuth=()=>session;
export const getSessionGeneration=()=>1;
const listeners=new Set();
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
const setWorkspace=next=>{workspace={...workspace,...next};listeners.forEach(fn=>fn());};
let workspace={selectedPharmacyId:scenario==='centre-admin'?22:11,selectedPharmacyName:'Synthetic linked pharmacy',isLoading:false,workspace:'internal',canUsePlatform:false,
  setSelectedPharmacyId:id=>setWorkspace({selectedPharmacyId:id}),setSelectedPharmacyName:name=>setWorkspace({selectedPharmacyName:name})};
export const useWorkspace=()=>useSyncExternalStore(subscribe,()=>workspace);
const admin={activePharmacyId:11,isLoading:false};
export const useOptionalAdminWorkspace=()=>admin;
export const useAdminWorkspace=()=>admin;
let release;
const blocked=new Promise(resolve=>{release=resolve;});
window.releaseRead=release;
window.calls=[];window.unexpected=[];
const baseURL='https://fixture.invalid/api/v1';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
let detailReads=0,centreReads=0;
const fixtureRow={id:42,role_needed:'PHARMACIST',employment_type:'LOCUM',visibility:'PLATFORM',status:'PUBLISHED',
  pharmacy:scenario==='different-scope'?99:11,pharmacy_detail:{id:scenario==='different-scope'?99:11,name:'Synthetic linked pharmacy',timezone:'Australia/Brisbane'},
  allowed_escalation_levels:['PLATFORM'],single_user_only:true,
  slots:[{id:51,date:'2027-01-12',start_time:'09:00',end_time:'12:00',hourly_rate:'75.00'}],
  description:'Synthetic linked shift'};
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const path=url.pathname, method=options.method??'GET';
  const authorised=new Headers(options.headers).get('Authorization')==='Bearer synthetic-poster';
  const record={method,path,authorised,query:Object.fromEntries(url.searchParams)};
  window.calls.push(record);
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised){
    if(path==='/api/v1/shifts/active/42/'){
      detailReads++;
      if(scenario==='temporary'&&detailReads===1)return json(503,{detail:'Synthetic private status detail'});
      if(scenario==='temporary'&&detailReads===2)await blocked;
      if(scenario==='denied')return json(403,{detail:'Synthetic private status detail'});
      if(scenario==='missing'||scenario==='booked')return json(404,{detail:'Synthetic active help detail'});
      return json(200,fixtureRow);
    }
    if(path==='/api/v1/shifts/confirmed/42/'&&scenario==='missing')return json(404,{detail:'Synthetic confirmed help detail'});
    if(path==='/api/v1/shifts/confirmed/42/'&&scenario==='booked')return json(200,fixtureRow);
    if(scenario==='booked'&&(path==='/api/v1/shifts/confirmed/'||path==='/api/v1/shift-offers/'))return json(200,{results:[]});
    if(path==='/api/v1/shifts/counter-offers-batch/')return json(200,{'42':[]});
    if(path==='/api/v1/shift-interests/'||/^\/api\/v1\/shifts\/active\/42\/member_status\/$/.test(path))return json(200,{results:[]});
    if(path==='/api/v1/shifts/active/'){
      if(scenario.startsWith('centre-')){
        centreReads++;
        if(scenario==='centre-retry'&&centreReads===1)return json(503,{detail:'Synthetic transport detail'});
        await blocked;
        const results=scenario==='centre-empty'?[]:scenario==='centre-retry'?
          [fixtureRow,{...fixtureRow,id:43,pharmacy:22,pharmacy_detail:{id:22,name:'Second fixture pharmacy',timezone:'Australia/Brisbane'}}]:[fixtureRow];
        return json(200,{results,next:null});
      }
      return json(200,{results:[]});
    }
  }
  window.unexpected.push(record);
  return json(500,{detail:'Unexpected fixture request'});
};
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-poster',getSessionGeneration});
