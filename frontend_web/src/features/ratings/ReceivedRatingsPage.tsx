import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Container, Paper, Rating, Stack, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchReceivedRatingsService, type ReceivedRatingsPage as ReceivedPage } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import RouteAccessDenied from '../../components/RouteAccessDenied';
import { resolveDashboardPath } from '../../utils/dashboardPath';

export default function ReceivedRatingsPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const ids = params.getAll('pharmacy_id');
  const valid = ids.length === 0 || (ids.length === 1 && /^[1-9]\d*$/.test(ids[0]) && Number.isSafeInteger(Number(ids[0])));
  const pharmacyId = ids.length === 1 ? Number(ids[0]) : undefined;
  const authority = JSON.stringify([user?.role, user?.memberships, user?.admin_assignments]);
  if (!user) return null;
  if (!valid) return <Container sx={{ py: 3 }}><Alert severity="error">Choose a valid pharmacy rating inbox.</Alert><Button component={Link} to={resolveDashboardPath(user.role)}>Return to my dashboard</Button></Container>;
  return <RatingsContent key={`${user.id}:${pharmacyId ?? 'self'}:${getSessionGeneration()}:${authority}`}
    accountId={Number(user.id)} pharmacyId={pharmacyId} dashboardPath={resolveDashboardPath(user.role)} />;
}

function RatingsContent({ accountId, pharmacyId, dashboardPath }: { accountId: number; pharmacyId?: number; dashboardPath: string }) {
  const [data, setData] = useState<ReceivedPage | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const generation = useRef(0);
  const active = useRef(false);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setData(null); setError(''); setDenied(false);
    try {
      const result = await fetchReceivedRatingsService({ pharmacyId, page });
      if (!current()) return;
      if (result.targetType !== (pharmacyId ? 'pharmacy' : 'worker') || result.targetId !== (pharmacyId ?? accountId)) {
        throw new Error('The rating inbox could not be verified. Please refresh.');
      }
      setData(result);
    } catch (failure: any) {
      if (!current()) return;
      if (failure?.status === 403) setDenied(true);
      else setError('Ratings could not be loaded. Please try again.');
    } finally { if (current()) setLoading(false); }
  }, [accountId, pharmacyId, page, session]);
  useEffect(() => {
    active.current = true;
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => { active.current = false; generation.current++; window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); };
  }, [load]);
  if (denied) return <RouteAccessDenied requestedPath="/dashboard/ratings" dashboardPath={dashboardPath} permissionRequired />;
  return <Container maxWidth="md" sx={{ py: 3 }}><Stack spacing={2.5}>
    <Button component={Link} to={dashboardPath} sx={{ alignSelf: 'flex-start' }}>Return to my dashboard</Button>
    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
      <Typography variant="h4" component="h1">{pharmacyId ? 'Pharmacy ratings received' : 'My ratings received'}</Typography>
      <Button disabled={loading} onClick={() => void load()}>Refresh</Button>
    </Stack>
    <Typography color="text.secondary">{pharmacyId ? 'Feedback received for this pharmacy. Access is checked whenever you open or refresh this page.' : 'Feedback received for your work, including updates to earlier reviews.'}</Typography>
    {loading && <Stack direction="row" spacing={1}><CircularProgress size={22} /><Typography role="status">Loading ratings…</Typography></Stack>}
    {error && <Alert severity="error" action={<Button onClick={() => void load()}>Retry</Button>}>{error}</Alert>}
    {data && <>
      <Paper variant="outlined" sx={{ p: 2.5 }}><Stack spacing={1}>
        <Typography variant="h6" component="h2">{data.summary.count ? `${data.summary.average.toFixed(1)} out of 5` : 'No ratings yet'}</Typography>
        <Typography>{data.summary.count} {data.summary.count === 1 ? 'review' : 'reviews'}</Typography>
        {(data.summary.wouldWorkAgainYes != null || data.summary.wouldWorkAgainNo != null) && <Typography>Would work together again: {data.summary.wouldWorkAgainYes ?? 0} yes · {data.summary.wouldWorkAgainNo ?? 0} no</Typography>}
      </Stack></Paper>
      {data.summary.reliability && <Paper variant="outlined" sx={{ p: 2.5 }}><Stack spacing={1}>
        <Typography variant="h6" component="h2">Public-booking reliability</Typography>
        <Typography>{data.summary.reliability.completedBookings} completed posted occurrences · {data.summary.reliability.qualifyingIncidents} reviewed qualifying incidents in six months.</Typography>
        <Typography>{data.summary.reliability.warningActive ? 'A reliability warning is active.' : 'No active reliability warning.'} Reliability is separate from star ratings and repeat-work feedback.</Typography>
        <Button component={Link} to="/dashboard/booking-cancellations">Review my cases and reliability</Button>
      </Stack></Paper>}
      {data.results.length === 0 && <Typography>No feedback is available on this page.</Typography>}
      {data.results.map(row => <Paper component="article" variant="outlined" key={row.id} sx={{ p: 2.5 }}><Stack spacing={1}>
        <Rating value={row.stars} readOnly getLabelText={value => `${value} out of 5`} />
        <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.comment || 'No written comment.'}</Typography>
        <Typography variant="caption" color="text.secondary">Updated {new Date(row.updatedAt).toLocaleDateString('en-AU')}</Typography>
      </Stack></Paper>)}
      <Stack direction="row" spacing={2} alignItems="center">
        <Button disabled={!data.previous || loading} onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</Button>
        <Typography>Page {page}</Typography>
        <Button disabled={!data.next || loading} onClick={() => setPage(value => value + 1)}>Next</Button>
      </Stack>
    </>}
  </Stack></Container>;
}
