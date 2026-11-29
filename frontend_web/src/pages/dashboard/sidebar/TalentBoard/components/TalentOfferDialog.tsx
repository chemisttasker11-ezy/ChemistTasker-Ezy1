import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';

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
        <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
<DialogTitle>Send a shift offer</DialogTitle><DialogContent dividers>
            
            <Stack spacing={1}>
                {sent ? <Typography>Offer sent. The candidate can review it in their Offers tab.</Typography>
                    : loading ? <Typography>Loading shifts…</Typography>
                    : choices.map((choice) => (
                        <Button key={`${choice.shiftId}:${choice.slotId}:${choice.date}`} disabled={busy}
                            onClick={() => void submit(choice.shiftId, choice.slotId, choice.date)}>
                            {choice.label}
                        </Button>
                    ))}
                {!sent && !loading && !error && choices.length === 0 && <Typography>No matching public shifts are open at the pharmacies you manage.</Typography>}
                {error && <Alert severity="error">{error}</Alert>}
            </Stack>
            
        </DialogContent><DialogActions>
            {!sent && onCreateDirect && <Button disabled={busy} onClick={onCreateDirect}>New direct offer</Button>}
            <Button disabled={busy} onClick={onClose}>{sent ? 'Done' : 'Close'}</Button>
        </DialogActions></Dialog>
    );
}
