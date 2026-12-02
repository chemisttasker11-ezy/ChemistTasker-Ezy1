import type { BookingCancellationPolicyVersions, BookingOccurrenceSelection } from '../../types';
import type { Collection } from '../../contracts/common';
import type { PillBalanceApi, PillRewardRuleApi, PillReferralCodeApi, PillLedgerEntryApi, PillReferralEventApi } from '../../types';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi } from '../../transport/application';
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
export async function payShiftWithPills(shiftId: number | string, offerIds: number[] = [], occurrenceIds?: BookingOccurrenceSelection,
    cancellationPolicyVersions?: BookingCancellationPolicyVersions) {
    return fetchApi<PillShiftPaymentResponse>('/pill-rewards/pay-shift/', {
        method: 'POST',
        body: JSON.stringify({
            shift_id: shiftId,
            ...(offerIds.length ? { offer_ids: offerIds } : {}),
            ...(occurrenceIds ? { occurrence_ids: occurrenceIds } : {}),
            ...(cancellationPolicyVersions ? { cancellation_policy_versions: cancellationPolicyVersions } : {}),
        }),
    });
}
