import { configureApi } from '@chemisttasker/shared-core';
const fixture = window;
const scenario = new URLSearchParams(location.search).get('scenario');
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
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const query = Object.fromEntries(url.searchParams);
  const key = url.pathname;
  fixture.calls.push({ method, path:key, query });
  if (url.origin !== 'https://fixture.invalid' || method !== 'GET' || scenario === 'no-site' || !readPaths.has(key)
      || Number(query.pharmacy_id ?? query.pharmacy) !== site) {
    fixture.unexpected.push(fixture.calls.at(-1));
    return response(500, { detail: 'Unexpected roster fixture request' });
  }
  const attempt = fixture.calls.filter(x => x.path === key).length;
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
