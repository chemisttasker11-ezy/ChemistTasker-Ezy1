import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { CancellationPolicyConsent, CancellationPolicyReview, currentCancellationTerms } from './cancellation-policy-review';
import { useOfferReviewScope } from './useOfferReviewScope';
import { BookingAgreements } from './BookingAgreements';
import { View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';
import { space } from '@/constants/tokens';
import { decideReducedShiftDates, fetchShiftOffersService, offerConfirmationDeadline, offerPaymentCountdown, type ShiftOffer } from '@chemisttasker/shared-core';
import { formatAuSlotDateTime } from './ActiveShiftsPage/utils/activeShiftRuntime';
import { useBookingPaymentClock } from './useBookingPaymentClock';

export function AwaitingBookingReview({ offers, onChanged, scopeKey = 'personal' }: {
    offers: ShiftOffer[];
    scopeKey?: string;
    onChanged: () => Promise<unknown>;
}) {
    const { user } = useAuth();
    const review = useOfferReviewScope(String(user?.id ?? 'anonymous') + ':' + scopeKey);
    const now = useBookingPaymentClock(offers.some((offer) => Boolean(offerConfirmationDeadline(offer))));
    if (!offers.length) return null;
    return (
        <View style={{ gap: space.sm, padding: space.md }}>
            <Text accessibilityRole="header" variant="titleMedium">Awaiting confirmation</Text>
            {offers.map((offer) => <BookingReview key={review.current.scope + ':' + review.current.generation + ':' + offer.id} offer={offer} onChanged={onChanged} now={now} owns={review.owns} />)}
        </View>
    );
}

function BookingReview({ offer, onChanged, now, owns }: { offer: ShiftOffer; onChanged: () => Promise<unknown>; now: number; owns: () => boolean }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const proposal = offer.reducedDateProposal;
    const required = proposal?.cancellationPolicyReviewMayBeRequired === true
        || proposal?.cancellationPolicyConsentRequired === true;
    const [detail, setDetail] = useState<{ listing: typeof proposal; proposal: NonNullable<typeof proposal> } | null>(null);
    const reviewedProposal = detail?.listing === proposal ? detail?.proposal : null;
    const version = required && reviewedProposal?.cancellationPolicyConsentRequired === true
        ? currentCancellationTerms(reviewedProposal) : null;
    const reviewed = version && reviewedProposal ? reviewedProposal.version + ':' + version : null;
    const [accepted, setAccepted] = useState<string | null>(null);
    const recorded = useRef<string | null>(null);
    if (recorded.current !== reviewed) recorded.current = null;
    const checked = !!reviewed && accepted === reviewed && recorded.current === reviewed;
    const latest = useRef(proposal);
    latest.current = proposal;
    const activeRead = useRef<AbortController | null>(null);
    const locking = useRef(false);
    const localReview = useOfferReviewScope(String(offer.id));
    const current = () => owns() && localReview.owns() && latest.current === proposal;
    useEffect(() => () => {
        if (latest.current !== proposal || !localReview.owns()) activeRead.current?.abort();
    }, [proposal]);
    const countdown = offerPaymentCountdown(offer, now);

    async function decide(decision: 'accept' | 'decline') {
        if (!proposal || !current() || locking.current || (decision === 'accept' && required && (!checked || !version || recorded.current !== reviewed))) return;
        locking.current = true;
        if (required && decision === 'accept') { recorded.current = null; setAccepted(null); }
        setBusy(true);
        setError('');
        try {
            await (decision === 'accept' && required && version
                ? decideReducedShiftDates(offer.id, proposal.version, decision, { cancellationPolicyAccepted: true, termsVersion: version })
                : decideReducedShiftDates(offer.id, proposal.version, decision));
            if (current()) await onChanged();
        } catch (problem) {
            if (!current()) return;
            if (required && decision === 'accept') {
                setAccepted(null);
                setDetail(null);
                setError('Your agreement could not be confirmed. Review the current proposed dates before trying again.');
            } else {
                setError(problem instanceof Error ? problem.message : 'Could not update your offer.');
            }
        } finally {
            locking.current = false;
            if (owns() && localReview.owns()) setBusy(false);
        }
    }

    async function reviewDates() {
        if (!proposal || !required || !current() || locking.current) return;
        const request = new AbortController();
        activeRead.current = request;
        locking.current = true;
        recorded.current = null;
        setAccepted(null);
        setDetail(null);
        setError('');
        setBusy(true);
        try {
            const [fresh] = await fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT', offerIds: [offer.id], signal: request.signal });
            if (!current() || request.signal.aborted) return;
            const candidate = fresh?.reducedDateProposal;
            const originals = proposal.occurrenceIds;
            if (fresh?.id !== offer.id || fresh.shift !== offer.shift || candidate?.version !== proposal.version
                || !Array.isArray(originals) || !originals.length || !Array.isArray(candidate.occurrenceIds)
                || originals.length !== candidate.occurrenceIds.length || !originals.every(id => candidate.occurrenceIds.includes(id))) {
                setError('The proposed dates changed or could not be verified. Refresh your offers before agreeing.');
                return;
            }
            if (candidate.cancellationPolicyConsentRequired !== true || !currentCancellationTerms(candidate)) {
                setError('Could not verify the current cancellation pay policy. Try reviewing the proposed dates again.');
                return;
            }
            setDetail({ listing: proposal, proposal: candidate });
        } catch {
            if (current() && !request.signal.aborted) setError('Could not review the proposed dates. Please try again.');
        } finally {
            if (activeRead.current === request) {
                activeRead.current = null;
                locking.current = false;
                if (owns() && localReview.owns()) setBusy(false);
            }
        }
    }

    return (
        <Card mode="outlined"><Card.Content style={{ gap: space.xs }}>
            <Text>{offer.shiftDetail?.pharmacyDetail?.name ?? 'Pharmacy'} · Offer #{offer.id}</Text>
            {countdown ? <Text>{countdown}</Text> : null}
            {proposal ? (
                <>
                    <Text>The pharmacy has asked you to work these dates.</Text>
                    {(reviewedProposal?.occurrences ?? proposal.occurrences).map((row) => (
                        <Text key={`${row.slotId}:${row.date}`}>
                            {formatAuSlotDateTime(row)}{row.agreedRate ? ` · $${row.agreedRate}/hr` : ''}
                        </Text>
                    ))}
                    {required && version && reviewedProposal?.cancellationCompensation ? <>
                        <CancellationPolicyReview policy={reviewedProposal.cancellationCompensation} />
                        <CancellationPolicyConsent checked={checked} disabled={busy}
                            onToggle={() => {
                                if (!current() || locking.current) return;
                                recorded.current = recorded.current === reviewed ? null : reviewed;
                                setAccepted(recorded.current);
                            }} />
                    </> : null}
                    {required && !version ? <Button disabled={busy} onPress={() => void reviewDates()}>
                        {busy ? 'Reviewing proposed dates…' : 'Review cancellation pay'}
                    </Button> : null}
                    <Button mode="contained" disabled={busy || (required && !checked)} onPress={() => void decide('accept')}>Agree to revised dates</Button>
                    <Button disabled={busy} onPress={() => void decide('decline')}>Keep accepted dates</Button>
                </>
            ) : <Text>The pharmacy still needs to confirm the booking.</Text>}
            <BookingAgreements shiftId={offer.shift} />
            {error && <Text accessibilityRole="alert">{error}</Text>}
        </Card.Content></Card>
    );
}
