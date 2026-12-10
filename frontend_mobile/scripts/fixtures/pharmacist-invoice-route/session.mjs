import { configureApi } from '@chemisttasker/shared-core';
const opts=new URLSearchParams(location.search);
const scenario=opts.get('scenario')??'healthy';
const user={id:77, role: opts.get('role')??'PHARMACIST'};
export const useAuth=()=>({user, identityGeneration:1});
export const getSessionGeneration=()=>1;
export const watchSessionGeneration=()=>()=>{};
const baseURL='https://fixture.invalid/api/v1';
let reads=0;
let release;
const held=new Promise(resolve=>{release=resolve;});
window.releaseNextRead=release;
const row={id:42, number:'CT-INV-042', kind:'invoice', status:'sent', balance:'128.00', version:2,
 payload:{customer:{name:'Banksia Pharmacy'},due_date:'2027-01-31',lines:[{description:'Agreed shift',quantity:1,unit:'Shift',unit_price:'128.00'}]},
 calculation:{payable:'128.00',gst:'0.00'},revisions:[]};
window.calls=[]; window.unexpected=[];
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const path=url.pathname;const method=options.method??'GET';
  window.calls.push({method,path,authorised:new Headers(options.headers).get('Authorization')==='Bearer synthetic-only'});
  if(url.origin==='https://fixture.invalid'&&method==='GET'){
    if(['/api/v1/finance/customers/','/api/v1/finance/items/','/api/v1/finance/expenses/'].includes(path))return json(200,{results:[]});
    if(path==='/api/v1/finance/invoices/'){
      reads++;
      if(scenario==='retry'&&reads===1)return json(503,{detail:'Synthetic upstream failure'});
      if(scenario==='denied')return json(403,{detail:'Synthetic access refused'});
      if(scenario==='retry')await held;
      return json(200,{results:scenario==='empty'?[]:[row]});
    }
  }
  window.unexpected.push({method,path});
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
