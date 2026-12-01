import { useState } from 'react';
import { Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { proposeReducedShiftDates, type ShiftBookingOption } from '@chemisttasker/shared-core';
import { formatAuSlotDateTime } from './utils/activeShiftRuntime';

export function ReducedDatesReview({ option, onSaved }: {
    option: ShiftBookingOption;
    onSaved: () => Promise<unknown>;
}) {
    const proposed = option.reducedDateProposal;
    const [selected, setSelected] = useState(proposed?.occurrenceIds ?? option.occurrences.map((row) => row.occurrenceId));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    async function submit() {
        setSaving(true);
        setError('');
        try {
            await proposeReducedShiftDates(option.offerId, selected);
            await onSaved();
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'Could not send revised dates.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <Stack component="fieldset" spacing={0.5} sx={{ border: 0, p: 0, m: 0 }}>
            <Typography component="legend" variant="body2" fontWeight={600}>
                {proposed ? 'Revise the date proposal' : `Ask ${option.candidateName} to work fewer dates`}
            </Typography>
            {option.occurrences.map((row) => (
                <FormControlLabel key={row.occurrenceId} label={formatAuSlotDateTime(row)} control={
                    <Checkbox checked={selected.includes(row.occurrenceId)} disabled={saving} onChange={(_, checked) => {
                        setSelected((current) => checked ? [...current, row.occurrenceId] : current.filter((id) => id !== row.occurrenceId));
                    }} />
                } />
            ))}
            {proposed && <Stack role="status" spacing={0.25}>
                <Typography variant="body2" fontWeight={600}>Proposed dates awaiting worker agreement</Typography>
                {proposed.occurrences.map((row) => (
                    <Typography key={`${row.slotId}:${row.date}`} variant="body2">{formatAuSlotDateTime(row)}</Typography>
                ))}
                <Typography variant="body2">Respond by {new Date(proposed.expiresAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} (your local time).</Typography>
            </Stack>}
            {error && <Typography role="alert" color="error" variant="body2">{error}</Typography>}
            <Button onClick={() => void submit()} disabled={saving || selected.length === 0 || selected.length >= option.occurrences.length}>
                {saving ? 'Sending…' : 'Send revised dates'}
            </Button>
        </Stack>
    );
}
