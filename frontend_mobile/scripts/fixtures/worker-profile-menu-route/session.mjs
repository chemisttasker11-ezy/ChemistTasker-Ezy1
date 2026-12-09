import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const rolePath = location.pathname.split('/')[1];
const role = rolePath === 'pharmacist' ? 'PHARMACIST' : 'OTHER_STAFF';
const scenario = new URLSearchParams(location.search).get('scenario');
const photo = fill => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="${fill}"/></svg>`);
const colors = ['#7452d6', '#364bc1', '#329380'];
const user = (id, profile_photo_url) => ({
  id, username: 'Worker ' + id, email: `worker-${id}@example.invalid`, role, profile_photo_url,
});
let generation = 1;
let auth = { user: user(77,photo(colors[0])), isLoading: false, identityGeneration: generation };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => auth;
const notify = () => { auth = { ...auth }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe,snapshot);
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.fixturePhotos = colors.map(photo);
window.beginProfileSwitch = () => { generation++; notify(); };
window.finishProfileSwitch = () => { auth = { user:user(88,scenario==='empty'?null:photo(colors[1])),isLoading:false,identityGeneration:generation }; notify(); };
window.updateFixturePhoto = () => { auth = {...auth,user:user(88,photo(colors[2]))};notify(); };

let release;
const held = new Promise(resolve => { release=resolve; });
window.releaseFirstProfileRead = release;
window.calls = [];
window.unexpected = [];
const response = (status, body) => new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const transport = async (input, options={}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const path = '/api/v1/'+rolePath+'/onboarding/me/';
  const id = auth.user?.id;
  const record = { method:options.method??'GET', path:url.pathname, id };
  window.calls.push(record);
  if (url.origin !== 'https://fixture.invalid' || record.method !== 'GET' || record.path !== path || url.search ||
      new Headers(options.headers).get('Authorization') !== 'Bearer synthetic-'+id) {
    window.unexpected.push(record);
    return response(500,{detail:'Unexpected worker menu request'});
  }
  if (id===77) await held;
  return response(id===77?503:200,id===77?{detail:'Synthetic old read'}:{ username:'Worker 88', role_type:'ASSISTANT' });
};
configureApi({
  baseURL:'https://fixture.invalid/api/v1',
  fetchImpl:transport,
  getToken:async()=> 'synthetic-'+auth.user?.id,
  getSessionGeneration,
});
