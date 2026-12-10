import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
import { router } from './navigation';
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'healthy';
const roleKey = location.pathname.split('/')[1];
const role = { owner: 'OWNER', organization: 'OWNER', admin: 'PHARMACIST' }[roleKey];
let generation = 1;
let current = { user: scenario === 'members-guest' ? null : { id: 77, role, email: 'synthetic-77@example.invalid' }, isLoading: false, identityGeneration: 1 };
const listeners = new Set();
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => current;
const emit = () => { current = { ...current }; listeners.forEach(fn => fn()); };
export const useAuth = () => useSyncExternalStore(subscribe, snapshot);
const ownerWorkspace = scenario==='owner-team-no-scope' ? {selectedPharmacyId:null,selectedPharmacyName:null}
  : {selectedPharmacyId:12,selectedPharmacyName:'Banksia Pharmacy'};
export const useWorkspace = () => ownerWorkspace;
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.beginPharmacySwitch = () => { generation++; emit(); };
window.commitPharmacySwitch = () => {
  current = { user: { id: 88, role, email: 'synthetic-88@example.invalid' }, identityGeneration: generation, isLoading: false };
  emit();
};
const team = location.pathname.split('/')[4];
window.visitFixturePharmacy = id => router.push('/' + roleKey + '/pharmacies/' + id + (team ? '/' + team : '') + '?scenario=' + scenario);

window.pharmacyCalls = [];
window.pharmacyUnexpected = [];
let releaseOld, releaseRetry;
const old = new Promise(resolve => { releaseOld = resolve; });
const retry = new Promise(resolve => { releaseRetry = resolve; });
window.releaseOldPharmacy = releaseOld;
window.releasePharmacyRetry = releaseRetry;
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
let reads = 0;
let listReads = 0;
let staffReads = 0;
window.releasePharmacyListRetry = releaseRetry;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const actor = current.user?.id;
  const authorised = new Headers(options.headers).get('Authorization') === 'Bearer synthetic-' + actor;
  const item = url.pathname.match(/^\/api\/v1\/pharmacies\/(\d+)\/$/);
  const endpoint = url.pathname.split('/')[3];
  const pharmacy = Number(item?.[1] ?? url.searchParams.get('pharmacy_id') ?? url.searchParams.get('pharmacy'));
  const entry = { method, endpoint, pharmacy, actor, authorised };
  window.pharmacyCalls.push(entry);
  if (scenario.startsWith('members') || scenario==='owner-team-retry') {
    if (url.origin === 'https://fixture.invalid' && method === 'GET' && authorised && endpoint === 'membership-applications'
        && url.searchParams.get('status') === 'PENDING') return json(200, {results:[], count:0, next:null, previous:null});
    if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised || endpoint !== 'memberships'
      || ![12,28].includes(pharmacy) || url.searchParams.get('page') !== '1') {
      window.pharmacyUnexpected.push(entry);
      return json(500, {detail:'Unexpected membership fixture request'});
    }
    staffReads++;
    if (['members-retry','owner-team-retry'].includes(scenario) && staffReads === 1) return json(503, {detail:'Private diagnostics'});
    if (['members-retry','owner-team-retry'].includes(scenario) && staffReads === 2) await retry;
    if (scenario === 'members-scope' && pharmacy === 12) await old;
    if (scenario === 'members-account' && actor === 77) await old;
    if (scenario === 'members-denied' || (scenario === 'members-account' && actor === 88)) return json(403, {detail:'Private diagnostics'});
    if (scenario === 'members-expired') return json(401, {detail:'Private diagnostics'});
    const rows = scenario === 'members-empty' ? [] : [
      { id: pharmacy * 10 + 1, role: 'ASSISTANT', employment_type:'FULL_TIME', invited_name:'Synthetic Staff '+pharmacy },
      { id: pharmacy * 10 + 2, role: 'PHARMACIST', employment_type:'LOCUM', invited_name:'Synthetic Locum '+pharmacy },
    ].map(row => ({...row, pharmacy, user: row.id + 50, status:'ACTIVE', is_active:true}));
    return json(200, { results: rows, next: null, previous: null, count: rows.length });
  }
  const list = ['memberships', 'pharmacy-admins', 'membership-applications'].includes(endpoint);
  const listScenario = ['list-recovery','list-count','owner-team-no-scope'].includes(scenario);
  const pharmacyList = url.pathname === '/api/v1/pharmacies/' && url.searchParams.get('page') === '1';
  const ownerClaims = url.pathname === '/api/v1/pharmacy-claims/' && url.searchParams.get('owned_by_me') === 'true' && roleKey === 'owner';
  const listScope = (pharmacyList || ownerClaims || ['memberships','pharmacy-admins'].includes(endpoint) && pharmacy === 12);
  if (listScenario) {
    if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised || !listScope) {
      window.pharmacyUnexpected.push(entry);
      return json(500, { detail: 'Unexpected list fixture request' });
    }
    if (pharmacyList) {
      listReads++;
      if (scenario === 'list-recovery' && listReads === 1) return json(503, { detail: 'Synthetic service diagnostic' });
      if (scenario === 'list-recovery' && listReads === 2) await retry;
      return json(200, { results: [{ id: 12, name: 'Banksia Pharmacy', street_address: '22 Lilly Pilly Lane',
        suburb: 'Fixture Coast', state: 'QLD', postcode: '4000', can_edit: false }], next: null, count: 1 });
    }
    if (endpoint === 'memberships') {
      staffReads++;
      if (scenario === 'list-count' && staffReads === 1) return json(503, { detail: 'Synthetic staff diagnostic' });
      if (scenario === 'list-count' && staffReads === 2) await retry;
      const results = [{ id: 101, pharmacy: 12, user: 86, status: 'ACTIVE', role: 'ASSISTANT', is_active: true }];
      return json(200, { results, next: null, count: results.length });
    }
    return json(200, { results: [], next: null, count: 0 });
  }
  const existingApplicationsRead = endpoint === 'membership-applications' && url.searchParams.get('status') === 'PENDING';
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || !authorised ||
      (!existingApplicationsRead && (![12, 28].includes(pharmacy) || (!item && !list)))) {
    window.pharmacyUnexpected.push(entry);
    return json(500, { detail: 'Unexpected pharmacy fixture request' });
  }
  if (item) {
    reads++;
    if (scenario === 'temporary' && reads === 1) return json(503, { detail: 'Private diagnostics' });
    if (scenario === 'temporary' && reads === 2) await retry;
    if (scenario === 'denied' || (scenario === 'account' && actor === 88)) {
      return json(403, { detail: 'Private diagnostics' });
    }
    if (scenario === 'scope-race' && pharmacy === 12) await old;
    return json(200, { id: scenario === 'mismatch' && reads === 1 ? 28 : pharmacy, name: 'Synthetic Pharmacy ' + pharmacy, can_edit: false });
  }
  // Distinct counts make a wrong or stale pharmacy visible without real worker names.
  const results = endpoint === 'memberships'
    ? Array.from({length: pharmacy === 12 ? 1 : 2}, (_, i) => ({ id: i + 1, pharmacy, user: 100 + i, status:'ACTIVE',
        role:'ASSISTANT', employment_type:'FULL_TIME', is_active:true, invited_name:'Synthetic worker ' + pharmacy + '-' + i }))
    : [];
  return json(200, { results, next: null, previous: null, count: results.length });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL: 'https://fixture.invalid/api/v1', fetchImpl: transport, getToken: async () => current.user ? 'synthetic-' + current.user.id : null, getSessionGeneration });
