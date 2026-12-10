import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Button, Checkbox, CircularProgress, Container, FormControlLabel, Paper, Stack, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { bookingCancellations, cancellationErrorMessage, type CancellationReferral } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';
import { publicSiteHomeUrl } from '../../components/PublicRouteBridge';
import useConnection from './useConnection';
import { appReferralPath, validReferralToken, workerApplicationPath } from './links';

const casesPath = '/dashboard/booking-cancellations';
const recoveryAction = {
  minHeight: 44,
  alignSelf: 'flex-start',
  '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 },
} as const;

function unavailableNotice(invalid = false) {
  return <>
    <Alert severity="info">{invalid
      ? 'This replacement invitation is invalid or incomplete.'
      : 'This replacement invitation has expired or isn’t available to your account. If you think this is a mistake, contact the pharmacy’s owner or admin.'}</Alert>
    <Button component={Link} to={casesPath} sx={recoveryAction}>My bookings and cases</Button>
  </>;
}

type ReadProblem = 'retry' | 'unavailable' | null;
function readProblemFor(error: unknown): ReadProblem {
  const status = (error as { status?: number } | null)?.status;
  return status === 401 || status === 403 || status === 404 || status === 410 ? 'unavailable' : 'retry';
}

export function ReferralContent({ token, role, generation }: { token: string; role: string; generation: number }) {
  const [data, setData] = useState<CancellationReferral | null>(null), [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [slow, setSlow] = useState(false);
  const [error, setError] = useState(''), [success, setSuccess] = useState('');
  const [readProblem, setReadProblem] = useState<ReadProblem>(null);
  const readProblemRef = useRef<ReadProblem>(null);
  const invitation = useRef<HTMLElement | null>(null);
  const publishReadProblem = (next: ReadProblem) => {
    readProblemRef.current = next;
    setReadProblem(next);
  };
  const { online, connected } = useConnection();
  const active = useRef(false), pending = useRef(false), requestKey = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = () => active.current && generation === getSessionGeneration();
  const startTimer = () => { clearTimeout(timer.current); setSlow(false); timer.current = setTimeout(() => { if (current()) setSlow(true); }, 5000); };
  const finish = () => { clearTimeout(timer.current); if (current()) setSlow(false); pending.current = false; };
  const load = async () => {
    if (!current() || pending.current || readProblemRef.current === 'unavailable') return;
    if (!connected.current) { publishReadProblem('retry'); setLoading(false); return; }
    pending.current = true; setLoading(true); setData(null); setConsent(false); setError(''); publishReadProblem(null); startTimer();
    try { const value = await bookingCancellations.referral(token); if (current()) setData(value); }
    catch (failure) { if (current()) publishReadProblem(readProblemFor(failure)); }
    finally { finish(); if (current()) setLoading(false); }
  };
  useEffect(() => {
    active.current = true; void load();
    // Focus updates a previously loaded invitation, never loops over denied or failed reads.
    const refresh = () => { if (!readProblemRef.current) void load(); };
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
  const recordedNotice = success ? <Alert severity="success" role="status">{success}</Alert> : null;
  return <Container maxWidth="md" sx={{ py: { xs: 2, md: 4 } }}>
    <Paper component="section" aria-label="Replacement invitation" tabIndex={-1} ref={invitation}
      variant="outlined" sx={{ p: { xs: 2, md: 4 }, '&:focus': { outline: 'none' } }}><Stack spacing={2.5}>
    <Typography component="h1" variant="h4">Replacement invitation</Typography>
    {readProblem === 'unavailable' ? unavailableNotice() : readProblem === 'retry' ? <>
      {recordedNotice}
      <Alert severity={online ? 'error' : 'warning'}>
        <Typography component="h2" fontWeight={650}>{online ? 'Couldn’t check this invitation' : 'You’re offline'}</Typography>
        <Typography variant="body2">{online
          ? 'Checking the invitation won’t submit an application or confirm consent.'
          : 'Reconnect before checking the invitation.'}</Typography>
      </Alert>
      <Stack direction="row" gap={1} useFlexGap flexWrap="wrap">
        <Button variant="outlined" disableFocusRipple sx={recoveryAction} disabled={!online} onClick={() => {
          invitation.current?.focus({ preventScroll: true });
          void load();
        }}>Retry invitation check</Button>
        <Button component={Link} to={casesPath} sx={recoveryAction}>My bookings and cases</Button>
      </Stack>
    </> : <>
    <Typography>Review the work and apply through the ordinary shift process. Then choose whether the pharmacy may consider you as the suggested replacement. Consent does not confirm a booking.</Typography>
    <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
      <Button component={Link} to={casesPath}>My bookings and cases</Button>
      {data && <Button href={new URL(appReferralPath(token), publicSiteHomeUrl()).href}>Open this invitation in the app</Button>}
      <Button disabled={loading || busy || !online} onClick={() => void load()}>Refresh invitation</Button>
    </Stack>
    {!online && <Alert severity="warning">You are offline. Reconnect before reviewing or confirming consent.</Alert>}
    {loading && <Stack direction="row" gap={1}><CircularProgress size={24} /><Typography role="status">Loading the current invitation…</Typography></Stack>}
    {slow && <Alert severity="info" role="status">This is taking longer than usual. Keep this page open while we confirm the result.</Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    {recordedNotice}
    {data && <>
      {application ? <Button variant="outlined" component={Link} to={application} disabled={busy || !online}>Review shift and apply</Button>
        : <Alert severity="warning">This opportunity is unavailable to your current account.</Alert>}
      {!data.applied && <Typography>After applying, return to this invitation and refresh to review consent.</Typography>}
      {data.already_suggested ? <Alert severity="info">The pharmacy already has your replacement suggestion.</Alert> : data.can_consent && application ? <>
        <FormControlLabel control={<Checkbox checked={consent} disabled={busy || !online} onChange={(_, checked) => setConsent(checked)} />} label="I consent to the pharmacy considering me as the suggested replacement" />
        <Button variant="contained" disabled={busy || !online || !consent} onClick={() => void submit()}>Confirm replacement consent</Button>
      </> : data.applied && <Typography>The pharmacy is reviewing another replacement or this invitation is no longer open.</Typography>}
    </>}
    </>}
  </Stack></Paper></Container>;
}

export default function ReplacementReferralPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const tokens = params.getAll('token');
  const generation = useSyncExternalStore(watchSession, getSessionGeneration);
  if (!user) return <Container sx={{ py: 3 }}><Alert severity="info">Sign in to review this replacement invitation.</Alert></Container>;
  if (tokens.length !== 1 || !validReferralToken(tokens[0])) return (
    <Container maxWidth="md" sx={{ py: { xs: 2, md: 4 } }}>
      <Paper component="section" aria-label="Replacement invitation" variant="outlined" sx={{ p: { xs: 2, md: 4 } }}>
        <Stack spacing={2.5}>
          <Typography component="h1" variant="h4">Replacement invitation</Typography>
          {unavailableNotice(true)}
        </Stack>
      </Paper>
    </Container>
  );
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <ReferralContent key={`${user.id}:${generation}:${tokens[0]}:${authority}`} token={tokens[0]} generation={generation} role={user.role} />;
}
