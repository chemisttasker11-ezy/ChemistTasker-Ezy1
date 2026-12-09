import { configureApi } from '@chemisttasker/shared-core';
const fixture = window;
const scenario = new URLSearchParams(location.search).get('scenario');
const publication = scenario?.startsWith('publication-');
const site = 11;
const user = { id: 77, role: 'PHARMACY_MANAGER', is_mobile_verified: true };
const auth = { user, hasCapability: (permission, pharmacyId) => permission === 'MANAGE_ROSTER' && pharmacyId === site };
const workspace = { workspace: 'internal', selectedPharmacyId: scenario === 'no-site' ? null : site,
  selectedPharmacyName: 'Synthetic Sydney Pharmacy', isLoading: false };
export const useAuth = () => auth;
export const useWorkspace = () => workspace;
export const getSessionGeneration = () => 1;
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const assignment = { id: 311, assignment_id: 311, worker_name: 'Taylor Fixture',
  user_detail: { first_name: 'Taylor', last_name: 'Fixture' }, role: 'PHARMACIST', shift_id: 61, slot_id: 71,
  slot_date: '2027-01-13', start_time: '09:15:00', end_time: '12:45:00',
  slot_detail: { start_time: '09:15:00', end_time: '12:45:00' }, shift_detail: {pharmacy:site}, is_published_roster:true,
  planned_breaks: [{kind:'PAID',minutes:10,start_time:'10:30:00'}] };
const readPaths = new Set(['/api/v1/attendance/roster/period/', '/api/v1/roster-owner/',
  '/api/v1/roster-shifts/list-open-shifts/', '/api/v1/worker-shift-requests/', '/api/v1/roster-owner/members-for-roster/']);
fixture.calls = [];
fixture.unexpected = [];
let releasePublicationRead;
fixture.finishPublicationRead = () => releasePublicationRead?.();
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const query = Object.fromEntries(url.searchParams);
  const key = url.pathname;
  fixture.calls.push({ method, path:key, query });
  // Only the explicitly selected synthetic publication scenarios permit this exact in-memory command.
  if (publication && url.origin === 'https://fixture.invalid' && method === 'POST'
      && key === '/api/v1/attendance/roster/shift/republish/') {
    const body = JSON.parse(options.body);
    fixture.calls.at(-1).body = body;
    if (body.slot_id !== 71 || body.notify !== 'none' || fixture.calls.filter(row => row.method === 'POST').length !== 1) {
      fixture.unexpected.push(fixture.calls.at(-1));
      return response(500, { detail: 'Unexpected publication fixture request' });
    }
    throw new TypeError('Synthetic transport stopped before the confirmation arrived');
  }
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || scenario === 'no-site' || !readPaths.has(key)
      || Number(query.pharmacy_id ?? query.pharmacy) !== site) {
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail: 'Unexpected roster fixture request' });
  }
  const attempt = fixture.calls.filter(x => x.path === key).length;
  if (publication && key.endsWith('/period/')) {
    if (attempt === 2) await new Promise(resolve => { releasePublicationRead = resolve; });
    if (attempt > 1 && scenario === 'publication-denied') return response(403, { detail: 'Synthetic private denial diagnostic' });
    const published = scenario === 'publication-lost' && attempt > 1;
    return response(200, { period_id:101, pharmacy_id:published && attempt === 2 ? 12 : site,
      week_start:query.week_start, status:'PUBLISHED', draft_revision:2, total_assignments:1,
      assignments:[{...assignment, date: '2027-01-13',
        worker_name: published && attempt === 2 ? 'Wrong pharmacy private row' : 'Taylor Fixture',
        cover_released_at:'2027-01-10T08:00:00+11:00', is_unpublished:!published}], vacant_slots:[] });
  }
  if (scenario === 'forbidden' && (key.endsWith('/period/') || key.endsWith('/roster-owner/')))
    return response(403, { detail:'Internal fixture authorization diagnostic' });
  if (scenario === 'retry' && attempt === 1 && (key.endsWith('/period/') || key.endsWith('/roster-owner/')))
    return response(503, { detail:'Internal fixture connection diagnostic' });
  if (key.endsWith('/period/'))
    return response(200, { period_id:101, status:'PUBLISHED', draft_revision:2, total_assignments:1,
        assignments:scenario === 'empty' ? [] : [assignment], vacant_slots:[] });
  if (key.endsWith('/roster-owner/'))
    return response(200, {results:scenario === 'empty' ? [] : [assignment], next:null});
  return response(200, []);
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL:'https://fixture.invalid/api/v1', getSessionGeneration, getToken:async () => 'synthetic-only', fetchImpl:transport });
