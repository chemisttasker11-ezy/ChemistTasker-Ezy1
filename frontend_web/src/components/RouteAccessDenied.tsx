import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Container, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { authDomain, contactSupport } from '@chemisttasker/shared-core';
import { useAuth } from '../contexts/AuthContext';

export default function RouteAccessDenied({ requestedPath, dashboardPath, permissionRequired }: {
  requestedPath: string;
  dashboardPath: string;
  permissionRequired: boolean;
}) {
  const { user } = useAuth();
  const [requestOpen, setRequestOpen] = useState(false);
  return <Container maxWidth="sm" sx={{ py: 6 }}>
    <Paper variant="outlined" sx={{ p: 4, borderRadius: 3 }}>
      <Stack spacing={2}>
        <Typography component="h1" variant="h5">Access unavailable</Typography>
        <Typography>
          {permissionRequired
            ? 'Your current workspace does not have the permission needed for this page. Ask the pharmacy owner or an authorised manager to review your access.'
            : 'Your current workspace does not have access to this page. You can return to your dashboard or ask the ChemistTasker team to review your access.'}
        </Typography>
        <Typography color="text.secondary">Requesting access sends a message for review. Your permissions stay the same until an authorised person changes them.</Typography>
        <Box><Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <Button variant="contained" onClick={() => setRequestOpen(true)}>Request access</Button>
          <Button variant="outlined" component={Link} to={dashboardPath}>Return to my dashboard</Button>
        </Stack></Box>
      </Stack>
    </Paper>
    {requestOpen && <AccessRequestDialog
      key={`${user?.id}:${requestedPath}`}
      requestedPath={requestedPath}
      defaultName={[user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || ''}
      defaultEmail={user?.email || ''}
      onClose={() => setRequestOpen(false)}
    />}
  </Container>;
}

export function AccessRequestDialog({ requestedPath, defaultName, defaultEmail, onClose }: {
  requestedPath: string; defaultName: string; defaultEmail: string; onClose: () => void;
}) {
  const context = authDomain.accessRequestContext(requestedPath);
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [message, setMessage] = useState(context.message);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const submit = async () => {
    if (pending.current) return;
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || message.trim().length < 10) {
      setError('Enter your name, a valid email address and a message of at least ten characters.');
      return;
    }
    if (!navigator.onLine) { setError('Reconnect before sending. Your request is kept here.'); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      await contactSupport({ name: name.trim(), email: email.trim(), subject: context.subject, message: message.trim(), source: 'web' });
      if (mounted.current) setSent(true);
    } catch (failure: any) {
      if (mounted.current) setError(failure?.status >= 500 || !failure?.message
        ? 'Your request could not be sent. You can retry without losing your message.'
        : failure.message);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return <Dialog open onClose={() => { if (!busy) onClose(); }} maxWidth="sm" fullWidth>
    <DialogTitle>Request access</DialogTitle>
    <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
      {sent ? <Alert severity="success">Your access request has been submitted for review. Your permissions have not changed.</Alert> : <>
        <Typography>Explain what you need to do. The ChemistTasker team can help route your request to the appropriate person.</Typography>
        <TextField label="Full name" value={name} onChange={event => setName(event.target.value)} disabled={busy} inputProps={{ maxLength: 200 }} />
        <TextField label="Email" type="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} inputProps={{ maxLength: 254 }} />
        <TextField label="Access request message" multiline minRows={4} value={message} onChange={event => setMessage(event.target.value)} disabled={busy} inputProps={{ maxLength: 5000 }} />
        {error && <Alert severity="error">{error}</Alert>}
      </>}
    </Stack></DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={onClose}>{sent ? 'Close' : 'Cancel'}</Button>
      {!sent && <Button variant="contained" disabled={busy} onClick={() => void submit()}>{busy ? 'Sending…' : 'Submit access request'}</Button>}
    </DialogActions>
  </Dialog>;
}
