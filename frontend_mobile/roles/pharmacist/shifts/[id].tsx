import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Snackbar } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Lock, Sparkles } from 'lucide-react-native';
import {
    Shift,
    ShiftCounterOfferPayload,
    ShiftOffer,
    ShiftOfferAcceptancePayload,
    acceptShiftOfferService as acceptWorkerShiftOfferService,
    declineShiftOfferService as declineWorkerShiftOfferService,
    fetchShiftOffersService as fetchWorkerShiftOffersService,
    expressInterestInShiftService,
    submitShiftCounterOfferService,
    fetchShiftInterests,
    fetchShiftRejections,
    fetchWorkerShiftDetailService,
    rejectShiftService,
} from '@chemisttasker/shared-core';
import { Button, ConfirmDialog, ContentState } from '@/components/ui';
import { triggerHaptic } from '@/components/ui/ScalePressable';
import { colors, font, radius, space, type } from '@/constants/tokens';
import { currentCancellationTerms } from '@/roles/shared/shifts/cancellation-policy-review';
import { useOfferReviewScope } from '@/roles/shared/shifts/useOfferReviewScope';
import { useAuth } from '@/context/AuthContext';
import { useShiftSurface } from '@/roles/shared/shifts/useShiftSurface';
import { publicApplicationRoleReason } from '@/roles/shared/shifts/publicApplicationEligibility';
import ShiftsBoard from '@/roles/shared/shifts/ShiftsBoard';
import ShiftEngagementTermsDialog from '@/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog';
import { getShiftPharmacyName } from '@/roles/shared/shifts/ShiftsBoard/utils/shift';
import {
    TermsAcceptanceState,
    beginOfferMutation,
    canAcceptOffer,
    createOfferMutationTracker,
    createTermsAcceptanceState,
    dismissTermsAcceptance,
    dropCachedOfferPreviews,
    endOfferMutation,
    getErrorHttpStatus,
    isExplorerShiftRestricted,
    isTermsChangedError,
    isTermsDialogVisible,
    releaseOfferMutation,
    resolveOfferAcceptanceResult,
    resolveWorkerShiftOffer,
    selectOffersForTerms,
    transitionReloadFailure,
    transitionReloadStart,
    transitionReloadSuccess,
    transitionTermsChanged,
} from '@/roles/shared/shifts/workerShiftDetailLogic';

class ShiftDetailReadFailure {
    constructor(readonly reason: unknown) {}
}

