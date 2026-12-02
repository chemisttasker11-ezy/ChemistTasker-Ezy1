import { useState } from 'react';
import { BookingAgreements } from './BookingAgreements';
import { View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';
import { space } from '@/constants/tokens';
import { decideReducedShiftDates, offerPaymentCountdown, type ShiftOffer } from '@chemisttasker/shared-core';
import { formatAuSlotDateTime } from './ActiveShiftsPage/utils/activeShiftRuntime';
import { useBookingPaymentClock } from './useBookingPaymentClock';

export function AwaitingBookingReview({ offers, onChanged }: {
    offers: ShiftOffer[];
    onChanged: () => Promise<unknown>;
}) {
    const now = useBookingPaymentClock(offers.some((offer) =>
        offer.status === 'ACCEPTED_AWAITING_PAYMENT' && Boolean(offer.payByAt)));
    if (!offers.length) return null;
    return (
        <View style={{ gap: space.sm, padding: space.md }}>
            <Text accessibilityRole="header" variant="titleMedium">Awaiting confirmation</Text>
            {offers.map((offer) => <BookingReview key={offer.id} offer={offer} onChanged={onChanged} now={now} />)}
        </View>
    );
}

function BookingReview({ offer, onChanged, now }: { offer: ShiftOffer; onChanged: () => Promise<unknown>; now: number }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const proposal = offer.reducedDateProposal;
    const countdown = offerPaymentCountdown(offer, now);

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
        <Card mode="outlined"><Card.Content style={{ gap: space.xs }}>
            <Text>{offer.shiftDetail?.pharmacyDetail?.name ?? 'Pharmacy'} · Offer #{offer.id}</Text>
            {countdown ? <Text>{countdown}</Text> : null}
            {proposal ? (
                <>
                    <Text>The pharmacy has asked you to work these dates.</Text>
                    {proposal.occurrences.map((row) => (
                        <Text key={`${row.slotId}:${row.date}`}>
                            {formatAuSlotDateTime(row)}{row.agreedRate ? ` · $${row.agreedRate}/hr` : ''}
                        </Text>
                    ))}
                    <Button mode="contained" disabled={busy} onPress={() => void decide('accept')}>Agree to revised dates</Button>
                    <Button disabled={busy} onPress={() => void decide('decline')}>Keep accepted dates</Button>
                </>
            ) : <Text>The pharmacy still needs to confirm the booking.</Text>}
            <BookingAgreements shiftId={offer.shift} />
            {error && <Text accessibilityRole="alert">{error}</Text>}
        </Card.Content></Card>
    );
}
