import { useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { finance, type FinanceInvoice } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';

export default function InvoiceReminderDialog({ invoice, onClose, onSent }: {
  invoice: FinanceInvoice; onClose: () => void; onSent: (detail: string) => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [invalidated, setInvalidated] = useState(false);
  const running = useRef(false);
  const session = useRef(getSessionGeneration());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const intent = useRef<{ key: string; note: string } | null>(null);
  const current = () => alive.current && session.current === getSessionGeneration();
  // A remote login hides the dashboard while identity is checked, but a MUI
  // portal lives outside that hidden subtree. Remove it at the session event.
  useEffect(() => watchSession(() => {
    if (session.current !== getSessionGeneration()) { setInvalidated(true); setNote(''); }
  }), []);
  const send = async () => {
    if (running.current || !current()) return;
    running.current = true; setBusy(true); setError(''); setStatus('');
    intent.current ??= { key: crypto.randomUUID(), note: note.trim() };
    try {
      const result = await finance.remind(invoice.id, invoice.version, intent.current.key, intent.current.note);
      if (!current()) return;
      if (result.status === 'sent') { onSent(result.detail); onClose(); }
      else setStatus(result.detail);
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'The reminder could not be sent. Retry to check the same request.');
    } finally {
      running.current = false;
      if (current()) setBusy(false);
    }
  };
  if (invalidated || !current()) return null;
  return <Dialog open onClose={() => { if (!busy) onClose(); }} maxWidth="sm" fullWidth aria-labelledby="invoice-reminder-title">
    <DialogTitle id="invoice-reminder-title">Send a reminder for {invoice.number}?</DialogTitle>
    <DialogContent>
      <Typography sx={{ mb: 2 }}>Email {invoice.payload.customer?.email || 'the saved recipient'} with revision {invoice.version} attached as a PDF. You can add a note. One automatic reminder is sent four days after the invoice email is accepted if it remains unpaid.</Typography>
      {error && <Alert severity="error" role="alert" sx={{ mb: 2 }}>{error}</Alert>}
      {status && <Alert severity="info" role="status" sx={{ mb: 2 }}>{status}</Alert>}
      <TextField fullWidth multiline minRows={3} label="Note (optional)" value={note}
        disabled={busy || Boolean(intent.current) || !current()} inputProps={{ maxLength: 2000 }}
        helperText={intent.current ? 'Retry checks the same reminder and keeps your original note.' : 'Up to 2000 characters.'}
        onChange={event => setNote(event.target.value)} />
    </DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={onClose}>Cancel</Button>
      <Button variant="contained" disabled={busy || !current() || note.length > 2000}
        startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined} onClick={() => void send()}>
        {busy ? 'Sending…' : intent.current ? 'Retry or check reminder' : 'Send reminder'}
      </Button>
    </DialogActions>
  </Dialog>;
}
