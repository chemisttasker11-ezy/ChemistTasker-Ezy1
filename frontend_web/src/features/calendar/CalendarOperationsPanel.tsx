import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import {
  calendarAuditPresentation, calendarDailySections, calendarZonedTime, getCalendarDailyOverview, getCalendarHistory,
  type CalendarDailyOverview, type CalendarHistoryEntry, type CalendarScopeApi,
} from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

type Props = { scope: CalendarScopeApi; date: string; onDenied: () => Promise<void> };
export default function CalendarOperationsPanel({ scope, date, onDenied }: Props) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return <Stack spacing={2} sx={{ mb: 3 }}>
    {scope.can_daily_overview && <DailyOverview key={date} scope={scope} date={date} onDenied={onDenied} />}
    {scope.can_manage && <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
      <Button onClick={() => setHistoryOpen(open => !open)} aria-expanded={historyOpen}>{historyOpen ? 'Hide calendar history' : 'Show calendar history'}</Button>
      {historyOpen && <CalendarHistory scope={scope} onDenied={onDenied} />}
    </Stack></Paper>}
  </Stack>;
}

function DailyOverview({ scope, date, onDenied }: Props) {
  const [data, setData] = useState<CalendarDailyOverview | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const active = useRef(false), generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setError(''); setData(null);
    try {
      const result = await getCalendarDailyOverview(scope.pharmacy_id, date);
      if (!current()) return;
      if (result.pharmacy_id !== scope.pharmacy_id || result.date !== date) throw new Error('Wrong calendar scope.');
      setData(result);
    } catch (failure: any) {
      if (!current()) return;
      setError('The daily overview could not be loaded. Please try again.');
      if (failure?.status === 403) void onDenied();
    } finally { if (current()) setLoading(false); }
  }, [scope.pharmacy_id, date, session, onDenied]);
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; generation.current++; }; }, [load]);
  return <Paper variant="outlined" sx={{ p: 2 }}><Stack spacing={2}>
    <Typography component="h2" variant="h6">Daily overview · {date}</Typography>
    <Typography variant="body2">Times shown in {scope.timezone}. Approved leave and cover affect available staffing.</Typography>
    {loading && <CircularProgress size={22} aria-label="Loading daily overview" />}
    {error && <Alert severity="error" action={<Button onClick={() => void load()}>Retry daily overview</Button>}>{error}</Alert>}
    {data && <><Typography fontWeight={700}>{data.available_worker_count} available {data.available_worker_count === 1 ? 'worker' : 'workers'}</Typography>
      {calendarDailySections(data).map(section => <Box key={section.title}><Typography component="h3" variant="subtitle1" fontWeight={700}>{section.title}</Typography>
        {section.rows.length === 0 ? <Typography color="text.secondary">None for this day.</Typography> : section.rows.map(row => <Box key={row.id} sx={{ mt: 1 }}>
          <Typography fontWeight={600}>{row.title}</Typography><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.detail}</Typography>
        </Box>)}
      </Box>)}</>}
  </Stack></Paper>;
}

function CalendarHistory({ scope, onDenied }: Omit<Props, 'date'>) {
  const [rows, setRows] = useState<CalendarHistoryEntry[]>([]), [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const active = useRef(false), generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async (before?: number) => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setError('');
    try {
      const result = await getCalendarHistory(scope.pharmacy_id, before);
      if (!current()) return;
      if (!Array.isArray(result.results) || (result.next_before != null && (!Number.isSafeInteger(result.next_before) || result.next_before <= 0))) throw new Error('Invalid history page.');
      setRows(previous => before ? [...previous, ...result.results.filter(row => !previous.some(old => old.id === row.id))] : result.results);
      setNext(result.next_before);
    } catch (failure: any) {
      if (!current()) return;
      setError('Calendar history could not be loaded. Please try again.');
      if (failure?.status === 403) { setRows([]); setNext(null); void onDenied(); }
    } finally { if (current()) setLoading(false); }
  }, [scope.pharmacy_id, session, onDenied]);
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; generation.current++; }; }, [load]);
  return <Stack spacing={2}>
    <Typography component="h2" variant="h6">Calendar history</Typography>
    {rows.map(row => { const display = calendarAuditPresentation(row); return <Paper component="article" key={row.id} variant="outlined" sx={{ p: 2 }}>
      <Typography component="h3" variant="subtitle1">{display.heading}</Typography>
      <Typography variant="body2">{display.actor} · {calendarZonedTime(row.created_at, scope.timezone)} · {row.entity_type} {row.entity_id}</Typography>
      <Box component="details" sx={{ mt: 1 }}><summary>Recorded values before and after</summary>
        {display.values.length ? display.values.map(value => <Box key={value.field} sx={{ mt: 1, overflowWrap: 'anywhere' }}><Typography fontWeight={600}>{value.field}</Typography>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>Before: {value.before}</Typography><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>After: {value.after}</Typography>
        </Box>) : <Typography>No additional recorded values.</Typography>}
      </Box>
    </Paper>; })}
    {loading && <CircularProgress size={22} aria-label="Loading calendar history" />}
    {error && <Alert severity="error" action={<Button onClick={() => void load(next ?? undefined)}>Retry history</Button>}>{error}</Alert>}
    {!loading && !error && !rows.length && <Typography>No calendar changes have been recorded.</Typography>}
    {next != null && <Button disabled={loading} onClick={() => void load(next)}>Load older changes</Button>}
  </Stack>;
}
