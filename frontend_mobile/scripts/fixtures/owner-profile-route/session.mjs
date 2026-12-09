import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario');
let generation = 1;
const user = id => ({ id, role:'OWNER', email:'owner'+id+'@example.invalid', mobile_number:'+61123456789', is_mobile_verified:true });
const blocked = async () => { throw Error('Unexpected refresh or mutation'); };
let current = { user:user(77), identityGeneration:generation, isLoading:false, refreshUser:blocked, updateUserProfilePhoto:blocked, logout:blocked };
const listeners = new Set();
export const watchSessionGeneration = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const getSessionGeneration = () => generation;
export const useAuth = () => useSyncExternalStore(watchSessionGeneration, () => current);
const ahpra = { summary:null, refresh:blocked };
export const useAhpra = () => ahpra;
window.switchOwner = () => {
  generation++;
  current = { ...current, user:user(88), identityGeneration:generation };
  listeners.forEach(fn => fn());
};
let releaseHold;
const held = new Promise(resolve => { releaseHold = resolve; });
window.releaseOwnerProfileRead = releaseHold;
window.profileCalls = [];
window.profileUnexpected = [];
let profileReads = 0;
const profile = actor => ({
  first_name:actor === 77 ? 'Fixture' : 'Second', last_name:'Owner', role:'MANAGER', number_of_pharmacies:2,
  phone_number:'+61123456789', username:actor === 77 ? 'fixture-owner' : 'second-owner', submitted_for_verification:false,
});
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type':'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const actor = current.user.id;
  const record = [method,url.pathname,url.search,actor];
  window.profileCalls.push(record);
  const allowed = url.origin === 'https://fixture.invalid' && method === 'GET' && !url.search &&
    new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + actor;
  if (allowed && url.pathname === '/api/v1/owner/onboarding/me/') {
    profileReads++;
    if (scenario === 'detail-switch' && actor===77) await held;
    if (scenario === 'detail-denied' && profileReads===1) return json(403,{detail:'Private diagnostic marker'});
    if (scenario === 'profile-expired') return json(401,{detail:'Private diagnostic marker'});
    if (scenario === 'profile-malformed' && profileReads===1) return json(200, {});
    if (scenario.endsWith('-retry') && profileReads===1) return json(503,{detail:'Private diagnostic marker'});
    return json(200,profile(actor));
  }
  if (allowed && url.pathname === '/api/v1/billing/subscription/') {
    if (scenario === 'profile-switch' && actor===77) await held;
    if (scenario === 'profile-malformed') return json(503,{detail:'Private diagnostic marker'});
    return json(200,{ active:true, status:'active', staffCount:actor === 77 ? 17 : 8, extraSeatCount:actor === 77 ? 12 : 3 });
  }
  window.profileUnexpected.push(record);
  return json(500,{detail:'Unexpected fixture request'});
};
Object.defineProperty(window,'fetch',{value:transport});
configureApi({ baseURL:'https://fixture.invalid/api/v1',fetchImpl:transport,getToken:async () => 'synthetic-'+current.user.id,getSessionGeneration });
