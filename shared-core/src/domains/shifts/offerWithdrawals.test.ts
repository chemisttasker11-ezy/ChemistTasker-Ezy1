import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { offerWithdrawals, withdrawalReasonValid } from './offerWithdrawals';

describe('reasoned offer withdrawal', () => {
  it('uses the authenticated scoped list and sends the exact manager reason', async () => {
    const calls: Array<{ url: string; options?: RequestInit }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'session-token', fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response('[]', { headers: { 'Content-Type': 'application/json' } });
    } });
    await offerWithdrawals.list(27);
    await offerWithdrawals.withdraw(13, 'Our dates changed.\nThank you.');
    expect(calls.map(row => row.url)).toEqual(['https://example.test/api/v1/shifts/27/withdrawable-offers/', 'https://example.test/api/v1/shift-offers/13/withdraw/']);
    expect(JSON.parse(String(calls[1].options?.body))).toEqual({ reason: 'Our dates changed.\nThank you.' });
    for (const row of calls) expect(new Headers(row.options?.headers).get('Authorization')).toBe('Bearer session-token');
  });
  it('requires a bounded plain-text reason without control bytes', () => {
    for (const invalid of ['', '  ', 'x'.repeat(2001), 'Broken\0message']) expect(withdrawalReasonValid(invalid)).toBe(false);
    expect(withdrawalReasonValid('Changed roster.\nThank you for considering the offer.')).toBe(true);
  });
});
