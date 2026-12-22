import { formatSlotHours, pharmacyZoneLabel } from '@chemisttasker/shared-core';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Text, TextInput } from 'react-native-paper';
import { space } from '@/constants/tokens';
import { decideBookedShiftChange, proposeBookedShiftChange, type ShiftBookingChange } from '@chemisttasker/shared-core';

type Props = {
    change: ShiftBookingChange;
    side: 'manager' | 'worker';
};

const fields = [
    { key: 'startTime', label: 'Start time (HH:MM)' },
    { key: 'endTime', label: 'End time (HH:MM)' },
    { key: 'breakMinutes', label: 'Break minutes' },
    { key: 'notes', label: 'Booking notes' },
] as const;

export function BookingChanges({ change, side }: Props) {
    const [version, setVersion] = useState(change);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState({
        startTime: change.startTime.slice(0, 5), endTime: change.endTime.slice(0, 5),
        breakMinutes: String(change.breakMinutes), notes: change.notes,
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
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
        <View style={{ gap: space.xs, padding: space.sm }}>
            <Text>{date}{version.workerName ? ` · ${version.workerName}` : ''}</Text>
            <Text>{timed(version)}</Text>
            {side === 'manager' && <Text>{version.displayTimezone
                ? `${pharmacyZoneLabel(version.displayTimezone)} time`
                : 'Pharmacy time zone unavailable'}</Text>}
            {version.estimatedBasePay != null && <Text>Estimated base pay (AUD): ${version.estimatedBasePay}</Text>}
            {version.notes && <Text>{version.notes}</Text>}
            {proposal ? (
                <>
                    <Text>Proposed change · {timed(proposal.terms)}</Text>
                    <Text>Respond by {new Date(proposal.expiresAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} (your local time).</Text>
                    {expiredProposal && <Text>This proposal expired. Refresh the booking to see current terms.</Text>}
                    <Text>{proposal.estimatedBasePay != null
                        ? `Revised estimated base pay (AUD): ${proposal.estimatedBasePay}`
                        : 'Revised base pay is unavailable. Confirm the pay implications before agreeing.'}</Text>
                    <Text>Based on the agreed hourly rate and planned hours less breaks; excludes payroll adjustments, super and GST.</Text>
                    {proposal.terms.notes && <Text>{proposal.terms.notes}</Text>}
                    {proposal.proposedBy !== side ? (
                        <>
                            <Button disabled={busy || Boolean(expiredProposal)} onPress={() => void send('accept')}>Agree to change</Button>
                            <Button disabled={busy || Boolean(expiredProposal)} onPress={() => void send('decline')}>Keep agreed terms</Button>
                        </>
                    ) : <Text>Waiting for the other party to respond.</Text>}
                </>
            ) : editing ? (
                <>
                    {fields.filter((field) => version.timingChangesAllowed || field.key === 'notes').map((field) => (
                        <TextInput key={field.key} label={field.label} value={draft[field.key]} disabled={busy}
                            multiline={field.key === 'notes'} keyboardType={field.key === "breakMinutes" ? "numeric" : "default"} onChangeText={(value) => update(field.key, value)} />
                    ))}
                    <Button disabled={busy} onPress={() => void send()}>Send proposal</Button>
                    <Button disabled={busy} onPress={() => setEditing(false)}>Cancel</Button>
                </>
            ) : (
                <Button onPress={() => setEditing(true)}>Propose a booking change</Button>
            )}
            {error && <Text accessibilityRole="alert">{error}</Text>}
        </View>
    );
}
