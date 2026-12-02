import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createAsyncScope, getApiConfig } from '@chemisttasker/shared-core';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { fetchMyHoursHistory, submitMyTimesheet } from './api';
import TimesheetDetailDrawer from './TimesheetDetailDrawer';
import { formatHours } from './timesheetDisplay';
import type { TimesheetRow } from './types';
import { useAuth } from '../../contexts/AuthContext';

type MyHoursRow = TimesheetRow & { pharmacy: { id: number; name: string }; start_date: string; end_date: string };

export default function MyHoursPage() {
  const { user } = useAuth();
  return <MyHoursContent key={`${user?.id ?? ''}:${getApiConfig().getSessionGeneration?.() ?? 0}`} signedIn={Boolean(user?.id)} />;
}

function MyHoursContent({ signedIn }: { signedIn: boolean }) {
  const [params] = useSearchParams();
  const deepLink = params.get('timesheet');
  const linkCount = params.getAll('timesheet').length;
  const consumedLink = useRef<string | null>(null);
  const scope = useRef(createAsyncScope()).current;
  const session = getApiConfig().getSessionGeneration?.() ?? 0;
  const current = () => signedIn && (getApiConfig().getSessionGeneration?.() ?? 0) === session;
  const [rows, setRows] = useState<MyHoursRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const pagePending = useRef(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [failedFirstPage, setFailedFirstPage] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (!current() || (cursor && pagePending.current)) return;
    pagePending.current = true;
    const ticket = scope.begin('read');
    setLoading(true);
    if (!cursor) { setLoaded(false); setRows([]); setNextCursor(null); setFailedFirstPage(false); }
    setError('');
    try {
      const next = await ticket.run(() => fetchMyHoursHistory(cursor ? { cursor } : undefined));
      if (ticket.isCurrent() && current()) {
        setRows(previous => cursor ? [...previous, ...next.items.filter(item => !previous.some(row => row.id === item.id))] : next.items);
        setNextCursor(next.next_cursor);
        setLoaded(true);
      }
    } catch {
      if (ticket.isCurrent() && current()) {
        if (!cursor) { setSelectedId(null); setFailedFirstPage(true); }
        setError(cursor ? 'Could not load earlier timesheets. Try again.' : 'Could not load your timesheets.');
      }
    } finally {
      if (ticket.isCurrent() && current()) { pagePending.current = false; setLoading(false); }
    }
  }, [scope, session, signedIn]);
  useEffect(() => { scope.activate(); void load(); return () => { pagePending.current = false; scope.dispose(); }; }, [load, scope]);
  useEffect(() => {
    const valid = Boolean(deepLink && linkCount === 1 && /^[1-9]\d*$/.test(deepLink));
    if (!loaded || !deepLink || consumedLink.current === deepLink || !current()) return;
    const id = Number(deepLink);
    const unavailable = () => { setSelectedId(null); setError('That timesheet is not available in your own history.'); };
    if (!valid || !Number.isSafeInteger(id) || String(id) !== deepLink) { consumedLink.current = deepLink; unavailable(); return; }
    if (rows.some(row => row.id === id)) { consumedLink.current = deepLink; setSelectedId(id); return; }
    setSelectedId(null);
    const ticket = scope.begin('history-link');
    let active = true;
    void ticket.run(() => fetchMyHoursHistory({ timesheet_id: id })).then(page => {
      if (!active || !ticket.isCurrent() || !current()) return;
      consumedLink.current = deepLink;
      if (page.items.some(row => row.id === id)) setSelectedId(id);
      else unavailable();
    }).catch(() => { if (active && ticket.isCurrent() && current()) setError('Unable to check this timesheet link. Try again later.'); });
    return () => { active = false; };
  }, [deepLink, linkCount, loaded, rows, scope, session, signedIn]);

  const submit = async (row: MyHoursRow) => {
    if (!row.revision_number || !current() || loading) return;
    const ticket = scope.begin('write');
    setLoading(true);
    try {
      await ticket.run(() => submitMyTimesheet(row.id, row.revision_number!));
      if (!current()) return;
      await load();
    } catch (err: any) {
      if (ticket.isCurrent() && current()) setError(err?.response?.data?.error || err?.message || 'Unable to submit timesheet.');
    } finally {
      if (ticket.isCurrent() && current()) setLoading(false);
    }
  };

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h4" fontWeight={900} color="#06214A">My Hours</Typography>
          <Typography color="text.secondary">Compare your roster with captured attendance, review checks, and ask your manager to correct source attendance if something is wrong.</Typography>
        </Box>
        {error && <Alert severity="error"
          action={failedFirstPage ? <Button color="inherit" size="small" sx={{ whiteSpace: 'nowrap' }} disabled={loading} onClick={() => void load()}>Try again</Button> : undefined}
          onClose={failedFirstPage ? undefined : () => setError('')}>{error}</Alert>}
        {loading && <CircularProgress size={28} />}
        {loaded && !loading && rows.length === 0 && <Alert severity="info">No timesheet periods are available yet. If an invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice.</Alert>}
        {rows.map((row) => (
          <Paper key={row.id} variant="outlined" sx={{ p: 2.25, borderRadius: 3 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }}>
              <Box flex={1}>
                <Typography fontWeight={900}>{row.pharmacy.name}</Typography>
                <Typography variant="body2" color="text.secondary">{row.start_date} – {row.end_date}</Typography>
                <Stack direction="row" spacing={1} mt={1} flexWrap="wrap">
                  <Chip size="small" label={row.status.replaceAll('_', ' ')} />
                  {row.blocking_checks > 0 && <Chip size="small" color="error" label={`${row.blocking_checks} blocking check${row.blocking_checks === 1 ? '' : 's'}`} />}
                  {row.warning_checks > 0 && <Chip size="small" color="warning" variant="outlined" sx={theme => theme.palette.mode === 'dark' ? { color: '#FCD27C', borderColor: 'currentColor' } : {}} label={`${row.warning_checks} warning${row.warning_checks === 1 ? '' : 's'}`} />}
                </Stack>
              </Box>
              <Stack direction="row" spacing={2}>
                <Box><Typography variant="caption" color="text.secondary">Rostered</Typography><Typography fontWeight={900}>{formatHours(row.rostered_minutes)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Worked</Typography><Typography fontWeight={900}>{formatHours(row.worked_minutes)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Reviewed</Typography><Typography fontWeight={900}>{formatHours(row.reviewed_minutes)}</Typography></Box>
              </Stack>
              <Stack direction="row" spacing={1}>
                <Button variant="outlined" onClick={() => setSelectedId(row.id)}>Review details</Button>
                <Button variant="contained" disabled={!row.revision_number || row.needs_rebuild || row.status === 'SUBMITTED' || row.status === 'APPROVED'} onClick={() => submit(row)}>Submit reviewed hours</Button>
              </Stack>
            </Stack>
          </Paper>
        ))}
        {nextCursor && <Button variant="outlined" disabled={loading} onClick={() => void load(nextCursor)}>Load earlier timesheets</Button>}
      </Stack>
      <TimesheetDetailDrawer open={selectedId != null} timesheetId={selectedId} managerMode={false} onClose={() => setSelectedId(null)} onChanged={() => { void load(); }} />
    </Container>
  );
}
