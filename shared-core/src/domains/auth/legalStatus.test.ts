import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../api';
import { acceptLegalAgreements, getLegalAgreements, presentedLegalVersions } from './legal';

afterEach(() => vi.unstubAllGlobals());
const versions = presentedLegalVersions();
const unsigned = { current_versions: versions, requires_acceptance: true, agreements: [] };
const receipts = Object.entries(versions).map(([document, version]) => ({ document, version, content_sha256: 'a'.repeat(64), accepted_at: '2026-11-30T00:00:00Z' }));
function respond(value: unknown) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => Response.json(value));
  vi.stubGlobal('fetch', fetch);
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic' });
  return fetch;
}

describe('legal agreement response authority', () => {
  it('accepts a real unaccepted status without inventing receipts or changing the need for consent', async () => {
    const fetch = respond(unsigned);
    const { signal } = new AbortController();
    await expect(getLegalAgreements(signal)).resolves.toEqual(unsigned);
    expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({ cache: 'no-store', signal }));
  });
  it('accepts a current recorded status only with its versioned receipt evidence', async () => {
    const signed = { ...unsigned, requires_acceptance: false, agreements: receipts };
    respond(signed);
    await expect(getLegalAgreements()).resolves.toEqual(signed);
  });
  it.each([
    null, {}, { results: [] }, { ...unsigned, current_versions: {} },
    { ...unsigned, current_versions: { ...versions, 'terms-of-service': '' } },
    { ...unsigned, requires_acceptance: 'false' }, { ...unsigned, agreements: null },
    { ...unsigned, agreements: [{}] }, { ...unsigned, agreements: [{ ...receipts[0], content_sha256: 'not-a-digest' }] },
    { ...unsigned, agreements: [{ ...receipts[0], accepted_at: 'unknown' }] },
    { ...unsigned, requires_acceptance: false },
    { ...unsigned, requires_acceptance: false, agreements: receipts.slice(0, 1) },
  ])('rejects malformed or unsupported successful response %#', async value => {
    respond(value);
    await expect(getLegalAgreements()).rejects.toThrow('could not be verified');
  });
  it('a malformed acceptance reply cannot be presented as a recorded agreement', async () => {
    const fetch = respond({ ok: true });
    await expect(acceptLegalAgreements(versions)).rejects.toThrow('could not be verified');
    const [url, request] = fetch.mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/users/legal/agreements/');
    expect(request?.method).toBe('POST');
    expect(JSON.parse(String(request?.body))).toEqual({ accepted: true, legal_versions: versions });
  });
});
