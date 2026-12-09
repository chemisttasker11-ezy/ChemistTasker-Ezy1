import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario');
let generation = 1;
const user = (id) => ({ id, role:'OWNER', mobile_number:'+61123456789', is_mobile_verified:true });
const blocked = async () => { throw Error('Unexpected refresh or mutation'); };
let current = { user:user(77), identityGeneration:generation, isLoading:false, refreshUser:blocked };
const listeners = new Set();
export const watchSessionGeneration = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getSessionGeneration = () => generation;
export const useAuth = () => useSyncExternalStore(watchSessionGeneration, () => current);
export const useWorkspace = () => ({ selectedPharmacyId:null, selectedPharmacyName:null });
const ahpra = { summary:null, refresh:blocked };
export const useAhpra = () => ahpra;
window.switchOwner = () => {
  generation++;
  current = { ...current, user:user(88), identityGeneration:generation };
  listeners.forEach(fn => fn());
};
let releaseHold;
const held = new Promise(resolve => { releaseHold = resolve; });
window.releaseOwnerSetupRead = releaseHold;
window.setupCalls = [];
window.setupUnexpected = [];
let profileReads = 0;
let pharmacyReads = 0;
const profile = { first_name:'Synthetic', last_name:'Owner', role:'MANAGER', number_of_pharmacies:2,
  phone_number:'+61123456789', username:'synthetic-owner', submitted_for_verification:false };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type':'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const actor = current.user.id;
  const record = [method,url.pathname,url.search,actor];
  window.setupCalls.push(record);
  const allowed = url.origin === 'https://fixture.invalid' && method === 'GET' &&
    new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + actor;
  if (allowed && url.pathname === '/api/v1/owner/onboarding/me/' && !url.search) {
    profileReads++;
    if (scenario === 'switch' && actor===77) { await held; return json(200,profile); }
    if (scenario === 'switch' && actor===88) return json(404,{detail:'New account has no profile'});
    if (scenario === 'first-run' || scenario === 'legacy' || scenario === 'legacy-context') return json(404,{detail:'No profile'});
    if ((scenario === 'gate-error' && profileReads === 1) || (scenario === 'profile-error' && profileReads === 2))
      return json(503,{ detail:'Private diagnostic marker' });
    if (scenario === 'profile-error' || scenario === 'gate-error')
      return json(200,profileReads <= (scenario === 'gate-error' ? 2 : 1) ? { ...profile, username:'' } : profile);
    if (scenario === 'from-pharmacies' && profileReads <= 2) return json(200, { ...profile, username:'' });
    return json(200,profile);
  }
  if (allowed && url.pathname === '/api/v1/pharmacies/' && url.searchParams.get('page') === '1') {
    pharmacyReads++;
    if (pharmacyReads === 1 && ['pharmacy-temporary','pharmacy-not-found'].includes(scenario))
      return json(scenario === 'pharmacy-not-found' ? 404 : 503,{ detail:'Private diagnostic marker' });
    return json(200,{ results:[], count:0, next:null, previous:null });
  }
  window.setupUnexpected.push(record);
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({ baseURL:'https://fixture.invalid/api/v1',fetchImpl:transport,getToken:async () => 'synthetic-'+current.user.id,getSessionGeneration });
