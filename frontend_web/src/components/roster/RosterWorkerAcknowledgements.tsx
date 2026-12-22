import { formatSlotLabel } from '@chemisttasker/shared-core';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import moment from 'moment';
import { rosterV2 } from '@chemisttasker/shared-core';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';

type ShiftRow = {
  assignment_id: number;
  period_id: number | null;
  pharmacy_id: number;
  published_at: string | null;
  slot_date: string;
  start_time: string;
  end_time: string;
  role: string;
  is_acknowledged: boolean;
  can_acknowledge: boolean;
};
type WorkerRosterResponse = { worker_id: number; shifts: ShiftRow[] };
type AcknowledgementReceipt = { status?: string; period_id?: number };
type ReviewIntent = { periodId: number };
type ReviewReceiptEvidence = { periodId: number; publishedAt: string };
type ReviewShift = { assignmentId: number; date: string; start: string; end: string; role: string };
type PeriodSummary = {
  periodId: number;
  publishedAt: string | null;
  shifts: ReviewShift[];
  acknowledged: boolean;
  canAcknowledge: boolean;
};

const changedRoster = 'This roster changed. Review the latest published shifts before marking them as seen.';
const uncertainRoster = 'Could not confirm this roster was marked as seen. Refresh to check again.';
const wallTime = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
const displayTime = (value: string) => /^:00(?:\.0+)?$/.test(value.slice(5)) ? value.slice(0, 5) : value;

function responseStatus(error: unknown) {
  const failure = error as { status?: number; response?: { status?: number } } | null;
  return failure?.status ?? failure?.response?.status;
}

function accessMessage(status: number | undefined) {
  if (status === 401) return 'Your session expired. Sign in again to review your published roster.';
  if (status === 403 || status === 404) return 'This published roster is no longer available to you.';
  return null;
}

export default function RosterWorkerAcknowledgements({
  pharmacyId,
  calendarDate,
}: {
  pharmacyId: number | null;
  calendarDate: Date;
}) {
  const { user, activePersona } = useAuth();
  const accountId = user?.id;
  if (!accountId || !pharmacyId) return null;
  const sessionGeneration = getSessionGeneration();
  const monday = moment(calendarDate).startOf('isoWeek');
  const startDate = monday.format('YYYY-MM-DD');
  const endDate = monday.clone().add(6, 'days').format('YYYY-MM-DD');

  return <ScopedRosterAcknowledgements key={`${accountId}:${sessionGeneration}:${activePersona}:${pharmacyId}:${startDate}`}
    accountId={accountId} sessionGeneration={sessionGeneration} pharmacyId={pharmacyId} startDate={startDate} endDate={endDate} />;
}

