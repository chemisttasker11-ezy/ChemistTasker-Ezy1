import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario');
const auth = { user: { id: 77, role: 'OWNER', is_mobile_verified: true }, hasCapability: () => true };
const workspace = { selectedPharmacyId: 12, selectedPharmacyName: 'Fixture Branch Pharmacy', isLoading: false };
export const useAuth = () => auth;
export const useWorkspace = () => workspace;
export const getSessionGeneration = () => 1;

window.calls = [];
window.unexpected = [];
const counter = new Map();
const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const allowedPaths = new Set([
  '/api/v1/pharmacies/',
  '/api/v1/workforce/employment-engagements/',
  '/api/v1/workforce/work-settings/',
  '/api/v1/workforce/payroll-configuration/',
  '/api/v1/workforce/timesheet-periods/',
]);
const staff = { membership_id: 17, worker_id: 107, worker_name: 'Taylor Fixture', role: 'PHARMACIST',
  employment_type: 'PART_TIME', contracted_weekly_minutes: 1800, employment_engagement_eligible: true,
  award_classification_options: [{ value: 'fixture-level-1', label: 'Fixture Level 1' }],
  default_award_classification: 'fixture-level-1' };
const engagement = pharmacy_id => ({ id: 41, public_id: 'fixture-engagement', pharmacy_id, membership_id:17,
  worker_name: 'Taylor Fixture', role:'PHARMACIST', employment_type:'PART_TIME', pay_basis: 'AWARD',
  award_classification:'Fixture Level 1', effective_from:'2026-01-01',
  rate_weekday:'46.00', rate_saturday:'55.00', rate_sunday:'61.00', rate_public_holiday:'80.00' });
const payroll = id => ({ pharmacy_id: id, pharmacy_name: id === 11 ? 'Fixture Harbour Pharmacy' : 'Fixture Branch Pharmacy',
  use_chemisttasker_payroll: id === 11 });
configureApi({
  baseURL: 'https://fixture.invalid/api/v1', getToken: async () => 'synthetic-only', getSessionGeneration,
  fetchImpl: async (request, options = {}) => {
    const url = new URL(typeof request === 'string' || request instanceof URL ? request : request.url);
    const method = options.method ?? 'GET';
    const path = url.pathname;
    const query = Object.fromEntries(url.searchParams);
    const record = { method, path, query, route: location.pathname };
    window.calls.push(record);
    const id = Number(query.pharmacy_id);
    const authorised = url.origin === 'https://fixture.invalid' && method === 'GET'
      && new Headers(options.headers).get('authorization') === 'Bearer synthetic-only' && allowedPaths.has(path);
    if (!authorised || (path !== '/api/v1/pharmacies/' && id !== 11 && id !== 12)) {
      window.unexpected.push(record);
      return json(500, { detail: 'Unexpected workforce request' });
    }
    const key = JSON.stringify([record.route,path,id]);
    const attempt = (counter.get(key) ?? 0) + 1;
    counter.set(key, attempt);
    if (path === '/api/v1/pharmacies/') return json(200, [
      { id: 11, name: 'Fixture Harbour Pharmacy' }, { id: 12, name: 'Fixture Branch Pharmacy' },
    ]);
    if (path.endsWith('/timesheet-periods/')) {
      if (scenario === 'export-denied') return json(403, { detail:'Synthetic private diagnostic' });
      if (scenario === 'export-empty') return json(200, []);
      if (attempt === 1) return json(503, { detail:'Synthetic private diagnostic' });
      const period = (id, pharmacy_id, start_date, end_date, status) => ({ id, pharmacy_id, start_date, end_date, status, timezone:'Australia/Brisbane' });
      if (attempt === 2) return json(200, [period(64, 12, '2026-02-01', '2026-02-07', 'LOCKED')]);
      return json(200, [period(12, id, '2026-03-01', '2026-03-07', 'OPEN'),period(13, id, '2026-04-01', '2026-04-07', 'LOCKED')]);
    }
    if (scenario === 'linked' && record.route === '/workforce-settings' && id === 11
      && path.endsWith('/work-settings/') && attempt === 1) return json(503, { detail:'Synthetic private diagnostic' });
    if (scenario === 'denied' && path.endsWith('/payroll-configuration/')) {
      return json(403, { detail:'Synthetic private diagnostic' });
    }
    if (path.endsWith('/payroll-configuration/')) {
      return json(200, scenario === 'linked' && id === 11 && record.route.endsWith('/payroll-configuration') && attempt === 1
        ? { ...payroll(12), use_chemisttasker_payroll: false } : payroll(id));
    }
    if (path.endsWith('/work-settings/')) {
      if (scenario === 'linked' && record.route.endsWith('/work-settings') && attempt === 1) return json(200, { results: null });
      if (scenario === 'new-setup' && record.route.endsWith('/new') && attempt === 1) {
        return json(503,{ detail:'Synthetic private diagnostic' });
      }
      if (scenario === 'award-inputs' && record.route.endsWith('/award-preview') && attempt === 1) {
        return json(200,[{...staff,worker_name:'Unconfirmed staff marker',award_classification_options:null}]);
      }
      if (scenario === 'award-empty' && record.route.endsWith('/award-preview')) {
        return json(200,[{...staff,worker_name:'Ineligible staff marker',employment_engagement_eligible:false}]);
      }
      return json(200, id === 11 ? [staff] : []);
    }
    if (scenario === 'new-setup') return json(200,[]);
    if (scenario === 'linked' && record.route.endsWith('/employment-engagements') && attempt === 1) {
      return json(200, [engagement(12)]);
    }
    if (scenario === 'terms-linked' && record.route.endsWith('/fixture-engagement') && attempt === 1) {
      return json(503, { detail: 'Synthetic private diagnostic' });
    }
    if (scenario === 'rates-direct' && attempt === 1) {
      return json(200,[{ ...engagement(12), worker_name: 'Other scope marker' }]);
    }
    if (scenario === 'terms-empty' && record.route.endsWith('/fixture-engagement')) return json(200,[]);
    if (scenario === 'rates-denied') return json(403,{ detail:'Synthetic private diagnostic' });
    return json(200, id === 11 ? [engagement(id)] : []);
  },
});
