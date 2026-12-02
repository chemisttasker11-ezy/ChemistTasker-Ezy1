import React, { useState, useCallback, useMemo } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions, Button,
    Box, Container, Checkbox, FormControlLabel,
    Alert,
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
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import { CancellationPayTerms } from '../../../../features/shifts/CancellationPayTerms';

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
        bookingConfirmation, confirmingBooking, confirmBooking, cancelBookingConfirmation } = useShiftPaymentActions(
            loadShifts, showSnackbar, `${user?.id ?? 'anonymous'}:${activePersona}:${scopedPharmacyId ?? 'all'}`,
        );
    const confirmationOptions = bookingConfirmation?.shift.paymentOptions?.filter(
        (option) => bookingConfirmation.offerIds.includes(option.offerId),
    ) ?? [];
    const confirmingOriginalDates = confirmationOptions.some((option) => option.reducedDateProposal);
    const cancellationPolicies = new Map(confirmationOptions.flatMap(({ cancellationPolicy }) =>
        cancellationPolicy ? [[cancellationPolicy.version, cancellationPolicy] as const] : []));
    const [acknowledgedBooking, setAcknowledgedBooking] = useState<typeof bookingConfirmation>(null);
    const acceptsCancellationPolicy = bookingConfirmation !== null && acknowledgedBooking === bookingConfirmation;
    const confirmingCard = Boolean(bookingConfirmation?.quote && !bookingConfirmation.quote.free);
    const confirmingPills = Boolean(bookingConfirmation?.pills);
    const pillsRequired = bookingConfirmation?.pills
        ? bookingConfirmation.pills.shift_post_cost * bookingConfirmation.offerIds.length : null;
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
        <>
            <Container maxWidth={false} disableGutters sx={{ overflowX: 'hidden' }}>
                {/* The Shift Centre tabs already name this section; the heading stays for screen readers. */}
                <Typography component="h2" sx={visuallyHidden}>{title}</Typography>
                {checkoutReturn && <CheckoutReturnNotice key={`${user?.id}:${activePersona}:${scopedPharmacyId}:${routeShiftId}:${checkoutId}`} shiftId={routeShiftId} checkoutId={checkoutId} />}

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
                    title={confirmingPills ? 'Review booking with Pills' : confirmingCard
                        ? 'Review booking and card payment' : 'Review fee-free booking'}
                    body={<>
                        {confirmationOptions.length > 0 && <>
                            <Typography fontWeight={700}>Dates this will book</Typography>
                            <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                                {confirmationOptions.map((option) => (
                                    <li key={option.offerId}>
                                        <strong>{option.candidateName}{option.reducedDateProposal ? ' · Original accepted dates' : ''}</strong>
                                        {option.occurrences?.map((row) => (
                                            <div key={row.occurrenceId}>{formatAuSlotDateTime(row)}
                                                {row.agreedRate && ` · AUD $${Number(row.agreedRate).toFixed(2)}/hr`}
                                            </div>
                                        ))}
                                    </li>
                                ))}
                            </Box>
                            {confirmingOriginalDates && <Typography variant="body2" sx={{ mt: 0.5 }}>
                                The reduced-date proposal is still awaiting worker agreement.
                            </Typography>}
                        </>}
                        <Typography component="p" variant="body2" sx={{ my: 1.5 }}>{confirmingPills
                            ? `Platform fee: ${pillsRequired} Pills. Your balance: ${bookingConfirmation?.pills?.balance} Pills. Worker pay is separate.`
                            : bookingConfirmation?.quote && !bookingConfirmation.quote.free
                            ? `Platform fee: AUD $${(bookingConfirmation.quote.amountCents / 100).toFixed(2)}. Worker pay is separate. The booking is confirmed after payment succeeds.`
                            : 'No ChemistTasker fee. The agreed worker pay still applies.'}</Typography>
                        {[...cancellationPolicies.values()].map((policy) => (
                            <React.Fragment key={policy.version}>
                                {cancellationPolicies.size > 1 && <p>
                                    {confirmationOptions.filter((option) => option.cancellationPolicy?.version === policy.version)
                                        .map((option) => option.candidateName).join(', ')}
                                </p>}
                                <CancellationPayTerms policy={policy} />
                            </React.Fragment>
                        ))}
                    </>}
                    reviewLayout
                    acknowledgement={cancellationPolicies.size > 0 && (
                        <FormControlLabel sx={{ minHeight: 44, mr: 0 }}
                            control={<Checkbox checked={acceptsCancellationPolicy} disabled={confirmingBooking}
                                onChange={(_, checked) => setAcknowledgedBooking(checked ? bookingConfirmation : null)} />}
                            label="I accept these pharmacy cancellation terms for the selected dates."
                        />
                    )}
                    confirmLabel={confirmingPills ? 'Pay with Pills and book' : confirmingCard ? 'Continue to payment' : 'Confirm booking'}
                    busyLabel="Confirming…"
                    busy={confirmingBooking}
                    confirmDisabled={cancellationPolicies.size > 0 && !acceptsCancellationPolicy}
                    destructive={false}
                    onClose={cancelBookingConfirmation}
                    onConfirm={() => void confirmBooking(acceptsCancellationPolicy)}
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
        </>
    );
};

export default ActiveShiftsPage;
