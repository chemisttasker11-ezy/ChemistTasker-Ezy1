import { configureApi } from '@chemisttasker/shared-core';

const actor = location.pathname.startsWith('/admin/') ? 'admin' : 'explorer';
const params = new URLSearchParams(location.search);
const detail = params.get('case');
const user = {
  id: actor === 'admin' ? 774 : 775, role: actor === 'admin' ? 'PHARMACIST' : 'EXPLORER',
  memberships: [], admin_assignments: actor === 'admin' ? [{ pharmacy_id: 202 }] : [],
};
const auth = { user, isLoading: false };
export const getSessionGeneration = () => 1;
export const useAuth = () => auth;
const date = '2026-12-07';
const scope = (id, name) => ({
  id, pharmacy_id: id, name, timezone: 'Australia/Brisbane',
  can_manage: false, can_write_notes: false, can_daily_overview: false,
  working_dates: actor === 'admin' ? null : [date],
});
const scopes = actor === 'admin' ? [scope(101, 'Banksia Pharmacy'), scope(202, 'Wattle Pharmacy')] : [scope(303, 'Casuarina Pharmacy')];
const selected = actor === 'admin' ? 202 : 303;
const call = [];
const unexpected = [];
let release;
const held = new Promise(resolve => { release = resolve; });
window.calendarAudit = { call, unexpected, release: () => release() };
const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const event = (id, title, source, day = date) => ({ id, title, date: day, all_day: true, source });
function transport(input, init = {}) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = init.method || 'GET';
  const trace = [url.pathname, url.search, method];
  if (url.origin !== 'https://calendar.fixture.invalid' || method !== 'GET' || new Headers(init.headers).get('Authorization') !== 'Bearer synthetic-calendar-account') {
    unexpected.push(trace);
    return Promise.resolve(json(500, {}));
  }
  call.push(trace);
  if (url.pathname === '/api/v1/calendar-scope/' && !url.search) {
    return Promise.resolve(json(200, scopes));
  }
  if (url.pathname !== '/api/v1/calendar-feed/' || url.searchParams.get('pharmacy_id') !== String(selected) ||
      url.searchParams.get('date_from') !== '2026-12-01' || url.searchParams.get('date_to') !== '2026-12-31') {
    unexpected.push(trace);
    return Promise.resolve(json(500, {}));
  }
  const feeds = call.filter(([path]) => path === '/api/v1/calendar-feed/').length;
  if (actor === 'admin' && detail === 'retry') {
    if (feeds === 1) return Promise.resolve(json(503, { detail: 'Synthetic upstream outage' }));
    return held.then(() => json(200, { events: [], work_notes: [] }));
  }
  const events = actor === 'explorer' ? [
    event(1, 'Scheduled orientation', 'manual'),
    event(2, 'Private coworker birthday', 'birthday'),
    event(3, 'Event outside confirmed assignment', 'manual', '2026-12-08'),
  ] : [];
  return Promise.resolve(json(200, { events, work_notes: [] }));
}
configureApi({
  baseURL: 'https://calendar.fixture.invalid/api/v1', fetchImpl: transport,
  getToken: async () => 'synthetic-calendar-account', getSessionGeneration,
});
