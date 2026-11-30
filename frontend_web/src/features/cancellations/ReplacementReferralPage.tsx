import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, CircularProgress, Container, FormControlLabel, Paper, Stack, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { bookingCancellations, cancellationErrorMessage, type CancellationReferral } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import { publicSiteHomeUrl } from '../../components/PublicRouteBridge';
import useConnection from './useConnection';
import { appReferralPath, validReferralToken, workerApplicationPath } from './links';

export function ReferralContent({ token, role, generation }: { token: string; role: string; generation: number }) {
  const [data, setData] = useState<CancellationReferral | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [slow, setSlow] = useState(false);
  const [error, setError] = useState(''), [success, setSuccess] = useState('');
  const { online, connected } = useConnection();
  const active = useRef(false), pending = useRef(false), requestKey = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = () => active.current && generation === getSessionGeneration();
  const startTimer = () => { clearTimeout(timer.current); setSlow(false); timer.current = setTimeout(() => { if (current()) setSlow(true); }, 5000); };
  const finish = () => { clearTimeout(timer.current); if (current()) setSlow(false); pending.current = false; };
  const load = async () => {
    if (!current() || pending.current) return;
    if (!connected.current) { setLoading(false); setError('You are offline. Reconnect to review this invitation.'); return; }
    pending.current = true; setLoading(true); setData(null); setConsent(false); setError(''); startTimer();
    try { const value = await bookingCancellations.referral(token); if (current()) setData(value); }
    catch (failure) { if (current()) setError(cancellationErrorMessage(failure)); }
    finally { finish(); if (current()) setLoading(false); }
  };
  useEffect(() => {
    active.current = true; void load();
    const refresh = () => { void load(); };
    window.addEventListener('focus', refresh);
    return () => { active.current = false; clearTimeout(timer.current); window.removeEventListener('focus', refresh); };
  }, [token, generation]);
  const submit = async () => {
    if (!current() || pending.current || !connected.current || !consent || !data?.can_consent) return;
    pending.current = true; setBusy(true); setError(''); setSuccess(''); startTimer();
    requestKey.current ||= crypto.randomUUID();
    const expectedShift = data.shift_id;
    try {
      const value = await bookingCancellations.consent(token, requestKey.current);
      if (!current()) return;
      if (value.shift_id !== expectedShift) throw new Error('The returned opportunity could not be verified.');
      setData(value); setConsent(false); requestKey.current = null;
      setSuccess('Your consent is recorded. The pharmacy will review the suggestion through its ordinary booking process.');
    } catch (failure) {
      if (current()) {
        setError(cancellationErrorMessage(failure));
        if ([401, 403, 404].includes((failure as { status?: number })?.status ?? 0)) setData(null);
      }
    } finally { finish(); if (current()) setBusy(false); }
  };
  const application = data ? workerApplicationPath(role, data.shift_id) : null;
  return <Container maxWidth="md" sx={{ py: { xs: 2, md: 4 } }}><Paper variant="outlined" sx={{ p: { xs: 2, md: 4 } }}><Stack spacing={2.5}>
    <Typography component="h1" variant="h4">Replacement invitation</Typography>
    <Typography>Review the work and apply through the ordinary shift process. Then choose whether the pharmacy may consider you as the suggested replacement. Consent does not confirm a booking.</Typography>
    <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
      <Button component={Link} to="/dashboard/booking-cancellations">My bookings and cases</Button>
      <Button href={new URL(appReferralPath(token), publicSiteHomeUrl()).href}>Open this invitation in the app</Button>
      <Button disabled={loading || busy || !online} onClick={() => void load()}>Refresh invitation</Button>
    </Stack>
    {!online && <Alert severity="warning">You are offline. Reconnect before reviewing or confirming consent.</Alert>}
    {loading && <Stack direction="row" gap={1}><CircularProgress size={24} /><Typography role="status">Loading the current invitation…</Typography></Stack>}
    {slow && <Alert severity="info" role="status">This is taking longer than usual. Keep this page open while we confirm the result.</Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    {success && <Alert severity="success" role="status">{success}</Alert>}
    {data && <>
      {application ? <Button variant="outlined" component={Link} to={application} disabled={busy || !online}>Review shift and apply</Button>
        : <Alert severity="warning">This opportunity is unavailable to your current account.</Alert>}
      {!data.applied && <Typography>After applying, return to this invitation and refresh to review consent.</Typography>}
      {data.already_suggested ? <Alert severity="info">The pharmacy already has your replacement suggestion.</Alert> : data.can_consent && application ? <>
        <FormControlLabel control={<Checkbox checked={consent} disabled={busy || !online} onChange={(_, checked) => setConsent(checked)} />} label="I consent to the pharmacy considering me as the suggested replacement" />
        <Button variant="contained" disabled={busy || !online || !consent} onClick={() => void submit()}>Confirm replacement consent</Button>
      </> : data.applied && <Typography>The pharmacy is reviewing another replacement or this invitation is no longer open.</Typography>}
    </>}
  </Stack></Paper></Container>;
}

export default function ReplacementReferralPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const tokens = params.getAll('token'), generation = getSessionGeneration();
  if (!user) return <Container sx={{ py: 3 }}><Alert severity="info">Sign in to review this replacement invitation.</Alert></Container>;
  if (tokens.length !== 1 || !validReferralToken(tokens[0])) return <Container sx={{ py: 3 }}><Alert severity="error">This replacement invitation is invalid or incomplete.</Alert></Container>;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <ReferralContent key={`${user.id}:${generation}:${tokens[0]}:${authority}`} token={tokens[0]} generation={generation} role={user.role} />;
}
