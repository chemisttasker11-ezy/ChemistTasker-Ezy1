import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { agreementEmailStatus, bookingAgreements } from './agreements';

describe('private agreement transport', () => {
  it('uses authenticated list and binary PDF endpoints', async () => {
    const requests: Array<{ url: string; options: RequestInit | undefined }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'session-token',
      fetchImpl: async (url, options) => {
        requests.push({ url: String(url), options });
        return String(url).endsWith('/pdf/')
          ? new Response('%PDF-document', { headers: { 'Content-Type': 'application/pdf' } })
          : new Response('[]', { headers: { 'Content-Type': 'application/json' } });
      },
    });
    expect(await bookingAgreements.list(27)).toEqual([]);
    expect(await (await bookingAgreements.pdf('private-version')).text()).toBe('%PDF-document');
    expect(requests.map(row => row.url)).toEqual([
      'https://example.test/api/v1/shifts/27/agreements/',
      'https://example.test/api/v1/shift-agreements/private-version/pdf/',
    ]);
    for (const row of requests) expect(new Headers(row.options?.headers).get('Authorization')).toBe('Bearer session-token');
  });
  it('refuses a non-PDF success response and keeps uncertain delivery explicit', async () => {
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'session-token',
      fetchImpl: async () => new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }),
    });
    await expect(bookingAgreements.pdf('private-version')).rejects.toThrow('could not be opened as a PDF');
    expect(agreementEmailStatus('uncertain')).toContain('not yet confirmed');
    expect(agreementEmailStatus('sent')).toBe('Email accepted by the provider');
  });
});
