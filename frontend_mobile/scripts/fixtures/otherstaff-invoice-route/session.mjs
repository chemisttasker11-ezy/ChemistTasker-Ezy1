import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'healthy';
const persona=location.pathname.split('/')[1];
const role=persona==='organization'?'ORG_ADMIN':persona==='admin'?'PHARMACIST':'OTHER_STAFF';
const makeUser=id=>({id,role});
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
let listReads=0, detailReads=0;
const baseURL='https://fixture.invalid/api/v1';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const row=id=>({id:42,number:id===77?'FIXTURE-OLD-42':'FIXTURE-NEW-42',kind:'invoice',status:'sent',balance:'128.00',version:2,
  payload:{customer:{name:'Synthetic pharmacy'},due_date:'2027-01-31',lines:[{description:'Synthetic January shift',quantity:1,unit:'Shift',unit_price:'128.00'}]},
  calculation:{payable:'128.00',gst:'0.00'},revisions:[]});
const received = {
  id:42, number:'FIXTURE-RECEIVED-42', kind:'invoice', status:'paid', balance:'0.00', version:3,
  payload:{issuer_name:'Synthetic contractor',customer:{name:'Synthetic pharmacy'},due_date:'2027-01-31',
    lines:[{description:'Synthetic delivered pharmacy shift',quantity:1,unit:'Shift',unit_price:'128.00'}]},
  calculation:{payable:'128.00',gst:'0.00'}, revisions:[],
};
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const id=session.user.id, path=url.pathname, method=options.method??'GET';
  const authorised=new Headers(options.headers).get('Authorization')==='Bearer synthetic-'+id;
  const record={method,path,id,authorised};
  window.calls.push(record);
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised){
    if(scenario.startsWith('received-alias-')){
      if(path==='/api/v1/finance/received-invoices/'){
        if(scenario==='received-alias-organisation-list'&&++listReads===1)return json(503,{detail:'Synthetic private service detail'});
        return json(200,{results:scenario==='received-alias-admin-return'?[]:[received]});
      }
      if(path==='/api/v1/finance/received-invoices/42/'&&scenario!=='received-alias-organisation-list'){
        if(scenario==='received-alias-admin-return')return json(403,{detail:'Synthetic private service detail'});
        if(scenario==='received-alias-organisation-detail'&&++detailReads===1)return json(503,{detail:'Synthetic private service detail'});
        return json(200,received);
      }
      window.unexpected.push(record);
      return json(500,{detail:'Unexpected received-invoice request'});
    }
    if(['/api/v1/finance/customers/','/api/v1/finance/items/','/api/v1/finance/expenses/'].includes(path))return json(200,{results:[]});
    if(path==='/api/v1/finance/invoices/'){
      listReads++;
      if(scenario==='list-retry'&&listReads===1)return json(503,{detail:'Synthetic private server error'});
      if(scenario==='list-denied')return json(403,{detail:'Synthetic private server error'});
      if(scenario==='list-retry'&&listReads===2)await blocked;
      return json(200,{results:[row(id)]});
    }
    if(path==='/api/v1/finance/invoices/42/'){
      detailReads++;
      if(scenario==='detail-denied'||(['legacy-switch','managed-switch'].includes(scenario)&&id===88))return json(403,{detail:'Synthetic private server error'});
      if(scenario==='legacy-switch')return json(404,{detail:'Absent from managed invoices'});
      if(scenario==='detail-retry'&&detailReads===1)return json(503,{detail:'Synthetic private server error'});
      if((scenario==='detail-retry'&&detailReads===2)||(scenario==='managed-switch'&&id===77))await blocked;
      return json(200,row(id));
    }
    if(path==='/api/v1/invoices/42/'&&scenario==='legacy-switch'&&id===77){
      return json(200,{id:42,external:true,reference:'FIXTURE-LEGACY-PRIVATE',status:'DRAFT',issuer_first_name:'Synthetic',issuer_last_name:'Contact',line_items:[]});
    }
  }
  window.unexpected.push(record);
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-'+session.user.id,getSessionGeneration});
