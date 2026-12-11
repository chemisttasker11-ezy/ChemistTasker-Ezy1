// ActiveShiftsPage - Main Component
// Mobile implementation aligned with web logic and hooks

import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Alert, View, ScrollView, Linking } from 'react-native';
import { Plus } from 'lucide-react-native';
import { Button, Text, Snackbar } from 'react-native-paper';
import { ScalePressable } from '@/components/ui';
import { colors, space } from '@/constants/tokens';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { subscribeShiftSlotActivity } from '@/utils/pushNotifications';
import {
    Shift,
    ShiftInterest,
    ShiftMemberStatus,
    EscalationLevelKey,
    normalizeShiftWorkProfile,
    payShiftWithPills,
    chargeShiftFulfillment,
    previewShiftFulfillment,
    getPillsCancellationReview,
    type CancellationAgreementReview,
    type FulfillmentFeePreview,
    postedBookingSelection,
    selectedBookingPaymentCountdown,
    resumeFulfillmentCheckout,
    expireFulfillmentCheckout,
    getFulfillmentCheckoutStatus,
    buzzShiftOffer,
} from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { useWorkspace } from '@/context/WorkspaceContext';

// Hooks
import { useShiftsData } from './hooks/useShiftsData';
import { useTabData } from './hooks/useTabData';
import { useCounterOffers } from './hooks/useCounterOffers';
import { useRevealInterest } from './hooks/useRevealInterest';
import { useWorkerRatings } from './hooks/useWorkerRatings';
import { useShiftActions } from './hooks/useShiftActions';
import { useShareShift } from './hooks/useShareShift';

// Components
import { useShiftSurface } from '../useShiftSurface';
import { shiftRoute } from '../shiftSurface';
import { ContentState } from '@/components/ui/ContentState';
import { getSessionGeneration } from '@/utils/authSession';
import { CancellationPolicyConsent, CancellationPolicyReview, isCancellationPolicy } from '../cancellation-policy-review';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import CounterOfferDialog from './components/Dialogs/CounterOfferDialog';
import ActiveShiftCards from './ActiveShiftCards';
import { useBookingPaymentClock } from '../useBookingPaymentClock';

// Utils
import {
    PUBLIC_LEVEL_KEY,
    getCurrentLevelKey,
} from './utils/shiftHelpers';
import { findInterestForOffer } from './utils/candidateHelpers';
import { mapOfferSlotsWithShift } from './utils/offerHelpers';

// Types
import { ReviewOfferDialogState, DeleteConfirmDialogState } from './types';

// Theme
import { styles } from './styles';
import {
    ACTIVE_SHIFT_SLOT_SEEN_KEY_PREFIX,
    getSlotIds,
    positiveShiftLinkId,
    getDeepLinkedShiftSlotId,
    getPosterPostShiftPath,
    findInterestForMember,
    buildPublicSlotSignature,
    buildMemberSlotSignature,
    getCandidateUserId,
    buildActiveShiftsScopeKey,
    shiftsAwaitingPayment,
    isCandidateLevelVisible,
    mergeSlotSignatures,
    unchangedSlotState,
    getLinkedShiftScrollY,
    linkedShiftPharmacyToSelect,
    formatAuSlotDateTime,
} from './utils/activeShiftRuntime';

const formatBookingHourlyPay = (rate: string | null | undefined) =>
    typeof rate === 'string' && /^\d+(?:\.\d{1,2})?$/.test(rate) && Number.isFinite(Number(rate))
        ? ` · Agreed hourly pay: AUD $${Number(rate).toFixed(2)}` : '';

type CancellationConsent = { cancellationPolicyAccepted: true; cancellationAgreementToken: string };
type ReviewedBooking = {
    shift: Shift;
    offerIds: number[];
    context: string;
    quote?: FulfillmentFeePreview;
    paymentAgreementSelection?: { key: string; occurrenceIds: NonNullable<ReturnType<typeof postedBookingSelection>['occurrenceIds']> };
    gated?: {
        tender: 'card' | 'pills';
        key: string;
        occurrenceIds: NonNullable<ReturnType<typeof postedBookingSelection>['occurrenceIds']>;
        agreement?: CancellationAgreementReview;
        loading?: true;
    };
};
const needsCancellationReview = (shift: Shift, offerIds: number[]) =>
    shift.paymentOptions?.some(row => offerIds.includes(row.offerId) && row.cancellationAgreementReviewRequired === true) === true;
function isCancellationReviewRejection(error: { status?: number; payload?: { code?: string }; response?: { data?: { code?: string } } } | null | undefined) {
    const code = (error?.response?.data ?? error?.payload)?.code;
    return (error?.status === 400 || error?.status === 409) &&
        (code === 'cancellation_terms_changed' || code === 'worker_cancellation_review_required' || code === 'cancellation_agreement_required');
}
const cancellationSelection = (shift: Shift, offerIds: number[]) => {
    const options = shift.paymentOptions?.filter(option => offerIds.includes(option.offerId)) ?? [];
    if (!offerIds.length || options.length !== offerIds.length || new Set(options.map(option => option.offerId)).size !== offerIds.length
        || options.some(option => !Array.isArray(option.occurrences) || !option.occurrences.length
            || option.occurrences.some(item => typeof item?.occurrenceId !== 'string' || !item.occurrenceId)
            || new Set(option.occurrences.map(item => item.occurrenceId)).size !== option.occurrences.length)) return null;
    return JSON.stringify([...options].sort((a, b) => a.offerId - b.offerId).map(row => [
        row.offerId, row.confirmationMethod, row.cancellationAgreementReviewRequired, row.reducedDateProposal?.version,
        row.payByAt, row.paymentDueAt,
        [...row.occurrences].sort((a, b) => a.occurrenceId.localeCompare(b.occurrenceId))
            .map(item => [item.occurrenceId, item.date, item.startTime, item.endTime, item.agreedRate]),
    ]));
};
const isPaidBookingAgreement = (quote: FulfillmentFeePreview) =>
    !quote.free && quote.amountCents > 0 && quote.confirmationMethod == null
    && typeof quote.bookingAgreement?.token === 'string' && quote.bookingAgreement.token.trim().length > 0;

type ShiftSurface = ReturnType<typeof useShiftSurface>;

type ActiveShiftsPageProps = {
    shiftId?: number | null;
    paymentQueue?: boolean;
    onClearPaymentQueue?: () => void;
    title?: string;
};

type ActiveShiftsCentreProps = {
    surface: ShiftSurface;
    shiftId: number | null;
    routeSlotId: number | null;
    notificationKey: string | null;
    title: string;
    explicitDetail?: boolean;
    paymentQueue?: boolean;
    onClearPaymentQueue?: () => void;
};

