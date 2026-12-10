import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
let scope = { user: { id: 77, role: 'EXPLORER', username: 'First explorer', email: 'first@example.invalid' }, identityGeneration: 1 };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => scope;
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
export const getSessionGeneration = () => scope.identityGeneration;
window.switchExplorer = () => {
  scope = { user: { id: 88, role: 'EXPLORER', username: 'Second explorer' }, identityGeneration: 2 };
  listeners.forEach(fn => fn());
};
const baseURL = 'https://fixture.invalid/api/v1';
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
window.calls = []; window.unexpected = [];
let formReads = 0;
let releaseOld, releaseRetry;
const heldOld = new Promise(resolve => { releaseOld = resolve; });
const heldRetry = new Promise(resolve => { releaseRetry = resolve; });
window.releaseOld = releaseOld;
window.releaseRetry = releaseRetry;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET', id = scope.user.id, route = location.pathname;
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + id;
  window.calls.push({ method, path: url.pathname, route, id, authorised });
  if (url.origin === 'https://fixture.invalid' && method === 'GET' && authorised && url.pathname === '/api/v1/explorer/onboarding/me/') {
    if (route === '/explorer/profile-basic-info') {
      formReads++;
      if (scenario === 'denied') return json(403, { detail: 'Synthetic private server detail' });
      if (scenario === 'temporary' && formReads === 1) return json(503, { detail: 'Synthetic private server detail' });
      if (scenario === 'invalid' && formReads === 1) return json(200, null);
      if (scenario === 'switch' && id === 77) await heldOld;
      if (scenario === 'temporary' && formReads === 2) await heldRetry;
    }
    return json(200, scenario === 'empty' ? {} : {
      username: id === 77 ? 'verified-first' : 'verified-second', first_name: id === 77 ? 'First' : 'Second',
      last_name: 'Explorer', date_of_birth: '1990-05-05', suburb: 'Sampletown',
    });
  }
  window.unexpected.push({ method, path: url.pathname, id });
  return json(500, { detail: 'Unexpected fixture request' });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => 'synthetic-' + scope.user.id, getSessionGeneration });
