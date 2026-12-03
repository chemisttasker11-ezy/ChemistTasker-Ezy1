import React, { useState, useCallback, useMemo } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions, Button,
    Box, Container,
    Alert, Checkbox, FormControlLabel,
    Typography,
    Snackbar,
    IconButton,
    useTheme,
} from '@mui/material';
import {
    Close as X,
} from '@mui/icons-material';
import { visuallyHidden } from '@mui/utils';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    Shift,
    EscalationLevelKey,
    getFulfillmentCheckoutStatus,
} from '@chemisttasker/shared-core';
import { useAuth } from '../../../../contexts/AuthContext';
import { useWorkspace } from '../../../../contexts/WorkspaceContext';
import { getSessionGeneration, watchSession } from '../../../../../landing_next/shared/browser-session';
import { BookingPaymentClock, SelectedBookingPaymentCountdown } from '../BookingPaymentCountdown';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';

// Hooks
import ActiveShiftsList from './ActiveShiftsList';
import ActiveShiftsDialogs from './ActiveShiftsDialogs';
import { useShiftSlotAttention } from './hooks/useShiftSlotAttention';
import { useOfferDecisions } from './hooks/useOfferDecisions';
import { useShiftPaymentActions } from './hooks/useShiftPaymentActions';
import { useCandidateReview } from './hooks/useCandidateReview';
import { useShiftsData } from './hooks/useShiftsData';
import { useTabData } from './hooks/useTabData';
import { useCounterOffers } from './hooks/useCounterOffers';
import { useRevealInterest } from './hooks/useRevealInterest';
import { useShiftActions } from './hooks/useShiftActions';
import { useShareShift } from './hooks/useShareShift';
import { formatAuSlotDateTime } from './utils/activeShiftRuntime';

// Utils
import {
    CustomEscalationLevelKey,
    getCurrentLevelKey,
    deriveLevelSequence,
} from './utils/shiftHelpers';

// Types
import {
    DeleteConfirmDialogState,
} from './types';

// Theme

import {
    toFiniteNumber,
    resolveSlotId,
} from './utils/activeShiftRuntime';

function CheckoutReturnNotice({ shiftId, checkoutId }: { shiftId: number | null; checkoutId: string | null }) {
    const [revision, setRevision] = useState(0);
    const [notice, setNotice] = useState({ severity: 'info' as 'info' | 'warning' | 'success', text: 'Checking recorded booking status…' });
    React.useEffect(() => {
        let current = true;
        if (!shiftId || !checkoutId) {
            setNotice({ severity: 'warning', text: 'Checkout returned without a reference. Review confirmed bookings before taking further payment action.' });
            return;
        }
        setNotice({ severity: 'info', text: 'Checking recorded booking status…' });
        getFulfillmentCheckoutStatus(shiftId, checkoutId).then(result => {
            if (current) setNotice({ severity: result.status === 'booked' ? 'success' : result.status === 'reconciliation' ? 'warning' : 'info', text: result.message });
        }).catch(() => {
            if (current) setNotice({ severity: 'warning', text: 'Unable to verify this checkout. Refresh its status before paying again.' });
        });
        return () => { current = false; };
    }, [shiftId, checkoutId, revision]);
    return <Alert sx={{ mb: 2 }} severity={notice.severity} role="status"
        action={shiftId && checkoutId ? <Button color="inherit" size="small" onClick={() => setRevision(v => v + 1)}>Refresh status</Button> : undefined}>
        {notice.text}
    </Alert>;
}

const bookingRateFormat = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

function frozenBookingRate(value: string | null | undefined) {
    if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? bookingRateFormat.format(amount) : null;
}

type ActiveShiftsPageProps = {
    shiftId?: number | null;
    title?: string;
};

