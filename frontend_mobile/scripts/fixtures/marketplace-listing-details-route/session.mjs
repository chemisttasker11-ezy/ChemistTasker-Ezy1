import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';

const filterProfile = location.pathname === '/marketplace/filters';
const publicProfile = location.pathname.startsWith('/marketplace/items/') || filterProfile;
const scenario = new URLSearchParams(location.search).get('scenario') || 'retry';
const user = publicProfile ? null : { id: 77, role: 'PHARMACY_OWNER', is_mobile_verified: true };
const token = 'synthetic-details';
export const useAuth = () => ({ user });
export const useWorkspace = () => ({ workspace: 'internal' });
export const getSessionGeneration = () => 1;
const baseURL = 'https://fixture.invalid/api/v1';
const category = { id: 5, slug: 'equipment', name: 'Equipment' };
const publicListing = { id: 'stand', slug: 'stand', title: 'Timber display stand',
  summary: 'Countertop stand', description: 'Display stand in good condition.', category,
  condition: 'GOOD', mode: 'FREE', item_amount: '0.00', currency: 'AUD',
  seller_role_label: 'Pharmacy owner', coarse_location: 'Brisbane', permitted_buyer_labels: ['Pharmacy owner'],
  delivery_options: ['PICKUP'], images: [], availability_status: 'AVAILABLE' };
const ownListing = { id: 'private-stand', title: 'Waiting-room display stand',
  category, mode: 'FREE', seller_context: 'PERSONAL', pharmacy: null,
  publication_status: 'DRAFT', availability_status: 'AVAILABLE', allowed_actions: [] };
const body = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const calls = window.calls = [];
const unexpected = window.unexpected = [];
let first = true;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET', auth = options.headers?.get('Authorization') ?? null;
  const current = location.pathname;
  calls.push(filterProfile ? { method, path: url.pathname, auth, query: Object.fromEntries(url.searchParams) } : { method, path: url.pathname, auth });
  if (url.origin === 'https://fixture.invalid' && method === 'GET') {
    if (filterProfile && !auth && current === '/marketplace/filters') {
      if (url.pathname === '/api/v1/marketplace/categories/') {
        if (first && scenario === 'retry') {
          first = false;
          await new Promise(done => { window.releaseRead = done; });
          return body(503, { detail: 'Private synthetic diagnostic' });
        }
        if (scenario === 'continue') return body(503, { detail: 'Private synthetic diagnostic' });
        return body(200, [category, { id: 6, slug: 'workwear', name: 'Workwear' }]);
      }
      if (url.pathname === '/api/v1/marketplace/listings/') return scenario === 'healthy'
        ? body(200, { count: 1, next: null, results: [publicListing] }) : body(503, {});
    }
    const publicDetail = publicProfile && !auth && url.pathname === '/api/v1/marketplace/listings/stand/';
    const sellerDetail = !publicProfile && auth === 'Bearer ' + token && url.pathname === '/api/v1/marketplace/me/listings/dashboard/';
    if ((publicDetail && current === '/marketplace/items/stand') || (sellerDetail && current === '/marketplace/mine/private-stand')) {
      if (first && scenario === 'retry') {
        first = false;
        await new Promise(done => { window.releaseRead = done; });
        return body(503, { detail: 'Private synthetic diagnostic' });
      }
      if (scenario === 'gone') return publicDetail ? body(404, { detail: 'Private synthetic diagnostic' }) : body(200, []);
      return body(200, publicDetail ? publicListing : [ownListing]);
    }
    if (sellerDetail && current === '/marketplace/mine') return body(200, []);
    if (publicProfile && current === '/marketplace') {
      if (url.pathname === '/api/v1/marketplace/listings/') {
        const results = filterProfile ? [publicListing] : [];
        return body(200, { count: results.length, next: null, results });
      }
      if (url.pathname === '/api/v1/marketplace/categories/') return body(200, []);
    }
  }
  unexpected.push({ method, path: url.pathname });
  return body(500, {});
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL, fetchImpl: transport, getToken: async () => user ? token : null, getSessionGeneration });
export const chemistTaskerApi = createChemistTaskerApi({ baseUrl: baseURL, fetchImpl: transport, getAuthToken: async () => user ? token : null, getSessionGeneration });
