import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import {
  applyProfileQr, createProfileQr, getProfileQr, inviteProfileQr,
  resolveProfileQr, rotateProfileQr, updateProfileQr,
} from './profileQr';

let fetchMock: ReturnType<typeof vi.fn>;
const token = 'a9ed4fb1-f3ea-4633-9c23-d99a9ea65c49';
const request_id = '6089f846-f486-4514-bdee-111cf08c90f0';

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'PENDING' }), {
    headers: { 'content-type': 'application/json' },
  }));
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'signed-in-account', fetchImpl: fetchMock });
});

describe('profile QR canonical transport', () => {
  it('keeps reads bodyless and creation explicit', async () => {
    await getProfileQr('worker');
    let [url, options] = fetchMock.mock.calls.at(-1)!;
    expect((url as URL).pathname).toBe('/api/v1/profile-qr/');
    expect((url as URL).searchParams.get('kind')).toBe('worker');
    expect(options.body).toBeUndefined();
    await createProfileQr('pharmacy');
    [url, options] = fetchMock.mock.calls.at(-1)!;
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ kind: 'pharmacy' });
  });

  it('uses authenticated POST resolution without placing identity codes in query URLs', async () => {
    await resolveProfileQr(token);
    const [url, options] = fetchMock.mock.calls.at(-1)!;
    expect((url as URL).pathname).toBe('/api/v1/profile-qr/resolve/');
    expect((url as URL).search).toBe('');
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer signed-in-account');
    expect(JSON.parse(options.body)).toEqual({ token });
  });

  it('addresses an invitation only by opaque token pharmacy and durable request identity', async () => {
    const request = { token, pharmacy_id: 19, request_id };
    await inviteProfileQr(request);
    await inviteProfileQr(request);
    for (const [url, options] of fetchMock.mock.calls) {
      expect((url as URL).pathname).toBe('/api/v1/profile-qr/invite/');
      expect(JSON.parse(options.body)).toEqual(request);
      expect(JSON.parse(options.body)).not.toHaveProperty('email');
      expect(JSON.parse(options.body)).not.toHaveProperty('activate_immediately');
    }
  });

  it('preserves canonical application fields without supplying a target account or automatic approval', async () => {
    const request = { token, pharmacy_id: 19, request_id, application: { date_of_birth: '1990-04-05', username: 'worker' } };
    await applyProfileQr(request);
    const [url, options] = fetchMock.mock.calls.at(-1)!;
    expect((url as URL).pathname).toBe('/api/v1/profile-qr/apply/');
    expect(JSON.parse(options.body)).toEqual(request);
  });

  it('preserves explicit owner pharmacy selection and independent revocation/rotation', async () => {
    await updateProfileQr({ kind: 'pharmacy', enabled: false, pharmacy_ids: [19] });
    expect(fetchMock.mock.calls.at(-1)![1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ kind: 'pharmacy', enabled: false, pharmacy_ids: [19] });
    await rotateProfileQr('worker');
    expect((fetchMock.mock.calls.at(-1)![0] as URL).pathname).toBe('/api/v1/profile-qr/rotate/');
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ kind: 'worker' });
  });
});
