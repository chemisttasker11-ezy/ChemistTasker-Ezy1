import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'journey';
const user = { id: 77, role: 'PHARMACIST', is_mobile_verified: true };
export const useAuth = () => ({user});
export const useWorkspace = () => ({ workspace: 'internal' });
export const getSessionGeneration = () => 1;
const baseURL = 'https://fixture.invalid/api/v1';
const category = { id: 23, name: 'Books', slug: 'books', description: 'Reference books', context:'PERSONAL', permitted_modes:['FREE'], maximum_buyer_roles:['PHARMACIST'], field_schema:{}, policy_version:'1' };
const options = { new_listings_enabled:scenario!=='closed', can_trade_personally:true, can_trade_for_pharmacy:false, role_code:'PHARMACIST',
  blockers:[], eligible_pharmacies:[], role_guidance:[], personal_categories:[category], pharmacy_categories:[], seller_policy_version:'v1' };
window.calls=[];
window.unexpected=[];
let reads=0;
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const transport=async(input, request={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const method=request.method??'GET';
 const call={method,path:url.pathname}; window.calls.push(call);
 if(url.origin==='https://fixture.invalid'&&method==='GET'){
  if(url.pathname==='/api/v1/marketplace/me/listing-options/'){
    reads+=1;
    if(scenario==='retry'&&reads===1)return response(503,{detail:'Private synthetic diagnostic'});
    return response(200,options);
  }
  if(url.pathname==='/api/v1/marketplace/listings/')return response(200,{results:[],count:0,next:null});
  if(url.pathname==='/api/v1/marketplace/categories/')return response(200,[category]);
 }
 window.unexpected.push(call);return response(500,{detail:'Unexpected ordinary editor fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL,fetchImpl:transport,getToken:async()=> 'synthetic-only',getSessionGeneration});
export const chemistTaskerApi=createChemistTaskerApi({baseUrl:baseURL,fetchImpl:transport,getAuthToken:async()=> 'synthetic-only',getSessionGeneration});
