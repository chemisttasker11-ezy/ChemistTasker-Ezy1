import { configureApi } from '@chemisttasker/shared-core';
const actor=new URLSearchParams(location.search).get('actor');
const id=77, role=actor==='explorer'?'EXPLORER':'PHARMACIST';
const user={id,username:'Synthetic Worker',role,email:'worker@example.invalid'};
const auth={user:actor==='guest'?null:user,isLoading:false,identityGeneration:1};
export const useAuth=()=>auth;
export const getSessionGeneration=()=>1;
export const watchSessionGeneration=()=>()=>{};
window.calls=[];window.unexpected=[];
configureApi({baseURL:'https://fixture.invalid/api/v1',getSessionGeneration,getToken:async()=>actor==='guest'?null:'fixture',
 async fetchImpl(input,options={}){
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const method=options.method??'GET';
  const record={method,path:url.pathname};window.calls.push(record);
  if(url.origin!=='https://fixture.invalid'||record.path!=='/api/v1/pharmacist/onboarding/me/'||method!=='GET'||actor!=='worker'||location.pathname!=='/pharmacist/profile'||url.search) {
   window.unexpected.push(record);
   return new Response('{}',{status:500});
  }
  return new Response(JSON.stringify({username:'Synthetic Worker'}),{status:200,headers:{'content-type':'application/json'}});
 }});
