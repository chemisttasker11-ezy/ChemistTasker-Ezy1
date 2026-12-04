import { useEffect, useRef, useState } from 'react';
import { BookingAgreements } from '../shiftCenter/BookingAgreements';
import { Alert, Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { decideReducedShiftDates, fetchShiftOffersService, offerConfirmationDeadline, type ShiftOffer } from '@chemisttasker/shared-core';
import { BookingPaymentClock, BookingPaymentCountdown } from './BookingPaymentCountdown';
import { formatAuSlotDateTime } from './ActiveShiftsPage/utils/activeShiftRuntime';
import { getSessionGeneration, watchSession } from '../../../../landing_next/shared/browser-session';

export function AwaitingBookingReview({ offers, onChanged, scopeKey = '' }: {
    offers: ShiftOffer[];
    onChanged: () => Promise<unknown>;
    scopeKey?: string;
}) {
    if (!offers.length) return null;
    return (
        <BookingPaymentClock enabled={offers.some(offer => Boolean(offerConfirmationDeadline(offer)))}>
            <Stack component="section" spacing={1.5} aria-label="Offers awaiting confirmation">
                <Typography variant="h6">Awaiting confirmation</Typography>
                {offers.map((offer) => <BookingReview key={`${scopeKey}:${offer.id}:${offer.reducedDateProposal?.version ?? ''}`}
                    offer={offer} onChanged={onChanged} />)}
            </Stack>
        </BookingPaymentClock>
    );
}

function BookingReview({ offer, onChanged }: { offer: ShiftOffer; onChanged: () => Promise<unknown> }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const listProposal = offer.reducedDateProposal;
    const [detail, setDetail] = useState<{ source: typeof listProposal; proposal: NonNullable<typeof listProposal> } | null>(null);
    const [cancellationAcceptedFor, setCancellationAcceptedFor] = useState<typeof listProposal>(undefined);
    const [sessionChanged, setSessionChanged] = useState(false);
    const [generation] = useState(getSessionGeneration);
    const live = useRef(false);
    const writing = useRef(false);
    const pendingProposal = useRef(listProposal);
    pendingProposal.current = listProposal;
    const current = () => live.current && getSessionGeneration() === generation;
    useEffect(() => {
        live.current = true;
        const stop = watchSession(() => { if (!current()) setSessionChanged(true); });
        if (!current()) setSessionChanged(true);
        return () => { live.current = false; stop(); };
    }, [generation]);
    const hinted = listProposal?.cancellationPolicyReviewMayBeRequired === true;
    const proposal = detail?.source === listProposal && detail ? detail.proposal : listProposal;
    const needsConsent = hinted || proposal?.cancellationPolicyConsentRequired === true;
    const policy = proposal?.cancellationCompensation;
    const reviewAvailable = Boolean((!hinted || proposal !== listProposal)
        && proposal?.cancellationPolicyConsentRequired === true && policy?.noticeBands.length && proposal?.termsVersion);
    const cancellationAccepted = Boolean(proposal && cancellationAcceptedFor === proposal);

    async function readCurrentPolicy() {
        if (!hinted || !listProposal || !current() || pendingProposal.current !== listProposal || writing.current
            || !Number.isSafeInteger(offer.user) || offer.user < 1) return;
        writing.current = true;
        setBusy(true);
        setError('');
        setCancellationAcceptedFor(undefined);
        try {
            const rows = await fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT', offerIds: [offer.id] });
            if (!current() || pendingProposal.current !== listProposal) return;
            const row = rows[0], exact = row?.reducedDateProposal;
            if (rows.length !== 1 || row.id !== offer.id || row.user !== offer.user || row.shift !== offer.shift
                || row.status !== 'ACCEPTED_AWAITING_PAYMENT'
                || exact?.version !== listProposal.version || exact?.cancellationPolicyConsentRequired !== true
                || !exact.termsVersion || !exact.cancellationCompensation?.noticeBands.length) {
                setError('We couldn’t verify the current dates and cancellation policy. Refresh your offers before agreeing.');
                return;
            }
            setDetail({ source: listProposal, proposal: exact });
        } catch {
            if (current() && pendingProposal.current === listProposal) {
                setError('We couldn’t load the cancellation policy. Try again before agreeing.');
            }
        } finally {
            writing.current = false;
            if (current()) setBusy(false);
        }
    }

    async function decide(decision: 'accept' | 'decline') {
        if (!proposal || writing.current || !current() || pendingProposal.current !== listProposal) return;
        const acceptPolicy = decision === 'accept' && needsConsent;
        if (acceptPolicy && (!cancellationAccepted || !reviewAvailable || !proposal.termsVersion)) return;
        writing.current = true;
        setBusy(true);
        setError('');
        try {
            if (acceptPolicy && proposal.termsVersion) {
                await decideReducedShiftDates(offer.id, proposal.version, 'accept', {
                    cancellationPolicyAccepted: true, termsVersion: proposal.termsVersion,
                });
            } else {
                await decideReducedShiftDates(offer.id, proposal.version, decision);
            }
            if (current()) await onChanged();
        } catch (problem) {
            if (!current()) return;
            const failure = problem as { payload?: { code?: string } } | null;
            if (failure?.payload?.code === 'cancellation_terms_changed' || failure?.payload?.code === 'cancellation_agreement_required') {
                setCancellationAcceptedFor(undefined);
                setDetail(null);
                setError('The cancellation policy changed. Review the updated dates and policy before agreeing again.');
                await onChanged().catch(() => undefined);
            } else {
                setError(problem instanceof Error ? problem.message : 'Could not update your offer.');
            }
        } finally {
            writing.current = false;
            if (current()) setBusy(false);
        }
    }

    if (sessionChanged || getSessionGeneration() !== generation) return null;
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
                    {hinted && !reviewAvailable && <Button variant="outlined" disabled={busy}
                        onClick={() => void readCurrentPolicy()}>{busy ? 'Checking cancellation policy…' : 'Review cancellation policy'}</Button>}
                    {needsConsent && (policy && reviewAvailable ? <>
                        <Typography component="h3" fontWeight={700}>Cancellation pay</Typography>
                        <Typography>If the pharmacy cancels a confirmed shift and cancellation pay applies, it is based on your agreed pay for the cancelled work, not the platform fee.</Typography>
                        {policy.noticeBands.map((band, index, bands) => <Typography key={band.minimumNoticeHours}>
                            {index === 0 ? `${band.minimumNoticeHours} hours or more before start`
                                : `${band.minimumNoticeHours} to under ${bands[index - 1].minimumNoticeHours} hours before start`}: {band.percent}%
                        </Typography>)}
                        <Typography>Under {policy.noticeBands[policy.noticeBands.length - 1]?.minimumNoticeHours} hours before start: {policy.beforeStartPercent}%</Typography>
                        <Typography>At or after start: {policy.atOrAfterStartPercent}%</Typography>
                        <FormControlLabel control={<Checkbox checked={cancellationAccepted} disabled={busy}
                            onChange={(_, checked) => setCancellationAcceptedFor(checked ? proposal : undefined)} />}
                            label="I have reviewed and agree to this cancellation policy." />
                    </> : !hinted && <Alert severity="error">We couldn’t verify the cancellation policy. Refresh your offers before agreeing.</Alert>)}
                    <Button variant="contained" disabled={busy || (needsConsent && (!reviewAvailable || !cancellationAccepted))}
                        onClick={() => void decide('accept')}>Agree to revised dates</Button>
                    <Button disabled={busy} onClick={() => void decide('decline')}>Keep accepted dates</Button>
                </>
            ) : <Typography>The pharmacy still needs to confirm the booking.</Typography>}
            <BookingPaymentCountdown offer={offer} />
            <BookingAgreements shiftId={offer.shift} />
            {error && <Alert severity="error">{error}</Alert>}
        </Stack>
    );
}
