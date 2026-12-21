import {configureApi, createChemistTaskerApi, presentedLegalVersions} from '@chemisttasker/shared-core';
const mode = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const persona = location.pathname.split('/')[1];
const root = mode==='pharmacist-root'||mode==='otherstaff-root';
const user = persona==='otherstaff' ? {id:81,role:'OTHER_STAFF',staff_role:'TECHNICIAN',memberships:[
  {role:'TECHNICIAN',pharmacy_id:101,pharmacy_name:'Banksia Pharmacy',employment_type:'PART_TIME'},
]} : persona==='owner' ? {id:77,role:'OWNER',owned_pharmacies:[{id:101,name:'Banksia Pharmacy'}]}
  : persona==='organization' ? {id:77,role:'ORG_ADMIN',memberships:[
    {role:'ORG_ADMIN',organization_id:31,capabilities:['view_all_pharmacies'],pharmacies:[{id:101,name:'Banksia Pharmacy'}]},
  ]} : persona==='explorer' ? {id:77,role:'EXPLORER'}
    : {id:77,role:'PHARMACIST',...(persona==='pharmacist'?{memberships:[
      {role:'PHARMACIST',pharmacy_id:101,pharmacy_name:'Banksia Pharmacy',employment_type:'PART_TIME'},
    ]}:{})};
const pharmacy = mode==='unselected'||persona==='explorer' ? null : 101;
const activeAdmin = {activePharmacyId:pharmacy,isLoading:false};
const none=()=>{};
const workspace={workspace:'internal',selectedPharmacyId:pharmacy,reloadWorkspace:async()=>{},isLoading:false,
  selectedPharmacyName:'Banksia Pharmacy',setWorkspace:none,setSelectedPharmacyId:none,setSelectedPharmacyName:none};
