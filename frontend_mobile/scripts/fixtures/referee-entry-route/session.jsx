import { configureApi } from '@chemisttasker/shared-core';
const scenario = new URLSearchParams(location.search).get('scenario');
const publicToken = 'Synthetic-Link-For-Referee';
const accountToken = '11111111-2222-4333-8444-555555555555';
const user = scenario === 'account-denied'
  ? { id:1234, role:'PHARMACIST', username:'Wrong Synthetic Account' }
  : null;
window.fixtureRefereeReads = [];
window.fixtureRefereeForbidden = [];
export const useAuth = () => ({ user, isLoading:false, logout:() => {
  window.fixtureRefereeForbidden.push('logout');
  throw Error('Logout is not permitted in this fixture');
} });
export const getSessionGeneration = () => 1;
let reads = 0;
const json = (status, value) => new Response(JSON.stringify(value), { status, headers:{'Content-Type':'application/json'} });
configureApi({
  baseURL:'https://fixture.invalid/api/v1',
  getToken:async () => user ? 'synthetic-account-only' : null,
  getSessionGeneration,
  fetchImpl:async (input, init={}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const marker = /\/submit-reference\/([^/]+)\/$/.exec(url.pathname)?.[1];
    const token = marker ? decodeURIComponent(marker) : '';
    const method = init.method ?? 'GET';
    const auth = new Headers(init.headers).get('Authorization');
    const expectedPath = '/api/v1/onboarding/submit-reference/'+token+'/';
    const publicRead = token === publicToken && init.credentials === 'omit' && auth == null;
    const accountRead = token === accountToken && scenario === 'account-denied' && auth === 'Bearer synthetic-account-only';
    if (method !== 'GET' || url.origin !== 'https://fixture.invalid' || url.pathname !== expectedPath
      || init.cache !== 'no-store' || url.search || (!publicRead && !accountRead)) {
      window.fixtureRefereeForbidden.push({ method, path:url.pathname, auth:auth != null, credentials:init.credentials, cache:init.cache });
      throw Error('Unexpected request in no-submit referee fixture');
    }
    window.fixtureRefereeReads.push({method,path:url.pathname,auth:auth != null,credentials:init.credentials,cache:init.cache});
    reads++;
    if (scenario === 'expired') return json(404,{detail:'Synthetic private diagnostic'});
    if (scenario === 'withdrawn') return json(410,{detail:'Synthetic private diagnostic'});
    if (scenario === 'public-denied' || scenario === 'account-denied') return json(403,{detail:'Synthetic private diagnostic'});
    if (scenario === 'temporary' && reads === 1) return json(503,{detail:'Synthetic private diagnostic'});
    return json(200,{state:'OPEN',candidate_name:'Fixture Candidate',position_applied_for:'Pharmacist',referee_name:'Fixture Referee'});
  },
});
