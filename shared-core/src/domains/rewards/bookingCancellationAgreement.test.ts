import { describe, expect, it, vi } from 'vitest';
import {
    acceptShiftOffer, chargeShiftFulfillment, decideReducedShiftDates, fetchActiveShiftDetailService,
    fetchShiftOffersService, getPillsCancellationReview, payShiftWithPills, previewShiftFulfillment,
} from '../../api';
import { configureApi } from '../../transport/application';
import type { CancellationAgreementConsent, WorkerCancellationAgreementConsent } from '../../types';

const base = 'https://api.example.test/api/v1';
const tokens = ['signed:synthetic:token', 'type:only:signed'];
const dates = { 9: ['101:2026-12-20'] };
const quote = { free: false, amount_cents: 3000, currency: 'AUD', confirmation_method: null };
const policy = {
    policy_version: 'synthetic-policy-version',
    notice_bands: [{ minimum_notice_hours: 72, percent: 0, internal_id: 'ignore' },
        { minimum_notice_hours: 48, percent: 5 }, { minimum_notice_hours: 24, percent: 10 }],
    before_start_percent: 15, at_or_after_start_percent: 20, internal_key: 'ignore',
};
const cleanPolicy = {
    policyVersion: policy.policy_version,
    noticeBands: [{ minimumNoticeHours: 72, percent: 0 }, { minimumNoticeHours: 48, percent: 5 },
        { minimumNoticeHours: 24, percent: 10 }],
    beforeStartPercent: 15, atOrAfterStartPercent: 20,
};
const ready = { status: 'ready', policy, token: tokens[0], proposed_account: 'ignore' };
const paused = { status: 'worker_review_required', policy };
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

function serve(...responses: unknown[]) {
    const calls: Array<{ path: string; method?: string; body?: unknown; cache?: RequestCache; auth: string | null }> = [];
    configureApi({ baseURL: base, getToken: () => 'synthetic-user-auth',
        fetchImpl: vi.fn(async (url, init) => {
            calls.push({
                path: String(url).replace(base, ''), method: init?.method, cache: init?.cache,
                body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
                auth: new Headers(init?.headers).get('Authorization'),
            });
            if (!responses.length) throw new Error('Unexpected synthetic HTTP request');
            return json(responses.shift());
        }) as typeof fetch,
    });
    return calls;
}

