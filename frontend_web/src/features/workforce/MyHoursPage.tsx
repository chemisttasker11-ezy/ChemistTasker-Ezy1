import { BRAND_COLORS } from '../../constants/brandTheme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
type LinkFeedback = { identity: object } & (
  { status: 'checking' | 'failed' | 'unavailable' | 'dismissed' } | { status: 'recovered'; id: number }
);
const linkButtonSx = {
  minHeight: 44,
  '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 },
};
function retryableLinkError(error: unknown) {
  const problem = error as { status?: number; response?: { status?: number } } | null;
  const status = problem?.status ?? problem?.response?.status;
  return !status || status === 408 || status === 429 || status >= 500;
}

export default function MyHoursPage() {
  const { user } = useAuth();
  return <MyHoursContent key={`${user?.id ?? ''}:${getApiConfig().getSessionGeneration?.() ?? 0}`} signedIn={Boolean(user?.id)} />;
}

function MyHoursContent({ signedIn }: { signedIn: boolean }) {
  const [params] = useSearchParams();
  const deepLink = params.get('timesheet');
  const linkCount = params.getAll('timesheet').length;
  const scope = useRef(createAsyncScope()).current;
  const session = useRef(getApiConfig().getSessionGeneration?.() ?? 0).current;
  const current = useCallback(() => signedIn && (getApiConfig().getSessionGeneration?.() ?? 0) === session, [session, signedIn]);
  const linkIdentity = useMemo(() => ({}), [deepLink, linkCount, session, signedIn]);
  const currentLink = useRef(linkIdentity);
  currentLink.current = linkIdentity;
  const startedLink = useRef<object | null>(null);
  const pendingLink = useRef<{ identity: object } | null>(null);
  const linkRegion = useRef<HTMLElement | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<LinkFeedback | null>(null);
  const latestLinkFeedback = useRef<LinkFeedback | null>(null);
  const publishLinkFeedback = useCallback((feedback: LinkFeedback | null) => {
    latestLinkFeedback.current = feedback;
    setLinkFeedback(feedback);
  }, []);
  const feedback = linkFeedback?.identity === linkIdentity ? linkFeedback : null;
  const [rows, setRows] = useState<MyHoursRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const pagePending = useRef(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [failedFirstPage, setFailedFirstPage] = useState(false);
  const [selection, setSelection] = useState<{ id: number; link?: object } | null>(null);
  const selectedId = selection && (!selection.link || selection.link === linkIdentity) ? selection.id : null;
  const currentRows = useRef(rows);
  currentRows.current = rows;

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
        if (!cursor) { setSelection(null); setFailedFirstPage(true); }
        setError(cursor ? 'Could not load earlier timesheets. Try again.' : 'Could not load your timesheets.');
      }
    } finally {
      if (ticket.isCurrent() && current()) { pagePending.current = false; setLoading(false); }
    }
  }, [current, scope]);
  useEffect(() => {
    scope.activate();
    void load();
    return () => {
      pagePending.current = false;
      startedLink.current = null;
      pendingLink.current = null;
      scope.dispose();
    };
  }, [load, scope]);

  const checkLinkedTimesheet = useCallback(async (id: number, recoveredByRetry = false) => {
    if (!current() || currentLink.current !== linkIdentity || pendingLink.current?.identity === linkIdentity) return;
    const request = { identity: linkIdentity };
    pendingLink.current = request;
    const ticket = scope.begin('history-link');
    const isCurrent = () => ticket.isCurrent() && current() && currentLink.current === linkIdentity && pendingLink.current === request;
    publishLinkFeedback({ identity: linkIdentity, status: 'checking' });
    try {
      const response = await ticket.run(() => fetchMyHoursHistory({ timesheet_id: id }));
      if (!isCurrent()) return;
      if (response.items.some(row => row.id === id)) {
        setSelection({ id, link: linkIdentity });
        publishLinkFeedback(recoveredByRetry ? { id, identity: linkIdentity, status: 'recovered' } : null);
      } else publishLinkFeedback({ identity: linkIdentity, status: 'unavailable' });
    } catch (error) {
      if (isCurrent()) publishLinkFeedback({ identity: linkIdentity, status: retryableLinkError(error) ? 'failed' : 'unavailable' });
    } finally {
      if (pendingLink.current === request) pendingLink.current = null;
    }
  }, [current, linkIdentity, publishLinkFeedback, scope]);

  useEffect(() => {
    if (!loaded || !deepLink || startedLink.current === linkIdentity || !current()) return;
    startedLink.current = linkIdentity;
    const id = Number(deepLink);
    if (linkCount !== 1 || !/^[1-9]\d*$/.test(deepLink) || !Number.isSafeInteger(id) || String(id) !== deepLink) {
      publishLinkFeedback({ identity: linkIdentity, status: 'unavailable' });
      return;
    }
    if (currentRows.current.some(row => row.id === id)) { setSelection({ id, link: linkIdentity }); return; }
    void checkLinkedTimesheet(id);
  }, [checkLinkedTimesheet, current, deepLink, linkCount, linkIdentity, loaded, publishLinkFeedback]);

  const retryLink = () => {
    if (feedback?.status !== 'failed' || latestLinkFeedback.current !== feedback || !current() || currentLink.current !== linkIdentity
      || pendingLink.current?.identity === linkIdentity) return;
    linkRegion.current?.focus({ preventScroll: true });
    void checkLinkedTimesheet(Number(deepLink), true);
  };
  const chooseRow = (id: number) => {
    if (pendingLink.current?.identity === linkIdentity) {
      scope.cancel('history-link');
      pendingLink.current = null;
      publishLinkFeedback({ identity: linkIdentity, status: 'dismissed' });
    }
    setSelection({ id });
  };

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

  if (!current()) return null;

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h4" fontWeight={900} color={BRAND_COLORS.navy}>My Hours</Typography>
          <Typography color="text.secondary">Compare your roster with captured attendance, review checks, and ask your manager to correct source attendance if something is wrong.</Typography>
        </Box>
        {error && <Alert severity="error"
          action={failedFirstPage ? <Button color="inherit" size="small" sx={{ whiteSpace: 'nowrap' }} disabled={loading} onClick={() => void load()}>Try again</Button> : undefined}
          onClose={failedFirstPage ? undefined : () => setError('')}>{error}</Alert>}
        {feedback && feedback.status !== 'dismissed' && <Box component="section" aria-label="Timesheet link" tabIndex={-1} ref={linkRegion}
          sx={{ '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2, borderRadius: '12px' } }}>
          {feedback.status === 'failed' && <Alert severity="error"
            sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { alignItems: 'center', py: 0 } }}
            action={<Button color="inherit" disableFocusRipple onClick={retryLink} sx={linkButtonSx}>Retry timesheet link</Button>}>
            Unable to check this timesheet link.
          </Alert>}
          {feedback.status === 'checking' && <Alert severity="info" role="status">Checking this timesheet link…</Alert>}
          {feedback.status === 'unavailable' && <Alert severity="error"
            onClose={() => publishLinkFeedback({ identity: linkIdentity, status: 'dismissed' })}>
            That timesheet is not available in your own history.
          </Alert>}
          {feedback.status === 'recovered' && <Alert severity="success" role="status"
            sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { alignItems: 'center', py: 0 } }}
            action={<Button color="inherit" disableFocusRipple sx={linkButtonSx} onClick={() => {
              if (current() && currentLink.current === linkIdentity && latestLinkFeedback.current === feedback) setSelection({ id: feedback.id, link: linkIdentity });
            }}>Review linked timesheet</Button>}>
            This timesheet link is available.
          </Alert>}
        </Box>}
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
                <Button variant="outlined" onClick={() => chooseRow(row.id)}>Review details</Button>
                <Button variant="contained" disabled={!row.revision_number || row.needs_rebuild || row.status === 'SUBMITTED' || row.status === 'APPROVED'} onClick={() => submit(row)}>Submit reviewed hours</Button>
              </Stack>
            </Stack>
          </Paper>
        ))}
        {nextCursor && <Button variant="outlined" disabled={loading} onClick={() => void load(nextCursor)}>Load earlier timesheets</Button>}
      </Stack>
      <TimesheetDetailDrawer open={selectedId != null} timesheetId={selectedId} managerMode={false} onClose={() => setSelection(null)} onChanged={() => { void load(); }} />
    </Container>
  );
}
