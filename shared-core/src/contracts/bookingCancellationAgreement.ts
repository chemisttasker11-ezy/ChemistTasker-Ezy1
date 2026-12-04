import type {
    CancellationAgreementConsent, CancellationAgreementReview, CancellationCompensationApi, ShiftOfferApi,
    WorkerCancellationAgreementConsent,
} from '../types';

const reviewError = () => new Error('The cancellation terms could not be verified. Refresh and review them again.');
const record = (value: unknown): Record<string, unknown> | null =>
    value != null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const has = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const exactText = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.trim() === value;
const percent = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
const noticeHours = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

function readPolicy(value: unknown): CancellationCompensationApi {
    const policy = record(value);
    if (!policy || !exactText(policy.policy_version) || !Array.isArray(policy.notice_bands)
        || !policy.notice_bands.length || !percent(policy.before_start_percent)
        || !percent(policy.at_or_after_start_percent)) throw reviewError();
    let previous = Infinity;
    const notice_bands = policy.notice_bands.map(value => {
        const band = record(value);
        if (!band || !noticeHours(band.minimum_notice_hours) || band.minimum_notice_hours >= previous
            || !percent(band.percent)) throw reviewError();
        previous = band.minimum_notice_hours;
        return { minimum_notice_hours: band.minimum_notice_hours, percent: band.percent };
    });
    return {
        policy_version: policy.policy_version, notice_bands,
        before_start_percent: policy.before_start_percent, at_or_after_start_percent: policy.at_or_after_start_percent,
    };
}

/** Missing is legacy/off; a present null is an explicitly exempt selection. */
export function readCancellationAgreementEnvelope(response: unknown): CancellationAgreementReview | null | undefined {
    const envelope = record(response);
    if (!envelope) throw reviewError();
    if (!has(envelope, 'cancellation_agreement')) return undefined;
    if (envelope.cancellation_agreement === null) return null;
    const review = record(envelope.cancellation_agreement);
    if (!review) throw reviewError();
    const wire = readPolicy(review.policy);
    const policy = {
        policyVersion: wire.policy_version,
        noticeBands: wire.notice_bands.map(row => ({ minimumNoticeHours: row.minimum_notice_hours, percent: row.percent })),
        beforeStartPercent: wire.before_start_percent,
        atOrAfterStartPercent: wire.at_or_after_start_percent,
    };
    if (review.status === 'ready' && exactText(review.token)) return { status: 'ready', policy, token: review.token };
    if (review.status === 'worker_review_required' && !has(review, 'token')) return { status: 'worker_review_required', policy };
    throw reviewError();
}

/** Keep compatibility body unchanged unless both distinct tender fields were explicitly supplied. */
export function cancellationAgreementConsentBody(consent?: Partial<CancellationAgreementConsent>) {
    if (consent === null) throw reviewError();
    const accepted = consent?.cancellationPolicyAccepted;
    const token = consent?.cancellationAgreementToken;
    if (accepted === undefined && token === undefined) return {};
    if (accepted !== true || !exactText(token)) throw reviewError();
    return { cancellation_policy_accepted: true as const, cancellation_agreement_token: token };
}

export function workerCancellationConsentBody(consent?: Partial<WorkerCancellationAgreementConsent>) {
    if (consent === null) throw reviewError();
    if (consent?.cancellationPolicyAccepted === undefined) return {};
    if (consent.cancellationPolicyAccepted !== true || !exactText(consent.termsVersion)) throw reviewError();
    return { cancellation_policy_accepted: true as const, terms_version: consent.termsVersion };
}

/** Worker descriptors never contain the manager's token. Only validate new advertised review. */
function reviewedWorkerRow<T>(original: T): T {
    const row = record(original);
    if (!row) return original;
    if (has(row, 'cancellation_agreement_token')) throw reviewError();
    if (!has(row, 'cancellation_policy_consent_required')) return original;
    if (row.cancellation_policy_consent_required !== true || !exactText(row.terms_version)
        || has(row, 'token')) throw reviewError();
    return { ...row, cancellation_compensation: readPolicy(row.cancellation_compensation) } as T;
}

export function reviewedShiftOffer(offer: ShiftOfferApi, source: 'list' | 'detail'): ShiftOfferApi {
    if (!offer) return offer;
    const reduced = record(offer.reduced_date_proposal);
    const hasHint = reduced && has(reduced, 'cancellation_policy_review_may_be_required');
    if (has(offer, 'cancellation_policy_review_may_be_required')
        || (hasHint && (source !== 'list' || offer.status !== 'ACCEPTED_AWAITING_PAYMENT'
            || reduced.cancellation_policy_review_may_be_required !== true))) {
        throw reviewError();
    }
    // The list allows the hint, not a token or any part of the detailed consent;
    // this applies equally to rows where the hint is absent.
    if (source === 'list' && reduced && [
        'token', 'cancellation_agreement_token', 'terms_version',
        'cancellation_compensation', 'cancellation_policy_consent_required',
    ].some(field => has(reduced, field))) {
        throw reviewError();
    }
    const preview = reviewedWorkerRow(offer.engagement_terms_preview);
    const proposal = reviewedWorkerRow(offer.reduced_date_proposal);
    if (preview === offer.engagement_terms_preview && proposal === offer.reduced_date_proposal) return offer;
    return {
        ...offer,
        ...(preview !== offer.engagement_terms_preview ? { engagement_terms_preview: preview } : {}),
        ...(proposal !== offer.reduced_date_proposal ? { reduced_date_proposal: proposal } : {}),
    };
}

export function requireValidCancellationReviewOption(option: unknown): void {
    const row = record(option);
    if (row && (has(row, 'cancellation_agreement_token') || (has(row, 'cancellation_agreement_review_required')
        && (row.cancellation_agreement_review_required !== true || has(row, 'token'))))) {
        throw reviewError();
    }
}
