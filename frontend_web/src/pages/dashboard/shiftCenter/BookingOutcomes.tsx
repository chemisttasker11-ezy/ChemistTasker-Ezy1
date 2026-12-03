import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, List, ListItem, Paper, Stack, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { fetchBookingHistoryOutcomes } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../../landing_next/shared/browser-session';
import DashboardContentState from '../../../components/dashboard/DashboardContentState';
import { caseIdPattern } from '../../../features/cancellations/links';

type Scope = { side: 'worker' } | { side: 'pharmacy'; pharmacyId: number };
type Outcome = Awaited<ReturnType<typeof fetchBookingHistoryOutcomes>>['results'][number];

const dates = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const labels: Record<Outcome['outcome'], string> = {
  cancelled: 'Booking cancelled',
  offer_expired: 'Offer expired · No booking confirmed',
  no_show_reported: 'No-show reported',
  no_show_confirmed: 'No-show confirmed',
  no_show_dismissed: 'No-show report dismissed',
  no_show_reviewed: 'No-show report reviewed',
};

function readableDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const day = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value ? dates.format(day) : '';
}

export function historySiteMatches(search: string, pharmacyId: number) {
  const params = new URLSearchParams(search);
  const workspace = params.getAll('workspace');
  if (workspace.length > 1 || (workspace.length === 1 && workspace[0] !== 'internal')) return false;
  return ['pharmacy_id', 'pharmacy', 'pharmacyId'].every(key => {
    const values = params.getAll(key);
    return values.length === 0 || (values.length === 1 && values[0] === String(pharmacyId));
  });
}

export default function BookingOutcomes({ accountId, scope, unavailable, unavailableAction }: {
  accountId: number | undefined; scope: Scope | null; unavailable: string; unavailableAction?: ReactNode;
}) {
  if (accountId == null) return null;
  return <Paper component="section" aria-labelledby="booking-outcomes-title" variant="outlined"
    sx={{ mt: 3, p: { xs: 2, md: 3 }, borderRadius: 'var(--ct-card-radius)', borderColor: 'var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)' }}>
    <Stack spacing={1.5}>
      <Typography component="h2" variant="h6" id="booking-outcomes-title">Booking outcomes</Typography>
      {scope ? <ScopedOutcomes key={`${accountId}:${scope.side}:${scope.side === 'pharmacy' ? scope.pharmacyId : ''}`} scope={scope} />
        : <><Typography color="text.secondary">{unavailable}</Typography>{unavailableAction}</>}
    </Stack>
  </Paper>;
}

function ScopedOutcomes({ scope }: { scope: Scope }) {
  const [session] = useState(getSessionGeneration);
  const [sessionChanged, setSessionChanged] = useState(false);
  const [rows, setRows] = useState<Outcome[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  const pending = useRef<object | null>(null);
  const current = () => active.current && getSessionGeneration() === session;

  useLayoutEffect(() => {
    active.current = true;
    const unsubscribe = watchSession(() => {
      if (getSessionGeneration() !== session) setSessionChanged(true);
    });
    if (!current()) setSessionChanged(true);
    return () => { active.current = false; pending.current = null; unsubscribe(); };
  }, [session]);

  const load = async (cursor?: string) => {
    if (pending.current || !current()) return;
    const request = {};
    pending.current = request;
    const live = () => current() && pending.current === request;
    setFailed(false);
    setLoading(true);
    try {
      const page = await fetchBookingHistoryOutcomes({ ...scope, ...(cursor ? { cursor } : {}) });
      if (!live()) return;
      setRows(previous => {
        const merged = new Map((cursor ? previous : []).map(row => [row.key, row]));
        for (const row of page.results) merged.set(row.key, row);
        return [...merged.values()];
      });
      setNext(page.next);
    } catch (failure) {
      if (!live()) return;
      const status = (failure as { status?: number } | null)?.status;
      if (status === 401 || status === 403 || status === 404) { setRows([]); setNext(null); }
      setFailed(true);
    } finally {
      if (live()) { pending.current = null; setLoading(false); }
    }
  };
  useEffect(() => { void load(); }, []);

  if (sessionChanged || getSessionGeneration() !== session) return <DashboardContentState compact kind="error"
    title="Your sign-in changed." description="Reload the page to see booking outcomes for your current account."
    actionLabel="Reload page" onAction={() => window.location.reload()} />;
  if (!rows.length) {
    if (loading) return <DashboardContentState compact kind="loading" title="Loading booking outcomes…" />;
    if (failed) return <DashboardContentState compact kind="error" title="We couldn’t load booking outcomes."
      actionLabel="Try again" onAction={() => void load()} />;
    if (!next) return <DashboardContentState compact kind="empty" title="No booking outcomes yet"
      description="Cancelled bookings, expired offers and no-show reports will appear here." />;
  }

  return <>
    <List disablePadding aria-label="Booking outcomes" aria-busy={loading}>
      {rows.map(row => {
        const name = scope.side === 'worker' ? (row.outcome === 'offer_expired' ? null : row.pharmacyName) : row.workerName;
        const when = row.workDates.map(readableDate).filter(Boolean).join(', ') || 'Work date unavailable';
        const caseLink = row.outcome !== 'offer_expired' && row.caseId && caseIdPattern.test(row.caseId)
          ? `/dashboard/booking-cancellations/${row.caseId}${scope.side === 'pharmacy' ? `?pharmacy_id=${scope.pharmacyId}` : ''}`
          : null;
        return <ListItem key={row.key} divider disableGutters sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography component="h3" sx={{ fontWeight: 650 }}>{labels[row.outcome]}</Typography>
            <Typography variant="body2" color="text.secondary">{[name, when].filter(Boolean).join(' · ')}</Typography>
          </Box>
          {caseLink && <Button component={Link} to={caseLink} sx={{ minHeight: 44 }} onClick={event => {
            if (!current()) event.preventDefault();
          }}>View case details</Button>}
        </ListItem>;
      })}
    </List>
    {failed && <Typography role="alert" color="error.main">We couldn’t load older booking outcomes.</Typography>}
    {next && <Button variant="outlined" sx={{ alignSelf: 'flex-start', minHeight: 44 }} disabled={loading}
      onClick={() => void load(next)}>{loading ? 'Loading older outcomes…' : failed ? 'Try again' : 'Load older outcomes'}</Button>}
  </>;
}