describe('GM15-47 cancellation consent transport', () => {
    it('keeps a legacy quote unchanged, and distinguishes explicit exemption from the two reviewed shapes', async () => {
        const calls = serve(quote, { ...quote, cancellation_agreement: null },
            { ...quote, due_at: null, cancellation_agreement: ready },
            { ...quote, cancellation_agreement: paused });
        const request = () => previewShiftFulfillment(81, { offerIds: [9], occurrenceIds: dates });
        expect(await request()).toEqual({ free: false, currency: 'AUD', amountCents: 3000, confirmationMethod: null });
        expect(await request()).toMatchObject({ cancellationAgreement: null });
        expect(await request()).toMatchObject({ cancellationAgreement: { status: 'ready' }, dueAt: null });
        expect((await request()).cancellationAgreement).toEqual({ status: 'worker_review_required', policy: cleanPolicy });
        expect(calls).toHaveLength(4);
        expect(calls.every(call => call.path.endsWith('/preview/') && call.cache === 'no-store')).toBe(true);
    });

    it('uses an authenticated read-only Pills review with exactly the chosen offers/dates and no secret in the request', async () => {
        const calls = serve({ cancellation_agreement: ready }, { cancellation_agreement: null }, {});
        expect(await getPillsCancellationReview(81, [9], dates)).toEqual({
            status: 'ready', policy: cleanPolicy, token: tokens[0],
        });
        expect(calls[0]).toEqual({ path: '/pill-rewards/pay-shift/cancellation-review/', method: 'POST',
            cache: 'no-store', auth: 'Bearer synthetic-user-auth',
            body: { shift_id: 81, offer_ids: [9], occurrence_ids: dates } });
        await expect(getPillsCancellationReview(81, [9])).resolves.toBeNull();
        await expect(getPillsCancellationReview(81, [9])).rejects.toThrow('could not be verified');
        await expect(getPillsCancellationReview(81, [9, 9])).rejects.toThrow('Select the offers');
        expect(calls).toHaveLength(3);
    });

    it.each([
        false, [], { ...ready, status: 'pending' }, { ...ready, token: '' }, { ...paused, token: tokens[0] },
        { ...ready, policy: { ...policy, policy_version: 1 } },
        { ...ready, policy: { ...policy, notice_bands: [{ minimum_notice_hours: '72', percent: 0 }] } },
        { ...ready, policy: { ...policy, notice_bands: policy.notice_bands.slice().reverse() } },
        { ...ready, policy: { ...policy, before_start_percent: 120 } },
    ])('never interprets an invalid envelope as exemption or exposes input in errors (%#)', async bad => {
        serve({ ...quote, cancellation_agreement: bad }, { cancellation_agreement: bad });
        const error = 'The cancellation terms could not be verified. Refresh and review them again.';
        await expect(previewShiftFulfillment(81, { offerIds: [9] })).rejects.toThrow(error);
        await expect(getPillsCancellationReview(81, [9])).rejects.toThrow(error);
    });

    it('sends the two manager fields only as one explicit pair on the existing confirmation and Pills endpoints', async () => {
        const calls = serve({}, {}, {}, {});
        const consent = { cancellationPolicyAccepted: true, cancellationAgreementToken: tokens[0] } as const;
        await chargeShiftFulfillment(81, { offerIds: [9], occurrenceIds: dates, quotedAmountCents: 3000, ...consent });
        await payShiftWithPills(81, [9], dates, consent);
        await chargeShiftFulfillment(81, { offerIds: [9] });
        await payShiftWithPills(81);
        const wire = { cancellation_policy_accepted: true, cancellation_agreement_token: tokens[0] };
        expect(calls.map(({ path, body }) => [path, body])).toEqual([
            ['/billing/charge-fulfillment/81/', { offer_ids: [9], occurrence_ids: dates, quoted_amount_cents: 3000, ...wire }],
            ['/pill-rewards/pay-shift/', { shift_id: 81, offer_ids: [9], occurrence_ids: dates, ...wire }],
            ['/billing/charge-fulfillment/81/', { offer_ids: [9] }],
            ['/pill-rewards/pay-shift/', { shift_id: 81 }],
        ]);
        expect(() => chargeShiftFulfillment(81, { cancellationAgreementToken: tokens[0] })).toThrow('could not be verified');
        await expect(payShiftWithPills(81, [9], dates, { cancellationPolicyAccepted: true } as CancellationAgreementConsent))
            .rejects.toThrow('could not be verified');
        expect(calls).toHaveLength(4);
    });

    it('echoes each explicit worker review digest, never a manager token, and leaves old arguments identical', async () => {
        const calls = serve({}, {}, {}, {});
        const agreement = { cancellationPolicyAccepted: true, termsVersion: 'reviewed-exact-terms',
            cancellationAgreementToken: tokens[1] } as const;
        await acceptShiftOffer(9, { engagementTermsAccepted: true, independentContractorStatusConfirmed: true, ...agreement });
        await decideReducedShiftDates(9, 'proposal-version', 'accept', { ...agreement, termsVersion: 'exact-reduced-terms' });
        await acceptShiftOffer(9, { termsVersion: 'legacy-version' });
        await decideReducedShiftDates(9, 'legacy-version', 'decline');
        expect(calls.map(call => call.body)).toEqual([
            { engagement_terms_accepted: true, independent_contractor_status_confirmed: true,
                terms_version: 'reviewed-exact-terms', cancellation_policy_accepted: true },
            { decision: 'accept', version: 'proposal-version', terms_version: 'exact-reduced-terms', cancellation_policy_accepted: true },
            { engagement_terms_accepted: false, independent_contractor_status_confirmed: false, terms_version: 'legacy-version' },
            { decision: 'decline', version: 'legacy-version' },
        ]);
        expect(() => acceptShiftOffer(9, { cancellationPolicyAccepted: true })).toThrow('could not be verified');
        expect(() => decideReducedShiftDates(9, 'proposal', 'decline', agreement)).toThrow('proposed dates');
        expect(() => decideReducedShiftDates(9, 'proposal', 'accept',
            { cancellationPolicyAccepted: true } as WorkerCancellationAgreementConsent)).toThrow('could not be verified');
        expect(() => decideReducedShiftDates(9, 'proposal', 'accept',
            { termsVersion: 'proposal' } as WorkerCancellationAgreementConsent)).toThrow('proposed dates');
        expect(calls).toHaveLength(4);
    });

    it('validates the distinct worker proposal and manager row without changing a missing legacy marker', async () => {
        const worker = { id: 9, status: 'PENDING', engagement_terms_preview: { terms_version: 'current',
            cancellation_policy_consent_required: true, cancellation_compensation: policy },
            reduced_date_proposal: { version: 'proposal', terms_version: 'changed-dates',
                cancellation_policy_consent_required: true, cancellation_compensation: policy } };
        const calls = serve(worker, { ...worker, reduced_date_proposal: { ...worker.reduced_date_proposal, terms_version: '' } },
            { ...worker, engagement_terms_preview: { ...worker.engagement_terms_preview, cancellation_agreement_token: tokens[0] } },
            { id: 81, payment_options: [{ offer_id: 9, cancellation_agreement_review_required: true }, { offer_id: 10 }] },
            { id: 81, payment_options: [{ offer_id: 9, cancellation_agreement_review_required: null }] });
        const offers = () => fetchShiftOffersService({ offerIds: [9], status: 'PENDING' });
        expect(await offers()).toMatchObject([{
            engagementTermsPreview: { termsVersion: 'current', cancellationPolicyConsentRequired: true, cancellationCompensation: cleanPolicy },
            reducedDateProposal: { version: 'proposal', termsVersion: 'changed-dates',
                cancellationPolicyConsentRequired: true, cancellationCompensation: cleanPolicy },
        }]);
        await expect(offers()).rejects.toThrow('could not be verified');
        await expect(offers()).rejects.toThrow('could not be verified');
        expect((await fetchActiveShiftDetailService(81)).paymentOptions).toEqual([
            { offerId: 9, cancellationAgreementReviewRequired: true }, { offerId: 10 },
        ]);
        await expect(fetchActiveShiftDetailService(81)).rejects.toThrow('could not be verified');
        expect(calls).toHaveLength(5);
    });

    it('maps the nested own awaiting-list hint only, then fetches the exact detailed policy with the same offer identity', async () => {
        const offer = { id: 9, status: 'ACCEPTED_AWAITING_PAYMENT' };
        const proposal = { version: 'unchanged-proposal', occurrence_ids: dates[9] };
        const hinted = { ...offer, reduced_date_proposal: { ...proposal, cancellation_policy_review_may_be_required: true } };
        const detail = { ...offer, reduced_date_proposal: { ...proposal, cancellation_policy_consent_required: true,
            terms_version: 'exact-new-terms', cancellation_compensation: policy } };
        const legacy = { ...offer, id: 8, reduced_date_proposal: proposal };
        const calls = serve({ results: [legacy, hinted] }, detail, hinted, { ...detail, id: 10 });
        const status = 'ACCEPTED_AWAITING_PAYMENT';
        const result = await fetchShiftOffersService({ status });
        expect(result[0].reducedDateProposal).not.toHaveProperty('cancellationPolicyReviewMayBeRequired');
        expect(result[1].reducedDateProposal).toEqual({
            version: 'unchanged-proposal', occurrenceIds: dates[9], cancellationPolicyReviewMayBeRequired: true,
        });
        expect(result[1]).not.toHaveProperty('cancellationPolicyReviewMayBeRequired');
        const exact = () => fetchShiftOffersService({ status, offerIds: [result[1].id] });
        expect((await exact())[0].reducedDateProposal).toEqual({
            version: 'unchanged-proposal', occurrenceIds: dates[9], cancellationPolicyConsentRequired: true,
            termsVersion: 'exact-new-terms', cancellationCompensation: cleanPolicy,
        });
        await expect(exact()).rejects.toThrow('could not be verified');
        await expect(exact()).rejects.toThrow('no longer available');
        expect(calls.map(({ path, cache }) => [path, cache])).toEqual([
            ['/shift-offers/?status=ACCEPTED_AWAITING_PAYMENT', undefined],
            ['/shift-offers/9/?status=ACCEPTED_AWAITING_PAYMENT', 'no-store'],
            ['/shift-offers/9/?status=ACCEPTED_AWAITING_PAYMENT', 'no-store'],
            ['/shift-offers/9/?status=ACCEPTED_AWAITING_PAYMENT', 'no-store'],
        ]);
    });

    it('does not downgrade malformed, mis-scoped, or detailed list consent to a legacy no-review offer', async () => {
        const offer = { id: 9, status: 'ACCEPTED_AWAITING_PAYMENT' };
        const hint = 'cancellation_policy_review_may_be_required';
        const malformed = [false, null, 'true', 1].map(value => ({
            ...offer, reduced_date_proposal: { [hint]: value },
        }));
        const tokenlessHint = { [hint]: true };
        const misplaced = [
            { ...offer, [hint]: true },
            { ...offer, status: 'PENDING', reduced_date_proposal: tokenlessHint },
            { ...offer, reduced_date_proposal: { ...tokenlessHint, terms_version: 'not-a-list-field' } },
            { ...offer, reduced_date_proposal: { cancellation_policy_consent_required: true,
                terms_version: 'detail-only', cancellation_compensation: policy } },
        ];
        const badRows = [...malformed, ...misplaced];
        const calls = serve(...badRows.map(row => ({ results: [row] })));
        for (const _ of badRows) {
            await expect(fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT' })).rejects.toThrow('could not be verified');
        }
        expect(calls).toHaveLength(badRows.length);
    });

    it.each([
        ['token', tokens[0]],
        ['cancellation_agreement_token', tokens[0]],
        ['cancellation_compensation', policy],
        ['terms_version', 'unhinted-private-digest'],
    ] as const)('rejects a detail-only %s even on an unhinted nested list proposal', async (field, value) => {
        const calls = serve({ results: [{
            id: 9, status: 'ACCEPTED_AWAITING_PAYMENT',
            reduced_date_proposal: { version: 'legacy-proposal', occurrence_ids: dates[9], [field]: value },
        }] });
        await expect(fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT' }))
            .rejects.toThrow('The cancellation terms could not be verified. Refresh and review them again.');
        expect(calls).toHaveLength(1);
    });

    it('does not return a signed review from a prior session if login changes while decoding JSON', async () => {
        let generation = 1;
        let finish!: (value: unknown) => void;
        let started!: () => void;
        const decoding = new Promise<void>(resolve => { started = resolve; });
        const response = json({});
        vi.spyOn(response, 'json').mockImplementation(() => {
            started();
            return new Promise(resolve => { finish = resolve; });
        });
        configureApi({ baseURL: base, getToken: () => 'synthetic-user-auth', getSessionGeneration: () => generation,
            fetchImpl: vi.fn(async () => response) as typeof fetch });
        const request = getPillsCancellationReview(81, [9]);
        await decoding;
        generation += 1;
        finish({ cancellation_agreement: ready });
        await expect(request).rejects.toThrow('Booking review is no longer current.');
    });
});
