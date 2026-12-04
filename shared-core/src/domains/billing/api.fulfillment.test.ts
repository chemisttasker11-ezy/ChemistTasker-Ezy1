import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { chargeShiftFulfillment, previewShiftFulfillment, previewShiftPostingFee, expireFulfillmentCheckout, resumeFulfillmentCheckout } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('shift fulfillment payment contract', () => {
    it('keeps the pre-post estimate pharmacy-scoped and decodes the actual wire fields', async () => {
        let request: { path: string; body: unknown } | undefined;
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async (input, init) => {
                request = { path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) };
                return new Response(JSON.stringify({ currency: 'AUD', price_basis: 'per_worker_days', amount_cents: 5000,
                    selected_day_count: 2, trial_days_remaining: 7, trial_covered_days: 1,
                    lines: ['One worker across both selected days: AUD $50.00.'] }), { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const quote = await previewShiftPostingFee(7, { employmentType: 'LOCUM', dates: ['2026-12-01', '2026-12-02'], editingShiftId: 81 });
        expect(request).toEqual({ path: '/api/v1/billing/posting-fee-preview/7/', body: {
            employment_type: 'LOCUM', dates: ['2026-12-01', '2026-12-02'], editing_shift_id: 81,
        } });
        expect(quote).toEqual({ currency: 'AUD', priceBasis: 'per_worker_days', amountCents: 5000,
            selectedDayCount: 2, trialDaysRemaining: 7, trialCoveredDays: 1,
            lines: ['One worker across both selected days: AUD $50.00.'] });
    });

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

    it('rejects malformed posting estimates instead of exposing an unverified fee', async () => {
        let response: unknown;
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async () => new Response(JSON.stringify(response), { headers: { 'content-type': 'application/json' } })) as typeof fetch });
        const valid = { currency: 'AUD', price_basis: 'per_worker_days', amount_cents: 3000,
            selected_day_count: 1, trial_days_remaining: 0, trial_covered_days: 0, lines: ['Current fee: AUD $30.00.'] };
        for (const bad of [null, { ...valid, amount_cents: '3000' }, { ...valid, currency: 'USD' },
                { ...valid, price_basis: 'unknown' }, { ...valid, trial_days_remaining: -1 }, { ...valid, lines: [] }]) {
            response = bad;
            await expect(previewShiftPostingFee(7, { employmentType: 'LOCUM', dates: ['2026-12-01'] })).rejects.toThrow('could not be verified');
        }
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

    it('preserves authoritative applicable due times and explicit no-clock without reshaping a legacy quote', async () => {
        const paid = { free: false, currency: 'AUD', amount_cents: 3000, confirmation_method: null };
        const waived = { free: true, currency: 'AUD', amount_cents: 0, confirmation_method: 'trial' };
        const due = '2026-12-02T11:45:00+10:00';
        const bodies: unknown[] = [];
        let response: unknown;
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: () => 'owner',
            fetchImpl: vi.fn(async (_input, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify(response), { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        response = { ...paid, due_at: due };
        expect(await previewShiftFulfillment(81, { offerIds: [9] })).toMatchObject({ free: false, dueAt: due });
        response = { ...waived, due_at: null };
        expect(await previewShiftFulfillment(81, { offerIds: [9] })).toMatchObject({ free: true, dueAt: null });
        response = paid;
        expect(await previewShiftFulfillment(81, { offerIds: [9] })).not.toHaveProperty('dueAt');
        response = { ...paid, due_at: 31 };
        expect(await previewShiftFulfillment(81, { offerIds: [9] })).toMatchObject({ amountCents: 3000, dueAt: null });
        expect(bodies).toEqual(Array(4).fill({ offer_ids: [9] }));
    });

    it.each(['covered_days', 'posting_purchase', 'internal_recruitment'] as const)('uses the server-selected %s confirmation without payment', async method => {
        const bodies: unknown[] = [];
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner-token',
            fetchImpl: vi.fn(async (_url, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify({ free: true, currency: 'AUD', amount_cents: 0, confirmation_method: method }),
                    { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const quote = await previewShiftFulfillment(81, { offerIds: [9] });
        expect(quote).toEqual({ free: true, currency: 'AUD', amountCents: 0, confirmationMethod: method });
        await chargeShiftFulfillment(81, { offerIds: [9], quotedAmountCents: 0, confirmationMethod: quote.confirmationMethod! });
        expect(bodies[1]).toEqual({ offer_ids: [9], quoted_amount_cents: 0, confirmation_method: method });
    });

    it('refuses a paid quote that claims a fee-free confirmation method', async () => {
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner-token',
            fetchImpl: vi.fn(async () => new Response(JSON.stringify({ free: false, currency: 'AUD',
                amount_cents: 1500, confirmation_method: 'covered_days' }), { headers: { 'content-type': 'application/json' } })) as typeof fetch });
        await expect(previewShiftFulfillment(81, { offerIds: [9] })).rejects.toThrow('could not be verified');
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

describe('single booking payment and cancellation agreement', () => {
    const paid = { free: false, currency: 'AUD', amount_cents: 3000, confirmation_method: null };
    const booking_agreement = { token: 'booking-review', documents: {
        booking_payment: { version: 'payment-test-v1', text: 'Synthetic payment terms.\nKeep formatting.' },
        cancellation: { version: 'cancel-test-v2', text: 'Synthetic cancellation terms.' },
    } };
    it('keeps both exact documents and serializes one strict assent with the selected fee', async () => {
        const bodies: unknown[] = [];
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async (_input, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify({ ...paid, booking_agreement }), { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const selected = { offerIds: [9], occurrenceIds: { 9: ['4:2026-12-01'] } };
        const preview = await previewShiftFulfillment(81, selected);
        expect(preview.bookingAgreement).toEqual({ token: 'booking-review', documents: {
            bookingPayment: booking_agreement.documents.booking_payment, cancellation: booking_agreement.documents.cancellation,
        } });
        const accepted = { ...selected, quotedAmountCents: preview.amountCents,
            acceptBookingAgreement: true as const, bookingAgreementToken: preview.bookingAgreement!.token };
        for (const bad of [
            { ...accepted, bookingAgreementToken: undefined },
            { ...accepted, acceptBookingAgreement: undefined },
            { ...accepted, quotedAmountCents: 0 },
            { ...accepted, cancellationPolicyAccepted: true as const, cancellationAgreementToken: 'booking-review' },
        ]) expect(() => chargeShiftFulfillment(81, bad)).toThrow('could not be verified');
        await chargeShiftFulfillment(81, accepted);
        expect(bodies).toEqual([
            { offer_ids: [9], occurrence_ids: selected.occurrenceIds },
            { offer_ids: [9], occurrence_ids: selected.occurrenceIds, quoted_amount_cents: 3000,
                accept_booking_agreement: true, booking_agreement_token: 'booking-review' },
        ]);
    });
    const cancellation_policy = { policy_version: 'separate-worker-policy-v1',
        notice_bands: [{ minimum_notice_hours: 72, percent: 0 }, { minimum_notice_hours: 24, percent: 10 }],
        before_start_percent: 15, at_or_after_start_percent: 20 };
    it('keeps separate signed review tokens on the exact same original dates without substituting either', async () => {
        const bodies: unknown[] = [];
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async (_input, init) => {
                bodies.push(JSON.parse(String(init?.body)));
                return new Response(JSON.stringify({ ...paid, booking_agreement,
                    cancellation_agreement: { status: 'ready', policy: cancellation_policy, token: 'worker-cancellation-review' } }),
                    { headers: { 'content-type': 'application/json' } });
            }) as typeof fetch });
        const selected = { offerIds: [9], occurrenceIds: { 9: ['4:2026-12-01', '5:2026-12-02'] } };
        const preview = await previewShiftFulfillment(81, selected);
        expect(preview.bookingAgreement?.token).toBe('booking-review');
        expect(preview.cancellationAgreement).toMatchObject({ status: 'ready', token: 'worker-cancellation-review' });
        if (preview.cancellationAgreement?.status !== 'ready' || !preview.bookingAgreement)
            throw new Error('Both signed reviews are required in this fixture.');
        await chargeShiftFulfillment(81, { ...selected, quotedAmountCents: preview.amountCents,
            acceptBookingAgreement: true, bookingAgreementToken: preview.bookingAgreement.token,
            cancellationPolicyAccepted: true, cancellationAgreementToken: preview.cancellationAgreement.token });
        expect(bodies[1]).toEqual({ offer_ids: [9], occurrence_ids: selected.occurrenceIds, quoted_amount_cents: 3000,
            cancellation_policy_accepted: true, cancellation_agreement_token: 'worker-cancellation-review',
            accept_booking_agreement: true, booking_agreement_token: 'booking-review' });
    });
    it('fails closed on partial, malformed, free or conflicting review and preserves checkout when it is absent', async () => {
        let response: unknown = paid;
        configureApi({ baseURL: 'https://api.example.test/api/v1', getToken: async () => 'owner',
            fetchImpl: (async () => new Response(JSON.stringify(response), { headers: { 'content-type': 'application/json' } })) as typeof fetch });
        expect(await previewShiftFulfillment(81, { offerIds: [9] })).not.toHaveProperty('bookingAgreement');
        for (const bad of [
            { ...paid, booking_agreement: null },
            { ...paid, booking_agreement: { ...booking_agreement, token: '' } },
            { ...paid, booking_agreement: { ...booking_agreement, documents: { booking_payment: booking_agreement.documents.booking_payment } } },
            { ...paid, booking_agreement: { ...booking_agreement, documents: { ...booking_agreement.documents, cancellation: { version: 'v2', text: ' ' } } } },
            { ...paid, booking_agreement, cancellation_agreement: null },
            { ...paid, booking_agreement, cancellation_agreement: { status: 'ready', policy: cancellation_policy, token: 'booking-review' } },
            { ...paid, booking_agreement, cancellation_agreement: { status: 'worker_review_required', policy: cancellation_policy } },
            { ...paid, free: true, amount_cents: 0, booking_agreement },
        ]) {
            response = bad;
            await expect(previewShiftFulfillment(81, { offerIds: [9] })).rejects.toThrow('could not be verified');
        }
    });
});
