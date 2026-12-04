/** Domain-owned operations extracted from the established shared API. */
import { fetchApi, getSessionGeneration } from '../../transport/application';
import { cancellationAgreementConsentBody, readCancellationAgreementEnvelope } from '../../contracts/bookingCancellationAgreement';
import type { BookingConfirmationMethod, BookingOccurrenceSelection, CancellationAgreementConsent, CancellationAgreementReview } from '../../types';
export interface BillingSubscriptionSnapshot {
    exists?: boolean;
    active: boolean;
    status: string;
    staffCount: number;
    extraSeatCount: number;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    currentPeriodEnd?: string | null;
    accountName?: string;
    paymentOverdue?: boolean;
    graceUntil?: string | null;
    extraSeatGraceUntil?: string | null;
    renewalPayments?: Array<{ component: 'base' | 'extra_seats'; graceUntil: string; paymentUrl: string | null }>;
    cancellation?: Partial<Record<'base' | 'extra_seats', { subscriptionId: string; scheduled: boolean; endsAt: string | null; pendingRequestKey?: string }>>;
}
export type SubscriptionCancellationScope = 'subscription' | 'extra_seats';
export interface SubscriptionCancellationPreview {
    token: string;
    components: Array<{ component: 'base' | 'extra_seats'; subscriptionId: string; endsAt: string | null; ended: boolean; scheduled: boolean }>;
    pendingRequest?: { requestKey: string; scope: SubscriptionCancellationScope; previewToken: string };
}
export interface SubscriptionCancellationResult {
    requestKey: string;
    status: 'pending' | 'blocked' | 'confirmed';
    message: string;
    components: Array<{ component: 'base' | 'extra_seats'; state: 'pending' | 'blocked' | 'confirmed'; endsAt: string | null }>;
}
export function previewSubscriptionCancellation(pharmacyId?: number | string) {
    return fetchApi<SubscriptionCancellationPreview>(`/billing/subscription/cancellation/${pharmacyId != null ? `?pharmacy_id=${encodeURIComponent(String(pharmacyId))}` : ''}`);
}
export function cancelSubscriptionRenewal(payload: {
    scope: SubscriptionCancellationScope; requestKey: string; previewToken: string; pharmacyId?: number | string;
}) {
    return fetchApi<SubscriptionCancellationResult>('/billing/subscription/cancellation/', { method: 'POST',
        body: JSON.stringify({ scope: payload.scope, request_key: payload.requestKey, preview_token: payload.previewToken,
            confirmed: true, ...(payload.pharmacyId != null ? { pharmacy_id: payload.pharmacyId } : {}) }) });
}
export interface BillingCheckoutResponse { url?: string; message?: string; subscription_id?: string; }
export function createSubscriptionCheckout(payload: {
    staffCount: number;
    paymentMethod: 'card' | 'invoice';
    pharmacyId?: number | string;
    platform?: 'web' | 'mobile';
}) {
    return fetchApi<BillingCheckoutResponse>('/billing/subscribe/', {
        method: 'POST',
        body: JSON.stringify({
            staff_count: payload.staffCount,
            payment_method: payload.paymentMethod,
            ...(payload.pharmacyId != null ? { pharmacy_id: payload.pharmacyId } : {}),
            ...(payload.platform ? { platform: payload.platform } : {}),
        })
    });
}
export function getCurrentSubscription(pharmacyId?: number | string) {
    const query = pharmacyId ? `?pharmacy_id=${pharmacyId}` : '';
    return fetchApi<BillingSubscriptionSnapshot>(`/billing/subscription/${query}`);
}
export function updateSubscriptionSeats(payload: {
    staffCount: number;
    pharmacyId?: number | string;
    platform?: 'web' | 'mobile';
}) {
    return fetchApi<BillingCheckoutResponse>('/billing/subscription/seats/', {
        method: 'POST',
        body: JSON.stringify({
            staff_count: payload.staffCount,
            ...(payload.pharmacyId != null ? { pharmacy_id: payload.pharmacyId } : {}),
            ...(payload.platform ? { platform: payload.platform } : {}),
        })
    });
}
type BookingAgreementConsent = { acceptBookingAgreement: true; bookingAgreementToken: string };
type BookingAgreementDocument = { version: string; text: string };
type BookingAgreementReview = {
    token: string;
    documents: { bookingPayment: BookingAgreementDocument; cancellation: BookingAgreementDocument };
};
const bookingAgreementError = () => new Error('The booking terms could not be verified. Refresh and review the booking again.');
const exactValue = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value === value.trim();
function readBookingAgreement(value: unknown): BookingAgreementReview {
    const review = value as { token?: unknown; documents?: { booking_payment?: unknown; cancellation?: unknown } } | undefined;
    const readDocument = (doc: unknown) => {
        const row = doc as Partial<BookingAgreementDocument> | undefined;
        if (!exactValue(row?.version) || typeof row?.text !== 'string' || !row.text.trim()) throw bookingAgreementError();
        return { version: row.version, text: row.text };
    };
    if (!exactValue(review?.token)) throw bookingAgreementError();
    return { token: review.token, documents: {
        bookingPayment: readDocument(review.documents?.booking_payment),
        cancellation: readDocument(review.documents?.cancellation),
    } };
}
export function chargeShiftFulfillment(shiftId: number | string, payload?: {
    offerIds?: number[];
    occurrenceIds?: BookingOccurrenceSelection;
    confirmationMethod?: BookingConfirmationMethod;
    quotedAmountCents?: number;
    platform?: 'mobile' | 'web';
} & Partial<CancellationAgreementConsent & BookingAgreementConsent>) {
    const cancellation = cancellationAgreementConsentBody(payload);
    const hasBookingConsent = payload?.acceptBookingAgreement !== undefined || payload?.bookingAgreementToken !== undefined;
    if (hasBookingConsent && (payload?.acceptBookingAgreement !== true || !exactValue(payload.bookingAgreementToken)
        || cancellation.cancellation_agreement_token === payload.bookingAgreementToken || !Number.isSafeInteger(payload.quotedAmountCents)
        || (payload.quotedAmountCents ?? 0) <= 0 || payload.confirmationMethod)) throw bookingAgreementError();
    // The backend requires an explicit offer selection via offer_ids.
    return fetchApi<{ url?: string; free?: boolean; message?: string; checkoutId?: string }>(`/billing/charge-fulfillment/${shiftId}/`, {
        method: 'POST',
        ...(payload ? { body: JSON.stringify({
            ...(payload.offerIds?.length ? { offer_ids: payload.offerIds } : {}),
            ...(payload.occurrenceIds ? { occurrence_ids: payload.occurrenceIds } : {}),
            ...(payload.confirmationMethod ? { confirmation_method: payload.confirmationMethod } : {}),
            ...(payload.quotedAmountCents != null ? { quoted_amount_cents: payload.quotedAmountCents } : {}),
            ...(payload.platform ? { platform: payload.platform } : {}),
            ...cancellation,
            ...(hasBookingConsent ? { accept_booking_agreement: true, booking_agreement_token: payload?.bookingAgreementToken } : {}),
        }) } : {})
    });
}
export interface FulfillmentFeePreview {
    free: boolean;
    currency: 'AUD';
    amountCents: number;
    confirmationMethod: BookingConfirmationMethod | null;
    dueAt?: string | null;
    cancellationAgreement?: CancellationAgreementReview | null;
    bookingAgreement?: BookingAgreementReview;
}
export interface ShiftPostingFeePreview {
    currency: 'AUD';
    priceBasis: 'per_worker_days' | 'per_accepted_offer' | 'waived';
    amountCents: number;
    selectedDayCount: number;
    trialDaysRemaining: number;
    trialCoveredDays: number;
    lines: string[];
}
export async function previewShiftPostingFee(pharmacyId: number | string, payload: {
    employmentType: string; dates: string[]; editingShiftId?: number | string | null;
}): Promise<ShiftPostingFeePreview> {
    const result = await fetchApi<{ currency: string; price_basis: ShiftPostingFeePreview['priceBasis']; amount_cents: number;
        selected_day_count: number; trial_days_remaining: number; trial_covered_days: number; lines: string[] }>(
        `/billing/posting-fee-preview/${pharmacyId}/`, { method: 'POST', body: JSON.stringify({
            employment_type: payload.employmentType, dates: payload.dates,
            ...(payload.editingShiftId != null ? { editing_shift_id: payload.editingShiftId } : {}),
        }) });
    if (!result || result.currency !== 'AUD' || !['per_worker_days', 'per_accepted_offer', 'waived'].includes(result.price_basis)
            || [result.amount_cents, result.selected_day_count, result.trial_days_remaining, result.trial_covered_days]
                .some(value => !Number.isSafeInteger(value) || value < 0)
            || !Array.isArray(result.lines) || !result.lines.length || result.lines.some(line => typeof line !== 'string' || !line)) {
        throw new Error('The posting fee estimate could not be verified. Retry before posting.');
    }
    return { currency: 'AUD', priceBasis: result.price_basis, amountCents: result.amount_cents,
        selectedDayCount: result.selected_day_count, trialDaysRemaining: result.trial_days_remaining,
        trialCoveredDays: result.trial_covered_days, lines: result.lines };
}
/** Read the server's fee without reserving work, consuming trial days or charging. */
export async function previewShiftFulfillment(shiftId: number | string, payload: {
    offerIds: number[]; occurrenceIds?: BookingOccurrenceSelection;
}): Promise<FulfillmentFeePreview> {
    const generation = getSessionGeneration();
    const result = await fetchApi<{ free: boolean; currency: string; amount_cents: number;
        confirmation_method: BookingConfirmationMethod | null; due_at?: string | null; booking_agreement?: unknown }>(`/billing/charge-fulfillment/${shiftId}/preview/`, {
        method: 'POST', cache: 'no-store', body: JSON.stringify({ offer_ids: payload.offerIds,
            ...(payload.occurrenceIds ? { occurrence_ids: payload.occurrenceIds } : {}) }),
    });
    if (!result || result.currency !== 'AUD' || typeof result.free !== 'boolean'
            || !Number.isSafeInteger(result.amount_cents) || result.amount_cents < 0
            || (result.free ? result.amount_cents !== 0 : result.amount_cents === 0)
            || (result.confirmation_method != null && !['trial', 'own_staff', 'pre_live', 'suspension_repost', 'covered_days', 'posting_purchase', 'internal_recruitment'].includes(result.confirmation_method))
            || (!result.free && result.confirmation_method != null)) {
        throw new Error('The booking fee could not be verified. Refresh and review the booking again.');
    }
    const cancellationAgreement = readCancellationAgreementEnvelope(result);
    const advertisedBookingAgreement = Object.prototype.hasOwnProperty.call(result, 'booking_agreement');
    if (advertisedBookingAgreement && (result.free || (cancellationAgreement !== undefined
        && cancellationAgreement?.status !== 'ready'))) throw bookingAgreementError();
    const bookingAgreement = advertisedBookingAgreement ? readBookingAgreement(result.booking_agreement) : undefined;
    if (bookingAgreement && cancellationAgreement?.status === 'ready'
        && bookingAgreement.token === cancellationAgreement.token) throw bookingAgreementError();
    if ((cancellationAgreement !== undefined || bookingAgreement) && generation !== getSessionGeneration()) {
        throw new Error('Booking review is no longer current.');
    }
    return { free: result.free, currency: 'AUD', amountCents: result.amount_cents,
        confirmationMethod: result.confirmation_method ?? null,
        ...(cancellationAgreement !== undefined ? { cancellationAgreement } : {}),
        ...(bookingAgreement ? { bookingAgreement } : {}),
        ...(result.due_at !== undefined ? { dueAt: typeof result.due_at === 'string' ? result.due_at : null } : {}) };
}
/** Explicit recovery actions preserve the server's original provider request. */
export function resumeFulfillmentCheckout(shiftId: number | string, checkoutId: string) {
    return fetchApi<{ url: string; checkoutId: string }>(`/billing/charge-fulfillment/${shiftId}/checkouts/${encodeURIComponent(checkoutId)}/resume/`, { method: 'POST' });
}
export function expireFulfillmentCheckout(shiftId: number | string, checkoutId: string) {
    return fetchApi<{ status: string; checkoutId: string }>(`/billing/charge-fulfillment/${shiftId}/checkouts/${encodeURIComponent(checkoutId)}/expire/`, { method: 'POST' });
}
/** Read-only reconciliation of the exact persisted checkout after a provider return. */
export function getFulfillmentCheckoutStatus(shiftId: number | string, checkoutId: string) {
    return fetchApi<{ status: 'pending' | 'booked' | 'expired' | 'refunded' | 'reconciliation'; message: string }>(
        `/billing/charge-fulfillment/${shiftId}/checkouts/${encodeURIComponent(checkoutId)}/status/`,
    );
}
export function chargeShiftPenalty(shiftId: number | string, payload: {
    hours: number;
}) {
    return fetchApi(`/billing/charge-penalty/${shiftId}/`, {
        method: 'POST',
        body: JSON.stringify({ hours: payload.hours })
    });
}
