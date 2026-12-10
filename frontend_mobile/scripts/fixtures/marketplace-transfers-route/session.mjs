import {configureApi, createChemistTaskerApi} from '@chemisttasker/shared-core';

const owner = {id: 71, role: 'PHARMACY_OWNER', memberships: [], admin_assignments: [], is_mobile_verified: true};
export const useAuth = () => ({user: owner});
export const useWorkspace = () => ({workspace: 'internal'});
export const getSessionGeneration = () => 1;
const baseURL = 'https://fixture.invalid/api/v1';
const scope = [{id: 18, label: 'Banksia Pharmacy'}, {id: 25, label: 'Paperbark Pharmacy'}];
const record = {
  id: 42, listing_id: 'stationery-42', listing_title: 'Stockroom label holder',
  source_pharmacy: scope[0], destination_pharmacy: scope[1],
  transport_terms: {instructions: 'Collect at the stockroom desk.'}, state: 'RECEIVED',
  version: 3, allowed_actions: [],
};
const respond = (status, body) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
window.calls = [];
window.unexpected = [];
let pageTwoReads = 0;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const page = url.searchParams.get('page');
  const call = {method, path: url.pathname, page};
  window.calls.push(call);
  if (url.origin === 'https://fixture.invalid' && method === 'GET' &&
      url.pathname === '/api/v1/marketplace/me/internal-transfers/') {
    if (page === '1') return respond(200, {results: [record], count: 2, next: '?page=2', previous: null});
    if (page === '2') {
      pageTwoReads++;
      if (pageTwoReads === 1) {
        await new Promise(resolve => {window.releasePageTwo = resolve;});
        return respond(503, {detail: 'Synthetic private diagnostic'});
      }
      if (pageTwoReads === 2) return respond(200, {results: [], count: 1, next: null, previous: '?page=1'});
    }
  }
  window.unexpected.push(call);
  return respond(500, {detail: 'Unexpected transfer fixture request'});
};
Object.defineProperty(window, 'fetch', {value: transport});
configureApi({baseURL, fetchImpl: transport, getToken: async () => 'synthetic-only', getSessionGeneration});
export const chemistTaskerApi = createChemistTaskerApi({baseUrl: baseURL, fetchImpl: transport, getAuthToken: async () => 'synthetic-only', getSessionGeneration});
