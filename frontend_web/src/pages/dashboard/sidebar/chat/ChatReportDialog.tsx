import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from '@mui/material';
import { chatDomain } from '@chemisttasker/shared-core';

type Target = chatDomain.ChatReportTarget;
type Reason = chatDomain.ChatReportReason;

export function ChatReportDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const [reason, setReason] = useState<Reason | ''>('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  const [sameSession] = useState(() => chatDomain.captureChatPreferenceSession());
  const current = () => mounted.current && sameSession();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const send = async () => {
    if (!current() || lock.current || !reason || done) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await chatDomain.submitChatReport(target, reason, details);
      if (current()) setDone(true);
    } catch {
      if (current()) setError('Unable to submit this report. Check your access or connection and retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  return <Dialog open onClose={() => { if (!busy) onClose(); }} fullWidth maxWidth="xs">
    <DialogTitle>{target.kind === 'message' ? 'Report message' : 'Report participant'}</DialogTitle>
    <DialogContent>
      {done ? <Alert severity="success">Report received. Thank you for letting us know.</Alert> : <Stack spacing={2} sx={{ pt: 1 }}>
        <Typography variant="body2">Your report is private and goes to the moderation team. The other participant will not be told that you submitted it.</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <FormControl fullWidth disabled={busy}>
          <InputLabel id="chat-report-reason-label">Reason</InputLabel>
          <Select labelId="chat-report-reason-label" label="Reason" value={reason} onChange={event => setReason(event.target.value as Reason)}>
            {chatDomain.CHAT_REPORT_REASONS.map(item => <MenuItem key={item.value} value={item.value}>{item.label}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField label="Additional details (optional)" multiline minRows={2} value={details} disabled={busy}
          onChange={event => setDetails(event.target.value)} inputProps={{ maxLength: 500 }}
          helperText="Avoid including unnecessary personal or patient details." />
      </Stack>}
    </DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={onClose}>{done ? 'Close' : 'Cancel'}</Button>
      {!done && <Button variant="contained" disabled={!reason || busy} onClick={() => void send()}>{busy ? 'Submitting…' : 'Submit report'}</Button>}
    </DialogActions>
  </Dialog>;
}
