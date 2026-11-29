import { useState } from 'react';
import { View } from 'react-native';
import { Button, Checkbox, Text } from 'react-native-paper';
import { proposeReducedShiftDates, type ShiftBookingOption } from '@chemisttasker/shared-core';
import { space } from '@/constants/tokens';
import { formatAuSlotDateTime } from './utils/activeShiftRuntime';

export function ReducedDatesReview({ option, onSaved }: {
    option: ShiftBookingOption;
    onSaved: () => Promise<unknown>;
}) {
    const [selected, setSelected] = useState(option.occurrences.map((row) => row.occurrenceId));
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
        <View style={{ gap: space.xs }}>
            <Text variant="titleSmall">Ask {option.candidateName} to work fewer dates</Text>
            {option.occurrences.map((row) => (
                <Checkbox.Item key={row.occurrenceId} label={formatAuSlotDateTime(row)}
                    disabled={saving}
                    status={selected.includes(row.occurrenceId) ? 'checked' : 'unchecked'}
                    onPress={() => setSelected((current) => current.includes(row.occurrenceId)
                        ? current.filter((id) => id !== row.occurrenceId)
                        : [...current, row.occurrenceId])}
                />
            ))}
            {option.reducedDateProposal && <Text accessibilityLiveRegion="polite">Waiting for the worker to agree to the revised dates. Respond by {new Date(option.reducedDateProposal.expiresAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} (your local time).</Text>}
            {error && <Text accessibilityRole="alert">{error}</Text>}
            <Button onPress={() => void submit()} loading={saving}
                disabled={saving || selected.length === 0 || selected.length >= option.occurrences.length}>
                Send revised dates
            </Button>
        </View>
    );
}
