import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const roles = { pharmacist: 'PHARMACIST', otherstaff: 'OTHER_STAFF',
  organization: 'ORGANIZATION', admin: 'PHARMACIST', owner: 'PHARMACY_OWNER' };
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const makeUser = id => ({ id, role: roles[location.pathname.split('/')[1]] });
let generation = 1;
let session = { user: location.pathname.startsWith('/explore') ? null : makeUser(77), identityGeneration: generation, isLoading: false };
const listeners = new Set();
export const watchSessionGeneration = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getSessionGeneration = () => generation;
const getSession = () => session;
export const useAuth = () => useSyncExternalStore(watchSessionGeneration, getSession);
const emit = () => { for (const listener of listeners) listener(); };
window.startSwitch = () => { ++generation; emit(); };
window.finishSwitch = () => { session = { user: makeUser(88), identityGeneration: generation, isLoading: false }; emit(); };

let release;
const held = new Promise(resolve => { release = resolve; });
window.releaseRead = () => release();
const calls = [];
const unexpected = [];
window.hubReads = calls;
window.hubUnexpected = unexpected;
const baseURL = 'https://fixture.invalid/api/v1';
const json = (code, value) => new Response(JSON.stringify(value), { status: code, headers: { 'content-type': 'application/json' } });
const empty = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [] };
const context = id => ({ ...empty, default_pharmacy_id: id,
  pharmacies: [{ id, name: id===77 ? 'Harbour Pharmacy' : 'Ridge Pharmacy', organization_id: id+100,
    organization_name: id===77 ? 'Harbour Organisation' : 'Ridge Organisation', can_create_group: false }],
  organizations: [{ id: id+100, name: id===77 ? 'Harbour Organisation' : 'Ridge Organisation', can_manage_profile: false }],
  community_groups: [{ id: id+1000, pharmacy: id, name: id===77 ? 'Harbour Team' : 'Ridge Team', member_count: 2 }],
});
function transport(input, options = {}) {
  const id = session.user?.id;
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const authorised = id !== undefined && new Headers(options.headers).get('Authorization') === 'Bearer synthetic-'+id;
  const request = { method, path: url.pathname, id, authorised };
  if (url.origin !== 'https://fixture.invalid' || url.pathname !== '/api/v1/hub/context/' || method !== 'GET' || !authorised) {
    unexpected.push(request);
    return Promise.resolve(json(500, {}));
  }
  calls.push(request);
  const n = calls.length;
  if ((scenario === 'retry' || scenario === 'owner-retry') && n === 1) return Promise.resolve(json(503, { detail: 'raw synthetic gateway error' }));
  if (scenario === 'empty') return held.then(() => json(200, empty));
  if (((scenario === 'retry' || scenario === 'owner-retry') && n === 2) || (scenario === 'held-switch' && id === 77)) return held.then(() => json(200, context(id)));
  return Promise.resolve(json(200, context(id)));
}
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => session.user ? 'synthetic-'+session.user.id : null, getSessionGeneration });
