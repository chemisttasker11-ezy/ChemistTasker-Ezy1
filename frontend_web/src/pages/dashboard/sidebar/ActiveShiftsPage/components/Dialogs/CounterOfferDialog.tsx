import React from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Typography,
    Box,
    Stack,
    Paper,
    Divider,
    CircularProgress,
    Rating,
    Pagination,
} from '@mui/material';
import { BellRing, CircleAlert, CreditCard, MapPin } from 'lucide-react';
import { Pill } from '../../../../../../components/ui/Pill';
import { formatShiftDate } from '../../../../../../utils/shiftDisplay';
import { CandidateProfile } from './CandidateProfile';

const formatSlotDate = (value?: string | null) =>
    formatShiftDate(value, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) ?? 'Whole shift';

const sectionTitleSx = { fontSize: 16, fontWeight: 600, color: 'var(--ct-text-primary)' } as const;

const STATE_CODES = new Set(['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT']);

const extractSuburb = (origin?: string | null) => {
    if (!origin) return null;
    const cleaned = origin.replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    const commaParts = cleaned.split(',').map((part) => part.trim()).filter(Boolean);
    const candidate = commaParts.length >= 2 ? commaParts[1] : cleaned;
    const tokens = candidate.split(' ').filter(Boolean);
    const stateIndex = tokens.findIndex((token) => STATE_CODES.has(token.toUpperCase()));
    if (stateIndex > 0) {
        const beforeState = tokens.slice(0, stateIndex);
        if (beforeState.length >= 2) return beforeState.slice(-2).join(' ');
        return beforeState.join(' ');
    }
    if (/^\d/.test(tokens[0]) && tokens.length >= 2) {
        return tokens.slice(-2).join(' ');
    }
    return tokens.join(' ') || null;
};

interface CounterOfferDialogProps {
    open: boolean;
    offer: any | null;
    candidate: any | null;
    slotId: number | null;
    workerRatingSummary: any;
    workerRatingComments: any[];
    workerCommentsPage: number;
    workerCommentsPageCount: number;
    counterActionLoading: number | null;
    assignLoading?: boolean;
    assignLabel?: string;
    onClose: () => void;
    onAccept: (offer: any) => void;
    onReject: (offer: any) => void;
    onAssign?: (userId: number, slotId: number | null) => void;
    onPageChange: (value: number) => void;
    /** Sends the confirm-this-shift reminder (same action as Buzz on the card). */
    onBuzz?: (offerId: number) => void;
    buzzLoadingOfferId?: number | null;
}

