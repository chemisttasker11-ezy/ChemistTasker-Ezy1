import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';

const section = location.pathname.split('/')[2]?.replace('profile-', '');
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
export const useAhpra = () => ({ summary: null, refresh: () => { window.unexpected.push('AHPRA refresh'); throw Error('Verification blocked'); } });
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
  const data = { username: 'synthetic-account' };
  if (section === 'regulatory') data.role_type = id === 77 ? 'ASSISTANT' : 'STUDENT';
  if (section === 'rate') data.rate_preference = { early_morning_same_as_day: id === 77 };
  // Payment includes no financial preference, details or numeric fixture values.
  return json(200, data);
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => 'synthetic-' + session.user?.id, getSessionGeneration });
