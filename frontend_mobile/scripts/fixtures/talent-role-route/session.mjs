import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'healthy';
const [id,role]={
  owner:[77,'OWNER'],organization:[88,'ORG_ADMIN'],explorer:[99,'EXPLORER'],pharmacist:[66,'PHARMACIST'],otherstaff:[55,'OTHER_STAFF'],
}[location.pathname.split('/')[1]];
let user={id,role,is_active:true,is_mobile_verified:true};
let generation=1,identity=1;
const listeners=new Set();
const subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
const snapshot=()=>user;
export const useAuth=()=>({user:useSyncExternalStore(subscribe,snapshot),identityGeneration:identity,isLoading:false});
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=subscribe;
window.beginTalentSwitch=()=>{
 generation++;
 listeners.forEach(fn=>fn());
};
window.commitTalentSwitch=()=>{
 identity=generation;user={id:81,role:'OWNER',is_active:true,is_mobile_verified:true};
 listeners.forEach(fn=>fn());
};
let feedReads=0;
const facets={roles:[],states:[],work_types:[],role_skills:{},software:[]};
window.calls=[];window.unexpected=[];
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const baseURL='https://fixture.invalid/api/v1';
const transport=async(input,init={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=init.method??'GET', path=url.pathname, account=user.id;
 const authenticated=new Headers(init.headers).get('authorization')==='Bearer synthetic-'+account;
 window.calls.push({method,path,account,authenticated,search:url.search});
 if(url.origin===new URL(baseURL).origin&&method==='GET'&&authenticated){
  if(path==='/api/v1/explorer-posts/feed/'){
   feedReads++;
   if(scenario==='retry'&&feedReads===1)return json(503,{detail:'Synthetic private transport diagnostic'});
   if(scenario==='denied')return json(403,{detail:'Synthetic forbidden diagnostic'});
   const page=url.searchParams.get('page');
   if(scenario==='later-page'&&page==='2'&&feedReads===2)return json(503,{detail:'Synthetic page two diagnostic'});
   const row={id:30,reference_code:'REF-30',headline:'Synthetic Talent '+account+(scenario==='later-page'?' page '+page:''),
    role_category:'PHARMACIST',post_kind:'AVAILABILITY',location_state:'QLD',location_suburb:'Robina',
    availability_days:[{date:'2027-01-18',start_time:'09:00',end_time:'12:00'}]};
   return json(200,{count:scenario==='later-page'?11:1,results:[row],facets});
  }
  if(path==='/api/v1/pharmacist/onboarding/me/')return json(200,{id:66,verified:scenario!=='ineligible',
    ahpra_verified:scenario!=='ineligible',ahpra_expiry_date:'2027-12-01',suburb:'Robina',state:'QLD',postcode:'4226'});
  if(path==='/api/v1/otherstaff/onboarding/me/'&&role==='OTHER_STAFF')return json(200,{
    id:55,verified:scenario!=='ineligible',role_type:'Pharmacy technician',suburb:'Robina',state:'QLD',postcode:'4226'
  });
  if(path==='/api/v1/explorer/onboarding/me/')return json(200,{id:99,verified:true});
  if(path==='/api/v1/user-availability/')return json(200,[]);
  if(path==='/api/v1/explorer-posts/'&&url.searchParams.get('mine')==='true')return json(200,{count:0,results:[]});
 }
 window.unexpected.push({method,path,account});return json(500,{detail:'Unexpected Talent fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-'+user.id,getSessionGeneration});
