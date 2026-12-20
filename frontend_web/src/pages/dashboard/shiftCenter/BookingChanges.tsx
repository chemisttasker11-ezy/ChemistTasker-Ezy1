import { formatSlotHours, pharmacyZoneLabel } from '@chemisttasker/shared-core';
import { useState } from 'react';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { decideBookedShiftChange, proposeBookedShiftChange, type ShiftBookingChange } from '@chemisttasker/shared-core';

type Props = {
    change: ShiftBookingChange;
    side: 'manager' | 'worker';
    timeZoneLabel?: string;
};

const fields = [
    { key: 'startTime', label: 'Start time (HH:MM)' },
    { key: 'endTime', label: 'End time (HH:MM)' },
    { key: 'breakMinutes', label: 'Break minutes' },
    { key: 'notes', label: 'Booking notes' },
] as const;

export function BookingChanges({ change, side, timeZoneLabel }: Props) {
    const [version, setVersion] = useState(change);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState({
        startTime: change.startTime.slice(0, 5), endTime: change.endTime.slice(0, 5),
        breakMinutes: String(change.breakMinutes), notes: change.notes,
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const bookingZoneLabel = version.displayTimezone === undefined && side === 'worker'
        ? timeZoneLabel
        : version.displayTimezone
            ? `${pharmacyZoneLabel(version.displayTimezone)} time`
            : 'Pharmacy time zone unavailable';
    const proposal = version.proposal;
    const expiredProposal = proposal && Date.parse(proposal.expiresAt) <= Date.now();
    const date = new Date(`${version.date}T00:00:00`).toLocaleDateString('en-AU', {
        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    });
    const timed = (terms: { startTime: string; endTime: string; breakMinutes: number }) =>
        `${formatSlotHours(terms)} · ${terms.breakMinutes} min break`;

    function update(key: keyof typeof draft, value: string) {
        setDraft((current) => ({ ...current, [key]: value }));
    }

    async function send(decision?: 'accept' | 'decline') {
        if (busy || (decision && (!proposal || expiredProposal))) return;
        setBusy(true);
        setError('');
        try {
            const changed = decision && proposal
                ? await decideBookedShiftChange(version.offerId, version.assignmentId, proposal.version, decision)
                : await proposeBookedShiftChange(version.offerId, version.assignmentId, {
                    ...draft, breakMinutes: Number(draft.breakMinutes),
                });
            setVersion((current) => ({ ...current, ...changed }));
            setDraft({
                startTime: changed.startTime.slice(0, 5), endTime: changed.endTime.slice(0, 5),
                breakMinutes: String(changed.breakMinutes), notes: changed.notes,
            });
            setEditing(false);
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'Could not update this booking.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <Stack spacing={1} sx={{ p: 1.5, border: 1, borderColor: "divider", borderRadius: 2 }}>
            <Typography>{date}{version.workerName ? ` · ${version.workerName}` : ''}</Typography>
            <Typography>{timed(version)}</Typography>
            {bookingZoneLabel && <Typography variant="body2" color="text.secondary">{bookingZoneLabel}</Typography>}
            {version.estimatedBasePay != null && <Typography>Estimated base pay (AUD): ${version.estimatedBasePay}</Typography>}
            {version.notes && <Typography>{version.notes}</Typography>}
            {proposal ? (
                <>
                    <Typography>Proposed change · {timed(proposal.terms)}</Typography>
                    <Typography>Respond by {new Date(proposal.expiresAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} (your local time).</Typography>
                    {expiredProposal && <Typography>This proposal expired. Refresh the booking to see current terms.</Typography>}
                    <Typography>{proposal.estimatedBasePay != null
                        ? `Revised estimated base pay (AUD): ${proposal.estimatedBasePay}`
                        : 'Revised base pay is unavailable. Confirm the pay implications before agreeing.'}</Typography>
                    <Typography>Based on the agreed hourly rate and planned hours less breaks; excludes payroll adjustments, super and GST.</Typography>
                    {proposal.terms.notes && <Typography>{proposal.terms.notes}</Typography>}
                    {proposal.proposedBy !== side ? (
                        <>
                            <Button disabled={busy || Boolean(expiredProposal)} onClick={() => void send('accept')}>Agree to change</Button>
                            <Button disabled={busy || Boolean(expiredProposal)} onClick={() => void send('decline')}>Keep agreed terms</Button>
                        </>
                    ) : <Typography>Waiting for the other party to respond.</Typography>}
                </>
            ) : editing ? (
                <>
                    {fields.filter((field) => version.timingChangesAllowed || field.key === 'notes').map((field) => (
                        <TextField key={field.key} label={field.label} value={draft[field.key]} disabled={busy}
                            multiline={field.key === 'notes'} onChange={(event) => update(field.key, event.target.value)} />
                    ))}
                    <Button disabled={busy} onClick={() => void send()}>Send proposal</Button>
                    <Button disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
                </>
            ) : (
                <Button onClick={() => setEditing(true)}>Propose a booking change</Button>
            )}
            {error && <Alert severity="error">{error}</Alert>}
        </Stack>
    );
}
