import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'empty';
const role = { explorer:'EXPLORER', pharmacist:'PHARMACIST', otherstaff:'OTHER_STAFF' }[location.pathname.split('/')[1]];
if (!role) throw new Error('Unexpected fixture role');
const user={id:77,role};
export const useAuth=()=>({user});
export const getSessionGeneration=()=>1;
const baseURL='https://fixture.invalid/api/v1';
let reviewReads=0;
const row={id:100,date:'2026-12-11',start_time:'09:00:00',end_time:'12:00:00',is_recurring:false,is_all_day:false};
const review={account_id:77,version:4,fingerprint:'synthetic-review',count:scenario==='healthy'?1:0,last_changed_at:scenario==='healthy'?'2026-12-02T12:00:00Z':null,confirmed_at:null,remind_at:null,is_current:false};
window.calls=[]; window.unexpected=[];
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input, options={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const call={method:options.method??'GET',path:url.pathname}; window.calls.push(call);
 if (url.origin==='https://fixture.invalid'&&call.method==='GET') {
  if(url.pathname==='/api/v1/user-availability/')return response(200,scenario==='healthy'?[row]:[]);
  if(url.pathname==='/api/v1/user-availability/review/'){
   if(scenario==='retry'&&++reviewReads===1)return response(503,{detail:'Synthetic outage'});
   return response(200,review);
  }
  if(['/api/v1/pharmacist/onboarding/me/','/api/v1/explorer/onboarding/me/','/api/v1/otherstaff/onboarding/me/'].includes(url.pathname))return response(200,{});
 }
 window.unexpected.push(call);return response(500,{detail:'Unexpected availability fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
