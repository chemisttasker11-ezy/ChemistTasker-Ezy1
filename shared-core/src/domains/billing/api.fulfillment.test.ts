import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { chargeShiftFulfillment, previewShiftFulfillment, expireFulfillmentCheckout, resumeFulfillmentCheckout } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('shift fulfillment payment contract', () => {
    it('decodes the real snake-case fee response and sends only accepted integer cents to checkout', async () => {
        const calls: Array<{ path: string; body: unknown }> = [];
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async (input, init) => {
                calls.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) });
                return new Response(JSON.stringify(calls.length === 1
                    ? { free: false, currency: 'AUD', amount_cents: 5000, confirmation_method: null }
                    : { url: 'https://checkout.stripe.com/exact' }), { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const selection = { offerIds: [9], occurrenceIds: { 9: ['4:2026-12-01', '5:2026-12-02'] } };
        const quote = await previewShiftFulfillment(81, selection);
        expect(quote).toEqual({ free: false, currency: 'AUD', amountCents: 5000, confirmationMethod: null });
        await chargeShiftFulfillment(81, { ...selection, quotedAmountCents: quote.amountCents, platform: 'mobile' });
        expect(calls).toEqual([
            { path: '/api/v1/billing/charge-fulfillment/81/preview/', body: { offer_ids: [9], occurrence_ids: selection.occurrenceIds } },
            { path: '/api/v1/billing/charge-fulfillment/81/', body: { offer_ids: [9], occurrence_ids: selection.occurrenceIds,
                quoted_amount_cents: 5000, platform: 'mobile' } },
        ]);
    });

    it('preserves explicit zero-fee confirmation and refuses malformed preview amounts', async () => {
        let response: unknown = { free: true, currency: 'AUD', amount_cents: 0, confirmation_method: 'trial' };
        const bodies: unknown[] = [];
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async (_input, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify(response), { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const quote = await previewShiftFulfillment(81, { offerIds: [9] });
        await chargeShiftFulfillment(81, { offerIds: [9], quotedAmountCents: quote.amountCents,
            confirmationMethod: quote.confirmationMethod! });
        expect(bodies[1]).toEqual({ offer_ids: [9], confirmation_method: 'trial', quoted_amount_cents: 0 });
        for (const amount of ['3000', -1, 30.5, null]) {
            response = { free: false, currency: 'AUD', amount_cents: amount, confirmation_method: null };
            await expect(previewShiftFulfillment(81, { offerIds: [9] })).rejects.toThrow('could not be verified');
        }
    });

    it('preserves the checkout conflict identity and uses explicit authorized recovery routes', async () => {
        const calls: Array<{ path: string; method: string }> = [];
        const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            calls.push({ path: String(input), method: init?.method ?? 'GET' });
            return calls.length === 1
                ? new Response(JSON.stringify({ detail: 'Checkout already exists', checkout_id: 'attempt-uuid' }), { status: 409, headers: { 'content-type': 'application/json' } })
                : new Response(JSON.stringify({ url: 'https://checkout.stripe.com/original', checkout_id: 'attempt-uuid', status: 'expired' }), { status: 200, headers: { 'content-type': 'application/json' } });
        }) as unknown as typeof fetch;
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner-token', fetchImpl });
        await expect(chargeShiftFulfillment(81, { offerIds: [21], platform: 'mobile' })).rejects.toMatchObject({
            status: 409, payload: { checkout_id: 'attempt-uuid' },
        });
        expect((await resumeFulfillmentCheckout(81, 'attempt-uuid')).url).toBe('https://checkout.stripe.com/original');
        expect((await expireFulfillmentCheckout(81, 'attempt-uuid')).status).toBe('expired');
        expect(calls.map(call => [new URL(call.path).pathname, call.method])).toEqual([
            ['/api/v1/billing/charge-fulfillment/81/', 'POST'],
            ['/api/v1/billing/charge-fulfillment/81/checkouts/attempt-uuid/resume/', 'POST'],
            ['/api/v1/billing/charge-fulfillment/81/checkouts/attempt-uuid/expire/', 'POST'],
        ]);
    });

    it('keeps the original endpoint and optional offer_ids payload through shared-core', async () => {
        const requests: Array<{ url: string; method: string; body: string | null; authorization: string | null }> = [];
        const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            requests.push({
                url: String(input),
                method: init?.method ?? 'GET',
                body: typeof init?.body === 'string' ? init.body : null,
                authorization: new Headers(init?.headers).get('Authorization'),
            });
            return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/test' }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            });
        }) as unknown as typeof fetch;
        configureApi({
            baseURL: 'https://api.example.test/api/v1',
            getToken: async () => 'shift-owner-token',
            fetchImpl,
        });

        const result = await chargeShiftFulfillment(81, { offerIds: [21, 22] });
        await chargeShiftFulfillment(82, { offerIds: [] });
        await chargeShiftFulfillment(83);
        await chargeShiftFulfillment(84, { offerIds: [9], platform: 'mobile' });

        expect(result.url).toBe('https://checkout.stripe.com/test');
        expect(requests).toEqual([
            { url: 'https://api.example.test/api/v1/billing/charge-fulfillment/81/', method: 'POST',
              body: JSON.stringify({ offer_ids: [21, 22] }), authorization: 'Bearer shift-owner-token' },
            { url: 'https://api.example.test/api/v1/billing/charge-fulfillment/82/', method: 'POST',
              body: JSON.stringify({}), authorization: 'Bearer shift-owner-token' },
            { url: 'https://api.example.test/api/v1/billing/charge-fulfillment/83/', method: 'POST',
              body: null, authorization: 'Bearer shift-owner-token' },
            { url: 'https://api.example.test/api/v1/billing/charge-fulfillment/84/', method: 'POST',
              body: JSON.stringify({ offer_ids: [9], platform: 'mobile' }), authorization: 'Bearer shift-owner-token' },
        ]);
    });
});
