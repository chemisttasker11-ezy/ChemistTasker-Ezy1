import { configureApi } from '@chemisttasker/shared-core';
const query = new URLSearchParams(location.search);
const user = { id: 47, role: query.has('pharmacy_id') ? 'OWNER' : 'PHARMACIST', memberships: [] };
export const useAuth = () => ({ user });
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
window.calls = [];
window.unexpected = [];
let failOnce = true;
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const params = Object.fromEntries(url.searchParams);
  const method = options.method ?? 'GET';
  const reviews = location.pathname === '/shift-reviews';
  const allowedPath = reviews ? '/api/v1/ratings/completed-shifts/' : '/api/v1/ratings/received/';
  window.calls.push({ method, path: url.pathname, params });
  if (url.origin !== 'https://fixture.invalid' || url.pathname !== allowedPath || method !== 'GET' ||
      (params.pharmacy_id ?? null) !== query.get('pharmacy_id') || !['1','2'].includes(params.page) ||
      Object.keys(params).some(key => !['pharmacy_id','page'].includes(key))) {
    window.unexpected.push({ method, path: url.pathname, params });
    return response(500, {});
  }
  const scenario = query.get('scenario');
  if (scenario === 'denied') return response(403, { detail: 'Denied' });
  if (params.page === '2' && scenario === 'missing') return response(404, { detail: 'Invalid page.' });
  if ((params.page === '2' || reviews) && ['transient','other-404'].includes(scenario) && failOnce) {
    failOnce = false;
    return scenario === 'transient' ? response(503, { detail: 'Service unavailable' }) : response(404, { detail: 'Not found.' });
  }
  const empty = scenario === 'empty';
  if (reviews) return response(200, {
    account_id: 47, pharmacy_id: Number(params.pharmacy_id), pharmacy_name: 'Sample pharmacy',
    count: empty ? 0 : 1, previous: null, next: null,
    results: empty ? [] : [{
      assignment_id: 4, version: 'fixture-version', worker_id: 88, worker_name: 'Sample worker', date: '2026-11-30',
      ended_at: '2026-11-30T08:00:00Z', timezone: 'Australia/Brisbane', expect_invoice: false,
      review: { confirmed_worked: true, note: 'Sample private shift note', recorded_at: '2026-11-30T08:30:00Z' },
    }],
  });
  return response(200, {
    target_type: params.pharmacy_id ? 'pharmacy' : 'worker', target_id: Number(params.pharmacy_id ?? 47),
    count: empty ? 0 : 2, next: empty || params.page === '2' ? null : '?page=2', previous: params.page === '2' ? '?page=1' : null,
    summary: { average: empty ? 0 : 4.5, count: empty ? 0 : 2 },
    results: empty ? [] : [{ id: Number(params.page), stars: params.page === '2' ? 4 : 5,
      comment: params.page === '2' ? 'Older feedback from this inbox.' : 'Clear handover and a helpful team.',
      created_at: '2026-11-30T08:00:00Z', updated_at: '2026-11-30T08:00:00Z',
    }],
  });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL: 'https://fixture.invalid/api/v1', getSessionGeneration, getToken: async () => 'synthetic-only', fetchImpl: transport });
