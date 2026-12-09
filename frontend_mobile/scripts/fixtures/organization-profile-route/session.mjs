import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const scenario=new URLSearchParams(location.search).get('scenario');
const subscribers=new Set();
const subscribe=notify=>{ subscribers.add(notify); return ()=>subscribers.delete(notify); };
const member=(id,org)=> ({
  id, role:'REGION_ADMIN', email:`manager-${id}@fixture.invalid`,
  memberships:[{ role:'REGION_ADMIN', organization_id:org, organization_name:`Fixture group ${org}`, capabilities:['manage_staff','manage_communications'] }]
});
let generation=1;
let auth={ user:member(77,11), identityGeneration:1, isLoading:false };
const broadcast=()=>{ for(const notify of subscribers) notify(); };
window.switchOrg=()=>{
  auth={ ...auth, user:member(77,22) };
  broadcast();
};
window.beginIdentity=()=>{
  generation=2;
  broadcast();
};
window.finishIdentity=()=>{
  auth={ user:member(88,33), identityGeneration:2, isLoading:false };
  broadcast();
};
export const useAuth=()=>useSyncExternalStore(subscribe,()=>auth);
export const useWorkspace=()=>({});
export const useAdminWorkspace=()=>({});
export const useOptionalAdminWorkspace=()=>null;
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=subscribe;

window.calls=[];
window.unexpected=[];
let release;
const held=new Promise(resolve=>{ release=resolve; });
window.releaseFormer=()=>release();
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
configureApi({
  baseURL:'https://fixture.invalid/api/v1',
  getToken:async()=>`fixture-balance-${auth.user.id}-${auth.user.memberships[0].organization_id}`,
  getSessionGeneration,
  async fetchImpl(input,options={}) {
    const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
    const method=options.method??'GET';
    const token=String(new Headers(options.headers).get('authorization')).match(/^Bearer fixture-balance-(77-11|77-22|88-33)$/)?.[1];
    const record={token,method,path:url.pathname};
    window.calls.push(record);
    if (url.origin!=='https://fixture.invalid'||url.pathname!=='/api/v1/pill-rewards/balance/'||method!=='GET'||!token||url.search) {
      window.unexpected.push(record);
      return response(500,{detail:'Unexpected organization profile request'});
    }
    if (window.calls.length===1 && scenario==='retry') return response(503,{detail:'Synthetic private balance diagnostic'});
    if (window.calls.length===1 && scenario==='invalid') return response(200,{balance:null,shift_post_cost:null});
    if (token==='77-11' && ['org-switch','identity-switch'].includes(scenario)) await held;
    const totals={ '77-11':{balance:0,shift_post_cost:2}, '77-22':{balance:17,shift_post_cost:4}, '88-33':{balance:26,shift_post_cost:9} };
    return response(200,totals[token]);
  },
});