function ScopedRosterAcknowledgements({ accountId, sessionGeneration, pharmacyId, startDate, endDate }: {
  accountId: number; sessionGeneration: number; pharmacyId: number; startDate: string; endDate: string;
}) {
  const [periods, setPeriods] = useState<PeriodSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPeriodId, setBusyPeriodId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewIntent | null>(null);
  const [sessionInvalidated, setSessionInvalidated] = useState(false);
  const active = useRef(false);
  const requestId = useRef(0);
  const actionId = useRef<symbol | null>(null);
  const reviewRef = useRef<ReviewIntent | null>(null);
  const scopeIsCurrent = useCallback(() => active.current && sessionGeneration === getSessionGeneration(), [sessionGeneration]);
  const updateReview = useCallback((next: ReviewIntent | null) => {
    reviewRef.current = next;
    setReview(next);
  }, []);

  const reload = useCallback(async (message: string | null = null, expected?: ReviewReceiptEvidence) => {
    if (!scopeIsCurrent()) return;
    const currentRequest = ++requestId.current;
    const isCurrent = () => scopeIsCurrent() && currentRequest === requestId.current;
    setPeriods([]);
    updateReview(null);
    setError(null);
    setNotice(message);
    setLoading(true);
    try {
      // The established V2 worker endpoint only returns published assignments.
      const response = await rosterV2.getWorkerRoster({ start_date: startDate, end_date: endDate }) as WorkerRosterResponse;
      if (!isCurrent()) return;
      if (response?.worker_id !== accountId || !Array.isArray(response?.shifts)) throw new Error();
      const byPeriod = new Map<number, PeriodSummary>();
      for (const row of response.shifts) {
        if (!Number.isSafeInteger(row?.pharmacy_id) || row.pharmacy_id <= 0) throw new Error();
        if (row.pharmacy_id !== pharmacyId || (row.period_id === null && row.can_acknowledge === false)) continue;
        if (row.period_id === null || !Number.isSafeInteger(row.period_id) || row.period_id <= 0
          || typeof row.can_acknowledge !== 'boolean' || typeof row.is_acknowledged !== 'boolean') throw new Error();
        const publishedAt = typeof row.published_at === 'string' && Number.isFinite(Date.parse(row.published_at))
          ? row.published_at : null;
        if (row.can_acknowledge && !publishedAt) throw new Error();
        const existing = byPeriod.get(row.period_id);
        if (!Number.isSafeInteger(row.assignment_id) || row.assignment_id <= 0
          || typeof row.slot_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.slot_date)
          || typeof row.start_time !== 'string' || !wallTime.test(row.start_time)
          || typeof row.end_time !== 'string' || !wallTime.test(row.end_time)) throw new Error();
        const shift = { assignmentId: row.assignment_id, date: row.slot_date, start: displayTime(row.start_time),
          end: displayTime(row.end_time), role: typeof row.role === 'string' ? row.role.replace(/_/g, ' ').toLowerCase() : '' };
        if (existing) {
          if (existing.publishedAt !== publishedAt || existing.shifts.some(({ assignmentId }) => assignmentId === shift.assignmentId)) throw new Error();
          existing.shifts.push(shift);
          existing.acknowledged = existing.acknowledged && row.is_acknowledged;
          existing.canAcknowledge = existing.canAcknowledge && row.can_acknowledge === true;
        } else {
          byPeriod.set(row.period_id, { periodId: row.period_id, publishedAt, shifts: [shift],
            acknowledged: row.is_acknowledged, canAcknowledge: row.can_acknowledge });
        }
      }
      if (expected) {
        const latest = byPeriod.get(expected.periodId);
        if (latest?.publishedAt !== expected.publishedAt) setNotice(changedRoster);
        else if (!latest.acknowledged) setError(uncertainRoster);
      }
      setPeriods([...byPeriod.values()]);
    } catch (error) {
      if (isCurrent()) {
        setError(accessMessage(responseStatus(error))
          || (expected ? uncertainRoster : 'Unable to check published roster acknowledgements. Try again.'));
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [accountId, pharmacyId, startDate, endDate, scopeIsCurrent, updateReview]);

  useLayoutEffect(() => {
    active.current = true;
    const stopWatching = watchSession(() => {
      if (!scopeIsCurrent()) setSessionInvalidated(true);
    });
    void reload();
    return () => {
      stopWatching();
      active.current = false;
      requestId.current += 1;
      actionId.current = null;
      reviewRef.current = null;
    };
  }, [reload, scopeIsCurrent]);

  const visibleRequest = requestId.current;
  const visibleScopeIsCurrent = () => scopeIsCurrent() && visibleRequest === requestId.current && reviewRef.current === review;
  const acknowledge = async (periodId: number) => {
    const period = periods.find((row) => row.periodId === periodId && row.canAcknowledge && !row.acknowledged);
    if (!visibleScopeIsCurrent() || loading || actionId.current !== null || review?.periodId !== periodId || !period?.publishedAt) return;
    const action = Symbol();
    actionId.current = action;
    setBusyPeriodId(periodId);
    setError(null);
    setNotice(null);
    try {
      const receipt = await rosterV2.acknowledge({
        period_id: periodId, notes: '', published_at: period.publishedAt,
      }) as AcknowledgementReceipt;
      if (!visibleScopeIsCurrent()) return;
      if (receipt?.status !== 'ACKNOWLEDGED' || receipt?.period_id !== periodId) throw new Error();
      await reload(null, { periodId, publishedAt: period.publishedAt });
    } catch (error) {
      if (!visibleScopeIsCurrent()) return;
      const status = responseStatus(error);
      if (status === 409) {
        await reload(changedRoster);
      } else {
        const unavailable = accessMessage(status);
        if (unavailable) { setPeriods([]); updateReview(null); }
        setError(unavailable || 'Unable to mark this roster as seen. Refresh and try again.');
      }
    } finally {
      if (scopeIsCurrent() && actionId.current === action) {
        actionId.current = null;
        setBusyPeriodId(null);
      }
    }
  };

  if (sessionInvalidated || sessionGeneration !== getSessionGeneration()) {
    return <Alert severity="warning" sx={{ mb: 2.5 }} action={
      <Button color="inherit" onClick={() => window.location.reload()}>Reload</Button>}>
      Your session changed. Reload this page to review your published roster.
    </Alert>;
  }
  if (!loading && !error && !notice && periods.length === 0) return null;

  return (
    <Paper component="section" aria-label="Published roster acknowledgements" variant="outlined"
      sx={{ mb: 2.5, p: { xs: 1.75, sm: 2.25 }, borderColor: 'var(--ct-border-color)', borderRadius: '13px', boxShadow: 'none', bgcolor: 'var(--ct-surface-bg)' }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={1.5}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <FactCheckOutlinedIcon sx={{ fontSize: 21, color: 'var(--ct-dashboard-accent)' }} />
            <Typography component="h2" sx={{ color: 'var(--ct-text-primary)', fontFamily: 'var(--ct-font-display)', fontWeight: 600, letterSpacing: '-0.015em', fontSize: 18 }}>Published roster acknowledgement</Typography>
          </Stack>
          <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13.5, lineHeight: 1.55, mt: 0.5 }}>
            Marking the roster as seen is optional. It does not confirm or change your shifts.
          </Typography>
        </Box>
        {loading && <CircularProgress size={20} aria-label="Checking published rosters" />}
      </Stack>
      {notice && <Alert severity="info" sx={{ mt: 1.5 }}>{notice}</Alert>}
      {periods.map((period) => {
        const expanded = review?.periodId === period.periodId;
        const reviewId = `worker-ack-review-${period.periodId}`;
        return <Stack key={period.periodId} spacing={1.5}
          sx={{ pt: 1.5, mt: 1.5, borderTop: '1px solid var(--ct-border-color)' }}>
          <Stack direction={{ xs: 'column', sm: 'row' }}
            justifyContent="space-between" alignItems={{ xs: 'stretch', sm: 'center' }} spacing={1.5}>
            <Box>
              <Typography sx={{ color: 'var(--ct-text-primary)', fontSize: 14, fontWeight: 700 }}>
                {period.shifts.length} published {period.shifts.length === 1 ? 'shift' : 'shifts'} this week
              </Typography>
              <Chip size="small" label={period.acknowledged ? 'Acknowledged' : period.canAcknowledge ? 'Acknowledgement pending' : 'Archived roster'}
                sx={{ mt: 0.75, bgcolor: period.acknowledged ? '#E9F8F0' : period.canAcknowledge ? '#FFF3DF' : '#EFF3FA', color: period.acknowledged ? '#075B43' : period.canAcknowledge ? '#7B4800' : '#445474', fontWeight: 700 }} />
            </Box>
            {period.acknowledged ? (
              <Stack direction="row" spacing={0.8} alignItems="center">
                <CheckCircleOutlineRoundedIcon sx={{ color: '#075B43', fontSize: 19 }} />
                <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: '#075B43' }}>Confirmed received</Typography>
              </Stack>
            ) : period.canAcknowledge ? (
              <Button variant="outlined" aria-expanded={expanded} aria-controls={reviewId}
                disabled={loading || busyPeriodId !== null} sx={{ minHeight: 44 }}
                onClick={() => {
                  if (visibleScopeIsCurrent() && actionId.current === null) updateReview(expanded ? null : { periodId: period.periodId });
                }}>
                {expanded ? 'Hide published shifts' : 'Review published shifts'}
              </Button>
            ) : (
              <Typography sx={{ color: 'var(--ct-text-secondary)', fontSize: 13, fontWeight: 700 }}>Read-only archive</Typography>
            )}
          </Stack>
          {period.canAcknowledge && !period.acknowledged && <Box id={reviewId} hidden={!expanded}>
            {expanded && <Stack spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
              <Typography variant="body2" color="text.secondary">Your published shifts in pharmacy local time</Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {period.shifts.map((shift) => <Typography key={shift.assignmentId} component="li" variant="body2">
                  {formatSlotLabel({ date: shift.date, startTime: shift.start, endTime: shift.end })}{shift.role ? ` · ${shift.role}` : ''}
                </Typography>)}
              </Box>
              <Button variant="contained" disabled={loading || busyPeriodId !== null}
                onClick={() => void acknowledge(period.periodId)}
                sx={{ minHeight: 44, borderRadius: '9px', fontWeight: 800 }}>
                {busyPeriodId === period.periodId ? 'Marking as seen…' : 'Mark these shifts as seen'}
              </Button>
            </Stack>}
          </Box>}
        </Stack>;
      })}
      {error && (
        <Alert severity="error" sx={{ mt: 1.5 }} action={
          <Button disabled={loading || busyPeriodId !== null} onClick={() => {
            if (visibleScopeIsCurrent() && actionId.current === null) void reload(notice);
          }} color="inherit" size="small" sx={{ minHeight: 44, fontWeight: 800 }}>Retry</Button>
        }>{error}</Alert>
      )}
    </Paper>
  );
}
