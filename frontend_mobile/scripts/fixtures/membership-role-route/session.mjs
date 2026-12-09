import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const roleKey = location.pathname.split('/')[1];
const role = { explorer: 'EXPLORER', pharmacist: 'PHARMACIST', otherstaff: 'OTHER_STAFF' }[roleKey];
let generation = 1;
let current = { user: { id: 77, role }, isLoading: false, identityGeneration: 1 };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => current;
const emit = () => { current = { ...current }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
export const useAhpra = () => ({ refresh: async () => { throw Error('Excluded from GET-only fixture'); } });
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.beginMembershipSwitch = () => { generation++; emit(); };
window.commitMembershipSwitch = () => {
  current = { user: { id: 88, role }, identityGeneration: generation, isLoading: false };
  emit();
};
window.membershipCalls = [];
window.membershipUnexpected = [];
let releaseOld, releaseRetry;
const heldOld = new Promise(resolve => { releaseOld = resolve; });
const heldRetry = new Promise(resolve => { releaseRetry = resolve; });
window.releaseOldMembership = releaseOld;
window.releaseMembershipRetry = releaseRetry;
let primaryReads = 0, inviteReads = 0;
const MEMBERSHIPS = '/api/v1/my-memberships/';
const INVITES = '/api/v1/pharmacy-admins/my-pending-invitations/';
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const row = (actor, kind) => ({id: actor + kind, status: kind === 1 ? 'ACCEPTED' : 'PENDING', role:'ASSISTANT', employment_type:'PART_TIME',
  pharmacy_detail:{ name: `Synthetic ${actor === 77 ? 'first' : 'second'} ${kind === 1 ? 'member' : 'pending'} pharmacy`, suburb:'Example', state:'QLD', postcode:'4000' }});
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET', actor = current.user.id;
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + actor;
  const entry = { method, path: url.pathname, actor, authorised };
  window.membershipCalls.push(entry);
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised || ![MEMBERSHIPS, INVITES].includes(url.pathname)) {
    window.membershipUnexpected.push(entry);
    return json(500, { detail: 'Unexpected membership fixture request' });
  }
  if (scenario === 'hold-old' && actor === 77) await heldOld;
  if (url.pathname === MEMBERSHIPS) {
    primaryReads++;
    if (scenario === 'denied') return json(403, { detail: 'Internal fixture diagnostic' });
    if (scenario === 'expired') return json(401, { detail: 'Internal fixture diagnostic' });
    if (scenario === 'temporary' && primaryReads === 1) return json(503, { detail: 'Internal fixture diagnostic' });
    if (scenario === 'temporary' && primaryReads === 2) await heldRetry;
    if (scenario === 'malformed' && primaryReads === 1) return json(200, { results: 'malformed' });
    return json(200, { results: scenario === 'empty' ? [] : [row(actor,1),row(actor,2)], next: null });
  }
  inviteReads++;
  if (scenario === 'partial' && inviteReads === 1) return json(503, { detail: 'Internal fixture diagnostic' });
  return json(200, scenario === 'empty' ? [] : [{ id: actor + 3, membership_id: actor + 2,
    pharmacy_name: `Synthetic ${actor === 77 ? 'first' : 'second'} admin pharmacy`, admin_level: 'MANAGER', membership_status: 'PENDING' }]);
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL: 'https://fixture.invalid/api/v1', fetchImpl: transport, getToken: async () => 'synthetic-' + current.user.id, getSessionGeneration });
