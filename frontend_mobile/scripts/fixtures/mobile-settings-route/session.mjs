import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario=new URLSearchParams(location.search).get('scenario');
const listeners=new Set();
let subject=scenario==='calendar-signed-out'?null:77;
const users={77:{id:77,role:'PHARMACIST'},88:{id:88,role:'PHARMACIST'}};
let release;
const held=new Promise(res=>{ release=res; });
window.calls=[];window.unexpected=[];
window.switchAccount=()=>{ subject=88;listeners.forEach(fn=>fn()); };
window.releaseFormer=()=>release();
export const useAuth=()=>({user:users[useSyncExternalStore(fn=>{listeners.add(fn);return()=>listeners.delete(fn);},()=>subject)]});
export const getSessionGeneration=()=>subject??0;
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
configureApi({
 baseURL:'https://fixture.invalid/api/v1',
 getToken: async()=>`fixture-only-${subject}`,
 getSessionGeneration,
 async fetchImpl(input,options={}) {
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  const method=options.method??'GET';
  const from=String(new Headers(options.headers).get('authorization')).match(/^Bearer fixture-only-(77|88)$/)?.[1];
  const record={from,method,path:url.pathname};
  window.calls.push(record);
  if(url.origin!=='https://fixture.invalid'||url.pathname!=='/api/v1/notification-push-preferences/'||location.pathname!=='/settings/mobile'||method!=='GET'||!from||url.search) {
   window.unexpected.push(record);return response(500,{detail:'Unexpected settings request'});
  }
  if(scenario==='retry'&&window.calls.length===1) return response(503,{detail:'Synthetic private diagnostics'});
  if(scenario==='late'&&from==='77') await held;
  return response(200,{
   push_messages:true,push_tasks:true,push_work_notes:false,push_alerts:true,quiet_hours_enabled:true,
   quiet_start:from==='77'?'22:00:00':'21:15:00',quiet_end:'07:00:00',
   time_zone:from==='77'?'Australia/Brisbane':'Australia/Sydney'
  });
 }
});
