import type { BookingOccurrenceSelection, CancellationAgreementConsent, CancellationAgreementReview } from '../../types';
import type { Collection } from '../../contracts/common';
import type { PillBalanceApi, PillRewardRuleApi, PillReferralCodeApi, PillLedgerEntryApi, PillReferralEventApi } from '../../types';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi, getSessionGeneration } from '../../transport/application';
import { cancellationAgreementConsentBody, readCancellationAgreementEnvelope } from '../../contracts/bookingCancellationAgreement';
import { buildQuery } from '../../utils/serialization';
export async function fetchPillBalanceService() {
    return fetchApi<PillBalanceApi>('/pill-rewards/balance/');
}
export async function fetchPillRewardRulesService() {
    return fetchApi<Collection<PillRewardRuleApi>>('/pill-rewards/rules/');
}
export async function fetchPillReferralCodeService() {
    return fetchApi<PillReferralCodeApi>('/pill-rewards/referral-code/');
}
export async function fetchPillHistoryService(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi<Collection<PillLedgerEntryApi>>(`/pill-rewards/history/${query}`);
}
export async function fetchPillReferralsService(params?: Record<string, unknown>) {
    const query = buildQuery(params);
    return fetchApi<Collection<PillReferralEventApi>>(`/pill-rewards/referrals/${query}`);
}
export interface PillReferralCreated { id?: number; referral_code?: string; }
export async function createFriendPillReferralService(payload: Record<string, unknown>) {
    return fetchApi<PillReferralCreated>('/pill-rewards/refer-friend/', {
        method: 'POST',
        body: payload,
    });
}
export async function createShiftPillReferralService(payload: Record<string, unknown>) {
    return fetchApi<PillReferralCreated>('/pill-rewards/refer-shift/', {
        method: 'POST',
        body: payload,
    });
}
export async function claimPillReferralService(payload: Record<string, unknown>) {
    return fetchApi('/pill-rewards/claim/', {
        method: 'POST',
        body: payload,
    });
}

/** Canonical shift settlement with pills; server alone decides the charge and balance. */
export interface PillShiftPaymentResponse { detail?: string; code?: string; balance?: number; required?: number; }
/** Read the exact selection without changing balance, confirming work, or asking for a card payment. */
export async function getPillsCancellationReview(
    shiftId: number | string, offerIds: number[], occurrenceIds?: BookingOccurrenceSelection,
): Promise<CancellationAgreementReview | null> {
    if (!offerIds.length || offerIds.some(id => !Number.isSafeInteger(id) || id <= 0)
        || new Set(offerIds).size !== offerIds.length) {
        throw new Error('Select the offers you want to review.');
    }
    const generation = getSessionGeneration();
    const response = await fetchApi('/pill-rewards/pay-shift/cancellation-review/', {
        method: 'POST', cache: 'no-store',
        body: JSON.stringify({ shift_id: shiftId, offer_ids: offerIds,
            ...(occurrenceIds ? { occurrence_ids: occurrenceIds } : {}) }),
    });
    if (generation !== getSessionGeneration()) throw new Error('Booking review is no longer current.');
    const review = readCancellationAgreementEnvelope(response);
    if (review === undefined) throw new Error('The cancellation terms could not be verified. Refresh and review them again.');
    return review;
}
export async function payShiftWithPills(
    shiftId: number | string, offerIds: number[] = [], occurrenceIds?: BookingOccurrenceSelection,
    consent?: CancellationAgreementConsent,
) {
    return fetchApi<PillShiftPaymentResponse>('/pill-rewards/pay-shift/', {
        method: 'POST',
        body: JSON.stringify({
            shift_id: shiftId,
            ...(offerIds.length ? { offer_ids: offerIds } : {}),
            ...(occurrenceIds ? { occurrence_ids: occurrenceIds } : {}),
            ...cancellationAgreementConsentBody(consent),
        }),
    });
}
