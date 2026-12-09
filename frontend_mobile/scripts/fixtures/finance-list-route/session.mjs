import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'healthy';
const source=location.pathname.split('/')[2];
const makeUser=id=>({id,role:'PHARMACIST'});
let generation=1, session={user:makeUser(77),identityGeneration:generation,isLoading:false};
const listeners=new Set();
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
const snapshot=()=>session;
const emit=()=>{session={...session};listeners.forEach(fn=>fn());};
export const useAuth=()=>useSyncExternalStore(subscribe,snapshot);
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=subscribe;
window.startSwitch=()=>{generation++;emit();};
window.finishSwitch=()=>{session={user:makeUser(88),identityGeneration:generation,isLoading:false};emit();};
let release;
const blocked=new Promise(resolve=>{release=resolve;});
window.releaseRead=release;
window.calls=[]; window.unexpected=[];
const reads=new Map();
const baseURL='https://fixture.invalid/api/v1';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const title=id=>id===77?'Synthetic previous account':'Synthetic current account';
const row=(kind,id)=>({
  customers:{id:42,name:title(id),legal_name:'Synthetic pharmacy',email:'',payment_terms_days:14,abn:'',active:true},
  items:{id:43,name:title(id),code:'',unit_price:'25.00',unit:'Hours',tax_code:'GST',active:true},
  expenses:{id:44,supplier:title(id),description:'Synthetic test cost',amount:'48.00',incurred_on:'2026-12-05',receipts:[],evidence_confirmed:false},
})[kind];
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const id=session.user.id, path=url.pathname, method=options.method??'GET';
  const authorised=new Headers(options.headers).get('Authorization')==='Bearer synthetic-'+id;
  const record={method,path,id,authorised};
  window.calls.push(record);
  const kind=/^\/api\/v1\/finance\/(customers|items|expenses|invoices)\/$/.exec(path)?.[1];
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised&&kind){
    const mine=kind===source;
    const n=(reads.get(kind)??0)+1;
    reads.set(kind,n);
    if (mine && scenario==='retry'&&n===1) return json(503,{detail:'Synthetic private service detail'});
    if (mine && scenario==='retry'&&n===2) await blocked;
    if (mine && scenario==='denied'&&n===1) return json(403,{detail:'Synthetic private service detail'});
    if (mine && scenario==='malformed'&&n===1) return json(200,{results:null});
    if (mine && scenario==='late'&&id===77) await blocked;
    if (mine && scenario==='ready-switch'&&id===88) return json(403,{detail:'Synthetic private service detail'});
    const data=mine&&scenario!=='empty'?row(kind,id):null;
    return json(200,{results:data?[data]:[]});
  }
  window.unexpected.push(record);
  return json(500,{detail:'Unexpected fixture request'});
};
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-'+session.user.id,getSessionGeneration});