const ActiveShiftsPage: React.FC<ActiveShiftsPageProps> = ({ shiftId = null, title = 'Active Shifts' }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const outerTheme = useTheme();
    const isDarkMode = outerTheme.palette.mode === 'dark';
    const { user, activePersona, activeAdminPharmacyId } = useAuth();
    const { workspace, selectedPharmacyId } = useWorkspace();
    const [, setSessionGeneration] = useState(getSessionGeneration);
    React.useEffect(() => watchSession(() => setSessionGeneration(getSessionGeneration())), []);
    const scopedPharmacyId =
        activePersona === 'admin' && typeof activeAdminPharmacyId === 'number'
            ? activeAdminPharmacyId
            : null;
    const routeParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
    const routeShiftId = toFiniteNumber(routeParams.get('shift_id')) ?? shiftId;
    const checkoutId = routeParams.get('checkout_id');
    const checkoutReturn = ['success', 'cancel', 'cancelled'].includes(routeParams.get('payment') ?? '');
    const routeSlotId = toFiniteNumber(routeParams.get('slot_id'));
    const routeNotificationId = routeParams.get('notification_id') ?? routeParams.get('_ntf');

    // Snackbar
    const [snackbarOpen, setSnackbarOpen] = useState(false);
    const [snackbarMessage, setSnackbarMessage] = useState('');

    const showSnackbar = useCallback((msg: string) => {
        setSnackbarMessage(msg);
        setSnackbarOpen(true);
    }, []);

    // Escalation level tracking
    const [selectedLevelByShift, setSelectedLevelByShift] = useState<Record<number, EscalationLevelKey>>({});
    const [selectedSlotByShift, setSelectedSlotByShift] = useState<Record<number, number>>({});
    const reviewLoadingId: number | null = null;

    // Dialogs
    const [deleteConfirmDialog, setDeleteConfirmDialog] = useState<DeleteConfirmDialogState>({
        open: false,
        shiftId: null,
    });
    // Expanded shifts tracking
    const [expandedShifts, setExpandedShifts] = useState<Set<number>>(new Set());

    // Tab key generator
    const getTabKey = useCallback((shiftId: number, levelKey: EscalationLevelKey) => {
        return `${shiftId}_${levelKey}`;
    }, []);
    // Data hooks
    const { shifts, setShifts, loading: shiftsLoading, error: shiftsError, loadShifts } = useShiftsData({ shiftId: routeShiftId });
    const { tabData, setTabData, loadTabDataForShift } = useTabData(shifts, selectedLevelByShift, getTabKey);
    const lastNotificationNavigationRef = React.useRef<string | null>(null);

    React.useEffect(() => {
        if (!routeNotificationId) return;
        const signature = `${location.pathname}${location.search}`;
        if (lastNotificationNavigationRef.current === signature) return;
        lastNotificationNavigationRef.current = signature;
        void loadShifts();
    }, [loadShifts, location.pathname, location.search, routeNotificationId]);

    React.useEffect(() => {
        if (routeShiftId == null) return;
        const targetShift = shifts.find((shift) => shift.id === routeShiftId);
        if (!targetShift) return;

        setExpandedShifts((prev) => {
            if (prev.has(routeShiftId)) return prev;
            const next = new Set(prev);
            next.add(routeShiftId);
            return next;
        });

        const isSingleUserShift = Boolean((targetShift as any).singleUserOnly ?? (targetShift as any).single_user_only);
        if (!isSingleUserShift) {
            const fallbackSlotId = resolveSlotId((targetShift as any).slots?.[0]);
            const targetSlotId = routeSlotId ?? fallbackSlotId;
            if (targetSlotId != null) {
                setSelectedSlotByShift((prev) => (
                    prev[routeShiftId] === targetSlotId
                        ? prev
                        : { ...prev, [routeShiftId]: targetSlotId }
                ));
            }
        }

        const timeout = window.setTimeout(() => {
            document.getElementById(`active-shift-card-${routeShiftId}`)?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
            });
        }, 120);
        return () => window.clearTimeout(timeout);
    }, [routeShiftId, routeSlotId, shifts]);
    const { pillPayingShiftId, paymentSlotSelection, setPaymentSlotSelection,
        handlePayWithPills, handlePayWithStripe, checkoutConflict, setCheckoutConflict, checkoutRecovering, recoverCheckout,
        bookingConfirmation, confirmingBooking, confirmBooking, cancelBookingConfirmation, paymentSessionChanged } = useShiftPaymentActions(
            loadShifts, showSnackbar,
            `${user?.id ?? 'anonymous'}:${activePersona}:${workspace}:${scopedPharmacyId ?? selectedPharmacyId ?? 'all'}:${routeShiftId ?? 'all'}`,
            getSessionGeneration,
        );
    const [cancellationAcceptedFor, setCancellationAcceptedFor] = useState<typeof bookingConfirmation>(null);
    const cancellationAgreement = bookingConfirmation?.cancellationAgreement;
    const bookingAgreement = bookingConfirmation?.quote?.bookingAgreement;
    const cancellationAccepted = Boolean(bookingConfirmation && cancellationAcceptedFor === bookingConfirmation);
    const pillsReview = bookingConfirmation?.channel === 'pills';
    const confirmationOptions = bookingConfirmation?.shift.paymentOptions?.filter(
        (option) => bookingConfirmation.offerIds.includes(option.offerId),
    ) ?? [];
    const confirmingOriginalDates = confirmationOptions.some((option) => option.reducedDateProposal);
    const currentPaymentOptions = bookingConfirmation
        ? shifts.find(shift => shift.id === bookingConfirmation.shift.id)?.paymentOptions
        : undefined;
    const hasConfirmationDeadline = Boolean(bookingConfirmation?.quote?.dueAt)
        || shifts.some(shift => shift.paymentOptions?.some(option => Boolean(option.payByAt || option.paymentDueAt)));
    const {
        counterOffersByShift,
        counterOffersLoadingByShift,
        loadCounterOffers,
        loadCounterOffersBatch,
        acceptOffer,
        rejectOffer,
        counterActionLoading,
        updateOfferCache,
    } = useCounterOffers();
    const { revealInterest, revealingInterestId } = useRevealInterest(getTabKey, setTabData, showSnackbar);
    const { actionLoading, handleEscalate, handleDelete, handleAccept } = useShiftActions(setShifts, showSnackbar);
    const { sharingShiftId, handleShare } = useShareShift(showSnackbar);

    const { slotHasUpdatesByShift, markSlotSeen } = useShiftSlotAttention({ userId: user?.id,
        shifts, selectedLevelByShift, tabData, counterOffersByShift, getTabKey });
    const review = useCandidateReview({ selectedLevelByShift, tabData, getTabKey, loadTabDataForShift, counterOffersByShift, updateOfferCache, loadCounterOffers, revealInterest, showSnackbar });
    const { setReviewOfferDialog, handleRevealInterest, handleReviewOffer, handleReviewCandidate } = review;

    const decisions = useOfferDecisions({ shifts, selectedLevelByShift, setTabData, loadTabDataForShift, loadShifts, loadCounterOffers, acceptOffer, rejectOffer, handleAccept, setReviewOfferDialog, showSnackbar });
    const { handleBuzzWorker,
        buzzLoadingOfferId } = decisions;

    const toggleShiftExpansion = useCallback((shiftId: number) => {
        setExpandedShifts(prev => {
            const next = new Set(prev);
            if (next.has(shiftId)) {
                next.delete(shiftId);
            } else {
                next.add(shiftId);
            }
            return next;
        });
    }, []);

    // Handle level change
    const handleLevelChange = useCallback(
        (shift: Shift, newLevel: EscalationLevelKey) => {
            const currentLevelKey = getCurrentLevelKey(shift);
            const viewableLevels = deriveLevelSequence(
                currentLevelKey,
                (shift as any).allowedEscalationLevels,
            );
            if (!viewableLevels.includes(newLevel as CustomEscalationLevelKey)) {
                showSnackbar('Escalate to this level to review members status.');
                return;
            }
            setSelectedLevelByShift(prev => ({ ...prev, [shift.id]: newLevel }));
            loadTabDataForShift(shift, newLevel);
        },
        [loadTabDataForShift, showSnackbar]
    );

    // Handle slot selection
    const handleSlotSelection = useCallback((shiftId: number, slotId: number) => {
        setSelectedSlotByShift(prev => ({ ...prev, [shiftId]: slotId }));
        markSlotSeen(shiftId, slotId);
    }, [markSlotSeen]);

    const postShiftRoute =
        scopedPharmacyId != null
            ? `/dashboard/admin/${scopedPharmacyId}/post-shift`
            : user?.role?.startsWith('ORG_')
                ? '/dashboard/organization/post-shift'
                : '/dashboard/owner/post-shift';

    const handleEditShift = useCallback((shiftId: number) => {
        navigate(`${postShiftRoute}?edit=${shiftId}`);
    }, [navigate, postShiftRoute]);

    const handlePostShift = useCallback(() => navigate(postShiftRoute), [navigate, postShiftRoute]);

    React.useEffect(() => {
        const missing = shifts.map(shift => shift.id).filter(id =>
            !Object.prototype.hasOwnProperty.call(counterOffersByShift, id) && !counterOffersLoadingByShift[id]);
        if (missing.length) void loadCounterOffersBatch(missing);
    }, [shifts, counterOffersByShift, counterOffersLoadingByShift, loadCounterOffersBatch]);

    return (
        <BookingPaymentClock enabled={hasConfirmationDeadline}>
            <Container maxWidth={false} disableGutters sx={{ overflowX: 'hidden' }}>
                {/* The Shift Centre tabs already name this section; the heading stays for screen readers. */}
                <Typography component="h2" sx={visuallyHidden}>{title}</Typography>
                {checkoutReturn && <CheckoutReturnNotice key={`${user?.id}:${activePersona}:${scopedPharmacyId}:${routeShiftId}:${checkoutId}`} shiftId={routeShiftId} checkoutId={checkoutId} />}
                {paymentSessionChanged && <Alert severity="info" sx={{ mb: 2 }}
                    action={<Button onClick={() => window.location.reload()}>Reload page</Button>}>
                    Your sign-in changed. Reload this page to continue reviewing bookings.
                </Alert>}

                <ActiveShiftsList shifts={shifts} shiftsLoading={shiftsLoading} shiftsError={shiftsError}
                    loadShifts={loadShifts} handlePostShift={handlePostShift} isDarkMode={isDarkMode}
                                    data={{
                                        tabData,
                                        counterOffersByShift,
                                        counterOffersLoadingByShift,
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
                                        handlePayWithStripe,
                                        handlePayWithPills,
                                        handleShare,
                                        handleEditShift,
                                        toggleShiftExpansion,
                                        handleLevelChange,
                                        handleEscalate,
                                        loadTabDataForShift,
                                        loadShifts,
                                        handleRevealInterest,
                                        handleSlotSelection,
                                        handleReviewOffer,
                                        handleBuzzWorker,
                                        handleReviewCandidate,
                                    }}
                />

                <ActiveShiftsDialogs shifts={shifts} review={review} decisions={decisions}
                    deleteConfirmDialog={deleteConfirmDialog} setDeleteConfirmDialog={setDeleteConfirmDialog}
                    actionLoading={actionLoading} handleDelete={handleDelete} counterActionLoading={counterActionLoading} />

                <Snackbar
                    open={snackbarOpen}
                    autoHideDuration={4000}
                    onClose={() => setSnackbarOpen(false)}
                    message={snackbarMessage}
                    action={
                        <IconButton size="small" color="inherit" onClick={() => setSnackbarOpen(false)}>
                            <X />
                        </IconButton>
                    }
                />

                <ConfirmDialog
                    open={Boolean(bookingConfirmation)}
                    title={pillsReview ? 'Review payment with Pills'
                        : bookingConfirmation?.quote && !bookingConfirmation.quote.free ? 'Review the platform fee' : 'Confirm booking without a platform fee?'}
                    body={<>
                        {confirmationOptions.some(option => option.occurrences.length > 0) && <>
                            <Typography component="h3" fontWeight={700}>Dates this will book</Typography>
                            <Box component="ul" sx={{ my: 0.5, pl: 3 }}>
                                {confirmationOptions.filter(option => option.occurrences.length > 0).map((option) => (
                                    <li key={option.offerId}>
                                        <strong>{option.candidateName}{option.reducedDateProposal ? ' · Original accepted dates' : ''}</strong>
                                        {option.occurrences.map((row) => {
                                            const rate = frozenBookingRate(row.agreedRate);
                                            return <div key={row.occurrenceId}>{formatAuSlotDateTime(row)}
                                                {rate && ` · Agreed hourly pay: ${rate} AUD`}
                                            </div>;
                                        })}
                                        {option.reducedDateProposal && option.reducedDateProposal.occurrences.length > 0 && <div>
                                            <Typography variant="body2" component="p">Proposed dates, not booked by this confirmation:</Typography>
                                            <ul>{option.reducedDateProposal.occurrences.map((row, index) => (
                                                <li key={index}>{formatAuSlotDateTime(row)}</li>
                                            ))}</ul>
                                        </div>}
                                    </li>
                                ))}
                            </Box>
                            {confirmingOriginalDates && <Typography variant="body2" sx={{ mt: 0.5 }}>
                                The reduced-date proposal is still awaiting worker agreement. This confirmation books the original accepted dates, not the proposal.
                            </Typography>}
                        </>}
                        {pillsReview ? 'Use Pills to pay the platform fee for the selected accepted dates. Worker pay is separate.'
                            : bookingConfirmation?.quote && !bookingConfirmation.quote.free
                            ? `ChemistTasker platform fee: AUD $${(bookingConfirmation.quote.amountCents / 100).toFixed(2)} for the selected accepted dates. Worker pay is separate. The booking is confirmed after payment succeeds.`
                            : 'This confirms the selected accepted dates. The agreed worker pay still applies. ChemistTasker will check the booking and any trial allowance before confirming.'}
                        {bookingConfirmation && <SelectedBookingPaymentCountdown options={currentPaymentOptions}
                            offerIds={bookingConfirmation.offerIds} quote={bookingConfirmation.quote} />}
                        {bookingAgreement && <>
                            <Typography component="h3" fontWeight={700}>Booking payment terms</Typography>
                            <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mb: 2 }}>{bookingAgreement.documents.bookingPayment.text}</Typography>
                            <Typography component="h3" fontWeight={700}>Cancellation terms</Typography>
                            <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{bookingAgreement.documents.cancellation.text}</Typography>
                        </>}
                        {cancellationAgreement && <div>
                            <Typography component="h3" fontWeight={700}>Cancellation pay</Typography>
                            <Typography>If your pharmacy cancels a confirmed shift and cancellation pay applies, it is based on the worker’s agreed pay for the cancelled work, not the platform fee.</Typography>
                            <ul>
                                {cancellationAgreement.policy.noticeBands.map((band, index, bands) => <li key={band.minimumNoticeHours}>
                                    {index === 0 ? `${band.minimumNoticeHours} hours or more before start`
                                        : `${band.minimumNoticeHours} to under ${bands[index - 1].minimumNoticeHours} hours before start`}: {band.percent}%
                                </li>)}
                                <li>Under {cancellationAgreement.policy.noticeBands[cancellationAgreement.policy.noticeBands.length - 1]?.minimumNoticeHours} hours before start: {cancellationAgreement.policy.beforeStartPercent}%</li>
                                <li>At or after start: {cancellationAgreement.policy.atOrAfterStartPercent}%</li>
                            </ul>
                            {cancellationAgreement.status === 'worker_review_required'
                                && <Alert severity="info">The worker still needs to review the cancellation policy. Close this review and check the booking again after they’ve agreed.</Alert>}
                        </div>}
                    </>}
                    reviewLayout
                    acknowledgement={cancellationAgreement?.status !== 'worker_review_required'
                        && (bookingAgreement || cancellationAgreement?.status === 'ready') && (
                        <FormControlLabel sx={{ minHeight: 44, mr: 0 }}
                            control={<Checkbox checked={cancellationAccepted} disabled={confirmingBooking}
                                onChange={(_, checked) => setCancellationAcceptedFor(checked ? bookingConfirmation : null)} />}
                            label={bookingAgreement ? 'I agree to the payment and cancellation terms for this booking.'
                                : 'I have reviewed and agree to this cancellation policy.'} />
                    )}
                    confirmLabel={pillsReview ? 'Confirm and pay with Pills'
                        : bookingConfirmation?.quote && !bookingConfirmation.quote.free ? 'Continue to payment' : 'Confirm booking'}
                    busyLabel="Confirming…"
                    busy={confirmingBooking}
                    destructive={false}
                    confirmDisabled={cancellationAgreement?.status === 'worker_review_required'
                        || (Boolean(bookingAgreement || cancellationAgreement?.status === 'ready') && !cancellationAccepted)}
                    onClose={() => { setCancellationAcceptedFor(null); cancelBookingConfirmation(); }}
                    onConfirm={() => void confirmBooking(cancellationAccepted)}
                />
                <Dialog open={Boolean(checkoutConflict)} onClose={() => !checkoutRecovering && setCheckoutConflict(null)}>
                    <DialogTitle>Checkout already in progress</DialogTitle>
                    <DialogContent><DialogContentText>
                        This work has an existing card checkout. Continue that checkout, or expire it before starting a replacement for your current selection. A paid or uncertain payment must be reconciled first.
                    </DialogContentText></DialogContent>
                    <DialogActions>
                        <Button disabled={checkoutRecovering} onClick={() => setCheckoutConflict(null)}>Cancel</Button>
                        <Button disabled={checkoutRecovering} onClick={() => void recoverCheckout('expire')}>Expire unpaid and replace</Button>
                        <Button disabled={checkoutRecovering} onClick={() => void recoverCheckout('resume')}>Continue existing checkout</Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </BookingPaymentClock>
    );
};

export default ActiveShiftsPage;
