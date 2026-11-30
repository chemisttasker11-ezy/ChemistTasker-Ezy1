import { describe, expect, it } from 'vitest';
import { configureApi } from '../../transport/application';
import { offerRequirements, type OfferRequirementsChange } from './offerRequirements';
import { camelCaseKeysDeep } from '../../utils/serialization';

describe('optional offer requirement operations', () => {
  it('uses authenticated current-offer reads and sends the exact version and replay identity', async () => {
    const calls: Array<{ url: string; options?: RequestInit }> = [];
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'worker-session', fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ offer_id: 13, version: 2, reviewed_at: null }), { headers: { 'Content-Type': 'application/json' } });
    } });
    const change: OfferRequirementsChange = { request_id: '373e2285-34b7-43a5-a0a5-a6a5d0724852', expected_version: 1,
      requirements: [{ code: 'SKILL:VACCINATION', mode: 'VERIFIED' }, { code: 'ID', mode: 'VERIFIED' }] };
    await offerRequirements.list(27); await offerRequirements.mine();
    expect(await offerRequirements.detail(13)).toEqual({ offer_id: 13, version: 2, reviewed_at: null });
    await offerRequirements.request(13, change); await offerRequirements.request(13, change);
    await offerRequirements.review(13, 2); await offerRequirements.decline(13, 2);
    expect(calls.map(row => row.url.replace('https://example.test/api/v1', ''))).toEqual([
      '/shifts/27/offer-requirements/', '/shift-offer-requirements/', '/shift-offers/13/requirements/',
      '/shift-offers/13/requirements/', '/shift-offers/13/requirements/', '/shift-offers/13/review-requirements/',
      '/shift-offers/13/decline/',
    ]);
    expect(calls[3].options?.body).toBe(calls[4].options?.body);
    expect(JSON.parse(String(calls[3].options?.body))).toEqual(change);
    expect(JSON.parse(String(calls[5].options?.body))).toEqual({ version: 2 });
    expect(JSON.parse(String(calls[6].options?.body))).toEqual({ requirements_version: 2 });
    for (const row of calls) expect(new Headers(row.options?.headers).get('Authorization')).toBe('Bearer worker-session');
  });

  it('keeps the existing offer/terms mapper distinct from the raw requirement command projection', () => {
    expect(camelCaseKeysDeep({ engagement_terms_preview: { requirements_version: 3,
      requirements: [{ code: 'ID', mode: 'VERIFIED', label: 'Verified identity' }] },
      booking_requirements: { offer_id: 7, reviewed_at: null, can_review: true } })).toEqual({
      engagementTermsPreview: { requirementsVersion: 3, requirements: [{ code: 'ID', mode: 'VERIFIED', label: 'Verified identity' }] },
      bookingRequirements: { offerId: 7, reviewedAt: null, canReview: true },
    });
  });
});
