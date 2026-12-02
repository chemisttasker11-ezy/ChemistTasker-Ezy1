import { useState } from 'react';
import { BookingAgreements } from '../shiftCenter/BookingAgreements';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { decideReducedShiftDates, type ShiftOffer } from '@chemisttasker/shared-core';
import { BookingPaymentClock, BookingPaymentCountdown } from './BookingPaymentCountdown';
import { formatAuSlotDateTime } from './ActiveShiftsPage/utils/activeShiftRuntime';

export function AwaitingBookingReview({ offers, onChanged }: {
    offers: ShiftOffer[];
    onChanged: () => Promise<unknown>;
}) {
    if (!offers.length) return null;
    return (
        <BookingPaymentClock enabled={offers.some(offer => offer.status === 'ACCEPTED_AWAITING_PAYMENT' && Boolean(offer.payByAt))}>
            <Stack component="section" spacing={1.5} aria-label="Offers awaiting confirmation">
                <Typography variant="h6">Awaiting confirmation</Typography>
                {offers.map((offer) => <BookingReview key={offer.id} offer={offer} onChanged={onChanged} />)}
            </Stack>
        </BookingPaymentClock>
    );
}

function BookingReview({ offer, onChanged }: { offer: ShiftOffer; onChanged: () => Promise<unknown> }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const proposal = offer.reducedDateProposal;

    async function decide(decision: 'accept' | 'decline') {
        if (!proposal || busy) return;
        setBusy(true);
        setError('');
        try {
            await decideReducedShiftDates(offer.id, proposal.version, decision);
            await onChanged();
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'Could not update your offer.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <Stack spacing={0.75} sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 2 }}>
            <Typography>{offer.shiftDetail?.pharmacyDetail?.name ?? 'Pharmacy'} · Offer #{offer.id}</Typography>
            {proposal ? (
                <>
                    <Typography>The pharmacy has asked you to work these dates.</Typography>
                    {proposal.occurrences.map((row) => (
                        <Typography key={`${row.slotId}:${row.date}`}>
                            {formatAuSlotDateTime(row)}{row.agreedRate ? ` · $${row.agreedRate}/hr` : ''}
                        </Typography>
                    ))}
                    <Button variant="contained" disabled={busy} onClick={() => void decide('accept')}>Agree to revised dates</Button>
                    <Button disabled={busy} onClick={() => void decide('decline')}>Keep accepted dates</Button>
                </>
            ) : <Typography>The pharmacy still needs to confirm the booking.</Typography>}
            <BookingPaymentCountdown offer={offer} />
            <BookingAgreements shiftId={offer.shift} />
            {error && <Alert severity="error">{error}</Alert>}
        </Stack>
    );
}
