import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario');
let id=77;
const listeners=new Set();
export const getSessionGeneration=()=>id;
export const watchSessionGeneration=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
export const useAuth=()=>{const userId=useSyncExternalStore(watchSessionGeneration,getSessionGeneration);return {user:{id:userId,role:'PHARMACIST'},isLoading:false,identityGeneration:userId};};
window.calls=[];window.unexpected=[];
let release;
const held=new Promise(resolve=>{release=resolve;});
window.changeRatingAccount=()=>{id=88;listeners.forEach(fn=>fn());};
window.releaseRatingRead=()=>release();
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const rewards={
 'balance':{balance:17,shift_post_cost:3},
 'history':{count:0,results:[],next:null,previous:null},
 'referral-code':{},
 'referrals':{count:0,results:[],next:null,previous:null},
};
configureApi({baseURL:'https://fixture.invalid/api/v1',getSessionGeneration,getToken:async()=>`test-${id}`,
 fetchImpl:async(input,options={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const account=Number(String(new Headers(options.headers).get('authorization')).match(/^Bearer test-(77|88)$/)?.[1]);
  const path=url.pathname;
  const method=options.method??'GET';
  const query=Object.fromEntries(url.searchParams);
  const record={account,method,path,query};window.calls.push(record);
  const unexpected=()=>{window.unexpected.push(record);return json(500,{detail:'unexpected fixture read'});};
  if(url.origin!=='https://fixture.invalid'||method!=='GET'||!account)return unexpected();
  if(path==='/api/v1/ratings/summary/'&&query.target_type==='worker'&&query.target_id===String(account)&&Object.keys(query).length===2){
   if(scenario==='retry'&&window.calls.length===1)return json(503,{detail:'Synthetic private diagnostic'});
   if(scenario==='late'&&account===77)await held;
   const average=scenario==='empty'?0:account===77?4.6:3.1;
   const count=scenario==='empty'?0:account===77?9:4;
   return json(200,{average,count,would_work_again_yes:0,would_work_again_no:0});
  }
  if(path==='/api/v1/ratings/received/'&&query.page==='1'&&Object.keys(query).length===1){
   return json(200,{target_type:'worker',target_id:account,count:0,next:null,previous:null,results:[]});
  }
  if(scenario==='pills'){
   const slug=/^\/api\/v1\/pill-rewards\/([^/]+)\/$/.exec(path)?.[1];
   if(slug&&Object.hasOwn(rewards,slug))return json(200,rewards[slug]);
  }
  return unexpected();
 }});
