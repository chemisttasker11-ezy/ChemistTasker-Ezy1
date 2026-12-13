import { useEffect, useState } from 'react';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { ScrollView, View } from 'react-native';
import { fetchAllActiveShifts, offerShiftByTalentReference, talentShiftOfferChoices, type Shift } from '@chemisttasker/shared-core';

export function TalentOfferDialog({ reference, role, dates, onClose, onCreateDirect }: {
    reference: string;
    role?: string;
    dates: string[];
    onClose: () => void;
    onCreateDirect?: () => void;
}) {
    const [shifts, setShifts] = useState<Shift[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [sent, setSent] = useState(false);
    useEffect(() => {
        let active = true;
        void fetchAllActiveShifts()
            .then((results) => { if (active) setShifts(results); })
            .catch(() => { if (active) setError('Could not load the shifts you manage.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, []);

    const choices = talentShiftOfferChoices(shifts, role, dates);
    async function submit(shiftId: number, slotId?: number, date?: string) {
        if (busy || sent) return;
        setBusy(true);
        setError('');
        try {
            await offerShiftByTalentReference(reference, shiftId, slotId, date);
            setSent(true);
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : 'Could not send the shift offer.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <Portal><Dialog visible onDismiss={busy ? undefined : onClose}>
<Dialog.Title>Send a shift offer</Dialog.Title><Dialog.ScrollArea>
            <ScrollView>
            <View>
                {sent ? <Text>Offer sent. The candidate can review it in their Offers tab.</Text>
                    : loading ? <Text>Loading shifts…</Text>
                    : choices.map((choice) => (
                        <Button key={`${choice.shiftId}:${choice.slotId}:${choice.date}`} disabled={busy}
                            onPress={() => void submit(choice.shiftId, choice.slotId, choice.date)}>
                            {choice.label}
                        </Button>
                    ))}
                {!sent && !loading && !error && choices.length === 0 && <Text>No matching public shifts are open at the pharmacies you manage.</Text>}
                {error && <Text accessibilityRole="alert">{error}</Text>}
            </View>
            </ScrollView>
         </Dialog.ScrollArea><Dialog.Actions>
            {!sent && onCreateDirect && <Button disabled={busy} onPress={onCreateDirect}>New direct offer</Button>}
            <Button disabled={busy} onPress={onClose}>{sent ? 'Done' : 'Close'}</Button>
        </Dialog.Actions></Dialog></Portal>
    );
}
