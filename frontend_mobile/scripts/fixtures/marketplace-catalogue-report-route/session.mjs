import { useSyncExternalStore } from 'react';
import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';

const scenario=new URLSearchParams(location.search).get('scenario') || 'retry';
const initial=location.pathname;
let generation=1;
const listeners=new Set();
let releaseFirst;
const firstResponse=new Promise(resolve=>{releaseFirst=resolve;});
export const getSessionGeneration=()=>generation;
export const watchSessionGeneration=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
export const useAuth=()=>{
 const rendered=useSyncExternalStore(watchSessionGeneration,getSessionGeneration,getSessionGeneration);
 return {user:(scenario==='guest'||initial.endsWith('/report')&&scenario!=='late')?null:
   {id:rendered===1?77:88,role:'OWNER',memberships:[],admin_assignments:[]},
  isLoading:false,identityGeneration:rendered};
};
export const useWorkspace=()=>({workspace:'internal'});
window.switchMarketAccount=()=>{generation++;listeners.forEach(fn=>fn());};
window.releaseMarketRead=()=>releaseFirst();
window.calls=[];
window.unexpected=[];
const token=()=>scenario==='guest'||initial.endsWith('/report')&&scenario!=='late'?null:`fixture-${generation}`;
const base='https://fixture.invalid/api/v1';
const itemId='294d23af-96d9-4f15-9671-7edb7f5892a1';
const category={id:5,slug:'books',name:'Books'};
const listing={
 id:itemId,slug:'ordinary-reference-book',title:'Ordinary reference book',category,
 condition:'GOOD',mode:'FREE',item_amount:'0.00',currency:'AUD',coarse_location:'Brisbane',
 availability_status:'AVAILABLE',images:[],
};
const options={
 can_trade_personally:true,can_trade_for_pharmacy:false,eligible_pharmacies:[],
 personal_categories:[category],pharmacy_categories:[],new_listings_enabled:true
};
const proposal={id:1,name:'Library shelf',brand:'',status:'PENDING'};
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const calls=window.calls;
let reads=0;
async function transport(input,optionsArg={}){
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const auth=new Headers(optionsArg.headers).get('Authorization');
 const method=optionsArg.method??'GET', path=url.pathname;
 const query=Object.fromEntries(url.searchParams);
 calls.push({method,path,auth,query});
 if(url.origin==='https://fixture.invalid'&&method==='GET'){
  if(path==='/api/v1/marketplace/listings/'+itemId+'/'&&!auth&&location.pathname.endsWith('/report')){
   const count=++reads;
   if(scenario==='retry'&&count===1)return json(503,{detail:'Private synthetic diagnostic'});
   if(scenario==='denied')return json(403,{detail:'Private synthetic diagnostic'});
   if(scenario==='gone')return json(404,{detail:'Private synthetic diagnostic'});
   if(scenario==='mismatch')return json(200,{...listing,id:'68420cfa-272c-48da-8d63-85fcdb310170',title:'Wrong account fixture'});
   if(scenario==='late'&&count===1){await firstResponse;return json(200,{...listing,title:'Previous account fixture'});}
   return json(200,listing);
  }
  if(location.pathname==='/marketplace/catalogue'&&auth===`Bearer fixture-${generation}`){
   if(path==='/api/v1/marketplace/me/listing-options/'){
    if(scenario==='denied')return json(403,{detail:'Private synthetic diagnostic'});
    if(scenario==='retry'&&++reads===1)return json(503,{detail:'Private synthetic diagnostic'});
    if(scenario==='restricted')return json(200,{...options,can_trade_personally:false,personal_categories:[]});
    return json(200,options);
   }
   if(path==='/api/v1/marketplace/catalogue/proposals/'&&query.page==='1'){
    const results=scenario==='retry'?[proposal]:[];
    return json(200,{count:results.length,next:null,previous:null,results});
   }
  }
  if(location.pathname==='/marketplace'){
   if(path==='/api/v1/marketplace/listings/'&&!auth)return json(200,{count:0,next:null,results:[]});
   if(path==='/api/v1/marketplace/categories/'&&!auth)return json(200,[category]);
  }
 }
 window.unexpected.push({method,path,auth,query});
 return json(500,{detail:'Unexpected request in read-only marketplace fixture'});
}
configureApi({baseURL:base,fetchImpl:transport,getToken:async()=>token(),getSessionGeneration});
export const chemistTaskerApi=createChemistTaskerApi({baseUrl:base,fetchImpl:transport,getAuthToken:async()=>token(),getSessionGeneration});
window.marketplaceBookId=itemId;
