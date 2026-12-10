import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario');
const baseURL = 'https://fixture.invalid/api/v1';
const user = { id:77, role:'ORG_ADMIN', memberships:[{
  role:'ORG_ADMIN', organization_id:31, capabilities:['view_all_pharmacies'],
  pharmacies:[{id:11,name:'Fixture Harbour Pharmacy'}],
}] };
const none=()=>{};
const workspace = {workspace:'internal', selectedPharmacyId:11, selectedPharmacyName:'Fixture Harbour Pharmacy',
  canUsePlatform:false,isLoading:false,setWorkspace:none,setSelectedPharmacyId:none,setSelectedPharmacyName:none};
const auth={user,isLoading:false};
export const useAuth=()=>auth;
export const useWorkspace=()=>workspace;
export const getSessionGeneration=()=>1;

window.calls=[];
window.unexpected=[];
let confirmedTeam=false;
window.fixtureRecoverTeam=()=>{confirmedTeam=true;};
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input,opts={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const method=opts.method??'GET';
  const query=Object.fromEntries(url.searchParams);
  const path=url.pathname.replace(/^\/api\/v1/,'');
  const authorized=new Headers(opts.headers).get('authorization')==='Bearer synthetic-organization';
  const record={path,query,method,authorized};
  window.calls.push(record);
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorized) {
    if(path==='/pharmacies/'&&url.search=== '?page=1')return json(200,{results:[
      {id:11,name:'Fixture Harbour Pharmacy',organization:31},
    ],next:null});
    if(path==='/dashboard/organization/31/'&&query.workspace==='internal'&&query.pharmacy_id==='11'&&Object.keys(query).length===2)
      return json(200,{shifts:[]});
    if(path==='/pharmacy-admins/my-pending-invitations/'&&!url.search)return json(200,[]);
    if(path==='/users/organization-memberships/'&&query.organization==='31'&&query.limit==='5'&&Object.keys(query).length===2) {
      if(scenario==='retry'&&!confirmedTeam)return json(503,{detail:'Synthetic private diagnostic'});
      if(scenario==='retry')return json(200,{count:0,results:[]});
      return json(200,{count:1,results:[{id:25,role:'REGION_ADMIN',user:{first_name:'Leila',last_name:'Fixture'}}]});
    }
  }
  window.unexpected.push(record);
  return json(500,{detail:'Unexpected organisation Home read'});
};
configureApi({baseURL,getToken:async()=> 'synthetic-organization',getSessionGeneration,fetchImpl:transport});