const hasCapability = (name, id) => persona==='admin'&&id===101&&name==='MANAGE_ROSTER';
const noDelegation=()=>false;
export const useAdminCan=()=>noDelegation;
export const useAuth = () => ({user,isLoading:false,hasCapability,identityGeneration:1,logout:async()=>{throw Error('No session changes in fixture');}});
export const useAdminWorkspace = () => activeAdmin;
export const useOptionalAdminWorkspace = () => activeAdmin;
export const useWorkspace = () => workspace;
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};
const baseURL='https://fixture.invalid/api/v1';
const calls=window.calls=[];
const unexpected=window.unexpected=[];
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
let attempts=0;
let workforceRecovered=false;
let explorerRecovered=false;
window.releaseExplorerDashboard=()=>{explorerRecovered=true;};
window.releaseWorkerRoster=()=>{workforceRecovered=true;};
let organizationRecovered=false;
window.releaseOrganizationActivity=()=>{organizationRecovered=true;};
let chainReady=false, chainStaffReady=false;
window.releaseChain=()=>{chainReady=true;};
window.releaseChainStaff=()=>{chainStaffReady=true;};
let finishChainStaff;
const heldStaff = new Promise(resolve=>{finishChainStaff=resolve;});
window.finishChainStaff=()=>finishChainStaff();
let staffActivityReady=false;
window.releaseOtherStaffActivity=()=>{staffActivityReady=true;};
let resourcesReady=false, pathwayReady=false;
window.releaseLearningResources=()=>{resourcesReady=true;};
window.releaseLearningPathway=()=>{pathwayReady=true;};
const transport=async (input,init={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const {pathname:path,search}=url;
  const method=init.method??'GET';
  const authorised=new Headers(init.headers).get('Authorization')==='Bearer synthetic-only';
  calls.push({method,path,search,authorised});
  const learning = location.pathname === '/'+persona+'/learning' && ['explorer','pharmacist','owner','organization','otherstaff'].includes(persona);
  if(learning&&url.origin==='https://fixture.invalid'&&method==='GET'&&!new Headers(init.headers).has('Authorization')
    &&path==='/api/v1/public-hub/articles/'&&search==='?topic=career'){
    if(mode==='learning-resources'&&!resourcesReady)return json(503,{detail:'Unexpected synthetic public diagnostic'});
    return json(200,{results:[],next:null});
  }
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised){
    if(mode==='chain-owner'||mode==='chain-organization'){
      if(path==='/api/v1/chains/'&&!search){
        if(mode==='chain-organization'&&!chainReady)return json(503,{detail:'Synthetic chain failure'});
        return json(200,[{id:9,name:'Fixture Pharmacy Group'}]);
      }
      const linked=[{id:101,name:'Casuarina Pharmacy'},{id:102,name:'Banksia Pharmacy'}];
      if(path==='/api/v1/pharmacies/'&&search==='?page=1')return json(200,{results:linked,next:null});
      if(path==='/api/v1/chains/9/pharmacies/'&&!search)return json(200,linked);
      if(path==='/api/v1/memberships/'&&/^\?pharmacy_id=10[12]&page=1$/.test(search)){
        if(mode==='chain-owner'&&search.includes('101')){
          if(!chainStaffReady)return json(503,{detail:'Synthetic staffing failure'});
          await heldStaff;
        }
        return json(200,{results:[],next:null});
      }
    }
    if(mode==='owner-home'){
      if(path==='/api/v1/owner/onboarding/me/'&&!search)return json(200,{progress_percent:100});
      if(path==='/api/v1/attendance/manager/pending/'&&search==='?pharmacy_id=101')
        return json(200,[{id:55,worker_name:'Alex Fixture'}]);
      if((path==='/api/v1/attendance/manager/kiosk-review/pending/'||path==='/api/v1/workforce/timesheet-periods/')&&search==='?pharmacy_id=101')
        return json(200,[]);
      if((path==='/api/v1/shifts/active/'||path==='/api/v1/shifts/confirmed/'||
          path==='/api/v1/pharmacy-admins/my-pending-invitations/')&&!search)return json(200,[]);
      if(path==='/api/v1/shift-offers/'&&search==='?status=ACCEPTED_AWAITING_PAYMENT')return json(200,[]);
      if(path==='/api/v1/pharmacies/'&&search==='?page=1')return json(200,{results:[
        {id:101,name:'Banksia Pharmacy',suburb:'Fixture Harbour'},
      ],next:null});
    }
    if(mode==='explorer-home'){
      if(path==='/api/v1/explorer/onboarding/me/'&&!search)return json(200,{progress_percent:100,interests:['PLACEMENT']});
      if(path==='/api/v1/explorer-posts/'&&search==='?mine=true')return json(200,{results:[
        {id:41,headline:'Seeking a pharmacy placement',role_title:'Placement'},
      ],next:null});
      if(path==='/api/v1/public-shifts/'&&!search)return json(200,{results:[],next:null});
      if(path==='/api/v1/dashboard/explorer/'&&!search){
        if(!explorerRecovered)return json(503,{detail:'Private fixture recommendation diagnostic'});
        return json(200,{recommended_shifts:[{id:51,pharmacy_name:'Wattle Pharmacy',reason:'Placement opportunity'}],
          shifts:[],shift_summary:{confirmed_count:0},upcoming_stats:{week:0}});
      }
    }
    if(root){
      const query=Object.fromEntries(url.searchParams);
      if(path==='/api/v1/dashboard/'+persona+'/'&&search==='?workspace=internal&pharmacy_id=101')return json(200,{activity:[],recommended_shifts:[]});
      if(path==='/api/v1/'+persona+'/onboarding/me/'&&!search)return json(200,{progress_percent:100});
      if(path==='/api/v1/attendance/worker/status/'&&!search)return json(200,{has_active_session:false});
      if(path==='/api/v1/attendance/roster/worker/'&&/^\d{4}-\d{2}-\d{2}$/.test(query.start_date)&&/^\d{4}-\d{2}-\d{2}$/.test(query.end_date)&&Object.keys(query).length===2){
        if(persona==='otherstaff'&&!workforceRecovered)return json(503,{detail:'Private fixture roster diagnostic'});
        return json(200,{worker_id:user.id,total_shifts:0,shifts:[]});
      }
      if((path==='/api/v1/my-confirmed-shifts/'&&search==='?page=1')||
        (path==='/api/v1/shift-offers/'&&query.status==='ACCEPTED_AWAITING_PAYMENT'&&Object.keys(query).every(key=>key==='status'||(key==='page'&&query.page==='1')))||
        (path==='/api/v1/worker-shift-requests/'&&query.pharmacy==='101'&&query.page==='1'&&Object.keys(query).length===2))
        return json(200,{results:[],next:null});
      if((path==='/api/v1/leave-requests/'||path==='/api/v1/workforce/my-hours/')&&!search)return json(200,[]);
    }
    if(learning&&path==='/api/v1/marketplace/me/listing-options/'&&!search){
      if(['learning-pathway','otherstaff-direct'].includes(mode)&&!pathwayReady)return json(503,{detail:'Unexpected synthetic pathway diagnostic'});
      return json(200,{role_code:persona==='organization'?'ORGANIZATION':persona==='otherstaff'?'TECHNICIAN':user.role});
    }
    if(persona==='otherstaff'&&mode==='otherstaff-menu'&&path==='/api/v1/dashboard/otherstaff/'&&search==='?workspace=internal&pharmacy_id=101'){
      if(!staffActivityReady)return json(503,{detail:'Synthetic staff activity outage'});
      return json(200,{activity:[{title:'Roster acknowledgement recorded',description:'Banksia Pharmacy'}]});
    }
    if(persona==='pharmacist'&&path==='/api/v1/dashboard/pharmacist/'&&search==='?workspace=internal&pharmacy_id=101')return json(200,{activity:[]});
    if(path==='/api/v1/content/me/') return json(200,{administrator:false,areas:{}});
    if(path==='/api/v1/users/legal/agreements/') { const current_versions=presentedLegalVersions(); return json(200,{requires_acceptance:false,current_versions,agreements:Object.entries(current_versions).map(([document,version])=>({document,version,content_sha256:'0'.repeat(64),accepted_at:'2026-12-06T00:00:00Z'}))}); }
    if(persona==='organization'&&path==='/api/v1/pharmacies/'&&search==='?page=1')return json(200,{results:[
      {id:101,name:'Banksia Pharmacy',organization:31},
    ],next:null});
    if(persona==='organization'&&path==='/api/v1/dashboard/organization/31/'&&search==='?workspace=internal&pharmacy_id=101'){
      if(!organizationRecovered)return json(503,{detail:'Temporary fixture outage'});
      return json(200,{activity:[{title:'Invoice ready for review',description:'Banksia Pharmacy',action_url:'/dashboard/organization/invoice'}]});
    }
    if(path==='/api/v1/dashboard/owner/'&&search==='?workspace=internal&pharmacy_id=101'){
      if(mode==='retry'&&++attempts===1) return json(503,{detail:'Temporary fixture outage'});
      return json(200,{activity:[{title:'Invoice ready for review',description:'Banksia Pharmacy',action_url:persona==='owner'?'/dashboard/owner/invoice':'/dashboard/admin/101/invoice'}]});
    }
    if(path==='/api/v1/finance/received-invoices/') return json(200,{results:[],next:null});
  }
  unexpected.push({method,path,search});
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
export const chemistTaskerApi=createChemistTaskerApi({
  baseUrl:baseURL,fetchImpl:transport,getAuthToken:async()=> 'synthetic-only',getSessionGeneration
});