const ActiveShiftsCentre: React.FC<ActiveShiftsCentreProps> = ({ surface, shiftId, routeSlotId, notificationKey, title, explicitDetail = false, paymentQueue = false, onClearPaymentQueue }) => {
    const router = useRouter();
    const { user } = useAuth();
    const selectedPharmacyId = surface.scopedPharmacyId;
    const postShiftPath = getPosterPostShiftPath(surface.persona, selectedPharmacyId);
    const handlePostShift = useCallback(() => {
        if (!postShiftPath || !surface.canManageShifts) return;
        router.push({ pathname: postShiftPath as any, params: selectedPharmacyId != null ? { pharmacyId: String(selectedPharmacyId) } : {} });
    }, [postShiftPath, router, selectedPharmacyId, surface.canManageShifts]);

    const [snackbarOpen, setSnackbarOpen] = useState(false);
    const [snackbarMessage, setSnackbarMessage] = useState('');
    const [pillPayingShiftId, setPillPayingShiftId] = useState<number | null>(null);
    const [paymentSlotSelection, setPaymentSlotSelection] = useState<Record<number, number[]>>({});
    const [bookingConfirmation, setBookingConfirmation] = useState<ReviewedBooking | null>(null);
    const activeBooking = useRef<ReviewedBooking | null>(null);
    const approvedBooking = useRef<ReviewedBooking | null>(null);
    const [bookingConsent, setBookingConsent] = useState<ReviewedBooking | null>(null);
    const updateBooking = useCallback((booking: ReviewedBooking | null) => {
        activeBooking.current = booking;
        approvedBooking.current = null;
        setBookingConsent(null);
        setBookingConfirmation(booking);
    }, []);
    const reviewRequest = useRef(0);
    const [confirmingBooking, setConfirmingBooking] = useState(false);
    // Do not start duplicate fulfilment attempts from rapid taps. The backend
    // remains responsible for durable payment/booking idempotency.
    const paymentBusyRef = useRef(false);
    // Buzz sends must lock synchronously, before a React state update can render.
    const buzzBusyRef = useRef(false);
    const paymentSession = getSessionGeneration();
    const paymentScope = [user?.id ?? 'anonymous', paymentSession, surface.scopeKey, surface.canManageShifts].join(':');
    const paymentEpoch = useRef({ scope: paymentScope, epoch: 0 });
    if (paymentEpoch.current.scope !== paymentScope) paymentEpoch.current = { scope: paymentScope, epoch: paymentEpoch.current.epoch + 1 };
    const paymentContext = paymentScope + ':' + paymentEpoch.current.epoch;
    const paymentContextRef = useRef(paymentContext);
    paymentContextRef.current = paymentContext;
    const mountedPayment = useRef(true);
    useLayoutEffect(() => {
        mountedPayment.current = true;
        // A keyed Shift Centre can unmount without a final render.
        return () => { mountedPayment.current = false; };
    }, []);

    const showSnackbar = useCallback((msg: string) => {
        setSnackbarMessage(msg);
        setSnackbarOpen(true);
    }, []);

    const [selectedLevelByShift, setSelectedLevelByShift] = useState<Record<number, EscalationLevelKey>>({});
    const [selectedSlotByShift, setSelectedSlotByShift] = useState<Record<number, number>>({});
    const [slotHasUpdatesByShift, setSlotHasUpdatesByShift] = useState<Record<number, Record<number, boolean>>>({});
    const [seenSlotSignatures, setSeenSlotSignatures] = useState<Record<string, string>>({});
    const [slotSeenReady, setSlotSeenReady] = useState(false);
    const latestSlotSignaturesRef = useRef<Record<string, string>>({});
    const [expandedShifts, setExpandedShifts] = useState<Set<number>>(new Set());
    const reviewLoadingId: number | null = null;
    const candidateReviewRequest = useRef(0);
    const appliedShiftLinkRef = useRef<string | null>(null);
    const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
    const targetOffsetRef = useRef<{ shiftId: number; scopeKey: string; y: number } | null>(null);
    const scrolledLinkRef = useRef<string | null>(null);
    useEffect(() => () => { candidateReviewRequest.current += 1; }, []);

    const [deleteConfirmDialog, setDeleteConfirmDialog] = useState<DeleteConfirmDialogState>({
        open: false,
        shiftId: null,
    });
    const [buzzLoadingOfferId, setBuzzLoadingOfferId] = useState<number | null>(null);
    const [reviewOfferDialog, setReviewOfferDialog] = useState<ReviewOfferDialogState>({
        open: false,
        shiftId: null,
        offer: null,
        candidate: null,
        slotId: null,
    });

    const getTabKey = useCallback((shiftIdKey: number, levelKey: EscalationLevelKey) => {
        return `${shiftIdKey}_${levelKey}`;
    }, []);
    const seenStorageKey = useMemo(
        () => `${ACTIVE_SHIFT_SLOT_SEEN_KEY_PREFIX}:${user?.id ?? 'anon'}`,
        [user?.id]
    );

    const linkedShiftSignature = shiftId == null ? null : `${shiftId}:${routeSlotId ?? 'default'}:${notificationKey ?? 'none'}`;
    const scrollToLinkedShift = useCallback(() => {
        if (!linkedShiftSignature || scrolledLinkRef.current === linkedShiftSignature) return;
        const y = getLinkedShiftScrollY(targetOffsetRef.current, shiftId, surface.scopeKey);
        if (y == null || !scrollRef.current) return;
        scrollRef.current.scrollTo({ y, animated: true });
        scrolledLinkRef.current = linkedShiftSignature;
    }, [linkedShiftSignature, shiftId, surface.scopeKey]);
    const handleShiftLayout = useCallback((renderedShiftId: number, y: number) => {
        if (shiftId == null || renderedShiftId !== shiftId) return;
        targetOffsetRef.current = { shiftId: renderedShiftId, scopeKey: surface.scopeKey, y };
        // Content-size and row-layout events can arrive in either order on Android/iOS.
        requestAnimationFrame(scrollToLinkedShift);
    }, [shiftId, surface.scopeKey, scrollToLinkedShift]);
    const { shifts, setShifts, loading: shiftsLoading, error: shiftsError, errorStatus: shiftsErrorStatus, linked, loadShifts } = useShiftsData({
        selectedPharmacyId,
        shiftId,
        scopeKey: surface.scopeKey,
        notificationKey,
        enabled: surface.canManageShifts,
    });
    const paymentData = useRef({ shifts, paymentSlotSelection });
    paymentData.current = { shifts, paymentSlotSelection };
    const bookingKey = useCallback((shift: Shift, offerIds: number[]) => {
        const live = paymentData.current.shifts.find(row => row.id === shift.id);
        const explicitSelection = paymentData.current.paymentSlotSelection[shift.id];
        if (!live || (explicitSelection
            && (explicitSelection.length !== offerIds.length || !explicitSelection.every(id => offerIds.includes(id))))) return null;
        return cancellationSelection(live, offerIds);
    }, []);
    const currentPaymentContext = useCallback((context: string) =>
        mountedPayment.current && context === paymentContextRef.current && paymentSession === getSessionGeneration(), [paymentSession]);
    const bookingSelectionCurrent = useCallback((booking: ReviewedBooking) => {
        const keys = [booking.gated?.key, booking.paymentAgreementSelection?.key].filter(key => key !== undefined);
        if (!keys.length) return true;
        const liveKey = bookingKey(booking.shift, booking.offerIds);
        return liveKey !== null && keys.every(key => key === liveKey);
    }, [bookingKey]);
    const reviewedBooking = bookingConfirmation && activeBooking.current === bookingConfirmation
        && currentPaymentContext(bookingConfirmation.context) && bookingSelectionCurrent(bookingConfirmation)
        ? bookingConfirmation : null;
    if ((bookingConfirmation?.gated || bookingConfirmation?.paymentAgreementSelection)
        && !reviewedBooking && activeBooking.current === bookingConfirmation) {
        activeBooking.current = null;
        approvedBooking.current = null;
    }
    const reviewedPaymentOptions = reviewedBooking && shifts.find(
        (shift) => shift.id === reviewedBooking.shift.id)?.paymentOptions;
    const confirmationOptions = reviewedBooking?.shift.paymentOptions?.filter(
        (option) => reviewedBooking.offerIds.includes(option.offerId) && option.occurrences.length > 0,
    ) ?? [];
    const paymentClock = useBookingPaymentClock(
        Boolean(reviewedBooking?.quote?.dueAt)
        || Boolean(reviewedPaymentOptions?.some((option) => option.payByAt || option.paymentDueAt))
        || shifts.some((shift) => expandedShifts.has(shift.id)
            && shift.paymentOptions?.some((option) => option.payByAt || option.paymentDueAt)),
    );
    const selectedCountdown = selectedBookingPaymentCountdown(
        reviewedPaymentOptions || undefined, reviewedBooking?.offerIds ?? [], paymentClock, reviewedBooking?.quote,
    );
    const { setSelectedPharmacyId, setSelectedPharmacyName } = useWorkspace();
    // A notification can link a shift at another pharmacy (select it) or a shift that is now fully booked (Confirmed).
    useEffect(() => {
        if (!linked || !surface.persona) return;
        const switchTo = linkedShiftPharmacyToSelect(linked.shift, selectedPharmacyId, surface.persona);
        if (switchTo != null) {
            void setSelectedPharmacyId(switchTo);
            void setSelectedPharmacyName((linked.shift as any).pharmacyDetail?.name ?? null);
        }
        if (linked.booked) router.replace(shiftRoute(surface.persona, { section: 'confirmed' }) as any);
    }, [linked, router, selectedPharmacyId, setSelectedPharmacyId, setSelectedPharmacyName, surface.persona]);
    const { tabData, setTabData, loadTabDataForShift } = useTabData(shifts, selectedLevelByShift, getTabKey);

    // Notification links focus the exact shift and slot, without overriding later manual selection.
    useEffect(() => {
        if (shiftId == null) return;
        const shift = shifts.find(item => item.id === shiftId);
        if (!shift) return;
        const link = `${shiftId}:${routeSlotId ?? 'default'}`;
        if (appliedShiftLinkRef.current === link) return;
        appliedShiftLinkRef.current = link;
        setExpandedShifts(previous => previous.has(shiftId) ? previous : new Set([...previous, shiftId]));
        if (!(shift as any).singleUserOnly && !(shift as any).single_user_only) {
            const slotId = getDeepLinkedShiftSlotId(shift, routeSlotId);
            if (slotId != null) {
                setSelectedSlotByShift(previous => previous[shiftId] === slotId ? previous : { ...previous, [shiftId]: slotId });
            }
        }
    }, [shiftId, routeSlotId, shifts]);
    const reviewCancellationBooking = useCallback(async (
        shift: Shift, offerIds: number[], tender: 'card' | 'pills', context: string, reviewedQuote?: FulfillmentFeePreview,
    ) => {
        if (!surface.canManageShifts || !currentPaymentContext(context)) return;
        const key = bookingKey(shift, offerIds);
        const occurrenceIds = postedBookingSelection(shift, offerIds).occurrenceIds;
        if (!key || cancellationSelection(shift, offerIds) !== key || !occurrenceIds || Object.values(occurrenceIds).some(ids => !ids.length)) {
            showSnackbar('The selected dates changed. Refresh the shift and review the booking again.');
            return;
        }
        const request = ++reviewRequest.current;
        const current = () => currentPaymentContext(context) && reviewRequest.current === request && bookingKey(shift, offerIds) === key;
        const booking: ReviewedBooking = { shift, offerIds: [...offerIds], context, gated: { key, tender, occurrenceIds } };
        updateBooking({ ...booking, gated: { key, tender, occurrenceIds, loading: true } });
        try {
            const quote = tender === 'card'
                ? reviewedQuote ?? await previewShiftFulfillment(shift.id, { offerIds, occurrenceIds })
                : undefined;
            const agreement = tender === 'card' ? quote?.cancellationAgreement : await getPillsCancellationReview(shift.id, offerIds, occurrenceIds);
            if (!current()) return;
            const understood = isCancellationPolicy(agreement?.policy)
                && (agreement?.status === 'worker_review_required'
                    || (agreement?.status === 'ready' && typeof agreement.token === 'string' && agreement.token.trim()));
            if (!understood || !agreement) { updateBooking(booking); return; }
            if (agreement.status === 'worker_review_required') {
                // A blocked booking cannot ask for owner fee assent, even if a stale response carried it.
                updateBooking({ ...booking, quote: quote && { ...quote, bookingAgreement: undefined },
                    gated: { key, tender, occurrenceIds, agreement } });
                return;
            }
            if (quote?.bookingAgreement && !isPaidBookingAgreement(quote)) {
                updateBooking(booking);
                return;
            }
            updateBooking({ ...booking, quote, gated: { key, tender, occurrenceIds, agreement },
                paymentAgreementSelection: quote?.bookingAgreement ? { key, occurrenceIds } : undefined });
        } catch {
            if (current()) updateBooking(booking);
        }
    }, [bookingKey, currentPaymentContext, showSnackbar, surface.canManageShifts, updateBooking]);

    const gateRequired = useCallback((shift: Shift, offerIds: number[]) => {
        const live = paymentData.current.shifts.find(row => row.id === shift.id);
        return needsCancellationReview(shift, offerIds) || Boolean(live && needsCancellationReview(live, offerIds));
    }, []);
    const handlePayWithPills = useCallback(async (shift: Shift, offerIds: number[] = [], reviewed?: ReviewedBooking, consent?: CancellationConsent) => {
        const requestedContext = paymentContext;
        const current = () => currentPaymentContext(requestedContext);
        if (!surface.canManageShifts || !current() || paymentBusyRef.current) return;
        const gated = gateRequired(shift, offerIds);
        paymentBusyRef.current = true;
        setPillPayingShiftId(shift.id);
        try {
            if (gated && !consent) { await reviewCancellationBooking(shift, offerIds, 'pills', requestedContext); return; }
            const res = reviewed?.gated && consent
                ? await payShiftWithPills(shift.id, offerIds, reviewed.gated.occurrenceIds, consent)
                : await payShiftWithPills(shift.id, offerIds, postedBookingSelection(shift, offerIds).occurrenceIds);
            if (!current()) return;
            showSnackbar(res?.detail || 'Shift paid with pills.');
            await loadShifts();
        } catch (err: any) {
            if (!current()) return;
            const data = err?.response?.data ?? err?.payload;
            const detail = Array.isArray(data?.detail) ? data.detail[0] : data?.detail;
            if (isCancellationReviewRejection(err)) {
                showSnackbar('Review the current cancellation pay policy before confirming.');
                await reviewCancellationBooking(shift, offerIds, 'pills', requestedContext);
                return;
            }
            const message = data?.code === 'insufficient_pills'
                ? `Not enough pills. You have ${data?.balance ?? 0}; this shift needs ${data?.required ?? 'more'} pills.`
                : reviewed?.gated
                    ? 'Could not confirm the booking with Pills. Refresh the shift to check its status.'
                    : detail || err?.message || 'Failed to pay with pills.';
            showSnackbar(message);
        } finally {
            paymentBusyRef.current = false;
            if (current()) setPillPayingShiftId(null);
        }
    }, [currentPaymentContext, gateRequired, loadShifts, paymentContext, reviewCancellationBooking, showSnackbar, surface.canManageShifts]);

    const reviewCardPayment = useCallback(async (shift: Shift, offerIds: number[], context: string) => {
        if (!currentPaymentContext(context)) return;
        if (gateRequired(shift, offerIds)) return reviewCancellationBooking(shift, offerIds, 'card', context);
        try {
            const key = bookingKey(shift, offerIds);
            const occurrenceIds = postedBookingSelection(shift, offerIds).occurrenceIds;
            const quote = await previewShiftFulfillment(shift.id, { offerIds, occurrenceIds });
            if (!currentPaymentContext(context)) return;
            if (quote.cancellationAgreement) return reviewCancellationBooking(shift, offerIds, 'card', context, quote);
            if (quote.bookingAgreement) {
                if (!isPaidBookingAgreement(quote) || !key || !occurrenceIds || Object.values(occurrenceIds).some(ids => !ids.length)
                    || cancellationSelection(shift, offerIds) !== key || bookingKey(shift, offerIds) !== key) {
                    showSnackbar('The selected dates changed. Refresh the shift and review the booking again.');
                    return;
                }
                updateBooking({ shift, offerIds: [...offerIds], context, quote, paymentAgreementSelection: { key, occurrenceIds } });
            } else updateBooking({ shift, offerIds: [...offerIds], context, quote });
        } catch (error: any) {
            if (currentPaymentContext(context)) showSnackbar(error?.message || 'The booking fee could not be reviewed.');
        }
    }, [bookingKey, currentPaymentContext, gateRequired, reviewCancellationBooking, showSnackbar, updateBooking]);

    const submitCardPayment = useCallback(async (booking: ReviewedBooking, consent?: CancellationConsent) => {
        const { shift, offerIds, quote, context: requestedContext } = booking;
        const current = () => currentPaymentContext(requestedContext);
        if (!current() || paymentBusyRef.current) return;
        paymentBusyRef.current = true;
        try {
            const occurrenceIds = booking.gated?.occurrenceIds ?? booking.paymentAgreementSelection?.occurrenceIds;
            const res = await chargeShiftFulfillment(shift.id, { offerIds, ...postedBookingSelection(shift, offerIds),
                ...(occurrenceIds ? { occurrenceIds } : {}),
                ...(quote ? { quotedAmountCents: quote.amountCents, confirmationMethod: quote.confirmationMethod ?? undefined } : {}),
                ...consent,
                ...(booking.paymentAgreementSelection && quote?.bookingAgreement ? {
                    acceptBookingAgreement: true as const, bookingAgreementToken: quote.bookingAgreement.token,
                } : {}), platform: 'mobile' });
            if (!current()) return;
            if (res?.url) {
                await Linking.openURL(res.url);
            } else if (res?.free) {
                showSnackbar(res?.message || 'Shift finalized without payment.');
                await loadShifts();
            } else {
                showSnackbar('Payment session was not returned.');
            }
        } catch (err: any) {
            const data = err?.response?.data ?? err?.payload;
            if (current() && err?.status === 409 && data?.checkout_id) {
                const recover = async (action: 'resume' | 'expire') => {
                    if (!current() || paymentBusyRef.current) return;
                    paymentBusyRef.current = true;
                    try {
                        if (action === 'resume') {
                            const result = await resumeFulfillmentCheckout(shift.id, data.checkout_id);
                            if (!current()) return;
                            await Linking.openURL(result.url);
                        } else {
                            await expireFulfillmentCheckout(shift.id, data.checkout_id);
                            if (!current()) return;
                            await reviewCardPayment(shift, offerIds, requestedContext);
                        }
                    } catch (error: any) {
                        if (current()) showSnackbar(error?.message || 'Checkout recovery could not be confirmed.');
                    } finally {
                        paymentBusyRef.current = false;
                    }
                };
                Alert.alert('Checkout already in progress',
                    'Continue the existing checkout, or expire it before replacing it with your current selection. Paid or uncertain payments require reconciliation.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Expire unpaid and replace', onPress: () => void recover('expire') },
                        { text: 'Continue existing', onPress: () => void recover('resume') },
                    ]);
            } else if (current() && isCancellationReviewRejection(err)) {
                showSnackbar('Review the current cancellation pay policy before confirming.');
                await reviewCancellationBooking(shift, offerIds, 'card', requestedContext);
            } else if (current() && (data?.code === 'booking_fee_changed' || data?.code === 'booking_agreement_required'
                || data?.code === 'booking_agreement_inapplicable')) {
                showSnackbar(data.code === 'booking_fee_changed' ? 'The booking fee changed. Review it and confirm again.'
                    : 'Please review the current booking terms and confirm again.');
                await reviewCardPayment(shift, offerIds, requestedContext);
            } else if (current()) showSnackbar(booking.gated
                ? 'Could not confirm the booking. Refresh the shift to check its status.'
                : err?.message || 'Failed to initiate payment.');
        } finally {
            paymentBusyRef.current = false;
        }
    }, [currentPaymentContext, loadShifts, showSnackbar, reviewCancellationBooking, reviewCardPayment]);

    const handlePayWithStripe = useCallback(async (shift: Shift, offerIds: number[] = []) => {
        if (!surface.canManageShifts || !currentPaymentContext(paymentContext) || paymentBusyRef.current || !offerIds.length) return;
        const selection = postedBookingSelection(shift, offerIds);
        if (selection.mixed) return;
        if (selection.confirmationMethod && !gateRequired(shift, offerIds)) {
            updateBooking({ shift, offerIds: [...offerIds], context: paymentContext });
            return;
        }
        paymentBusyRef.current = true;
        try { await reviewCardPayment(shift, offerIds, paymentContext); }
        finally { paymentBusyRef.current = false; }
    }, [currentPaymentContext, gateRequired, paymentContext, reviewCardPayment, surface.canManageShifts, updateBooking]);
    const confirmBooking = useCallback(async () => {
        const booking = reviewedBooking;
        if (!booking || activeBooking.current !== booking || !currentPaymentContext(booking.context)
            || !bookingSelectionCurrent(booking) || paymentBusyRef.current) return;
        const gate = booking.gated;
        if (!gate && gateRequired(booking.shift, booking.offerIds)) {
            updateBooking(null);
            showSnackbar('This booking now needs cancellation pay review. Select the dates again to review the current policy.');
            return;
        }
        const paymentAgreement = booking.paymentAgreementSelection;
        if (booking.quote?.bookingAgreement && (!paymentAgreement || approvedBooking.current !== booking)) return;
        let consent: CancellationConsent | undefined;
        if (gate) {
            const agreement = gate.agreement;
            if (approvedBooking.current !== booking || agreement?.status !== 'ready') return;
            consent = { cancellationPolicyAccepted: true, cancellationAgreementToken: agreement.token };
        }
        setConfirmingBooking(true);
        try {
            if (gate?.tender === 'pills') await handlePayWithPills(booking.shift, booking.offerIds, booking, consent);
            else await submitCardPayment(booking, consent);
        } finally {
            if (currentPaymentContext(booking.context)) {
                setConfirmingBooking(false);
                if (activeBooking.current === booking) updateBooking(null);
            }
        }
    }, [bookingSelectionCurrent, currentPaymentContext, gateRequired, handlePayWithPills, reviewedBooking, showSnackbar, submitCardPayment, updateBooking]);

    const retryCancellationPreview = async (booking: ReviewedBooking) => {
        if (!booking.gated || activeBooking.current !== booking || !currentPaymentContext(booking.context) || paymentBusyRef.current) return;
        paymentBusyRef.current = true;
        try { await reviewCancellationBooking(booking.shift, booking.offerIds, booking.gated.tender, booking.context); }
        finally { paymentBusyRef.current = false; }
    };

    const {
        counterOffersByShift,
        counterOffersLoadingByShift,
        counterOffersErrorByShift,
        loadCounterOffers,
        loadCounterOffersBatch,
        acceptOffer,
        rejectOffer,
        counterActionLoading,
        updateOfferCache,
    } = useCounterOffers(surface.scopeKey);
    const { revealInterest, revealingInterestId } = useRevealInterest(getTabKey, setTabData, showSnackbar);
    const {
        summary: workerRatingSummary,
        comments: workerRatingComments,
        page: workerCommentsPage,
        pageCount: workerCommentsPageCount,
        loadRatings: loadWorkerRatings,
        reset: resetWorkerRatings,
    } = useWorkerRatings();
    const { actionLoading, handleEscalate, handleDelete, handleAccept } = useShiftActions(setShifts, showSnackbar);
    const { sharingShiftId, handleShare } = useShareShift(showSnackbar);

    const markShiftSlotsUpdated = useCallback((targetShiftId: number, slotIds: number[] | null) => {
        const shift = shifts.find((s) => s.id === targetShiftId);
        if (!shift) return;
        const targetSlotIds = (slotIds && slotIds.length > 0) ? slotIds : [];
        if (targetSlotIds.length === 0) return;
        setSlotHasUpdatesByShift((prev) => {
            const nextShiftState = { ...(prev[targetShiftId] || {}) };
            targetSlotIds.forEach((slotId) => {
                nextShiftState[slotId] = true;
            });
            return {
                ...prev,
                [targetShiftId]: nextShiftState,
            };
        });
    }, [shifts]);

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const raw = await AsyncStorage.getItem(seenStorageKey);
                const parsed = raw ? JSON.parse(raw) : {};
                if (!active) return;
                if (parsed && typeof parsed === 'object') {
                    setSeenSlotSignatures(parsed);
                } else {
                    setSeenSlotSignatures({});
                }
            } catch {
                if (active) setSeenSlotSignatures({});
            } finally {
                if (active) setSlotSeenReady(true);
            }
        })();
        return () => {
            active = false;
        };
    }, [seenStorageKey]);

    useEffect(() => {
        if (!slotSeenReady) return;
        AsyncStorage.setItem(seenStorageKey, JSON.stringify(seenSlotSignatures)).catch(() => null);
    }, [seenSlotSignatures, seenStorageKey, slotSeenReady]);

    useEffect(() => {
        const sub = subscribeShiftSlotActivity((notification: any) => {
            const payload = notification?.payload || notification?.data || {};
            const shiftIdRaw = payload.shift_id ?? payload.shiftId;
            const notificationShiftId = Number(shiftIdRaw);
            if (!Number.isFinite(notificationShiftId)) return;
            const rawSlotIds = payload.slot_ids ?? payload.slotIds;
            const slotIdsFromList = Array.isArray(rawSlotIds)
                ? rawSlotIds.map((value: any) => Number(value)).filter((value: number) => Number.isFinite(value))
                : [];
            const slotIdRaw = payload.slot_id ?? payload.slotId;
            const slotIdSingle = Number(slotIdRaw);
            const slotIds = slotIdsFromList.length > 0
                ? slotIdsFromList
                : (Number.isFinite(slotIdSingle) ? [slotIdSingle] : null);
            markShiftSlotsUpdated(notificationShiftId, slotIds);
        });
        return () => sub.remove();
    }, [markShiftSlotsUpdated]);

    const getOfferSlotIds = useCallback((offer: any): number[] => {
        const offerSlots = offer?.slots || offer?.offer_slots || [];
        return offerSlots
            .map((s: any) => s.slot_id ?? s.slotId ?? s.slot?.id ?? null)
            .filter((id: any) => id != null);
    }, []);

    const resolveSlotId = useCallback((slot: any): number | null => {
        return slot?.id ?? slot?.slotId ?? slot?.slot_id ?? null;
    }, []);

    const handleRevealInterest = useCallback(async (shift: Shift, interest: ShiftInterest) => {
        const levelKey = selectedLevelByShift[shift.id] ?? PUBLIC_LEVEL_KEY;

        const request = ++candidateReviewRequest.current;
        resetWorkerRatings();
        let revealedUser: any = null;

        if (!interest.revealed) {
            try {
                revealedUser = await revealInterest(shift, interest, levelKey);
                if (!revealedUser || request !== candidateReviewRequest.current) return;

                const offers = counterOffersByShift[shift.id] || [];
                const matchingOffer = offers.find((o: any) => {
                    const offerUserId = typeof o.user === 'object' ? o.user?.id : o.user;
                    return offerUserId === interest.userId;
                });

                if (matchingOffer && revealedUser) {
                    updateOfferCache(shift.id, matchingOffer.id, revealedUser);
                    await loadCounterOffers(shift.id);
                }
            } catch (error) {
                console.error('Failed to reveal interest', error);
                showSnackbar('Failed to reveal candidate.');
                return;
            }
        } else {
            revealedUser = (interest as any).userDetail || (interest as any).user_detail || interest.user;
        }

        const userObj = (typeof revealedUser === 'object' && revealedUser)
            ? revealedUser
            : (typeof interest.user === 'object' && interest.user)
                ? interest.user
                : (interest as any).userDetail || (interest as any).user_detail;

        const interestAny = interest as any;
        const candidate = {
            profile: normalizeShiftWorkProfile(userObj),
            userId: interest.userId ?? userObj?.id ?? null,
            name:
                (userObj?.firstName && userObj?.lastName)
                    ? `${userObj.firstName} ${userObj.lastName}`
                    : (userObj?.first_name && userObj?.last_name)
                        ? `${userObj.first_name} ${userObj.last_name}`
                        : userObj?.name || userObj?.displayName || userObj?.display_name
                        || interestAny?.displayName
                        || (typeof interest.user === 'string' ? interest.user : null)
                        || interest?.userName
                        || 'Candidate',
            email: userObj?.email || interestAny?.email || '',
            shortBio: userObj?.shortBio || userObj?.short_bio || interestAny?.shortBio || interestAny?.short_bio || '',
            pendingConfirmation: Boolean(interestAny?.pendingConfirmation ?? interestAny?.pending_confirmation),
            pendingOfferId: interestAny?.pendingOfferId ?? interestAny?.pending_offer_id ?? null,
            awaitingPayment: Boolean(interestAny?.awaitingPayment ?? interestAny?.awaiting_payment),
            awaitingPaymentOfferId: interestAny?.awaitingPaymentOfferId ?? interestAny?.awaiting_payment_offer_id ?? null,
        };

        const interestUserId =
            typeof interest?.user === 'object' && interest?.user
                ? (interest.user as any).id
                : null;
        const ratingsUserId = (typeof userObj === 'object' && userObj?.id) ? userObj.id : (interest?.userId ?? interestUserId ?? null);
        if (ratingsUserId != null) {
            try {
                await loadWorkerRatings(ratingsUserId, 1);
            } catch (error) {
                console.error('Failed to load candidate ratings', error);
            }
        }

        if (request !== candidateReviewRequest.current) return;
        setReviewOfferDialog({
            open: true,
            shiftId: shift.id,
            offer: null,
            candidate,
            slotId: interest.slotId ?? null,
        });
    }, [
        revealInterest,
        selectedLevelByShift,
        counterOffersByShift,
        updateOfferCache,
        resetWorkerRatings,
        loadWorkerRatings,
        showSnackbar,
        loadCounterOffers,
    ]);

    const handleReviewOffer = useCallback(
        async (shift: Shift, offer: any, tabDataState: any, slotId: number | null) => {
            const request = ++candidateReviewRequest.current;
            resetWorkerRatings();

            const interest = findInterestForOffer(offer, tabDataState, slotId);

            let revealedUser: any = null;

            if (interest && !interest.revealed) {
                try {
                    const levelKey = selectedLevelByShift[shift.id] ?? PUBLIC_LEVEL_KEY;
                    revealedUser = await revealInterest(shift, interest, levelKey);
                    if (!revealedUser || request !== candidateReviewRequest.current) return;

                    if (revealedUser) {
                        updateOfferCache(shift.id, offer.id, revealedUser);
                    }

                    await loadCounterOffers(shift.id);
                } catch (error) {
                    console.error('Failed to reveal offer candidate', error);
                    return;
                }
            }

            const userObj =
                revealedUser ||
                (interest as any)?.userDetail ||
                (interest as any)?.user_detail ||
                offer.userDetail ||
                offer.user_detail ||
                (typeof offer.user === 'object' ? offer.user : null);
            const interestAny = interest as any;
            const candidate =
                userObj || interest
                    ? {
                        profile: normalizeShiftWorkProfile(userObj),
                        userId: userObj?.id ?? interestAny?.userId ?? interest?.userId ?? offer?.user?.id ?? null,
                        name:
                            userObj?.firstName && userObj?.lastName
                                ? `${userObj.firstName} ${userObj.lastName}`
                                : userObj?.name ||
                                userObj?.displayName ||
                                interestAny?.userName ||
                                'Candidate',
                        email: userObj?.email || interestAny?.email,
                        shortBio: userObj?.shortBio || interestAny?.shortBio || interestAny?.short_bio || '',
                    }
                    : null;

            const interestUserId =
                typeof interestAny?.user === 'object' && interestAny?.user
                    ? interestAny.user.id
                    : null;
            const ratingsUserId = userObj?.id ?? interest?.userId ?? interestUserId ?? offer?.user?.id ?? null;
            if (ratingsUserId != null) {
                try {
                    await loadWorkerRatings(ratingsUserId, 1);
                } catch (error) {
                    console.error('Failed to load candidate ratings', error);
                }
            }

            const isSingleUserShift = Boolean((shift as any).singleUserOnly);
            const offerSlotIds = getOfferSlotIds(offer);
            const slotFromOffer = offerSlotIds[0] ?? null;
            const fallbackSlotId = shift.slots?.[0]?.id ?? null;
            const slotMatchesOffer = slotId != null && offerSlotIds.length > 0 ? offerSlotIds.includes(slotId) : true;
            const resolvedSlotId = isSingleUserShift
                ? null
                : (slotMatchesOffer ? slotId : null) ?? slotFromOffer ?? slotId ?? fallbackSlotId;

            const mappedSlots = mapOfferSlotsWithShift(offer, shift, resolvedSlotId);

            if (request !== candidateReviewRequest.current) return;
            setReviewOfferDialog({
                open: true,
                shiftId: shift.id,
                offer: { ...offer, _mappedSlots: mappedSlots },
                candidate,
                slotId: resolvedSlotId,
            });
        },
        [
            revealInterest,
            selectedLevelByShift,
            resetWorkerRatings,
            loadCounterOffers,
            loadWorkerRatings,
            updateOfferCache,
            getOfferSlotIds,
        ]
    );

    const handleReviewCandidate = useCallback(
        async (shift: Shift, member: ShiftMemberStatus, offer: any | null, slotId: number | null) => {
            const request = ++candidateReviewRequest.current;
            resetWorkerRatings();
            const levelKey = selectedLevelByShift[shift.id] ?? getCurrentLevelKey(shift);
            const currentTabData = tabData[getTabKey(shift.id, levelKey)] || { loading: false };
            const interest = findInterestForMember(member, currentTabData, slotId);
            let revealedUser: any = null;

            if (interest && !(interest as any).revealed) {
                try {
                    revealedUser = await revealInterest(shift, interest, levelKey);
                    if (!revealedUser || request !== candidateReviewRequest.current) return;
                    await loadTabDataForShift(shift, levelKey);
                } catch (error) {
                    console.error('Failed to reveal reviewed candidate', error);
                    return;
                }
            }

            const revealedUserObj =
                (typeof revealedUser === 'object' && revealedUser) ||
                (typeof (interest as any)?.user === 'object' ? (interest as any).user : null) ||
                (interest as any)?.user_detail ||
                (interest as any)?.userDetail ||
                member.userDetail ||
                null;

            const pendingConfirmationCounterOffer =
                (member as any).pendingConfirmationCounterOffer ??
                (member as any).pending_confirmation_counter_offer ??
                null;
            const awaitingPaymentCounterOffer =
                (member as any).awaitingPaymentCounterOffer ??
                (member as any).awaiting_payment_counter_offer ??
                null;

            const candidate = {
                profile: normalizeShiftWorkProfile(revealedUserObj),
                userId: revealedUserObj?.id ?? (member as any).userId ?? (member as any).user?.id ?? null,
                name:
                    revealedUserObj?.firstName && revealedUserObj?.lastName
                        ? `${revealedUserObj.firstName} ${revealedUserObj.lastName}`
                        : revealedUserObj?.first_name && revealedUserObj?.last_name
                            ? `${revealedUserObj.first_name} ${revealedUserObj.last_name}`
                            : (member as any).firstName && (member as any).lastName
                        ? `${(member as any).firstName} ${(member as any).lastName}`
                        : revealedUserObj?.name || revealedUserObj?.displayName || revealedUserObj?.display_name || member.displayName || (member as any).email || 'Candidate',
                email: revealedUserObj?.email || (member as any).email || '',
                shortBio: revealedUserObj?.shortBio || revealedUserObj?.short_bio || (member as any).shortBio || '',
                pendingConfirmation: !offer && Boolean((member as any).pendingConfirmation ?? (member as any).pending_confirmation),
                pendingOfferId: (member as any).pendingOfferId ?? (member as any).pending_offer_id ?? null,
                pendingConfirmationCounterOffer,
                awaitingPayment: !offer && Boolean((member as any).awaitingPayment ?? (member as any).awaiting_payment),
                awaitingPaymentOfferId: (member as any).awaitingPaymentOfferId ?? (member as any).awaiting_payment_offer_id ?? null,
                awaitingPaymentCounterOffer,
            };

            if ((member as any).userId != null) {
                try {
                    await loadWorkerRatings((member as any).userId, 1);
                } catch (error) {
                    console.error('Failed to load candidate ratings', error);
                }
            }

            const isSingleUserShift = Boolean((shift as any).singleUserOnly);
            const offerSlotIds = getOfferSlotIds(offer);
            const slotFromOffer = offerSlotIds[0] ?? null;
            const fallbackSlotId = shift.slots?.[0]?.id ?? null;
            const slotMatchesOffer = slotId != null && offerSlotIds.length > 0 ? offerSlotIds.includes(slotId) : true;
            const resolvedSlotId = isSingleUserShift
                ? null
                : (slotMatchesOffer ? slotId : null) ?? slotFromOffer ?? slotId ?? fallbackSlotId;

            const mappedSlots = offer ? mapOfferSlotsWithShift(offer, shift, resolvedSlotId) : [];
            const pendingCounterWithSlots = pendingConfirmationCounterOffer
                ? { ...pendingConfirmationCounterOffer, _mappedSlots: mapOfferSlotsWithShift(pendingConfirmationCounterOffer, shift, resolvedSlotId) }
                : null;
            const awaitingCounterWithSlots = awaitingPaymentCounterOffer
                ? { ...awaitingPaymentCounterOffer, _mappedSlots: mapOfferSlotsWithShift(awaitingPaymentCounterOffer, shift, resolvedSlotId) }
                : null;

            if (request !== candidateReviewRequest.current) return;
            setReviewOfferDialog({
                open: true,
                shiftId: shift.id,
                offer: offer ? { ...offer, _mappedSlots: mappedSlots } : null,
                candidate: {
                    ...candidate,
                    pendingConfirmationCounterOffer: pendingCounterWithSlots,
                    awaitingPaymentCounterOffer: awaitingCounterWithSlots,
                },
                slotId: resolvedSlotId,
            });
        },
        [
            resetWorkerRatings,
            selectedLevelByShift,
            tabData,
            getTabKey,
            revealInterest,
            loadTabDataForShift,
            loadWorkerRatings,
            getOfferSlotIds,
        ]
    );

    const handleAcceptOffer = useCallback(
        async (offer: any, targetShiftId: number | null, slotId: number | null) => {
            if (!offer || targetShiftId == null) return;
            const targetShift = shifts.find(s => s.id === targetShiftId);
            const requiresSlot = targetShift ? !((targetShift as any).singleUserOnly) : false;
            const offerSlotIds = getOfferSlotIds(offer);
            const slotMatchesOffer = slotId != null && offerSlotIds.length > 0 ? offerSlotIds.includes(slotId) : true;
            const resolvedSlotId = requiresSlot
                ? (slotMatchesOffer ? slotId : null) ?? offerSlotIds[0] ?? slotId
                : null;
            if (requiresSlot && resolvedSlotId == null) {
                showSnackbar('Select a slot to accept this offer.');
                return;
            }
            const result = await acceptOffer({ offer, shiftId: targetShiftId, slotId: resolvedSlotId }, async () => {
                showSnackbar('Offer sent. Waiting for candidate confirmation.');
                setReviewOfferDialog({ open: false, shiftId: null, offer: null, candidate: null, slotId: null });
                await loadShifts();
                if (targetShift) {
                    const levelKey = selectedLevelByShift[targetShiftId] ?? getCurrentLevelKey(targetShift);
                    await loadTabDataForShift(targetShift, levelKey);
                    await loadCounterOffers(targetShiftId);
                }
            });
            if (result && !result.ok) {
                showSnackbar(result.detail || 'Failed to accept offer');
            }
        },
        [acceptOffer, showSnackbar, loadShifts, shifts, getOfferSlotIds, selectedLevelByShift, loadTabDataForShift, loadCounterOffers]
    );

    const handleRejectOffer = useCallback(
        async (offer: any, targetShiftId: number | null) => {
            if (!offer || targetShiftId == null) return;
            await rejectOffer({ offer, shiftId: targetShiftId }, async () => {
                showSnackbar('Counter offer rejected');
                setReviewOfferDialog({ open: false, shiftId: null, offer: null, candidate: null, slotId: null });
                await loadShifts();
            });
        },
        [rejectOffer, showSnackbar, loadShifts]
    );

    const handleAssignCandidate = useCallback(
        async (userId: number, targetShiftId: number | null, slotId: number | null) => {
            if (!userId || targetShiftId == null) return;
            const result = await handleAccept(targetShiftId, userId, slotId);
            if (result) {
                const targetShift = shifts.find((s) => s.id === targetShiftId);
                const offerId = (result as any)?.offerId ?? (result as any)?.offer_id ?? null;
                // An offer belongs to one worker on one slot: other slots and other open dialogs keep their own state.
                setReviewOfferDialog((prev) => (
                    prev.candidate && prev.shiftId === targetShiftId && prev.candidate.userId === userId && (prev.slotId ?? null) === (slotId ?? null)
                        ? { ...prev, candidate: { ...prev.candidate, pendingConfirmation: true, pendingOfferId: offerId ?? prev.candidate.pendingOfferId } }
                        : prev
                ));
                setTabData((prev) => {
                    const next = { ...prev };
                    Object.entries(next).forEach(([key, value]) => {
                        if (!key.startsWith(`${targetShiftId}_`) || !value) return;
                        const patchRecord = (record: any, listSlotId: number | null = null) => {
                            const recordUserId = getCandidateUserId(record);
                            const recordSlotId = record?.slotId ?? record?.slot_id ?? listSlotId;
                            if (recordUserId !== userId || (slotId != null && Number(recordSlotId) !== slotId)) return record;
                            return {
                                ...record,
                                pendingConfirmation: true,
                                pending_confirmation: true,
                                pendingOfferId: offerId ?? record.pendingOfferId ?? record.pending_offer_id,
                                pending_offer_id: offerId ?? record.pending_offer_id ?? record.pendingOfferId,
                            };
                        };
                        const updated: any = { ...value };
                        if (Array.isArray(updated.interestsAll)) updated.interestsAll = updated.interestsAll.map((record: any) => patchRecord(record));
                        if (updated.interestsBySlot) {
                            updated.interestsBySlot = Object.fromEntries(Object.entries(updated.interestsBySlot).map(([sid, list]) => [
                                sid,
                                Array.isArray(list) ? list.map((record: any) => patchRecord(record, Number(sid))) : list,
                            ]));
                        }
                        if (Array.isArray(updated.members)) updated.members = updated.members.map((record: any) => patchRecord(record));
                        if (updated.membersBySlot) {
                            updated.membersBySlot = Object.fromEntries(Object.entries(updated.membersBySlot).map(([sid, list]) => [
                                sid,
                                Array.isArray(list) ? list.map((record: any) => patchRecord(record, Number(sid))) : list,
                            ]));
                        }
                        next[key] = updated;
                    });
                    return next;
                });
                await loadShifts();
                if (targetShift) {
                    const levelKey = selectedLevelByShift[targetShiftId] ?? getCurrentLevelKey(targetShift);
                    await loadTabDataForShift(targetShift, levelKey);
                }
            }
        },
        [handleAccept, loadShifts, loadTabDataForShift, selectedLevelByShift, shifts]
    );

    const handleBuzzWorker = useCallback(
        async (offerId: number) => {
            if (!offerId || buzzBusyRef.current) return;
            buzzBusyRef.current = true;
            const context = paymentContextRef.current;
            setBuzzLoadingOfferId(offerId);
            try {
                const result = await buzzShiftOffer(offerId);
                if (!currentPaymentContext(context)) return;
                Alert.alert(
                    'Buzz reminder',
                    result?.detail || "Reminder sent. We've gently nudged the candidate to confirm this shift.",
                    [{ text: 'Close' }]
                );
            } catch (error) {
                if (!currentPaymentContext(context)) return;
                console.error('Failed to send confirmation reminder', error);
                const message =
                    (error as any)?.response?.data?.detail ||
                    (error as any)?.data?.detail ||
                    (error as any)?.message ||
                    'Failed to send confirmation reminder';
                Alert.alert('Buzz reminder', message, [{ text: 'Close' }]);
                await loadShifts();
            } finally {
                buzzBusyRef.current = false;
                if (currentPaymentContext(context)) setBuzzLoadingOfferId(null);
            }
        },
        [currentPaymentContext, loadShifts]
    );

    const toggleShiftExpansion = useCallback((targetShiftId: number) => {
        setExpandedShifts(prev => {
            const next = new Set(prev);
            if (next.has(targetShiftId)) {
                next.delete(targetShiftId);
            } else {
                next.add(targetShiftId);
            }
            return next;
        });
    }, []);

    const handleLevelChange = useCallback(
        (shift: Shift, newLevel: EscalationLevelKey) => {
            const currentLevelKey = getCurrentLevelKey(shift);
            if (!isCandidateLevelVisible(newLevel, currentLevelKey, (shift as any).allowedEscalationLevels)) {
                showSnackbar('Escalate to this level to review members status.');
                return;
            }
            setSelectedLevelByShift(prev => ({ ...prev, [shift.id]: newLevel }));
            loadTabDataForShift(shift, newLevel);
        },
        [loadTabDataForShift, showSnackbar]
    );

    const markSlotSeen = useCallback(
        (targetShiftId: number, slotId: number) => {
            const shift = shifts.find((s) => s.id === targetShiftId);
            if (!shift) return;
            const levelKey = selectedLevelByShift[targetShiftId] ?? getCurrentLevelKey(shift);
            const signatureKey = `${targetShiftId}:${levelKey}:${slotId}`;
            const latestSignature = latestSlotSignaturesRef.current[signatureKey];
            if (!latestSignature) return;
            setSeenSlotSignatures((prev) => {
                if (prev[signatureKey] === latestSignature) return prev;
                return { ...prev, [signatureKey]: latestSignature };
            });
            setSlotHasUpdatesByShift((prev) => ({
                ...prev,
                [targetShiftId]: {
                    ...(prev[targetShiftId] || {}),
                    [slotId]: false,
                },
            }));
        },
        [selectedLevelByShift, shifts]
    );

    const handleSlotSelection = useCallback((targetShiftId: number, slotId: number) => {
        setSelectedSlotByShift(prev => ({ ...prev, [targetShiftId]: slotId }));
        markSlotSeen(targetShiftId, slotId);
    }, [markSlotSeen]);

    const handleEditShift = useCallback((shift: Shift) => {
        const pharmacyId = (shift as any).pharmacyDetail?.id ?? (shift as any).pharmacy_detail?.id ?? (shift as any).pharmacy;
        const baseRoute =
            surface.persona === 'organization'
                ? '/organization/post-shift'
                : surface.persona === 'admin'
                    ? (pharmacyId != null ? `/admin/${pharmacyId}/post-shift` : '/admin/post-shift')
                    : '/owner/post-shift';
        router.push({ pathname: baseRoute as any, params: { edit: String(shift.id) } });
    }, [router, surface.persona]);

    const isDedicatedShift = useCallback((shift: Shift) => {
        const shiftAny = shift as any;
        return Boolean(shiftAny.dedicatedUser ?? shiftAny.dedicated_user);
    }, []);

    useEffect(() => {
        const missing = shifts.map(shift => shift.id).filter(id =>
            !Object.prototype.hasOwnProperty.call(counterOffersByShift, id) && !counterOffersLoadingByShift[id]);
        if (missing.length) void loadCounterOffersBatch(missing);
    }, [shifts, counterOffersByShift, counterOffersLoadingByShift, loadCounterOffersBatch]);

    useEffect(() => {
        if (!slotSeenReady) return;

        const nextSignatures: Record<string, string> = {};
        const signaturesForMerge: Record<string, { shiftId: number; slotId: number; signature: string }> = {};

        shifts.forEach((shift) => {
            const isSingleUserShift = Boolean((shift as any).singleUserOnly);
            if (isSingleUserShift) return;

            const slotIds = getSlotIds(shift);
            if (slotIds.length === 0) return;

            const levelKey = selectedLevelByShift[shift.id] ?? getCurrentLevelKey(shift);
            const tabKey = getTabKey(shift.id, levelKey);
            const currentTabData = tabData[tabKey] || { loading: false };

            // Avoid creating a false "seen baseline" from empty/loading state.
            const tabDataReady = Object.prototype.hasOwnProperty.call(tabData, tabKey) && !currentTabData.loading;
            if (!tabDataReady) return;

            // Slot signatures include offers, so wait until they are loaded.
            const offersReady = Object.prototype.hasOwnProperty.call(counterOffersByShift, shift.id);
            if (!offersReady) return;

            const offers = counterOffersByShift[shift.id] || [];

            slotIds.forEach((slotId) => {
                const signature =
                    levelKey === PUBLIC_LEVEL_KEY
                        ? buildPublicSlotSignature(slotId, currentTabData.interestsAll || [], offers)
                        : buildMemberSlotSignature(slotId, currentTabData.membersBySlot?.[slotId] || [], offers);
                const signatureKey = `${shift.id}:${levelKey}:${slotId}`;
                nextSignatures[signatureKey] = signature;
                signaturesForMerge[signatureKey] = { shiftId: shift.id, slotId, signature };
            });
        });

        latestSlotSignaturesRef.current = nextSignatures;
        const { mergedSeen, updatesByShift } = mergeSlotSignatures(seenSlotSignatures, signaturesForMerge);
        setSlotHasUpdatesByShift(prev => unchangedSlotState(prev, updatesByShift));
        setSeenSlotSignatures(prev => unchangedSlotState(prev, mergedSeen));
    }, [
        shifts,
        tabData,
        counterOffersByShift,
        selectedLevelByShift,
        getTabKey,
        seenSlotSignatures,
        slotSeenReady,
    ]);

    const orderedShifts = useMemo(() => {
        const list = paymentQueue ? shiftsAwaitingPayment(shifts) : [...shifts];
        list.sort((a, b) => {
            const aDedicated = isDedicatedShift(a) ? 1 : 0;
            const bDedicated = isDedicatedShift(b) ? 1 : 0;
            return bDedicated - aDedicated;
        });
        return list;
    }, [shifts, isDedicatedShift, paymentQueue]);

    if (!surface.ready || (shiftsLoading && shifts.length === 0 && (!explicitDetail || surface.canManageShifts))
        || (explicitDetail && surface.canManageShifts && linked?.booked)) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState kind="loading" title="Loading active shifts…" style={styles.stateCard} />
            </SafeAreaView>
        );
    }

    if (explicitDetail && (!surface.canManageShifts || shiftsError || shifts.length === 0)) {
        const denied = !surface.canManageShifts || shiftsErrorStatus === 401 || shiftsErrorStatus === 403;
        const retry = !denied && shiftsError != null && shiftsErrorStatus !== 404;
        const centre = surface.persona ? shiftRoute(surface.persona, {}) : null;
        const dashboard = surface.persona === 'admin' ? '/admin'
            : surface.persona === 'organization' ? '/organization/dashboard'
            : surface.persona === 'owner' ? '/owner/dashboard' : null;
        const destination = !surface.canManageShifts && dashboard ? dashboard : centre;
        const actionLabel = destination === dashboard ? 'Open dashboard' : 'Open Shift Centre';
        const openDestination = destination ? () => router.replace(destination as any) : undefined;
        return (
            <SafeAreaView style={[styles.container, { padding: space.lg }]} edges={['left', 'right']}>
                <ContentState
                    kind={retry ? 'error' : denied ? 'forbidden' : 'empty'}
                    title={retry ? 'This shift couldn’t load' : 'Shift unavailable'}
                    description={retry ? 'Try again to see the latest details.' : !surface.canManageShifts ? 'This workspace can’t open the shift.' : 'Open your Shift Centre to find a shift in this workspace.'}
                    actionLabel={retry ? 'Try again' : openDestination ? actionLabel : undefined}
                    onAction={retry ? loadShifts : openDestination}
                    secondaryAction={retry && openDestination ? { label: actionLabel, onAction: openDestination } : undefined}
                />
            </SafeAreaView>
        );
    }

    if (!surface.canManageShifts) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="forbidden"
                    title="No shift management access"
                    description="You do not have permission to manage shifts in this scope. If you think this is a mistake, contact the pharmacy’s owner or admin."
                    style={styles.stateCard}
                />
            </SafeAreaView>
        );
    }

    if (shiftsError) {
        const isForbidden = shiftsErrorStatus === 401 || shiftsErrorStatus === 403;
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind={isForbidden ? 'forbidden' : 'error'}
                    title={isForbidden ? 'No shift management access' : 'Active shifts did not load'}
                    description={isForbidden ? 'This workspace couldn’t load active shifts.' : 'Try again to see the latest active shifts in this workspace.'}
                    actionLabel="Try again"
                    onAction={loadShifts}
                    style={styles.stateCard}
                />
            </SafeAreaView>
        );
    }

    if (orderedShifts.length === 0) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="empty"
                    title={paymentQueue ? 'No bookings waiting for payment' : 'No active shifts'}
                    description={paymentQueue
                        ? 'No accepted offers in this workspace are waiting for payment.'
                        : 'Shifts you post appear here while they are being filled.'}
                    actionLabel={paymentQueue ? 'View all active shifts' : postShiftPath ? 'Post a shift' : undefined}
                    onAction={paymentQueue ? onClearPaymentQueue : postShiftPath ? handlePostShift : undefined}
                    style={styles.stateCard}
                />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <ScrollView
                ref={scrollRef}
                contentContainerStyle={styles.content}
                onContentSizeChange={() => scrollToLinkedShift()}
            >
                <View style={styles.pageHeader}>
                    <Text accessibilityRole="header" style={styles.title}>{paymentQueue ? 'Bookings waiting for payment' : title}</Text>
                    <Text style={styles.subtitle}>{paymentQueue ? 'Open a shift to review its accepted offers.' : 'Manage and track your live shifts'}</Text>
                    {paymentQueue && onClearPaymentQueue ? (
                        <Button mode="text" onPress={onClearPaymentQueue}>View all active shifts</Button>
                    ) : null}
                    {!paymentQueue && postShiftPath ? (
                        <ScalePressable
                            static
                            pressBg
                            onPress={handlePostShift}
                            accessibilityRole="button"
                            accessibilityLabel="Post a new shift"
                            style={styles.postShiftAction}
                        >
                            <Plus size={18} color={colors.surfaceBg} strokeWidth={2} />
                            <Text style={styles.postShiftActionText}>Post shift</Text>
                        </ScalePressable>
                    ) : null}
                </View>
                <ActiveShiftCards
                    data={{
                        orderedShifts,
                        paymentClock,
                        tabData,
                        counterOffersByShift,
                        counterOffersLoadingByShift,
                        counterOffersErrorByShift,
                    }}
                    state={{
                        expandedShifts,
                        selectedLevelByShift,
                        selectedSlotByShift,
                        paymentSlotSelection,
                        setPaymentSlotSelection,
                        pillPayingShiftId,
                        sharingShiftId,
                        actionLoading,
                        slotHasUpdatesByShift,
                        revealingInterestId,
                        buzzLoadingOfferId,
                        reviewLoadingId,
                        setDeleteConfirmDialog,
                        setSelectedLevelByShift,
                    }}
                    actions={{
                        getTabKey,
                        resolveSlotId,
                        isDedicatedShift,
                        handlePayWithStripe,
                        handlePayWithPills,
                        handleShare,
                        handleEditShift,
                        toggleShiftExpansion,
                        handleLevelChange,
                        handleEscalate,
                        loadTabDataForShift,
                        loadCounterOffers,
                        loadShifts,
                        onShiftLayout: handleShiftLayout,
                        handleRevealInterest,
                        handleSlotSelection,
                        handleReviewOffer,
                        handleBuzzWorker,
                        handleReviewCandidate,
                    }}
                />
            </ScrollView>

            <ConfirmDialog
                open={Boolean(reviewedBooking)}
                title={reviewedBooking?.gated
                    ? reviewedBooking.gated.tender === 'pills' ? 'Review booking with Pills' : 'Review booking'
                    : reviewedBooking?.quote && !reviewedBooking.quote.free ? 'Review the platform fee' : 'Confirm booking without a platform fee?'}
                body={reviewedBooking ? (
                    <View style={{ gap: space.sm }}>
                        {confirmationOptions.length > 0 ? (
                            <View style={{ gap: space.sm }}>
                                <Text accessibilityRole="header" variant="titleSmall">Dates this will book</Text>
                                {confirmationOptions.map((option) => (
                                    <View key={option.offerId} style={{ gap: space.xs }}>
                                        <Text variant="titleSmall">{option.candidateName}{option.reducedDateProposal ? ' · Original accepted dates' : ''}</Text>
                                        {option.occurrences.map((row) => (
                                            <Text key={row.occurrenceId}>{formatAuSlotDateTime(row)}{formatBookingHourlyPay(row.agreedRate)}</Text>
                                        ))}
                                        {option.reducedDateProposal ? (
                                            <>
                                                <Text accessibilityRole="header" variant="titleSmall">Pending proposed dates (reduction not applied)</Text>
                                                {option.reducedDateProposal.occurrences?.map((row) => (
                                                    <Text key={`${row.slotId ?? "legacy"}:${row.date}:${row.startTime}:${row.endTime}`}>{formatAuSlotDateTime(row)}</Text>
                                                ))}
                                                <Text>The worker still needs to agree to the reduced schedule. This confirmation books the original accepted dates.</Text>
                                            </>
                                        ) : null}
                                    </View>
                                ))}
                            </View>
                        ) : null}
                        {reviewedBooking.gated?.tender === 'pills'
                            ? <Text>Use Pills to pay the platform fee for the selected accepted dates. Worker pay is separate.</Text>
                            : reviewedBooking.quote && !reviewedBooking.quote.free
                            ? <Text>{'ChemistTasker platform fee: AUD $' + (reviewedBooking.quote.amountCents / 100).toFixed(2) + ' for the selected accepted dates. Worker pay is separate. The booking is confirmed after payment succeeds.'}</Text>
                            : reviewedBooking.quote?.free ? <Text>The agreed worker pay still applies. There is no platform fee for this booking.</Text>
                            : !reviewedBooking.gated && !reviewedBooking.paymentAgreementSelection
                                ? <Text>This confirms the selected accepted dates. The agreed worker pay still applies. ChemistTasker will check the booking and any trial allowance before confirming.</Text>
                                : null}
                        {selectedCountdown ? <Text>{selectedCountdown}</Text> : null}
                        {reviewedBooking.quote?.bookingAgreement ? (
                            <View style={{ gap: space.sm }}>
                                <Text accessibilityRole="header">Booking payment terms</Text>
                                <Text>{reviewedBooking.quote.bookingAgreement.documents.bookingPayment.text}</Text>
                                <Text accessibilityRole="header">Cancellation terms</Text>
                                <Text>{reviewedBooking.quote.bookingAgreement.documents.cancellation.text}</Text>
                            </View>
                        ) : null}
                        {reviewedBooking.gated?.agreement ? <CancellationPolicyReview manager policy={reviewedBooking.gated.agreement.policy} /> : null}
                        {reviewedBooking.gated?.agreement?.status === 'ready' || (!reviewedBooking.gated && reviewedBooking.paymentAgreementSelection) ? (
                            <CancellationPolicyConsent checked={bookingConsent === reviewedBooking} disabled={confirmingBooking}
                                label={reviewedBooking.paymentAgreementSelection ? 'I agree to the payment and cancellation terms for this booking.' : undefined}
                                onToggle={() => {
                                    if (activeBooking.current !== reviewedBooking || !currentPaymentContext(reviewedBooking.context)
                                        || paymentBusyRef.current || !bookingSelectionCurrent(reviewedBooking)) return;
                                    approvedBooking.current = approvedBooking.current === reviewedBooking ? null : reviewedBooking;
                                    setBookingConsent(approvedBooking.current);
                                }} />
                        ) : reviewedBooking.gated?.loading ? <Text accessibilityLiveRegion="polite">Loading the current booking terms…</Text>
                            : reviewedBooking.gated ? <Text accessibilityRole="alert">{reviewedBooking.gated.agreement?.status === 'worker_review_required'
                            ? 'The worker needs to agree to the current cancellation pay policy before you can confirm this booking.'
                            : 'Could not verify the current booking terms. Try reviewing again before you confirm.'}</Text> : null}
                    </View>
                ) : null}
                confirmLabel={reviewedBooking?.gated && reviewedBooking.gated.agreement?.status !== 'ready' ? 'Review again'
                    : reviewedBooking?.gated?.tender === 'pills' ? 'Confirm with Pills'
                    : reviewedBooking?.quote && !reviewedBooking.quote.free ? 'Continue to payment' : 'Confirm booking'}
                busyLabel={reviewedBooking?.gated?.loading ? 'Loading…' : 'Confirming…'}
                busy={confirmingBooking || Boolean(reviewedBooking?.gated?.loading)}
                confirmDisabled={Boolean(reviewedBooking?.gated?.loading)
                    || (Boolean(reviewedBooking?.quote?.bookingAgreement || reviewedBooking?.gated?.agreement?.status === 'ready')
                        && bookingConsent !== reviewedBooking)}
                destructive={false}
                onClose={() => { if (!paymentBusyRef.current && activeBooking.current === reviewedBooking) updateBooking(null); }}
                onConfirm={() => {
                    if (reviewedBooking?.gated && reviewedBooking.gated.agreement?.status !== 'ready') void retryCancellationPreview(reviewedBooking);
                    else void confirmBooking();
                }}
            />
            <ConfirmDialog
                open={deleteConfirmDialog.open}
                title="Delete Shift"
                body="Are you sure you want to delete this shift? This action cannot be undone."
                confirmLabel="Delete"
                busyLabel="Deleting…"
                busy={deleteConfirmDialog.shiftId ? actionLoading[`delete_${deleteConfirmDialog.shiftId}`] ?? false : false}
                destructive
                onClose={() => setDeleteConfirmDialog({ open: false, shiftId: null })}
                onConfirm={async () => {
                    if (deleteConfirmDialog.shiftId) {
                        const success = await handleDelete(deleteConfirmDialog.shiftId);
                        if (success) {
                            setDeleteConfirmDialog({ open: false, shiftId: null });
                        }
                    }
                }}
            />

            <CounterOfferDialog
                visible={reviewOfferDialog.open}
                offer={reviewOfferDialog.offer}
                candidate={reviewOfferDialog.candidate}
                slotId={reviewOfferDialog.slotId}
                assignLabel={reviewOfferDialog.slotId != null ? 'Assign to Slot' : 'Assign to Shift'}
                assignLoading={
                    reviewOfferDialog.shiftId != null && reviewOfferDialog.candidate?.userId != null
                        ? actionLoading[`accept_${reviewOfferDialog.shiftId}_${reviewOfferDialog.candidate.userId}_${reviewOfferDialog.slotId ?? 'all'}`] ?? false
                        : false
                }
                workerRatingSummary={workerRatingSummary}
                workerRatingComments={workerRatingComments}
                workerCommentsPage={workerCommentsPage}
                workerCommentsPageCount={workerCommentsPageCount}
                counterActionLoading={counterActionLoading}
                onDismiss={() => {
                    candidateReviewRequest.current += 1;
                    resetWorkerRatings();
                    setReviewOfferDialog({ open: false, shiftId: null, offer: null, candidate: null, slotId: null });
                }}
                onAccept={(offer) => handleAcceptOffer(offer, reviewOfferDialog.shiftId, reviewOfferDialog.slotId)}
                onReject={(offer) => handleRejectOffer(offer, reviewOfferDialog.shiftId)}
                onAssign={(userId, slotId) => handleAssignCandidate(userId, reviewOfferDialog.shiftId, slotId)}
                onPageChange={(page) => {
                    if (reviewOfferDialog.candidate) {
                        const userId = (reviewOfferDialog.offer?.user as any)?.id ?? reviewOfferDialog.candidate?.userId;
                        if (userId) {
                            loadWorkerRatings(userId, page);
                        }
                    }
                }}
            />

            <Snackbar
                visible={snackbarOpen}
                onDismiss={() => setSnackbarOpen(false)}
                duration={4000}
            >
                {snackbarMessage}
            </Snackbar>
        </SafeAreaView>
    );
};

