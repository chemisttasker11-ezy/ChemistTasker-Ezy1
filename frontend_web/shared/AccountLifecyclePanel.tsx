import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Divider, Stack, TextField, Typography } from '@mui/material';
import { deleteAccount, getAccountLifecycle, updateAccountLifecycle, type AccountLifecycleStatus } from '@chemisttasker/shared-core';

type Notice = Pick<AccountLifecycleStatus, 'state' | 'deletion_due_at' | 'cleanup_pending'>;
type Props = { accountId: number | string | null | undefined; onSignedOut: (notice: Notice) => Promise<void>; onCancellations: () => void };
type Action = Parameters<typeof updateAccountLifecycle>[0] | 'delete';

export default function AccountLifecyclePanel({ accountId, onSignedOut, onCancellations }: Props) {
  const [status, setStatus] = useState<AccountLifecycleStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loadedFor, setLoadedFor] = useState<typeof accountId>(null);
  const generation = useRef(0);
  const busyRef = useRef(false);
  const scope = useRef(accountId);
  if (scope.current !== accountId) { scope.current = accountId; generation.current++; }

  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError('');
    try {
      const next = await getAccountLifecycle();
      if (current === generation.current) setStatus(next);
    } catch (err: any) {
      if (current === generation.current) setError(err?.message || 'Could not check your account. Please retry.');
    } finally {
      if (current === generation.current) { setLoading(false); setLoadedFor(accountId); }
    }
  }, [accountId]);
  useEffect(() => {
    setStatus(null); setReason(''); setConfirmation(''); setDeleting(false); setSuccess(''); setBusy(false); busyRef.current = false;
    if (accountId != null) void load();
    return () => { generation.current++; };
  }, [accountId, load]);

  const run = async (action: Action) => {
    if (busyRef.current || accountId == null) return;
    if (action === 'delete' && (!deleting || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE')) return;
    busyRef.current = true; setBusy(true); setError(''); setSuccess('');
    const current = generation.current;
    try {
      const result = action === 'delete' ? await deleteAccount({ reason: reason.trim(), pauseOffered: true }) : await updateAccountLifecycle(action);
      if (current !== generation.current) return;
      setStatus(result); setReason(''); setConfirmation(''); setDeleting(false);
      if (action === 'pause' || action === 'delete') await onSignedOut(result);
      else setSuccess(result.state === 'ACTIVE' ? 'Your account is active again.' : result.cleanup_pending ? '' : 'Your interests and offers have been closed. Your deletion date has not changed.');
    } catch (err: any) {
      if (current !== generation.current) return;
      const payload = err?.payload ?? err?.response?.data;
      setError(payload?.detail || err?.message || 'The change could not be confirmed. Check your account and retry.');
      if (Array.isArray(payload?.booking_obligations)) setStatus(old => old ? { ...old, booking_obligations: payload.booking_obligations } : old);
    } finally {
      if (current === generation.current) { busyRef.current = false; setBusy(false); }
    }
  };

  if (accountId == null) return null;
  if (loading || loadedFor !== accountId) return <Box role="status" sx={{ p: 2 }}><CircularProgress size={20} sx={{ mr: 1 }} />Checking account options…</Box>;
  const bookings = status?.booking_obligations.filter(row => row.kind === 'BOOKING') ?? [];
  const roster = status?.booking_obligations.filter(row => row.kind === 'INTERNAL_ROSTER') ?? [];
  const pending = status?.state === 'DELETION_PENDING';
  return <Stack spacing={2} sx={{ p: { xs: 2, sm: 3 }, border: 1, borderColor: 'divider', borderRadius: 2 }}>
    <Typography variant="h6">Pause or delete your account</Typography>
    {error && <Alert severity="error" action={<Button disabled={busy} onClick={load}>Check again</Button>}>{error}</Alert>}
    {success && <Alert severity="success">{success}</Alert>}
    {!status ? <Button onClick={load}>Try again</Button> : <>
      {pending ? <>
        <Alert severity="info">Your deletion request is saved. The 30-day waiting period ends {status.deletion_due_at ? new Date(status.deletion_due_at).toLocaleString() : 'on the date shown in your confirmation'}.</Alert>
        <Typography>You can cancel this request before personal data is erased. New work and connections remain paused.</Typography>
        {status.cleanup_pending && <Alert severity="warning">Closing your interests and offers is still pending. Retry to finish this step.</Alert>}
        {status.cleanup_pending && <Button disabled={busy} onClick={() => run('retry_cleanup')}>Retry closing interests and offers</Button>}
        <Button variant="contained" disabled={busy} onClick={() => run('cancel_deletion')}>Cancel deletion and keep my account</Button>
      </> : <>
        <Typography>A pause keeps your profile and history and stops new work and connections. You can sign in normally and choose to resume. Existing work and financial obligations remain in place.</Typography>
        <Button variant="contained" disabled={busy} onClick={() => run(status.state === 'PAUSED' ? 'resume' : 'pause')}>
          {status.state === 'PAUSED' ? 'Resume my account' : 'Pause my account'}
        </Button>
        {!deleting ? <Button color="error" disabled={busy} onClick={() => setDeleting(true)}>I prefer to delete my account</Button> : <>
          <Divider />
          <Typography>Tell us why you are leaving. Confirmed bookings must be resolved first through the normal cancellation rules. Your interests and offers close when the request is accepted.</Typography>
          <TextField label="Reason for leaving" value={reason} onChange={event => setReason(event.target.value)} disabled={busy} multiline minRows={3} inputProps={{ maxLength: 1000 }} required />
          <Typography>Personal details are erased after a 30-day waiting period. Required invoices and financial records remain for seven years. You can sign in and cancel the request during the waiting period.</Typography>
          <TextField label="Type DELETE to request deletion" value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} autoComplete="off" />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button disabled={busy} onClick={() => { setDeleting(false); setReason(''); setConfirmation(''); }}>Keep my account</Button>
            <Button color="error" variant="contained" disabled={busy || !reason.trim() || confirmation.trim().toUpperCase() !== 'DELETE' || bookings.length > 0} onClick={() => run('delete')}>Request deletion in 30 days</Button>
          </Stack>
        </>}
      </>}
      {bookings.length > 0 && <Alert severity="warning">
        You have {bookings.length} confirmed booking{bookings.length === 1 ? '' : 's'} to resolve before requesting deletion.
        <Button disabled={busy} onClick={onCancellations}>Review cancellations</Button>
      </Alert>}
      {roster.length > 0 && <Alert severity="info">You have {roster.length} internal roster assignment{roster.length === 1 ? '' : 's'}. Tell your pharmacy about your plans. These are employment assignments and remain in your work history.</Alert>}
      {busy && <Typography role="status">Saving your account choice…</Typography>}
    </>}
  </Stack>;
}
