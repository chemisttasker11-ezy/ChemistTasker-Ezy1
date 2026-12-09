import { configureApi } from '@chemisttasker/shared-core';
import { useSyncExternalStore } from 'react';

const scenario = new URLSearchParams(location.search).get('scenario');
const baseURL = 'https://fixture.invalid/api/v1';
const auth = {
  user: { id:77, role:'PHARMACIST' },
  hasCapability: (capability, id) => [11,22].includes(id) && (
    capability === 'MANAGE_COMMUNICATIONS' ||
    (scenario !== 'comms-only' && capability === 'MANAGE_ROSTER')
  ),
  isLoading:false,
};
const subscribers = new Set();
const subscribe = (listener) => { subscribers.add(listener); return () => subscribers.delete(listener); };
let selected = { activePharmacyId:11, activePharmacyName:'Fixture Harbour Pharmacy' };
window.fixtureSwitchAdminSite = () => {
  selected = { activePharmacyId:22, activePharmacyName:'Fixture Hill Pharmacy' };
  for (const notify of subscribers) notify();
};
export const useAdminWorkspace = () => useSyncExternalStore(subscribe, () => selected);
export const useOptionalAdminWorkspace = useAdminWorkspace;
export const useAuth = () => auth;
export const useWorkspace = () => ({ workspace:'internal', isLoading:false, selectedPharmacyId:selected.activePharmacyId });
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};

window.calls=[];
window.unexpected=[];
let dashboardReads=0;
let release;
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input,opts={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const method=opts.method??'GET';
  const query=Object.fromEntries(url.searchParams);
  const path=url.pathname.replace(/^\/api\/v1/,'');
  const authorized=new Headers(opts.headers).get('authorization')==='Bearer synthetic-admin-home';
  const site=selected.activePharmacyId;
  const record={path,query,method,authorized,site};
  window.calls.push(record);
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorized) {
    if(path==='/dashboard/owner/'&&query.workspace==='internal'&&query.pharmacy_id===String(site)&&Object.keys(query).length===2) {
      if (scenario!=='comms-only' && site===11) {
        dashboardReads++;
        if(dashboardReads===1)return json(503,{detail:'Synthetic private diagnostic'});
        await new Promise(resolve=>{release=resolve;window.fixtureResolveOldDashboard=()=>release();});
      }
      return json(200,{shift_summary:{open_count:site===11?3:8,upcoming_confirmed_count:site===11?4:9}});
    }
    if(path==='/pharmacy-admins/my-pending-invitations/'&&!url.search)return json(200,[]);
    if(path==='/pill-rewards/balance/'&&!url.search)return json(200,{balance:7,shift_post_cost:2});
    if(scenario!=='comms-only') {
      if(path==='/shifts/active/'&&!url.search)return json(200,[]);
      if(path==='/workforce/timesheet-periods/'&&query.pharmacy_id===String(site)&&Object.keys(query).length===1)return json(200,[]);
    }
  }
  window.unexpected.push(record);
  return json(500,{detail:'Unexpected admin Home read'});
};
configureApi({baseURL,getToken:async()=> 'synthetic-admin-home',getSessionGeneration,fetchImpl:transport});