function CheckoutReturnNotice({ shiftId, checkoutId }: { shiftId: number | null; checkoutId: string | null }) {
    const [revision, setRevision] = useState(0);
    const [message, setMessage] = useState('Checking recorded booking status…');
    useEffect(() => {
        let current = true;
        if (!shiftId || !checkoutId) {
            setMessage('Checkout returned without a reference. Review confirmed bookings before taking further payment action.');
            return;
        }
        setMessage('Checking recorded booking status…');
        getFulfillmentCheckoutStatus(shiftId, checkoutId).then(result => {
            if (current) setMessage(result.message);
        }).catch(() => {
            if (current) setMessage('Unable to verify this checkout. Refresh its status before paying again.');
        });
        return () => { current = false; };
    }, [shiftId, checkoutId, revision]);
    return <View style={styles.stateCard}>
        <Text accessibilityLiveRegion="polite">{message}</Text>
        {shiftId && checkoutId ? <ScalePressable accessibilityRole="button" accessibilityLabel="Refresh checkout status"
            onPress={() => setRevision(v => v + 1)}><Text style={{ padding: 12 }}>Refresh status</Text></ScalePressable> : null}
    </View>;
}

// GAP 1 FIX: Key the whole centre by surface.scopeKey + shiftId so cards and dialogs never survive scope/shift changes
const ActiveShiftsPage: React.FC<ActiveShiftsPageProps> = ({ shiftId = null, title = 'Active Shifts', paymentQueue = false, onClearPaymentQueue }) => {
    const surface = useShiftSurface();
    const { user } = useAuth();
    const params = useLocalSearchParams<{ shift_id?: string; slot_id?: string; notification_id?: string; _ntf?: string; payment?: string; checkout_id?: string }>();
    const activeShiftId = shiftId ?? positiveShiftLinkId(params.shift_id);
    const slotId = positiveShiftLinkId(params.slot_id);
    const notificationKey = params.notification_id ?? params._ntf ?? null;
    const centreKey = buildActiveShiftsScopeKey(surface.scopeKey, activeShiftId);

    const centre = <ActiveShiftsCentre
        key={centreKey}
        surface={surface}
        shiftId={activeShiftId}
        routeSlotId={slotId}
        notificationKey={notificationKey}
        title={title}
        explicitDetail={shiftId != null}
        paymentQueue={paymentQueue && activeShiftId == null}
        onClearPaymentQueue={onClearPaymentQueue}
    />;
    if (surface.ready && surface.canManageShifts && ['success', 'cancel', 'cancelled'].includes(params.payment ?? '')) {
        return <View style={{ flex: 1 }}>
            <CheckoutReturnNotice key={`${user?.id}:${centreKey}:${params.checkout_id}`} shiftId={activeShiftId} checkoutId={params.checkout_id ?? null} />
            {centre}
        </View>;
    }
    return centre;
};

export default ActiveShiftsPage;
