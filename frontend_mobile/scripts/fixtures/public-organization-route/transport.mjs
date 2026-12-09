import { configureApi, createChemistTaskerApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario');
const baseURL = 'https://fixture.invalid/api/v1';
const path = '/api/v1/organizations/public/harbour-pharmacy/';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fixture = {
  id: 31, slug: 'harbour-pharmacy', name: 'Harbour Pharmacy Group',
  about: 'Independent pharmacies supporting their local communities.',
  cover_image_url: location.origin + '/harbour-cover.svg',
};
window.organisationReads = [];
window.unexpectedOrganisationReads = [];
let reads = 0;
let release;
const held = new Promise(done => { release = done; });
window.releaseOrganisationRetry = release;
export const useAuth = () => ({ user: null });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const call = { method: options.method ?? 'GET', path: url.pathname, search: url.search,
    authorization: new Headers(options.headers).has('Authorization') };
  if (url.origin === 'https://fixture.invalid' && call.method === 'GET' && !call.authorization &&
      !url.search && url.pathname === path && location.pathname === '/explore/organization/harbour-pharmacy') {
    window.organisationReads.push(call);
    reads++;
    if (scenario === 'withdrawn') return json(410, { detail: 'Synthetic withdrawn diagnostic' });
    if (scenario === 'missing') return json(404, { detail: 'Synthetic missing diagnostic' });
    if (scenario === 'retry' && reads === 1) return json(503, { detail: 'Synthetic upstream diagnostic' });
    if (scenario === 'retry' && reads === 2) await held;
    return json(200, fixture);
  }
  window.unexpectedOrganisationReads.push(call);
  return json(500, {});
};
configureApi({ baseURL, fetchImpl: transport, getToken: async () => null });
export const chemistTaskerApi = createChemistTaskerApi({ baseUrl: baseURL, fetchImpl: transport });
