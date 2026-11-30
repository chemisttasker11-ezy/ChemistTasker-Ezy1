import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi, getAlertById } from './api';

afterEach(() => vi.unstubAllGlobals());
function transport(status = 200) {
  const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(status === 200
    ? { id: 17, action_url: '/dashboard/ratings', payload: { kind: 'rating_received' } }
    : { detail: 'Not found.' }), { status, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic' });
  return fetch;
}
describe('current-account alert receipt', () => {
  it('loads the authenticated own-alert endpoint without HTTP caching', async () => {
    const fetch = transport();
    await expect(getAlertById(17)).resolves.toMatchObject({ id: 17, action_url: '/dashboard/ratings' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/alerts/17/');
    expect(options?.cache).toBe('no-store');
    expect(options?.credentials).toBe('include');
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer synthetic');
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('invalid ID %s cannot issue a request', async id => {
    const fetch = transport();
    await expect(getAlertById(id)).rejects.toThrow('Invalid alert ID.');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not turn an unavailable or foreign alert into a usable route', async () => {
    transport(404);
    await expect(getAlertById(17)).rejects.toMatchObject({ status: 404 });
  });
});
