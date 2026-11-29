import { useState, useCallback, useEffect, useRef } from 'react';
import { chargeShiftFulfillment, previewShiftFulfillment, resumeFulfillmentCheckout, expireFulfillmentCheckout, payShiftWithPills, postedBookingSelection, type FulfillmentFeePreview, type Shift } from '@chemisttasker/shared-core';

type PaymentContext = { key: string };
type Selection = { shift: Shift; offerIds: number[]; context: PaymentContext; quote?: FulfillmentFeePreview };
type Conflict = Selection & { checkoutId: string };

export function useShiftPaymentActions(loadShifts: () => Promise<void>, showSnackbar: (message: string) => void, scopeKey = '') {
    const contextRef = useRef<PaymentContext | null>({ key: scopeKey });
    if (contextRef.current?.key !== scopeKey) contextRef.current = { key: scopeKey };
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
        if (!contextRef.current) contextRef.current = { key: scopeKey };
        const mountedContext = contextRef.current;
        setCheckoutConflict(null);
        setPending(null);
        setCheckoutRecovering(false);
        setConfirmingBooking(false);
        setPillPayingShiftId(null);
        setPaymentSlotSelection({});
        return () => { if (contextRef.current === mountedContext) contextRef.current = null; };
    }, [scopeKey]);

    const isCurrent = useCallback((ctx: PaymentContext) => contextRef.current === ctx, []);
    const checkoutConflict = conflict?.context === context ? conflict : null;
    const bookingConfirmation = pending?.context === context ? pending : null;

    const handlePayWithPills = useCallback(async (shift: Shift, offerIds: number[] = []) => {
        const ctx = contextRef.current;
        if (!ctx || busyRef.current === ctx || !offerIds.length) return;
        const selection = postedBookingSelection(shift, offerIds);
        if (selection.mixed || selection.confirmationMethod) return;
        busyRef.current = ctx;
        setPillPayingShiftId(shift.id);
        try {
            const res = await payShiftWithPills(shift.id, offerIds, selection.occurrenceIds);
            if (!isCurrent(ctx)) return;
            showSnackbar(res?.detail || 'Shift paid with pills.');
            await loadShifts();
        } catch (err: any) {
            if (!isCurrent(ctx)) return;
            const data = err?.response?.data ?? err?.payload;
            const detail = Array.isArray(data?.detail) ? data.detail[0] : data?.detail;
            const message = data?.code === 'insufficient_pills'
                ? `Not enough pills. You have ${data?.balance ?? 0}; this shift needs ${data?.required ?? 'more'} pills.`
                : detail || err?.message || 'Failed to pay with pills.';
            showSnackbar(message);
        } finally {
            if (busyRef.current === ctx) busyRef.current = null;
            if (isCurrent(ctx)) setPillPayingShiftId(null);
        }
    }, [isCurrent, loadShifts, showSnackbar]);

    const reviewCardPayment = useCallback(async (request: Selection) => {
        try {
            const quote = await previewShiftFulfillment(request.shift.id, {
                offerIds: request.offerIds, occurrenceIds: postedBookingSelection(request.shift, request.offerIds).occurrenceIds,
            });
            if (isCurrent(request.context)) setPending({ ...request, quote });
        } catch (err: any) {
            if (isCurrent(request.context)) showSnackbar(err?.message || 'The booking fee could not be reviewed.');
        }
    }, [isCurrent, showSnackbar]);

    // The server remains authoritative for eligibility, quotas, exact dates and
    // the first committed booking. No browser result bypasses these checks.
    const submitCardPayment = useCallback(async ({ shift, offerIds, context: ctx, quote }: Selection) => {
        if (!isCurrent(ctx)) return;
        try {
            const res = await chargeShiftFulfillment(shift.id, {
                offerIds, ...postedBookingSelection(shift, offerIds),
                ...(quote ? { quotedAmountCents: quote.amountCents, confirmationMethod: quote.confirmationMethod ?? undefined } : {}),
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
                setCheckoutConflict({ shift, offerIds, context: ctx, quote, checkoutId: data.checkout_id });
            } else if (data?.code === 'booking_fee_changed') {
                showSnackbar('The booking fee changed. Review it and confirm again.');
                await reviewCardPayment({ shift, offerIds, context: ctx });
            } else {
                showSnackbar(err?.message || 'Failed to initiate payment.');
            }
        }
    }, [isCurrent, loadShifts, showSnackbar, reviewCardPayment]);

    const handlePayWithStripe = useCallback(async (shift: Shift, offerIds: number[] = []) => {
        const ctx = contextRef.current;
        if (!ctx || busyRef.current === ctx || !offerIds.length) return;
        const selection = postedBookingSelection(shift, offerIds);
        if (selection.mixed) return;
        const request = { shift, offerIds: [...offerIds], context: ctx };
        if (selection.confirmationMethod) {
            setPending(request);
            return;
        }
        busyRef.current = ctx;
        try { await reviewCardPayment(request); }
        finally { if (busyRef.current === ctx) busyRef.current = null; }
    }, [reviewCardPayment]);

    const confirmBooking = useCallback(async () => {
        if (!bookingConfirmation || !isCurrent(bookingConfirmation.context)) return;
        const ctx = bookingConfirmation.context;
        if (busyRef.current === ctx) return;
        busyRef.current = ctx;
        setConfirmingBooking(true);
        try { await submitCardPayment(bookingConfirmation); }
        finally {
            if (busyRef.current === ctx) busyRef.current = null;
            if (isCurrent(ctx)) {
                setConfirmingBooking(false);
                setPending(current => current === bookingConfirmation ? null : current);
            }
        }
    }, [bookingConfirmation, isCurrent, submitCardPayment]);
    const cancelBookingConfirmation = useCallback(() => {
        if (!contextRef.current || busyRef.current !== contextRef.current) setPending(null);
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
                if (postedBookingSelection(shift, checkoutConflict.offerIds).confirmationMethod) setPending(checkoutConflict);
                else await reviewCardPayment(checkoutConflict);
            }
        } catch (err: any) {
            if (isCurrent(ctx)) showSnackbar(err?.message || 'Checkout recovery could not be confirmed.');
        } finally {
            if (busyRef.current === ctx) busyRef.current = null;
            if (isCurrent(ctx)) setCheckoutRecovering(false);
        }
    }, [checkoutConflict, isCurrent, reviewCardPayment, showSnackbar]);

    return { checkoutConflict, setCheckoutConflict, checkoutRecovering, recoverCheckout,
        bookingConfirmation, confirmingBooking, confirmBooking, cancelBookingConfirmation,
        pillPayingShiftId, paymentSlotSelection, setPaymentSlotSelection, handlePayWithPills, handlePayWithStripe };
}
