import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'temporary';
const rolePath = location.pathname.split('/')[1];
const role = { explorer:'EXPLORER', pharmacist:'PHARMACIST', otherstaff:'OTHER_STAFF' }[rolePath];
let generation = 1;
const makeUser = id => ({ id, role: scenario === 'mismatch' ? 'OWNER' : role });
let session = { user: scenario === 'signed-out' ? null : makeUser(77), identityGeneration: generation, isLoading: false };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => session;
const notify = () => { session = { ...session }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.beginRoleSwitch = () => { generation++; notify(); };
window.finishRoleSwitch = () => {
  session = { user: makeUser(88), identityGeneration: generation, isLoading: false };
  notify();
};
let unblock;
const blocked = new Promise(resolve => { unblock = resolve; });
window.releaseRead = unblock;
window.calls = [];
window.unexpected = [];
const baseURL = 'https://fixture.invalid/api/v1';
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const id = session.user?.id;
  const method = options.method ?? 'GET';
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + id && id != null;
  const record = { method, path: url.pathname, id, authorised };
  window.calls.push(record);
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised || url.pathname !== '/api/v1/' + rolePath + '/onboarding/me/') {
    window.unexpected.push(record);
    return json(500, { detail: 'Unexpected fixture request' });
  }
  if (scenario === 'denied') return json(403, { detail: 'Synthetic private server detail' });
  if (scenario === 'expired') return json(401, { detail: 'Synthetic private server detail' });
  if (scenario === 'temporary' && window.calls.length === 1) return json(503, { detail: 'Synthetic private server detail' });
  if (scenario === 'invalid' && window.calls.length === 1) return json(200, {});
  if (scenario === 'late' && id === 77) await blocked;
  return json(200, {
    username: 'synthetic-account', government_id_type: 'AGE_PROOF',
    interests: ['SHADOWING'],
    referee1_name: id === 77 ? 'Synthetic First Reference' : 'Synthetic Second Reference',
    referee1_confirmed: true, role_type: 'ASSISTANT', skills: [],
  });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => 'synthetic-' + session.user?.id, getSessionGeneration });
