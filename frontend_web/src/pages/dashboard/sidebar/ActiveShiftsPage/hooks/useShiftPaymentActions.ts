import { useState, useCallback, useEffect, useRef } from 'react';
import { chargeShiftFulfillment, previewShiftFulfillment, resumeFulfillmentCheckout, expireFulfillmentCheckout, payShiftWithPills, getPillsCancellationReview, postedBookingSelection, type CancellationAgreementReview, type FulfillmentFeePreview, type Shift } from '@chemisttasker/shared-core';

type PaymentContext = { key: string; generation: number; pillsReviewRequired: Set<string> };
type Selection = { shift: Shift; offerIds: number[]; context: PaymentContext; quote?: FulfillmentFeePreview;
    payment: ReturnType<typeof postedBookingSelection>; channel: 'card' | 'pills'; reviewRequired: boolean;
    cancellationAgreement?: CancellationAgreementReview | null };
type Conflict = Selection & { checkoutId: string };
const stableGeneration = () => 0;
const cancellationReviewError = (code: unknown) =>
    code === 'cancellation_agreement_required' || code === 'cancellation_terms_changed'
    || code === 'worker_cancellation_review_required';
const pillsSelectionKey = ({ shift, offerIds, payment }: Pick<Selection, 'shift' | 'offerIds' | 'payment'>) =>
    JSON.stringify([shift.id, [...offerIds].sort((a, b) => a - b).map(id => [id,
        payment.occurrenceIds?.[id] ? [...payment.occurrenceIds[id]].sort() : null])]);