export const CounterOfferDialog: React.FC<CounterOfferDialogProps> = ({
    open,
    offer,
    candidate,
    slotId,
    workerRatingSummary,
    workerRatingComments,
    workerCommentsPage,
    workerCommentsPageCount,
    counterActionLoading,
    assignLoading,
    assignLabel,
    onClose,
    onAccept,
    onReject,
    onAssign,
    onPageChange,
    onBuzz,
    buzzLoadingOfferId,
}) => {
    const awaitingPayment = Boolean(
        candidate?.awaitingPayment ?? candidate?.awaiting_payment
    );
    const pendingConfirmation = !awaitingPayment && Boolean(
        candidate?.pendingConfirmation ?? candidate?.pending_confirmation
    );
    const offerStatus = String(offer?.status ?? '').toUpperCase();
    const rawPendingOfferId = candidate?.pendingOfferId ?? candidate?.pending_offer_id ?? offer?.id ?? null;
    const pendingOfferId = rawPendingOfferId != null ? Number(rawPendingOfferId) : null;
    const isActionableCounterOffer = Boolean(offer) && !pendingConfirmation && !awaitingPayment && offerStatus === 'PENDING';
    const counterOfferDetails =
        offer ||
        candidate?.pendingConfirmationCounterOffer ||
        candidate?.pending_confirmation_counter_offer ||
        candidate?.awaitingPaymentCounterOffer ||
        candidate?.awaiting_payment_counter_offer ||
        null;
    const rawOrigin =
        (counterOfferDetails as any)?.travel_origin ??
        (counterOfferDetails as any)?.travelOrigin ??
        null;
    const travelSuburb = extractSuburb(rawOrigin);
    const requestTravel = Boolean(
        (counterOfferDetails as any)?.requestTravel ??
        (counterOfferDetails as any)?.request_travel
    );

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="ct-candidate-review-title"
            slotProps={{ paper: { sx: { m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
                maxHeight: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' } } } }}>
            <DialogTitle id="ct-candidate-review-title" sx={{ px: { xs: 2, sm: 3 } }}>
                {awaitingPayment ? 'Awaiting payment' : pendingConfirmation ? 'Waiting for confirmation' : isActionableCounterOffer ? 'Counter offer' : 'Candidate review'}
            </DialogTitle>
            <DialogContent dividers tabIndex={0} role="region" aria-label="Candidate review details" sx={{
                px: { xs: 2, sm: 3 }, overflowWrap: 'anywhere',
                '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 },
            }}>
                {candidate || offer ? (
                    <Stack spacing={2}>
                        {/* Candidate Information */}
                        {candidate && (
                            <Stack spacing={1.5}>
                                <CandidateProfile name={candidate.name || 'Candidate'} bio={candidate.shortBio} profile={candidate.profile} />
                                {(pendingConfirmation || awaitingPayment) && (
                                    <Stack
                                        direction="row"
                                        spacing={1.25}
                                        alignItems="flex-start"
                                        sx={{
                                            p: 1.5,
                                            borderRadius: '12px',
                                            bgcolor: awaitingPayment ? 'var(--ct-status-red-bg)' : 'var(--ct-status-amber-bg)',
                                            color: awaitingPayment ? 'var(--ct-status-red-fg)' : 'var(--ct-status-amber-fg)',
                                            '& svg': { width: 18, height: 18, flexShrink: 0, mt: '1px' },
                                        }}
                                    >
                                        {awaitingPayment ? <CreditCard /> : <CircleAlert />}
                                        <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: 'inherit', lineHeight: 1.45 }}>
                                            {awaitingPayment
                                                ? 'Candidate confirmed. Pay from the shift card to finalise the booking.'
                                                : 'Offer sent. Waiting for the candidate to confirm. You can send them a reminder.'}
                                        </Typography>
                                    </Stack>
                                )}
                            </Stack>
                        )}

                        {/* Counter-offer details: candidate proposed time/rate/travel before owner accepts. */}
                        {counterOfferDetails && (
                            <>
                                <Typography component="h3" sx={sectionTitleSx}>
                                    Proposed shift terms
                                </Typography>
                                {isActionableCounterOffer && <Typography variant="body2" color="text.secondary">
                                    If you accept, the worker still needs to confirm. This does not book the shift yet.
                                </Typography>}
                                {(() => {
                                    const rawSlots = counterOfferDetails._mappedSlots || counterOfferDetails.slots || [];
                                    const filterId = slotId;
                                    const visible =
                                        filterId == null
                                            ? rawSlots
                                            : rawSlots.filter(
                                                (s: any) =>
                                                    (s.slotId ?? s.slot_id ?? s.slot?.id ?? s.id) === filterId
                                            );
                                    const slotsToRender = visible.length ? visible : rawSlots;
                                    if (!slotsToRender.length) {
                                        return (
                                            <Paper variant="outlined" sx={{ p: 1.5, borderRadius: '12px' }}>
                                                <Typography variant="body2" color="text.secondary">
                                                    No proposed slot details were attached to this counter offer.
                                                </Typography>
                                            </Paper>
                                        );
                                    }
                                    return slotsToRender.map((slot: any, idx: number) => {
                                        const start = (slot.proposedStart ?? slot.proposedStartTime ?? slot.proposed_start_time ?? slot.startTime ?? slot.start_time)?.slice(0, 5);
                                        const end = (slot.proposedEnd ?? slot.proposedEndTime ?? slot.proposed_end_time ?? slot.endTime ?? slot.end_time)?.slice(0, 5);
                                        return (
                                            <Box
                                                key={`${slot.slotId ?? slot.id ?? idx}-${slot.slotDate ?? slot.slot?.date ?? slot.date ?? idx}`}
                                                sx={{ p: 1.5, borderRadius: '12px', border: '1px solid var(--ct-border-color)',
                                                    bgcolor: 'var(--ct-subtle-bg)', display: 'grid',
                                                    gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: '1.3fr 1fr 1fr' },
                                                    gap: { xs: 1, sm: 2 }, alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}
                                            >
                                                <Typography sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' }, fontSize: 15, fontWeight: 600, color: 'var(--ct-text-primary)' }}>
                                                    {formatSlotDate(slot.date || slot.slotDate || slot.slot?.date)}
                                                </Typography>
                                                <Box>
                                                    <Typography sx={{ fontSize: 12, color: 'var(--ct-text-muted)' }}>Proposed time</Typography>
                                                    <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--ct-text-primary)' }}>
                                                        {start || 'N/A'} – {end || 'N/A'}
                                                    </Typography>
                                                </Box>
                                                <Box>
                                                    <Typography sx={{ fontSize: 12, color: 'var(--ct-text-muted)' }}>Proposed rate</Typography>
                                                    <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--ct-text-primary)' }}>
                                                        {slot.proposedRate != null ? `$${slot.proposedRate}` : 'N/A'}
                                                    </Typography>
                                                </Box>
                                            </Box>
                                        );
                                    });
                                })()}

                                <Stack spacing={0.75}>
                                    <Typography component="h3" sx={sectionTitleSx}>Travel</Typography>
                                    {requestTravel ? (
                                        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                                            <Pill tone="blue" label="Travel support requested" />
                                            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ color: 'var(--ct-text-secondary)', '& svg': { width: 14, height: 14 } }}>
                                                <MapPin />
                                                <Typography sx={{ fontSize: 13.5, color: 'inherit' }}>
                                                    From {travelSuburb || rawOrigin || 'an unspecified location'}
                                                </Typography>
                                            </Stack>
                                        </Stack>
                                    ) : (
                                        <Typography sx={{ fontSize: 13.5, color: 'var(--ct-text-secondary)' }}>
                                            No travel support requested.
                                        </Typography>
                                    )}
                                </Stack>

                                <Divider />
                            </>
                        )}

                        {/* Ratings & Reviews - Always show if we have candidate info */}
                        <Typography component="h3" sx={sectionTitleSx}>
                            Ratings & reviews
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            {workerRatingSummary?.count === 0 ? null : workerRatingSummary ? (
                                <>
                                    <Rating
                                        value={workerRatingSummary.average}
                                        precision={0.5}
                                        readOnly
                                    />
                                    <Typography sx={{ fontSize: 14, color: 'var(--ct-text-secondary)' }}>
                                        <Box component="span" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>{workerRatingSummary.average.toFixed(1)}</Box>
                                        {' '}· {workerRatingSummary.count} {workerRatingSummary.count === 1 ? 'review' : 'reviews'}
                                    </Typography>
                                </>
                            ) : null}
                        </Box>
                        <Box sx={{ display: 'grid', gap: 1.25 }}>
                            {workerRatingComments.map((comment) => (
                                <Paper
                                    key={comment.id}
                                    variant="outlined"
                                    sx={{ p: 1.5, borderRadius: '12px', bgcolor: 'var(--ct-subtle-bg)', borderColor: 'var(--ct-border-color)' }}
                                >
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <Rating value={comment.stars} readOnly size="small" />
                                        {comment.createdAt && (
                                            <Typography variant="caption" color="text.secondary">
                                                {new Date(comment.createdAt).toLocaleDateString()}
                                            </Typography>
                                        )}
                                    </Box>
                                    {comment.comment && (
                                        <Typography variant="body2" sx={{ mt: 0.5 }}>
                                            {comment.comment}
                                        </Typography>
                                    )}
                                </Paper>
                            ))}
                            {workerRatingSummary?.count === 0 && (
                                <Typography variant="body2" color="text.secondary">
                                    No reviews yet.
                                </Typography>
                            )}
                            {!workerRatingSummary && <Box>
                                <Typography variant="body2" color="text.secondary">Ratings could not be loaded.</Typography>
                                {candidate?.userId != null && <Button sx={{ minHeight: 44 }} onClick={() => onPageChange(workerCommentsPage)}>
                                    Retry ratings
                                </Button>}
                            </Box>}
                            {workerCommentsPageCount > 1 && (
                                <Box display="flex" justifyContent="center" mt={1}>
                                    <Pagination
                                        count={workerCommentsPageCount}
                                        page={workerCommentsPage}
                                        onChange={(_, value) => onPageChange(value)}
                                        color="primary"
                                        size="small"
                                    />
                                </Box>
                            )}
                        </Box>
                    </Stack>
                ) : (
                    <Typography color="text.secondary">No candidate information available.</Typography>
                )}
            </DialogContent>
            <DialogActions disableSpacing sx={{
                p: { xs: 2, sm: 2.5 }, gap: 1, flexWrap: 'wrap',
                ...(isActionableCounterOffer && { display: { xs: 'grid', sm: 'flex' },
                    gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))' } }),
                '& .MuiButton-root': { minHeight: 44 },
            }}>
                <Button sx={{ mr: { sm: 'auto' } }} onClick={onClose}>Close</Button>
                {pendingConfirmation && pendingOfferId != null && onBuzz && (
                    <Button
                        variant="contained"
                        onClick={() => onBuzz(pendingOfferId)}
                        disabled={buzzLoadingOfferId === pendingOfferId}
                        startIcon={buzzLoadingOfferId === pendingOfferId ? <CircularProgress size={16} color="inherit" /> : <BellRing size={16} />}
                    >
                        {buzzLoadingOfferId === pendingOfferId ? 'Sending…' : 'Send a reminder'}
                    </Button>
                )}
                {!offer && !pendingConfirmation && !awaitingPayment && onAssign && candidate?.userId != null && (
                    <Button
                        variant="contained"
                        color="success"
                        onClick={() => onAssign(candidate.userId, slotId)}
                        disabled={assignLoading}
                        startIcon={
                            assignLoading ? (
                                <CircularProgress size={16} color="inherit" />
                            ) : undefined
                        }
                    >
                        {assignLabel || 'Assign to shift'}
                    </Button>
                )}
                {isActionableCounterOffer && (
                    <>
                        <Button
                            variant="outlined"
                            color="error"
                            onClick={() => onReject(offer)}
                            disabled={counterActionLoading === offer.id}
                        >
                            Reject offer
                        </Button>
                        <Button
                            variant="contained"
                            color="success"
                            sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }}
                            onClick={() => onAccept(offer)}
                            disabled={counterActionLoading === offer.id}
                            startIcon={
                                counterActionLoading === offer.id ? (
                                    <CircularProgress size={16} color="inherit" />
                                ) : undefined
                            }
                        >
                            Accept offer
                        </Button>
                    </>
                )}
            </DialogActions>
        </Dialog>
    );
};
