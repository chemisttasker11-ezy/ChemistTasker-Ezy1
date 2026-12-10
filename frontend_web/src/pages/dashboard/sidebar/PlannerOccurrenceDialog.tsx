import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { ApiError, reassignCalendarWorkNoteOccurrence } from '@chemisttasker/shared-core';

type Props = {
    noteId: number;
    title: string;
    date: string;
    currentAssignees: number[];
    members: { id: number; label: string }[];
    directoryReady: boolean;
    retryDirectory: () => void;
    isCurrent: () => boolean;
    onClose: () => void;
    onSaved: () => Promise<void>;
    onDenied: () => void;
};

export default function PlannerOccurrenceDialog({
    noteId, title, date, currentAssignees, members, directoryReady, retryDirectory, isCurrent, onClose, onSaved, onDenied,
}: Props) {
    const [chosen, setChosen] = useState(currentAssignees);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [rosterWarning, setRosterWarning] = useState<string | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const inFlight = useRef(false);
    const verified = directoryReady && chosen.length > 0 && chosen.every(id => members.some(member => member.id === id));
    const changed = chosen.length !== currentAssignees.length || chosen.some(id => !currentAssignees.includes(id));

    async function save() {
        if (inFlight.current || !verified || !changed || !isCurrent() || (Boolean(rosterWarning) && !confirmed)) return;
        inFlight.current = true;
        setPending(true);
        setError('');
        try {
            await reassignCalendarWorkNoteOccurrence(noteId, {
                occurrence_date: date,
                assignee_ids: chosen,
                ...(confirmed && rosterWarning ? { confirm_roster_warning: true, reviewed_roster_warning: rosterWarning } : {}),
            });
            if (isCurrent()) {
                await onSaved();
                if (isCurrent()) onClose();
            }
        } catch (cause) {
            if (!isCurrent()) return;
            if (cause instanceof ApiError && cause.status === 403) {
                onDenied();
                setError('Your Calendar access changed. Check your access before trying again.');
                return;
            }
            const payload = cause instanceof ApiError && cause.status === 400
                ? cause.payload as { confirm_roster_warning?: unknown; reviewed_roster_warning?: unknown } | null
                : null;
            const rawWarning = Array.isArray(payload?.reviewed_roster_warning)
                ? payload.reviewed_roster_warning[0] : payload?.reviewed_roster_warning;
            setRosterWarning(payload?.confirm_roster_warning && typeof rawWarning === 'string' && rawWarning ? rawWarning : null);
            setConfirmed(false);
            setError(cause instanceof ApiError && cause.status === 400
                ? cause.message
                : 'The change was not confirmed. Check Calendar before trying again.');
        } finally {
            inFlight.current = false;
            if (isCurrent()) setPending(false);
        }
    }

    return <Dialog open fullWidth maxWidth="sm" onClose={() => !pending && onClose()}>
        <DialogTitle>Change just this occurrence</DialogTitle>
        <DialogContent dividers>
            <Stack spacing={1.25}>
                <Typography fontWeight={700}>{title}</Typography>
                <Typography variant="body2" color="text.secondary">
                    {new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00`))}.
                    Only this day's assignment will change. The rest of the series stays as it is.
                </Typography>
                {!directoryReady ? <Alert severity="info" action={<Button onClick={retryDirectory}>Retry staff list</Button>}>The staff list is unavailable.</Alert>
                    : <TextField select fullWidth label="Assignees for this occurrence" value={chosen} disabled={pending} slotProps={{ select: { multiple: true } }}
                        onChange={event => {
                            setChosen(event.target.value as unknown as number[]);
                            setError('');
                            setRosterWarning(null);
                            setConfirmed(false);
                        }}>
                        {members.map(member => <MenuItem key={member.id} value={member.id}>{member.label}</MenuItem>)}
                        {chosen.filter(id => !members.some(member => member.id === id)).map(id => <MenuItem key={id} value={id}>Unavailable staff member</MenuItem>)}
                    </TextField>}
                {error && <Alert severity={rosterWarning ? 'warning' : 'error'}>{error}</Alert>}
                {rosterWarning && <FormControlLabel disabled={pending} control={<Checkbox checked={confirmed} onChange={(_, checked) => setConfirmed(checked)} />}
                    label="Reassign despite this roster warning" />}
            </Stack>
        </DialogContent>
        <DialogActions>
            <Button onClick={onClose} disabled={pending}>Cancel</Button>
            <Button variant="contained" onClick={() => void save()} disabled={pending || !verified || !changed || (Boolean(rosterWarning) && !confirmed)}>
                {pending ? 'Saving…' : 'Save this occurrence'}
            </Button>
        </DialogActions>
    </Dialog>;
}
