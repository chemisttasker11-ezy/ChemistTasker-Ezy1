import { useState } from 'react';
import { Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { proposeReducedShiftDates, type ShiftBookingOption } from '@chemisttasker/shared-core';
import { formatAuSlotDateTime } from './utils/activeShiftRuntime';

export function ReducedDatesReview({ option, onSaved }: {
    option: ShiftBookingOption;
    onSaved: () => Promise<unknown>;
}) {
    const [selected, setSelected] = useState(option.occurrences.map((row) => row.occurrenceId));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const proposed = option.reducedDateProposal;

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
            <Typography component="legend" variant="body2">Ask {option.candidateName} to work fewer dates</Typography>
            {option.occurrences.map((row) => (
                <FormControlLabel key={row.occurrenceId} label={formatAuSlotDateTime(row)} control={
                    <Checkbox checked={selected.includes(row.occurrenceId)} disabled={saving} onChange={(_, checked) => {
                        setSelected((current) => checked ? [...current, row.occurrenceId] : current.filter((id) => id !== row.occurrenceId));
                    }} />
                } />
            ))}
            {proposed && <Typography role="status" variant="body2">Waiting for the worker to agree to the revised dates. Respond by {new Date(proposed.expiresAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} (your local time).</Typography>}
            {error && <Typography role="alert" color="error" variant="body2">{error}</Typography>}
            <Button onClick={() => void submit()} disabled={saving || selected.length === 0 || selected.length >= option.occurrences.length}>
                {saving ? 'Sending…' : 'Send revised dates'}
            </Button>
        </Stack>
    );
}
