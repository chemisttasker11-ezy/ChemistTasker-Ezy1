import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
import { router } from './navigation';
const scenario = new URLSearchParams(location.search).get('scenario');
const roleKey = location.pathname.split('/')[1];
const role = { owner: 'OWNER', organization: 'OWNER', admin: 'PHARMACIST' }[roleKey];
let generation = 1;
let current = { user: scenario === 'guest' ? null : { id: 77, role }, isLoading: false, identityGeneration: 1 };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => current;
const emit = () => { current = { ...current }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
const workspace = { selectedPharmacyId:12, selectedPharmacyName:'Synthetic Pharmacy 12' };
export const useWorkspace = () => workspace;
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.switchPharmacy = () => router.push('/' + roleKey + '/pharmacies/28/edit?scenario=' + scenario + '&scale=1.4');
window.switchAccount = () => {
  generation++;
  current = { ...current, user:{ id:88, role }, identityGeneration:generation };
  emit();
};
window.pharmacyCalls = [];
window.pharmacyUnexpected = [];
let release;
const delayed = new Promise(resolve => { release = resolve; });
window.releasePharmacy = release;
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type':'application/json' } });
let reads = 0;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const actor = current.user?.id;
  const allowed = url.origin === 'https://fixture.invalid' && method === 'GET' && new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + actor;
  const item = /^\/api\/v1\/pharmacies\/(12|28)\/(booking-impact\/)?$/.exec(url.pathname);
  const pharmacy = Number(item?.[1]);
  const record = [method, item ? item[2] ? 'booking-impact' : 'pharmacies' : url.pathname, pharmacy || null, actor];
  window.pharmacyCalls.push(record);
  const fixture = { id: pharmacy || 12, name: 'Synthetic Pharmacy ' + (pharmacy || 12), can_edit: true,
    street_address:'12 Fixture Street', suburb:'Fixture Coast', postcode:'4000', state:'QLD', google_place_id:'synthetic' };
  if (allowed && location.pathname === '/owner/pharmacies') {
    if (url.pathname === '/api/v1/pharmacies/') return json(200,{results:[fixture],count:1,next:null,previous:null});
    if (['/api/v1/pharmacy-claims/','/api/v1/memberships/'].includes(url.pathname)) return json(200,{results:[],count:0,next:null,previous:null});
  }
  if (allowed && item?.[2]) return json(200, { bookings:[{shift_id:1,date:'2026-12-20'}] });
  if (allowed && item && !item[2]) {
    reads++;
    if (scenario === 'temporary' && reads === 1) return json(503,{detail:'Private diagnostic'});
    if (scenario === 'mismatch' && reads === 1) return json(200,{...fixture,id:28,name:'Private wrong-scope marker'});
    if (scenario === 'missing-flag') return json(200,{id:pharmacy,name:fixture.name});
    if (scenario === 'null-data') return json(200,null);
    if (scenario === 'not-found') return json(404,{detail:'Private diagnostic'});
    if (scenario === 'denied') return json(403,{detail:'Private diagnostic'});
    if (scenario === 'false-flag') return json(200,{...fixture,can_edit:false});
    if (scenario === 'expired') return json(401,{detail:'Private diagnostic'});
    if ((scenario === 'scope' && pharmacy === 12) || (scenario === 'account' && actor === 77)) await delayed;
    if (scenario === 'account' && actor === 88) return json(403,{detail:'Private diagnostic'});
    return json(200,fixture);
  }
  window.pharmacyUnexpected.push(record);
  return json(500,{detail:'Unexpected pharmacy fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({ baseURL:'https://fixture.invalid/api/v1', fetchImpl:transport, getToken:async () => current.user ? 'synthetic-'+current.user.id : null, getSessionGeneration });
