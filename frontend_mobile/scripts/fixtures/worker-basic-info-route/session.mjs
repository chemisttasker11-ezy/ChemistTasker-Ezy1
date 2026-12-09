import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const rolePath = location.pathname.split('/')[1];
const role = { pharmacist: 'PHARMACIST', otherstaff: 'OTHER_STAFF' }[rolePath];
let generation = 1;
const makeUser = (id, is_mobile_verified) => ({ id, role, is_mobile_verified });
let session = { user: makeUser(77, true), identityGeneration: generation, isLoading: false };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => session;
const notify = () => { session = { ...session }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
export const useAhpra = () => ({ summary: null });
window.beginRoleSwitch = () => { generation++; notify(); };
window.finishRoleSwitch = () => {
  session = { user: makeUser(88, false), identityGeneration: generation, isLoading: false };
  notify();
};
let unblock;
const blocked = new Promise(resolve => { unblock = resolve; });
window.releaseBasicRead = unblock;
let count = 0;
window.calls = [];
window.unexpected = [];
const baseURL = 'https://fixture.invalid/api/v1';
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const id = session.user.id;
  const method = options.method ?? 'GET';
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + id;
  const record = { method, path: url.pathname, id, authorised };
  window.calls.push(record);
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised || url.pathname !== '/api/v1/' + rolePath + '/onboarding/me/') {
    window.unexpected.push(record);
    return json(500, { detail: 'Unexpected fixture request' });
  }
  count++;
  if (scenario === 'denied') return json(403, { detail: 'Synthetic private server detail' });
  if (scenario === 'temporary' && count === 1) return json(503, { detail: 'Synthetic private server detail' });
  if ((scenario === 'temporary' && count === 2) || (scenario === 'late' && id === 77)) await blocked;
  if (scenario === 'invalid' && count === 1) return json(200, null);
  return json(200, scenario === 'empty' ? {} : {
    username: id === 77 ? 'synthetic-first' : 'synthetic-second',
    first_name: id === 77 ? 'Fixture First' : 'Fixture Second',
    last_name: 'Sample', suburb: 'Example', work_rights: 'CITIZEN',
    ...(rolePath === 'pharmacist' ? { ahpra_verified: id === 77, ahpra_years_since_first_registration: 5, ahpra_number: 'FIXTURE-ONLY' } : {}),
  });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => 'synthetic-' + session.user.id, getSessionGeneration });
