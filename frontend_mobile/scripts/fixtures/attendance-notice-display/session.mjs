import { configureApi } from '@chemisttasker/shared-core';
const route = new URLSearchParams(location.search);
const scenario = route.get('scenario');
const auth = { user: { id: 7, role: location.pathname === '/kiosk-link' ? 'OWNER' : 'PHARMACIST' }, isLoading: false };
export const useAuth = () => auth;
export const useWorkspace = () => ({ workspace: 'platform' });
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};

window.unexpected = [];
window.receipts = [];
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const transport = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const request = [options.method ?? 'GET', url.pathname, url.search];
  window.receipts.push(request);
  if (url.origin === 'https://fixture.invalid' && request[0] === 'GET') {
    if (url.pathname === '/api/v1/attendance/worker/pin/update/' && url.search === '') {
      return response(200, { pharmacies: [{ id: 17, name: 'Fixture Pharmacy', has_pin: false }] });
    }
    if (url.pathname === '/api/v1/attendance/kiosk/pairing/request/' && url.search === '') {
      return response(200, { pharmacies: [{ id: 17, name: 'Fixture Pharmacy', timezone: 'Australia/Sydney' }] });
    }
    if (url.pathname === '/api/v1/attendance/kiosk/notice-code/' && ['?kind=pin', '?kind=pairing&authorization_id=17'].includes(url.search)) {
      const count = window.receipts.filter(receipt => receipt[1] === url.pathname).length;
      if (scenario === 'temporary' && count === 1) return response(503, { detail: 'Fixture notice temporarily unavailable' });
      if (scenario === 'missing') return response(404, { detail: 'Fixture notice not found' });
      return response(200, {
        code: '[DISPLAY PLACEHOLDER]', device_name: 'Fixture terminal', pharmacy_id: 17,
        client_kind: 'NATIVE_OFFLINE',
        expires_at: scenario === 'expired' ? '2027-01-11T12:00:00Z' : scenario === 'invalid-expiry' ? 'not-a-date' : '2027-01-12T12:10:00Z',
      });
    }
  }
  window.unexpected.push(request);
  return response(500, { detail: 'Unexpected notice request' });
};
Object.defineProperty(window, 'fetch', { value: transport });
configureApi({ baseURL: 'https://fixture.invalid/api/v1', getSessionGeneration,
  getToken: async () => 'synthetic-read-only', fetchImpl: transport });
