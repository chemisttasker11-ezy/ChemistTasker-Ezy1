import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario')??'healthy';
const source=location.pathname.split('/')[2];
const standalone=scenario.startsWith('standalone-');
const receiptEntry=scenario.startsWith('receipt-entry-');
const legacyInvoice=scenario==='legacy-invoice';
const managerScenario=scenario.startsWith('manager-new-');
const persona=managerScenario ? scenario.split('-').at(-1) : null;
const managerAccounts={owner:[12,'OWNER'],organization:[13,'ORG_ADMIN'],admin:[14,'PHARMACIST']};
const makeUser=id=>({
  id,role:managerScenario ? managerAccounts[persona][1] : standalone ? 'OWNER' : 'PHARMACIST',
  ...(persona==='admin'?{admin_assignments:[{pharmacy_id:42,role:'ADMIN'}]}:{}),
});
let generation=1, session={user:makeUser(managerScenario?managerAccounts[persona][0]:77),identityGeneration:generation,isLoading:false};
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
const received = {id:42, number:'FIXTURE-RECEIVED-42', kind:'invoice', status:'paid', balance:'0.00', version:3,
  payload:{issuer_name:'Synthetic contractor',reference:'Synthetic delivered work',customer:{name:'Synthetic pharmacy'},
    due_date:'2027-01-31',lines:[{description:'Synthetic shift',quantity:1,unit:'Shift',unit_price:'128.00'}]},
  calculation:{payable:'128.00',gst:'0.00'},revisions:[]};
const receipt={id:51,filename:'Synthetic training receipt.pdf',size:2100,created_at:'2026-12-05T00:00:00Z'};
const issued = {...received,id:43,number:'FIXTURE-ISSUED-43',status:'sent',balance:'128.00'};
let exactReads=0;
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const id=session.user.id, path=url.pathname, method=options.method??'GET';
  const authorised=new Headers(options.headers).get('Authorization')==='Bearer synthetic-'+id;
  const record={method,path,id,authorised,query:url.search};
  window.calls.push(record);
  if(managerScenario&&url.origin==='https://fixture.invalid'&&method==='GET'&&authorised
    &&location.pathname==='/'+persona+'/invoice'&&path==='/api/v1/finance/received-invoices/'&&!url.search){
    return json(200,{results:[],next:null});
  }
  if(scenario==='bas-read'&&url.origin==='https://fixture.invalid'&&method==='GET'&&authorised
    &&path==='/api/v1/finance/bas-worksheet/'
    &&url.searchParams.get('start')==='2026-01-01'&&url.searchParams.get('end')==='2026-12-07'
    &&['cash','accrual'].includes(url.searchParams.get('basis'))&&url.searchParams.size===3){
    if(++exactReads===1)return json(503,{detail:'Synthetic worksheet outage'});
    return json(200,{G1:'128.00','1A':'11.64','1B':'2.50',estimated_gst_net:'9.14',
      excluded_legacy_invoice_count:1,warnings:['Synthetic incomplete evidence']});
  }
  const kind=/^\/api\/v1\/finance\/(customers|items|expenses|invoices)\/$/.exec(path)?.[1];
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised&&receiptEntry&&kind==='expenses'){
    if(scenario==='receipt-entry-missing')return json(200,{results:[row('expenses',id)]});
    if(location.pathname==='/finance/receipts/51'&&++exactReads===1)return json(503,{detail:'Synthetic private diagnostic'});
    return json(200,{results:[{...row('expenses',id),receipts:[receipt]}]});
  }
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised&&legacyInvoice
    &&location.pathname==='/pharmacist/invoice'&&kind) {
    return json(200,{results:kind==='invoices'?[issued]:[]});
  }
  if(url.origin==='https://fixture.invalid'&&method==='GET'&&authorised&&standalone){
    if(path==='/api/v1/finance/received-invoices/'){
      if(location.pathname==='/finance/received')return json(200,{results:scenario==='standalone-retry'?[received]:[]});
      // Baseline-only receipt: the old detail refetched the entire collection.
      if(location.pathname==='/finance/received/42'&&scenario==='standalone-retry')return json(503,{detail:'Synthetic private diagnostic'});
    }
    if(path==='/api/v1/finance/received-invoices/42/'&&location.pathname==='/finance/received/42'){
      if(scenario==='standalone-exit')return json(404,{detail:'Synthetic private diagnostic'});
      if(++exactReads===1)return json(503,{detail:'Synthetic private diagnostic'});
      return json(200,received);
    }
    if(location.pathname==='/finance'&&kind)return json(200,{results:kind==='invoices'?[issued]:[]});
    window.unexpected.push(record);
    return json(500,{detail:'Unexpected standalone finance read'});
  }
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
