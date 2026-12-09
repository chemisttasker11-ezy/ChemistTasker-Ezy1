import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario');
const role = scenario === 'explorer' ? 'EXPLORER' : 'PHARMACIST';
const auth = { user: { id: 7, role }, identityGeneration: 1, isLoading: false };
export const useAuth = () => auth;
export const useWorkspace = () => ({ workspace: 'platform' });
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};
const policy = { radius_m: 100, max_accuracy_m: 30, max_age_seconds: 60, challenge_max_age_seconds: 60 };
const assignment = { assignment_id: 88, shift_id: 2, slot_id: 31, work_date: '2027-01-13', pharmacy_id: 4,
  pharmacy_name: 'Synthetic Harbour Pharmacy', timezone: 'Australia/Sydney', starts_at: '2027-01-12T22:15:00Z',
  ends_at: '2027-01-13T06:30:00Z', available: true, code: null, detail: '' };
const status = { enabled: true, policy, assignments: [assignment], active_session: null, history: [], code: null, detail: '' };

window.calls = [];
window.unexpected = [];
window.providerCalls = 0;
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' }});
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const call = [options.method ?? 'GET', url.pathname, url.search];
  window.calls.push(call);
  if (url.origin === 'https://fixture.invalid' && call[0] === 'GET') {
    if (url.pathname === '/api/v1/my-confirmed-shifts/' && url.search === '?page=1') return response(200, {
      next: null, results: scenario === 'unavailable' ? [] : [{
        id: assignment.shift_id, role_needed: 'PHARMACIST', pharmacy_detail: { name: assignment.pharmacy_name, suburb: 'Sydney', state: 'NSW' },
        assigned_occurrences: [{ assignment_id: assignment.assignment_id, slot_id: assignment.slot_id, date: assignment.work_date,
          start_time: '09:15:00', end_time: '17:30:00', timezone: assignment.timezone, arrival_stamp_available: true }],
      }],
    });
    if (url.pathname === '/api/v1/attendance/worker/shift-evidence/' && url.search === '') return response(200, []);
    if (url.pathname === '/api/v1/attendance/worker/location-status/' && url.search === '?assignment_id=88') {
      const attempts = window.calls.filter(row => row[1] === url.pathname).length;
      if (scenario === 'transient' && attempts === 1) return response(503, { detail: 'Fixture outage' });
      if (scenario === 'unavailable') return response(200, { ...status, assignments: [] });
      return response(200, status);
    }
  }
  window.unexpected.push(call);
  return response(500, { detail: 'Unexpected fixture request' });
};
Object.defineProperty(window, 'fetch', {value:transport});
configureApi({ baseURL: 'https://fixture.invalid/api/v1', getSessionGeneration,
  getToken: async () => 'synthetic-read-only', fetchImpl: transport });