const EMPTY_SHIFTS: Shift[] = [];
const EMPTY_OFFERS: ShiftOffer[] = [];
const offerDay = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const datedOfferLabel = (offer: ShiftOffer | null | undefined) => {
    const day = offer?.offeredSlotDate;
    if (!Number.isSafeInteger(offer?.slot) || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const date = new Date(`${day}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? offerDay.format(date) : null;
};
const sameOfferedTerms = (a: ShiftOffer, b: ShiftOffer) =>
    a.slot === b.slot && a.offeredSlotDate === b.offeredSlotDate
    && a.slotDetail?.startTime === b.slotDetail?.startTime && a.slotDetail?.endTime === b.slotDetail?.endTime
    && a.updatedAt === b.updatedAt
    && a.engagementTermsPreview?.termsVersion === b.engagementTermsPreview?.termsVersion;

// Read one offer independently of status so distinguished outcomes (declined / expired)
// do not look like transport failures. The pending gate is itself still exact and fail-closed.
const readPendingOffer = async (id: number) => {
    try {
        const rows = await fetchWorkerShiftOffersService({ offerIds: [id] });
        return rows.filter(row => row.id === id && row.status === 'PENDING'
            && (row.expiresAt == null || Date.parse(row.expiresAt) > Date.now()));
    } catch (error) {
        if (getErrorHttpStatus(error) === 404) return EMPTY_OFFERS;
        throw error;
    }
};
const keepEmpty = <T,>(next: T[]) => (prev: T[]) => (prev.length === 0 && next.length === 0 ? prev : next);

const getErrorMessage = (error: unknown, fallback: string) => {
    const detail = (error as any)?.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (error instanceof Error && error.message) return error.message;
    return fallback;
};

const isSlotIdRequiredError = (error: unknown) => {
    const detail = (error as any)?.response?.data?.detail;
    const message = error instanceof Error ? error.message : null;
    return [detail, message].some((value) => typeof value === 'string' && value.includes('slot_id is required'));
};

const rejectSlotIdsWithBatchFallback = async (shiftId: number, slotIds: number[]) => {
    try {
        await rejectShiftService({ shiftId, slotIds } as any);
    } catch (err) {
        if (!isSlotIdRequiredError(err)) throw err;
        await Promise.all(slotIds.map((slotId) => rejectShiftService({ shiftId, slotId })));
    }
};

const coerceId = (value: unknown) => {
    return typeof value === 'number' ? value : null;
};

const coerceSlotId = (value: unknown) => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) {
        return Number(value);
    }
    return null;
};

export default function WorkerShiftDetailPage() {
    const { id, offer_id, offerId } = useLocalSearchParams<{ id?: string; offer_id?: string; offerId?: string }>();
    const surface = useShiftSurface();
    if (!surface.ready) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState kind="loading" style={styles.state} />
            </SafeAreaView>
        );
    }
    const targetOffer = offer_id ?? offerId;
    return <ScopedWorkerShiftDetail key={`${surface.scopeKey}:${id ?? ''}:${targetOffer ?? ''}`} id={id} offerParam={targetOffer} surface={surface} />;
}

function ScopedWorkerShiftDetail({ id, offerParam, surface }: { id?: string; offerParam?: string; surface: ReturnType<typeof useShiftSurface> }) {
    const router = useRouter();
    const { user } = useAuth();
    const targetOfferId = offerParam === undefined ? undefined : typeof offerParam === 'string' && /^[1-9]\d*$/.test(offerParam)
        ? Number(offerParam) : Number.NaN;
    const exactOfferRequested = targetOfferId !== undefined;
    const requestGen = useRef(0);
    const [shift, setShift] = useState<Shift | null>(null);
    const latestShift = useRef<Shift | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [restrictedStatus, setRestrictedStatus] = useState<number | null>(null);
    const [shiftUnavailable, setShiftUnavailable] = useState(false);
    const retryingDetail = useRef(false);
    const [offers, setOffers] = useState<ShiftOffer[]>([]);
    const [termsState, setTermsState] = useState<TermsAcceptanceState>(() => createTermsAcceptanceState());
    const review = useOfferReviewScope([user?.id, surface.scopeKey, id, offerParam].join(':'));
    const [loadedOfferScope, setLoadedOfferScope] = useState<typeof review.current | null>(null);
    const ownerOfTerms = useRef<typeof review.current | null>(null);
    const latestTerms = useRef(termsState);
    latestTerms.current = termsState;
    const policyPosting = useRef(false);
    const [confirmAcceptOffer, setConfirmAcceptOffer] = useState<ShiftOffer | null>(null);
    const [termsAcceptOpen, setTermsAcceptOpen] = useState(false);
    const [declineOffer, setDeclineOffer] = useState<ShiftOffer | null>(null);
    const [offerActionBusy, setOfferActionBusy] = useState(false);
    const [offerActionError, setOfferActionError] = useState<string | null>(null);
    const [offerReceipt, setOfferReceipt] = useState<{ scope: typeof review.current; title: string; detail: string } | null>(null);
    const receipt = offerReceipt?.scope === review.current ? offerReceipt : null;
    const offerMutationTracker = useRef(createOfferMutationTracker());
    const pendingOfferReview = useRef<AbortController | null>(null);

    const applicationInFlight = useRef(false);
    const [applicationPending, setApplicationPending] = useState(false);
    const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
    const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
    const [rejectedShiftIds, setRejectedShiftIds] = useState<number[]>([]);
    const [rejectedSlotIds, setRejectedSlotIds] = useState<number[]>([]);
    const [snackbar, setSnackbar] = useState<{ open: boolean; message: string | null }>(
        { open: false, message: null }
    );

    useEffect(() => () => {
        requestGen.current += 1;
        pendingOfferReview.current?.abort();
        releaseOfferMutation(offerMutationTracker.current);
    }, []);

    const loadShift = useCallback(async (reviewedOfferId?: number) => {
        if (!review.owns()) return;
        const req = ++requestGen.current;
        if (!id || !user) {
            setLoading(false);
            return;
        }
        const shiftId = typeof id === 'string' && /^[1-9]\d*$/.test(id) ? Number(id) : Number.NaN;
        if (!Number.isSafeInteger(shiftId)) {
            if (!exactOfferRequested) setShiftUnavailable(true);
            setError('Invalid shift identifier.');
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        setRestrictedStatus(null);
        setShiftUnavailable(false);
        setTermsState((prev) => transitionReloadStart(prev));
        try {
            const [detail, interests, rejections, pendingOffers, reviewedOffers] = await Promise.all([
                fetchWorkerShiftDetailService(shiftId).catch(reason => { throw new ShiftDetailReadFailure(reason); }),
                fetchShiftInterests({ userId: user.id }),
                fetchShiftRejections({ userId: user.id }),
                exactOfferRequested
                    ? targetOfferId !== undefined && Number.isSafeInteger(targetOfferId) ? readPendingOffer(targetOfferId) : []
                    : fetchWorkerShiftOffersService({ status: 'PENDING' }),
                exactOfferRequested || reviewedOfferId == null ? [] : fetchWorkerShiftOffersService({
                    status: 'PENDING', offerIds: [reviewedOfferId],
                }),
            ]);
            if (!review.owns() || req !== requestGen.current) return;

            const pendingList = (pendingOffers || []).filter((offer) =>
                String(offer.status ?? '').toUpperCase() === 'PENDING' && (exactOfferRequested || offer.id !== reviewedOfferId)
            ).concat(reviewedOffers);
            latestShift.current = detail as Shift;
            setShift(detail as Shift);
            setOffers(keepEmpty(pendingList));
            if (exactOfferRequested) setLoadedOfferScope(review.current);
            setTermsState((prev) => transitionReloadSuccess(prev, pendingList));

            const nextAppliedSlots = new Set<number>();
            const nextAppliedShifts = new Set<number>();
            (interests || []).forEach((interest: any) => {
                const slotId = coerceSlotId(interest?.slotId ?? interest?.slot_id ?? interest?.slot);
                if (slotId != null) {
                    nextAppliedSlots.add(slotId);
                    return;
                }
                const shiftIdValue = coerceId(interest?.shift) ?? coerceId(interest?.shift_id);
                if (shiftIdValue != null) {
                    nextAppliedShifts.add(shiftIdValue);
                }
            });

            const nextRejectedSlots = new Set<number>();
            const nextRejectedShifts = new Set<number>();
            (rejections || []).forEach((rejection: any) => {
                const slotId = coerceSlotId(rejection?.slotId ?? rejection?.slot_id ?? rejection?.slot);
                if (slotId != null) {
                    nextRejectedSlots.add(slotId);
                    return;
                }
                const shiftIdValue = coerceId(rejection?.shift) ?? coerceId(rejection?.shift_id);
                if (shiftIdValue != null) {
                    nextRejectedShifts.add(shiftIdValue);
                }
            });

            setAppliedSlotIds(keepEmpty(Array.from(nextAppliedSlots)));
            setAppliedShiftIds(keepEmpty(Array.from(nextAppliedShifts)));
            setRejectedSlotIds(keepEmpty(Array.from(nextRejectedSlots)));
            setRejectedShiftIds(keepEmpty(Array.from(nextRejectedShifts)));
        } catch (err) {
            if (!review.owns() || req !== requestGen.current) return;
            const detailFailed = err instanceof ShiftDetailReadFailure;
            const reason = detailFailed ? err.reason : err;
            const status = getErrorHttpStatus(reason);
            if (isExplorerShiftRestricted(null, surface, status)) {
                setRestrictedStatus(status);
            } else if (!exactOfferRequested && detailFailed && (status === 403 || status === 404 || status === 410)) {
                setShiftUnavailable(true);
            } else {
                setError(getErrorMessage(reason, 'Failed to load shift details.'));
            }
            setTermsState((prev) =>
                transitionReloadFailure(prev, 'Shift engagement terms have changed. Failed to refresh terms. Please retry.')
            );
        } finally {
            if (review.owns() && req === requestGen.current) setLoading(false);
        }
    }, [exactOfferRequested, id, review.current, surface, targetOfferId, user]);

    useEffect(() => {
        void loadShift();
    }, [loadShift]);

    const shifts = useMemo(() => (shift ? [shift] : EMPTY_SHIFTS), [shift]);
    const activeOffer = useMemo(
        () => shift && (!exactOfferRequested || loadedOfferScope === review.current)
            ? resolveWorkerShiftOffer({ offers, offerId: targetOfferId, shiftId: shift.id }) : null,
        [exactOfferRequested, loadedOfferScope, offers, review.current, shift, targetOfferId],
    );
    const activeOfferRate = useMemo(
        () =>
            (activeOffer as any)?.hourlyRate ??
            (activeOffer?.engagementTermsPreview as any)?.occurrences?.[0]?.agreedRate ??
            (activeOffer?.engagementTermsPreview as any)?.agreedRate ??
            null,
        [activeOffer],
    );

    const applicationUnavailableReason = (targetShift: Shift) => {
        const current = latestShift.current;
        if (current?.id === targetShift.id && current.visibility === 'PLATFORM' && current.canApply === false) {
            return publicApplicationRoleReason(current);
        }
        return targetShift.visibility === 'PLATFORM' ? publicApplicationRoleReason(targetShift) : undefined;
    };

    const requireApplicationRole = (targetShift: Shift) => {
        const reason = applicationUnavailableReason(targetShift);
        if (reason) throw new Error(reason);
    };

    const submitApplication = async (
        targetShift: Shift,
        selection: { slotId: number | null } | { slotIds: number[] },
    ) => {
        // State disables the controls; the ref also closes the gap before React repaints.
        if (!review.owns() || applicationInFlight.current) throw new Error('Application action is unavailable.');
        applicationInFlight.current = true;
        setApplicationPending(true);
        try {
            requireApplicationRole(targetShift);
            await expressInterestInShiftService({ shiftId: targetShift.id, ...selection });
            if (!review.owns()) return;
            const slotIds = 'slotIds' in selection ? selection.slotIds
                : selection.slotId === null ? [] : [selection.slotId];
            if (slotIds.length) {
                setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...slotIds])));
            } else {
                setAppliedShiftIds((prev) => Array.from(new Set([...prev, targetShift.id])));
            }
        } catch (err) {
            if (review.owns()) {
                const status = getErrorHttpStatus(err);
                const fallback = 'Could not send your application. Try again.';
                setSnackbar({
                    open: true,
                    message: status == null || status >= 500 ? fallback : getErrorMessage(err, fallback),
                });
            }
            throw err;
        } finally {
            applicationInFlight.current = false;
            if (review.owns()) setApplicationPending(false);
        }
    };

    const handleApplyAll = (targetShift: Shift) => {
        const shiftSlots = targetShift.slots ?? [];
        return submitApplication(targetShift, targetShift.singleUserOnly || shiftSlots.length === 0
            ? { slotId: null }
            : { slotIds: shiftSlots.map((slot) => slot.id) });
    };

    const handleApplySlot = (targetShift: Shift, slotId: number) => submitApplication(targetShift, { slotId });

    const handleRejectShift = async (targetShift: Shift) => {
        try {
            await rejectShiftService({ shiftId: targetShift.id, slotId: null });
            setRejectedShiftIds((prev) => Array.from(new Set([...prev, targetShift.id])));
        } catch (err) {
            setSnackbar({
                open: true,
                message: getErrorMessage(err, 'Failed to reject shift.'),
            });
            throw err;
        }
    };

    const handleRejectSlot = async (targetShift: Shift, slotId: number) => {
        try {
            await rejectShiftService({ shiftId: targetShift.id, slotId });
            setRejectedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
        } catch (err) {
            setSnackbar({
                open: true,
                message: getErrorMessage(err, 'Failed to reject slot.'),
            });
            throw err;
        }
    };

    const handleApplySlots = async (targetShift: Shift, slotIds: number[]) => {
        const uniqueSlotIds = Array.from(new Set(slotIds)).filter((slotId) => Number.isFinite(slotId));
        if (uniqueSlotIds.length === 0) return;
        await submitApplication(targetShift, { slotIds: uniqueSlotIds });
    };

    const handleRejectSlots = async (targetShift: Shift, slotIds: number[]) => {
        try {
            await rejectSlotIdsWithBatchFallback(targetShift.id, slotIds);
            setRejectedSlotIds((prev) => Array.from(new Set([...prev, ...slotIds])));
        } catch (err) {
            setSnackbar({
                open: true,
                message: getErrorMessage(err, 'Failed to reject selected slots.'),
            });
            throw err;
        }
    };

    const handleSubmitCounterOffer = async (payload: ShiftCounterOfferPayload, key?: string) => {
        try {
            const current = latestShift.current;
            if (current?.id === payload.shiftId) requireApplicationRole(current);
            return await submitShiftCounterOfferService(payload, key);
        } catch (err) {
            setSnackbar({
                open: true,
                message: getErrorMessage(err, 'Failed to submit counter offer.'),
            });
            throw err;
        }
    };

    const handleAcceptOffer = async (cachedOffer: ShiftOffer) => {
        if (!review.owns() || pendingOfferReview.current || policyPosting.current) return;
        if (ownerOfTerms.current !== review.current) {
            latestTerms.current = createTermsAcceptanceState();
            setTermsState(latestTerms.current);
            setConfirmAcceptOffer(null);
        }
        ownerOfTerms.current = review.current;
        const request = new AbortController();
        pendingOfferReview.current = request;
        setOfferActionError(null);
        setOfferActionBusy(true);
        let offer: ShiftOffer;
        try {
            [offer] = await fetchWorkerShiftOffersService({
                status: 'PENDING', offerIds: [cachedOffer.id], signal: request.signal,
            });
            if (!review.owns() || request.signal.aborted) return;
            if (!offer || offer.id !== cachedOffer.id) {
                setOfferActionError('This offer is no longer available.');
                return;
            }
            setOffers((prev) => prev.map((item) => item.id === offer.id ? offer : item));
        } catch {
            if (review.owns() && !request.signal.aborted) setOfferActionError('Could not refresh this offer. Please try again.');
            return;
        } finally {
            pendingOfferReview.current = null;
            if (review.owns() && !request.signal.aborted) setOfferActionBusy(false);
        }
        const selection = selectOffersForTerms(latestTerms.current, [offer]);
        if (selection.needsReload) {
            setTermsState(selection.state);
            setTermsAcceptOpen(true);
            void loadShift(offer.id);
            return;
        }
        const check = canAcceptOffer(offer);
        if (check.requiresTerms || offer.engagementTermsPreview?.blocked || offer.engagementTermsPreview?.scheduleOverlapWarning === true
            || offer.engagementTermsPreview?.cancellationPolicyConsentRequired === true) {
            setTermsState(selection.state);
            setTermsAcceptOpen(true);
            return;
        }
        if (!check.allowed) {
            setSnackbar({ open: true, message: check.reason ?? 'This offer cannot be accepted yet.' });
            return;
        }
        setConfirmAcceptOffer(offer);
    };

    const executeAcceptOffer = async (payload: ShiftOfferAcceptancePayload | undefined, reviewedOffer: ShiftOffer | null | undefined) => {
        if (!reviewedOffer || !review.owns() || ownerOfTerms.current !== review.current || pendingOfferReview.current || policyPosting.current) return;
        const required = reviewedOffer.engagementTermsPreview?.cancellationPolicyConsentRequired === true;
        if (required && (payload?.cancellationPolicyAccepted !== true || !currentCancellationTerms(reviewedOffer.engagementTermsPreview)
            || latestTerms.current !== termsState || !isTermsDialogVisible(termsState) || termsState.status !== 'fresh')) return;
        if (required) policyPosting.current = true;
        const { cancellationPolicyAccepted, ...legacyAcceptance } = payload ?? {};
        const mutation = beginOfferMutation(offerMutationTracker.current);
        setOfferActionBusy(true);
        setOfferActionError(null);
        try {
            const result = await acceptWorkerShiftOfferService(reviewedOffer.id, {
                ...legacyAcceptance, termsVersion: reviewedOffer.engagementTermsPreview?.termsVersion,
                ...(required && cancellationPolicyAccepted === true ? { cancellationPolicyAccepted: true } : {}),
            });
            if (!review.owns() || !mutation.isLatest()) return;
            triggerHaptic('success');
            setConfirmAcceptOffer(null);
            setTermsAcceptOpen(false);
            ownerOfTerms.current = null;
            latestTerms.current = createTermsAcceptanceState();
            setTermsState(latestTerms.current);
            const feedback = resolveOfferAcceptanceResult(result);
            if (exactOfferRequested) {
                const confirmed = result != null && typeof result === 'object' && 'status' in result && result.status === 'ACCEPTED';
                setOfferReceipt({
                    scope: review.current,
                    title: 'You accepted this offer',
                    detail: feedback.isAwaitingPayment
                        ? 'The pharmacy still needs to confirm. This shift isn’t booked yet.'
                        : confirmed ? 'Your booking is confirmed.' : 'Check your bookings for the latest status.',
                });
            }
            setSnackbar({ open: true, message: feedback.message });
            await loadShift();
        } catch (err) {
            if (!review.owns() || !mutation.isLatest()) return;
            if (isTermsChangedError(err)) {
                const termsMsg = 'Shift engagement terms have changed. Please review the updated terms and confirm again.';
                setOfferActionError(termsMsg);
                setSnackbar({ open: true, message: termsMsg });
                setConfirmAcceptOffer(null);
                setOffers((prev) => dropCachedOfferPreviews(prev, [reviewedOffer.id]));
                setTermsState((prev) => transitionTermsChanged(prev, [reviewedOffer], termsMsg));
                setTermsAcceptOpen(true);
                await loadShift(reviewedOffer.id);
                return;
            }
            const msg = getErrorMessage(err, 'Failed to accept shift offer.');
            setOfferActionError(msg);
            setSnackbar({ open: true, message: msg });
        } finally {
            const status = endOfferMutation(offerMutationTracker.current, mutation.gen);
            if (required) policyPosting.current = false;
            if (review.owns()) setOfferActionBusy(status.busy);
        }
    };

    const executeDeclineOffer = async () => {
        if (!declineOffer || !activeOffer || !shift || declineOffer.id !== activeOffer.id || !review.owns()
            || offerMutationTracker.current.busy) return;
        const mutation = beginOfferMutation(offerMutationTracker.current);
        setOfferActionBusy(true);
        setOfferActionError(null);
        try {
            if (exactOfferRequested) {
                const fresh = await readPendingOffer(declineOffer.id);
                if (!review.owns() || !mutation.isLatest()) return;
                const offered = resolveWorkerShiftOffer({ offers: fresh, offerId: declineOffer.id, shiftId: shift.id });
                if (!offered || !sameOfferedTerms(declineOffer, offered)) {
                    setDeclineOffer(null);
                    await loadShift();
                    if (review.owns() && mutation.isLatest()) setOfferActionError('This offer changed. Review the latest details before deciding.');
                    return;
                }
            }
            await declineWorkerShiftOfferService(declineOffer.id);
            if (!review.owns() || !mutation.isLatest()) return;
            setDeclineOffer(null);
            if (exactOfferRequested) setOfferReceipt({
                scope: review.current,
                title: 'You declined this offer',
                detail: 'Your other offers and confirmed bookings are unchanged.',
            });
            setSnackbar({ open: true, message: 'Shift offer declined.' });
            await loadShift();
        } catch (err) {
            if (!review.owns() || !mutation.isLatest()) return;
            const msg = getErrorMessage(err, 'Failed to decline shift offer.');
            setOfferActionError(msg);
            setSnackbar({ open: true, message: msg });
        } finally {
            const status = endOfferMutation(offerMutationTracker.current, mutation.gen);
            setOfferActionBusy(status.busy);
        }
    };

    const offersRoute = surface.persona === 'pharmacist' ? '/pharmacist/shifts'
        : surface.persona === 'otherstaff' ? '/otherstaff/shifts' : null;
    const offerReturn = offersRoute ? { label: 'View my offers', onAction: () => {
        if (review.owns()) router.replace({ pathname: offersRoute, params: { tab: 'accepted' } });
    } } : undefined;

    const boardRoute = offersRoute ?? (surface.persona === 'explorer' ? '/explorer/shifts' : null);
    const boardReturn = boardRoute ? { label: 'Back to shifts', onAction: () => {
        if (review.owns()) router.replace(boardRoute);
    } } : undefined;
    const retryShiftDetail = async () => {
        if (retryingDetail.current) return;
        retryingDetail.current = true;
        try {
            await loadShift();
        } finally {
            retryingDetail.current = false;
        }
    };

    if (shiftUnavailable) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState kind="empty" title="This shift is unavailable"
                    description="Go back to shifts to see what’s available to your account."
                    actionLabel={boardReturn?.label} onAction={boardReturn?.onAction} style={styles.state} />
            </SafeAreaView>
        );
    }

    if (error) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                {exactOfferRequested ? <ContentState kind={receipt ? 'empty' : 'error'} title={receipt?.title ?? 'Couldn’t check this offer'}
                    description={receipt ? `${receipt.detail} Couldn’t refresh the offer.` : 'Check your connection and refresh this offer, or return to your offers.'}
                    actionLabel="Refresh offer" onAction={() => void loadShift()} secondaryAction={offerReturn} style={styles.state} />
                    : <ContentState kind="error" title="Couldn’t load this shift"
                        description="Try loading this shift again, or return to shifts."
                        actionLabel="Reload shift" onAction={() => void retryShiftDetail()} secondaryAction={boardReturn} style={styles.state} />}
            </SafeAreaView>
        );
    }

    if (isExplorerShiftRestricted(shift, surface, restrictedStatus)) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <ContentState
                    kind="empty"
                    icon={<Lock size={28} color={colors.accentStrong} />}
                    title="Community shifts are for pharmacy teams"
                    description="Pharmacies share these shifts with their own staff and favourite locums. Upgrade to a pharmacist or staff account and join a pharmacy to see them. Public shifts stay open to you."
                    actionLabel="Upgrade my account"
                    onAction={() => router.push('/explorer/profile' as any)}
                    style={styles.state}
                />
            </SafeAreaView>
        );
    }

    if (exactOfferRequested && !activeOffer) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                {loading ? <ContentState kind="loading" title="Checking this offer…" style={styles.state} />
                    : <ContentState kind={receipt ? 'empty' : 'error'} title={receipt?.title ?? 'This offer is no longer available'}
                        description={receipt?.detail ?? 'Check for an update before making a decision, or return to your offers.'}
                        actionLabel={receipt && offerReturn ? offerReturn.label : 'Refresh offer'}
                        onAction={receipt && offerReturn ? offerReturn.onAction : () => void loadShift()}
                        secondaryAction={receipt && offerReturn ? { label: 'Refresh offer', onAction: () => void loadShift() } : offerReturn} style={styles.state} />}
            </SafeAreaView>
        );
    }

    const offeredDate = datedOfferLabel(activeOffer);
    const declineDate = datedOfferLabel(declineOffer);
    const acceptedDate = datedOfferLabel(confirmAcceptOffer);
    const workerPaymentPath = surface.persona === 'otherstaff' ? '/otherstaff/profile-payment' : '/pharmacist/profile-payment';

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            {activeOffer ? (
                <View style={styles.offerCard}>
                    <View style={styles.offerHeader}>
                        <View style={styles.offerIconTile}>
                            <Sparkles size={20} color={colors.accentStrong} strokeWidth={2} />
                        </View>
                        <View style={styles.offerTextCol}>
                            <Text accessibilityRole="header" style={styles.offerTitle}>You have a shift offer</Text>
                            {offeredDate ? <Text style={styles.offerDate}>Offered date: {offeredDate}</Text> : null}
                            {activeOfferRate ? <Text style={styles.offerSubtitle}>{`Offered at $${activeOfferRate}/hr`}</Text> : null}
                            <Text style={styles.offerSubtitle}>Review the dates and terms before you decide.</Text>
                        </View>
                    </View>
                    {offerActionError ? <Text accessibilityRole="alert" style={styles.offerErrorText}>{offerActionError}</Text> : null}
                    <View style={styles.offerActionsRow}>
                        <Button label="Accept offer" onPress={() => handleAcceptOffer(activeOffer)} disabled={offerActionBusy} haptic="light" style={styles.offerButton} />
                        <Button label="Decline offer" variant="outlined" onPress={() => setDeclineOffer(activeOffer)} disabled={offerActionBusy} style={styles.offerButton} />
                    </View>
                </View>
            ) : null}
            <ShiftsBoard
                title="Shift Details"
                shifts={shifts}
                loading={loading}
                onApplyAll={handleApplyAll}
                onApplySlot={handleApplySlot}
                onApplySlots={handleApplySlots}
                onSubmitCounterOffer={handleSubmitCounterOffer}
                applicationUnavailableReason={applicationUnavailableReason}
                actionDisabledGuard={() => applicationPending}
                onRejectShift={handleRejectShift}
                onRejectSlot={handleRejectSlot}
                onRejectSlots={handleRejectSlots}
                initialAppliedShiftIds={appliedShiftIds}
                initialAppliedSlotIds={appliedSlotIds}
                initialRejectedShiftIds={rejectedShiftIds}
                initialRejectedSlotIds={rejectedSlotIds}
                enableSaved={false}
                hideSaveToggle
                hideFiltersAndSort
                hideTabs
                showAllSlots
                onRefresh={loadShift}
            />
            <ShiftEngagementTermsDialog
                visible={ownerOfTerms.current === review.current && isTermsDialogVisible(termsState)}
                offers={termsState.offers.length > 0 ? termsState.offers : (activeOffer ? [activeOffer] : EMPTY_OFFERS)}
                loading={loading || offerActionBusy || termsState.status === 'reloading'}
                status={termsState.status}
                error={termsState.error || offerActionError}
                onDismiss={() => {
                    if (!offerActionBusy && !policyPosting.current && review.owns()
                        && ownerOfTerms.current === review.current && latestTerms.current === termsState) {
                        ownerOfTerms.current = null;
                        latestTerms.current = dismissTermsAcceptance(termsState);
                        setTermsAcceptOpen(false);
                        setTermsState(latestTerms.current);
                    }
                }}
                onConfirm={(payload) => executeAcceptOffer(payload, termsState.offers[0])}
                onRetry={() => {
                    if (ownerOfTerms.current === review.current && latestTerms.current === termsState && !policyPosting.current) void loadShift(termsState.selectedOfferIds[0]);
                }}
                onOpenPaymentProfile={() => {
                    if (offerActionBusy || policyPosting.current || !review.owns() || latestTerms.current !== termsState) return;
                    ownerOfTerms.current = null;
                    latestTerms.current = dismissTermsAcceptance(termsState);
                    setTermsAcceptOpen(false);
                    setTermsState(latestTerms.current);
                    if (workerPaymentPath) router.push(workerPaymentPath as any);
                }}
            />
            <ConfirmDialog
                open={ownerOfTerms.current === review.current && Boolean(confirmAcceptOffer)}
                title="Accept shift offer?"
                body={`Accept this offer${acceptedDate ? ` for ${acceptedDate}` : ''} at ${shift ? getShiftPharmacyName(shift) : 'this pharmacy'}? If the pharmacy needs to confirm, it isn’t booked until they do.`}
                confirmLabel="Accept offer"
                busyLabel="Accepting..."
                busy={offerActionBusy}
                destructive={false}
                onConfirm={() => executeAcceptOffer(undefined, confirmAcceptOffer)}
                onClose={() => { if (review.owns()) { ownerOfTerms.current = null; setConfirmAcceptOffer(null); } }}
            />
            <ConfirmDialog
                open={Boolean(declineOffer && declineOffer.id === activeOffer?.id)}
                title="Decline shift offer?"
                body={declineDate
                    ? `This declines your offer for ${declineDate}. Your other offers and confirmed bookings stay in place.`
                    : 'This declines the whole offer, including every date it covers. It does not cancel a confirmed booking.'}
                confirmLabel="Decline offer"
                busyLabel="Declining..."
                busy={offerActionBusy}
                destructive
                onConfirm={executeDeclineOffer}
                onClose={() => setDeclineOffer(null)}
            />
            <Snackbar
                visible={snackbar.open}
                onDismiss={() => setSnackbar({ open: false, message: null })}
                duration={4000}
            >
                {snackbar.message}
            </Snackbar>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.pageBg },
    state: { width: 'auto', alignSelf: 'stretch', margin: space.lg },
    offerCard: {
        marginHorizontal: space.lg,
        marginTop: space.md,
        marginBottom: space.xs,
        padding: space.lg,
        borderRadius: radius.card,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceBg,
        gap: space.md,
    },
    offerHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    offerIconTile: { width: 44, height: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tone.violet.bg },
    offerTextCol: { flex: 1, minWidth: 0, gap: space.xxs },
    offerTitle: { fontFamily: font.outfit.medium, fontSize: type.titleMedium.fontSize, lineHeight: type.titleMedium.lineHeight, color: colors.textPrimary },
    offerDate: { fontFamily: font.inter.semiBold, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight, color: colors.textPrimary },
    offerSubtitle: { fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, lineHeight: type.bodySmall.lineHeight, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
    offerErrorText: { fontFamily: font.inter.regular, fontSize: type.bodySmall.fontSize, lineHeight: type.bodySmall.lineHeight, color: colors.status.red.fg },
    offerActionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    offerButton: { flexGrow: 1, flexBasis: 112 },
});
