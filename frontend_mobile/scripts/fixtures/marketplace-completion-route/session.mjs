import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'buyer';
const user = { id: 77, role: 'PHARMACY_OWNER', is_mobile_verified: true };
export const useAuth = () => ({user});
export const useWorkspace = () => ({ workspace: 'internal' });
export const getSessionGeneration = () => 1;
const baseURL = 'https://fixture.invalid/api/v1';
const current = { id:'cabinet', listing:'oak', quantity:1, listing_title:'Oak cabinet', state:'ACCEPTED', version:4,
  buying_pharmacy:17, buyer_confirmed:scenario==='seller', seller_confirmed:false, listing_mode:'SELL',
  proposed_terms:{mode:'SELL',quantity:1,amount:'20.00',delivery:{method:'PICKUP'}},
  agreed_terms:{mode:'SELL',quantity:1,amount:'20.00',delivery:{method:'PICKUP'}},
  delivery_legs:[{id:1,confirmed_by_buyer:scenario==='seller',confirmed_by_seller:false}],
  messages:[{id:1,author_label:'Buyer',body:'Private pickup details'}],allowed_actions:['message','confirm-completion'] };
window.calls=[]; window.unexpected=[];
let state='before', release;
window.releaseRead=()=>release?.();
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input, options={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=options.method??'GET';
 const call={method,path:url.pathname}; window.calls.push(call);
 if(url.origin==='https://fixture.invalid'&&url.pathname==='/api/v1/marketplace/exchanges/cabinet/confirm-completion/'&&method==='POST'){
  call.body=JSON.parse(options.body);
  if(state==='before'&&call.body.expected_version===4&&/^[0-9a-f-]{36}$/i.test(call.body.client_request_id)){
   state='lost';throw new TypeError('Synthetic interrupted confirmation');
  }
 }
 if(url.origin==='https://fixture.invalid'&&method==='GET'){
  if(location.pathname==='/marketplace/exchanges'&&url.pathname==='/api/v1/marketplace/me/exchanges/')return response(200,[]);
  const legacyCollection = new URLSearchParams(location.search).get('legacy') === '1';
  if(legacyCollection&&url.pathname==='/api/v1/marketplace/me/exchanges/')return response(200,[current]);
  if(url.pathname==='/api/v1/marketplace/exchanges/cabinet/messages/')return response(200,current.messages);
  if(url.pathname==='/api/v1/marketplace/exchanges/cabinet/'){
   if(state==='before')return response(200,current);
   if(state==='lost'){state='reading';await new Promise(resolve=>{release=resolve;});state='manual';return response(200,current);}
   if(scenario==='denied')return response(403,{detail:'Private controller diagnostic'});
   return response(200,{...current,version:5,buyer_confirmed:true,seller_confirmed:scenario==='seller',
    state:scenario==='seller'?'COMPLETED':'ACCEPTED',allowed_actions:['message'],
    delivery_legs:[{id:1,confirmed_by_buyer:true,confirmed_by_seller:scenario==='seller'}]});
  }
 }
 window.unexpected.push(call);return response(500,{detail:'Unexpected exchange fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
export const chemistTaskerApi=createChemistTaskerApi({baseUrl:baseURL,fetchImpl:transport,getAuthToken:async()=> 'synthetic-only',getSessionGeneration});