export function useShiftPaymentActions(loadShifts: () => Promise<void>, showSnackbar: (message: string) => void,
    scopeKey = '', getGeneration = stableGeneration) {
    const contextRef = useRef<PaymentContext | null>(null);
    if (contextRef.current?.key !== scopeKey) contextRef.current = {
        key: scopeKey, generation: getGeneration(), pillsReviewRequired: new Set(),
    };
    const context = contextRef.current;
    const busyRef = useRef<PaymentContext | null>(null);
    const [conflict, setCheckoutConflict] = useState<Conflict | null>(null);
    const [pending, setPending] = useState<Selection | null>(null);
    const [checkoutRecovering, setCheckoutRecovering] = useState(false);
    const [confirmingBooking, setConfirmingBooking] = useState(false);
    const [pillPayingShiftId, setPillPayingShiftId] = useState<number | null>(null);
    const [paymentSlotSelection, setPaymentSlotSelection] = useState<Record<number, number[]>>({});
    useEffect(() => {
        // Discard completions and review dialogs from a previous account or pharmacy.
        if (!contextRef.current) contextRef.current = { key: scopeKey, generation: getGeneration(), pillsReviewRequired: new Set() };
        const mountedContext = contextRef.current;
        setCheckoutConflict(null);
        setPending(null);
        setCheckoutRecovering(false);
        setConfirmingBooking(false);
        setPillPayingShiftId(null);
        setPaymentSlotSelection({});
        return () => { if (contextRef.current === mountedContext) contextRef.current = null; };
    }, [scopeKey, getGeneration]);

    const isCurrent = useCallback((ctx: PaymentContext) =>
        contextRef.current === ctx && getGeneration() === ctx.generation, [getGeneration]);
    const checkoutConflict = conflict && isCurrent(conflict.context) ? conflict : null;
    const bookingConfirmation = pending && isCurrent(pending.context) ? pending : null;
    const currentReview = useRef(bookingConfirmation);
    currentReview.current = bookingConfirmation;

    const reviewPayment = useCallback(async (request: Selection) => {
        if (!isCurrent(request.context)) return;
        const { shift, offerIds, payment, channel, reviewRequired } = request;
        try {
            const quote = channel === 'card' ? await previewShiftFulfillment(shift.id, {
                offerIds, occurrenceIds: payment.occurrenceIds,
            }) : undefined;
            const cancellationAgreement = channel === 'pills'
                ? await getPillsCancellationReview(shift.id, offerIds, payment.occurrenceIds)
                : quote?.cancellationAgreement;
            if (!isCurrent(request.context)) return;
            if (reviewRequired && !cancellationAgreement) {
                showSnackbar('The cancellation policy could not be verified. Refresh and review the booking again.');
                return;
            }
            setPending({ ...request, quote, cancellationAgreement });
        } catch (err: any) {
            if (isCurrent(request.context)) showSnackbar(err?.message || 'The booking fee could not be reviewed.');
        }
    }, [isCurrent, showSnackbar]);

    const payWithPills = useCallback(async (request: Selection,
        consent?: { cancellationPolicyAccepted: true; cancellationAgreementToken: string }) => {
        const { shift, offerIds, payment, context: ctx } = request;
        if (!isCurrent(ctx)) return;
        setPillPayingShiftId(shift.id);
        try {
            const res = consent ? await payShiftWithPills(shift.id, offerIds, payment.occurrenceIds, consent)
                : await payShiftWithPills(shift.id, offerIds, payment.occurrenceIds);
            if (!isCurrent(ctx)) return;
            showSnackbar(res?.detail || 'Shift paid with pills.');
            await loadShifts();
        } catch (err: any) {
            if (!isCurrent(ctx)) return;
            const data = err?.response?.data ?? err?.payload;
            if (cancellationReviewError(data?.code)) {
                ctx.pillsReviewRequired.add(pillsSelectionKey(request));
                showSnackbar('The cancellation policy or its acceptance changed. Review it and confirm again.');
                await reviewPayment({ ...request, reviewRequired: true });
                return;
            }
            const detail = Array.isArray(data?.detail) ? data.detail[0] : data?.detail;
            const message = data?.code === 'insufficient_pills'
                ? `Not enough pills. You have ${data?.balance ?? 0}; this shift needs ${data?.required ?? 'more'} pills.`
                : detail || err?.message || 'Failed to pay with pills.';
            showSnackbar(message);
        } finally {
            if (isCurrent(ctx)) setPillPayingShiftId(null);
        }
    }, [isCurrent, loadShifts, reviewPayment, showSnackbar]);

    // The server remains authoritative for eligibility, quotas, exact dates and
    // the first committed booking. No browser result bypasses these checks.
    const submitCardPayment = useCallback(async (request: Selection,
        consent?: { cancellationPolicyAccepted: true; cancellationAgreementToken: string }) => {
        const { shift, offerIds, context: ctx, quote, payment } = request;
        if (!isCurrent(ctx)) return;
        try {
            const res = await chargeShiftFulfillment(shift.id, {
                offerIds, ...payment,
                ...(quote ? { quotedAmountCents: quote.amountCents, confirmationMethod: quote.confirmationMethod ?? undefined } : {}),
                ...consent,
                ...(quote?.bookingAgreement
                    ? { acceptBookingAgreement: true as const, bookingAgreementToken: quote.bookingAgreement.token } : {}),
            });
            if (!isCurrent(ctx)) return;
            if (res?.url) {
                window.location.href = res.url;
            } else if (res?.free) {
                showSnackbar(res?.message || 'Booking confirmed without a ChemistTasker fee.');
                await loadShifts();
            } else {
                showSnackbar('Payment session was not returned.');
            }
        } catch (err: any) {
            if (!isCurrent(ctx)) return;
            const data = err?.response?.data ?? err?.payload;
            if (err?.status === 409 && data?.checkout_id) {
                setCheckoutConflict({ ...request, checkoutId: data.checkout_id });
            } else if (data?.code === 'booking_fee_changed' || data?.code === 'booking_agreement_required'
                || data?.code === 'booking_agreement_inapplicable') {
                showSnackbar(data.code === 'booking_fee_changed' ? 'The booking fee changed. Review it and confirm again.'
                    : 'Please review the current booking terms and confirm again.');
                await reviewPayment(request);
            } else if (cancellationReviewError(data?.code)) {
                showSnackbar('The cancellation policy or its acceptance changed. Review it and confirm again.');
                await reviewPayment({ ...request, reviewRequired: true });
            } else {
                showSnackbar(err?.message || 'Failed to initiate payment.');
            }
        }
    }, [isCurrent, loadShifts, showSnackbar, reviewPayment]);

    const beginPayment = useCallback(async (channel: Selection['channel'], shift: Shift, offerIds: number[] = []) => {
        const ctx = context;
        if (!ctx || !isCurrent(ctx) || busyRef.current === ctx || !offerIds.length) return;
        const payment = postedBookingSelection(shift, offerIds);
        if (payment.mixed || (channel === 'pills' && payment.confirmationMethod)) return;
        const reviewRequired = Boolean(shift.paymentOptions?.some(option =>
            offerIds.includes(option.offerId) && option.cancellationAgreementReviewRequired === true))
            || (channel === 'pills' && ctx.pillsReviewRequired.has(pillsSelectionKey({ shift, offerIds, payment })));
        const request = { shift, offerIds: [...offerIds], context: ctx, channel, payment, reviewRequired };
        if (channel === 'card' && payment.confirmationMethod && !reviewRequired) {
            setPending(request);
            return;
        }
        busyRef.current = ctx;
        try {
            if (channel === 'pills' && !reviewRequired) await payWithPills(request);
            else await reviewPayment(request);
        }
        finally { if (busyRef.current === ctx) busyRef.current = null; }
    }, [context, isCurrent, payWithPills, reviewPayment]);
    const handlePayWithStripe = (shift: Shift, ids?: number[]) => beginPayment('card', shift, ids);
    const handlePayWithPills = (shift: Shift, ids?: number[]) => beginPayment('pills', shift, ids);

    const confirmBooking = useCallback(async (accepted?: boolean) => {
        if (!bookingConfirmation || currentReview.current !== bookingConfirmation || !isCurrent(bookingConfirmation.context)) return;
        const agreement = bookingConfirmation.cancellationAgreement;
        if (agreement?.status === 'worker_review_required'
            || (bookingConfirmation.reviewRequired && agreement?.status !== 'ready')
            || ((agreement?.status === 'ready' || bookingConfirmation.quote?.bookingAgreement) && accepted !== true)) return;
        const consent = agreement?.status === 'ready' && accepted === true
            ? { cancellationPolicyAccepted: true as const, cancellationAgreementToken: agreement.token } : undefined;
        const ctx = bookingConfirmation.context;
        if (busyRef.current === ctx) return;
        busyRef.current = ctx;
        currentReview.current = null;
        setConfirmingBooking(true);
        try {
            if (bookingConfirmation.channel === 'pills') await payWithPills(bookingConfirmation, consent);
            else await submitCardPayment(bookingConfirmation, consent);
        }
        finally {
            if (currentReview.current === bookingConfirmation) currentReview.current = null;
            if (busyRef.current === ctx) busyRef.current = null;
            if (isCurrent(ctx)) {
                setConfirmingBooking(false);
                setPending(current => current === bookingConfirmation ? null : current);
            }
        }
    }, [bookingConfirmation, isCurrent, payWithPills, submitCardPayment]);
    const cancelBookingConfirmation = useCallback(() => {
        if (!contextRef.current || busyRef.current !== contextRef.current) {
            currentReview.current = null;
            setPending(null);
        }
    }, []);

    const recoverCheckout = useCallback(async (action: 'resume' | 'expire') => {
        if (!checkoutConflict || !isCurrent(checkoutConflict.context)) return;
        const ctx = checkoutConflict.context;
        if (busyRef.current === ctx) return;
        busyRef.current = ctx;
        setCheckoutRecovering(true);
        try {
            const { shift, checkoutId } = checkoutConflict;
            if (action === 'resume') {
                const result = await resumeFulfillmentCheckout(shift.id, checkoutId);
                if (isCurrent(ctx)) window.location.href = result.url;
            } else {
                await expireFulfillmentCheckout(shift.id, checkoutId);
                if (!isCurrent(ctx)) return;
                setCheckoutConflict(null);
                // A no-fee path still requires the explicit confirmation step.
                if (checkoutConflict.payment.confirmationMethod && !checkoutConflict.reviewRequired
                    && !checkoutConflict.cancellationAgreement && !checkoutConflict.quote?.bookingAgreement) setPending(checkoutConflict);
                else await reviewPayment(checkoutConflict);
            }
        } catch (err: any) {
            if (isCurrent(ctx)) showSnackbar(err?.message || 'Checkout recovery could not be confirmed.');
        } finally {
            if (busyRef.current === ctx) busyRef.current = null;
            if (isCurrent(ctx)) setCheckoutRecovering(false);
        }
    }, [checkoutConflict, isCurrent, reviewPayment, showSnackbar]);

    return { checkoutConflict, setCheckoutConflict, checkoutRecovering, recoverCheckout,
        bookingConfirmation, confirmingBooking, confirmBooking, cancelBookingConfirmation,
        paymentSessionChanged: Boolean(context && context.generation !== getGeneration()),
        pillPayingShiftId, paymentSlotSelection, setPaymentSlotSelection, handlePayWithPills, handlePayWithStripe };
}
