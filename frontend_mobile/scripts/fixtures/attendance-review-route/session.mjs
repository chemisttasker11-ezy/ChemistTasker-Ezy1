import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const site = 11, record = 7, session = 78;
const pendingPath = '/api/v1/attendance/manager/pending/';
const timelinePath = '/api/v1/attendance/manager/timeline/78/';
const user = { id: 77, role: 'PHARMACY_MANAGER', is_mobile_verified: true };
const auth = { user, hasCapability: (permission, id) => scenario !== 'local-denied'
    && permission === 'MANAGE_ROSTER' && id === site };
const workspace = {workspace: 'internal', selectedPharmacyId: site, selectedPharmacyName: 'Synthetic Sydney Pharmacy'};
export const useAuth = () => auth;
export const useWorkspace = () => workspace;
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};
const started_at = '2027-01-12T22:15:00Z', ended_at = '2027-01-13T01:45:00Z';
const row = { provisional_id:record, session_id:session, worker_name:'Taylor Fixture',
    worker_email:'taylor@example.test', cover_type:'CROSS_SITE_COVER', status:'PENDING',
    source_pharmacy_name:'Synthetic Home Pharmacy', started_at, ended_at };
const timeline = {session_id:session, pharmacy_id:site, pharmacy_timezone:'Australia/Sydney',
    timeline:[
      {event_id:22,event_type:'CLOCK_IN',original_timestamp:started_at,is_corrected:false},
      {event_id:23,event_type:'CLOCK_OUT',original_timestamp:ended_at,is_corrected:false},
    ]};
const response = (status, body) => new Response(JSON.stringify(body), { status,headers:{'content-type':'application/json'} });

window.calls = [];
window.unexpected = [];
let release;
window.openEvidence = () => release?.();
const held = new Promise(resolve => {release=resolve;});
const transport = async (input, options={}) => {
  const url = new URL(typeof input==='string'||input instanceof URL ? input : input.url);
  const call = {method:options.method??'GET', path:url.pathname, query:Object.fromEntries(url.searchParams)};
  window.calls.push(call);
  if(url.origin!=='https://fixture.invalid'||call.method!=='GET'||scenario==='local-denied'
      ||(call.path===pendingPath ? url.search!=='?pharmacy_id=11' : call.path!==timelinePath||url.search!=='')) {
    window.unexpected.push(call);
    return response(500,{detail:'Unexpected review fixture request'});
  }
  const path = location.pathname;
  const attempt = window.calls.filter(item=>item.path===call.path).length;
  if(scenario==='pending-denied'&&call.path===pendingPath&&path!=='/attendance/reviews')
    return response(403,{detail:'Internal pending eligibility diagnostic'});
  if(scenario==='pending-failure'&&call.path===pendingPath&&attempt===1)
    return response(503,{detail:'Internal pending transport diagnostic'});
  if(call.path===pendingPath) {
    if(scenario==='missing' && path!=='/attendance/reviews') return response(200,[]);
    return response(200,[scenario==='open-shift'?{...row,ended_at:null}:row]);
  }
  if(scenario==='evidence-denied') return response(403,{detail:'Internal chronology eligibility diagnostic'});
  if(scenario==='evidence-failure'&&attempt===1) return response(503,{detail:'Internal chronology transport diagnostic'});
  if(scenario==='evidence-other-site'&&attempt===1) return response(200,{...timeline,pharmacy_id:12});
  if(scenario==='evidence-malformed'&&attempt===1) return response(200,{...timeline,timeline:[null]});
  if(scenario==='held') await held;
  if(scenario==='empty-evidence') return response(200,{...timeline,timeline:[]});
  return response(200,timeline);
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({baseURL:'https://fixture.invalid/api/v1', getSessionGeneration,
    getToken:async()=> 'synthetic-only',fetchImpl:transport});
