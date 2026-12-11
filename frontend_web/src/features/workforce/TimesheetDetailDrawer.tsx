import PlannedBreakSummary from './PlannedBreakSummary';
import { Fragment, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  Alert,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Box,
  Button,
  CircularProgress,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { CheckCircle2, RefreshCw, X } from 'lucide-react';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import {
  addMissingPunch,
  addTimesheetComment,
  approveTimesheet,
  decideTimesheetCheck,
  fetchTimesheetDetail,
  recalculateTimesheet,
  reopenTimesheet,
  includeCoverInPayroll,
  removeCoverFromPayroll,
  openTimesheetPeriod,
  correctTimesheetPeriod,
} from './api';
import DashboardContentState from '../../components/dashboard/DashboardContentState';
import { Pill } from '../../components/ui/Pill';
import { type StatusTone } from '../../components/ui/tone';
import { approveButtonLabel, formatHours, plural, timesheetStatus } from './timesheetDisplay';
import type { TimesheetCheck, TimesheetDay, TimesheetDetail } from './types';
import { isTimesheetCheckCleared, placeTimesheetChecks, timesheetDayKey } from './timesheetCheckPlacement';
import TimesheetAdjustTimesDialog from './TimesheetAdjustTimesDialog';
import TimesheetRosteredRecoveryDialog from './TimesheetRosteredRecoveryDialog';
import TimesheetCorrectionRequests from './TimesheetCorrectionRequests';
import LeavePayTreatment from './LeavePayTreatment';
import { useAuth } from '../../contexts/AuthContext';

const clock = (value: string | null, timeZone?: string) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
};
const dateLabel = (value: string) => dayjs(value).format('dddd D MMM');
const shortDate = (value: string) => dayjs(value).format('D MMM YYYY');
const errorText = (error: any, fallback: string) => {
  const payload = error?.response?.data;
  return payload?.error || payload?.message || payload?.detail || error?.message || fallback;
};

const SEVERITY: Record<string, { label: string; tone: StatusTone; edge: string }> = {
  BLOCKER: { label: 'Error', tone: 'red', edge: 'var(--ct-status-red-fg)' },
  WARNING: { label: 'Warning', tone: 'amber', edge: 'var(--ct-status-amber-fg)' },
  INFO: { label: 'Note', tone: 'blue', edge: 'var(--ct-tone-blue-fg)' },
};
const DECISION: Record<string, string> = { RESOLVED: 'Resolved', WAIVED: 'Waived', REOPENED: 'Reopened' };

const sectionTitleSx = { fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 18, color: 'var(--ct-text-primary)', mb: 1.25 } as const;
const boxSx = { border: '1px solid var(--ct-border-color)', borderRadius: '14px', bgcolor: 'var(--ct-surface-bg)' } as const;

function CheckCard({ check, onChanged, onFixSource }: { check: TimesheetCheck; onChanged: () => Promise<void>; onFixSource?: (check: TimesheetCheck) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'' | 'RESOLVED' | 'WAIVED' | 'REOPENED'>('');
  const [failed, setFailed] = useState('');
  const resolved = isTimesheetCheckCleared(check);
  const severity = SEVERITY[check.severity] ?? SEVERITY.INFO;
  const missingPunch = check.code === 'MISSING_CLOCK_IN' || check.code === 'MISSING_CLOCK_OUT';
  const sourceRequired = missingPunch || ['UNRESOLVED_PROVISIONAL_ATTENDANCE', 'UNLINKED_PAYROLL_CARRYOVER', 'CONTRADICTORY_PAYROLL_ROUTING'].includes(check.code);
  const decide = async (decision: 'RESOLVED' | 'WAIVED' | 'REOPENED') => {
    setBusy(decision);
    setFailed('');
    try {
      await decideTimesheetCheck(check.id, decision, decision === 'REOPENED' ? (reason || 'Reopened for review') : reason);
      setReason('');
      await onChanged();
    } catch (error: any) {
      setFailed(errorText(error, "We couldn't save that decision."));
    } finally {
      setBusy('');
    }
  };
  const spin = (kind: typeof busy) => (busy === kind ? <CircularProgress size={14} color="inherit" /> : undefined);
  return (
    <Paper variant="outlined" sx={{ ...boxSx, p: 2, borderLeft: `4px solid ${resolved ? 'var(--ct-border-color)' : severity.edge}` }}>
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Pill tone={resolved ? 'neutral' : severity.tone} label={severity.label} />
          {resolved && <Pill tone="green" icon={<CheckCircle2 />} label={DECISION[check.decision!.decision] ?? check.decision!.decision} title={check.decision?.reason || undefined} />}
          {check.work_date && <Typography variant="body2" color="text.secondary">{dateLabel(check.work_date)}</Typography>}
        </Stack>
        <Typography sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>{check.message}</Typography>
        {failed && <Alert severity="error" onClose={() => setFailed('')}>{failed}</Alert>}
        {sourceRequired && !resolved ? (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            {check.code === 'UNRESOLVED_PROVISIONAL_ATTENDANCE' ? (
              <Button size="small" variant="contained" onClick={() => window.location.assign('/dashboard/attendance/reviews')} sx={{ minHeight: 40 }}>Open attendance approvals</Button>
            ) : missingPunch ? (
              <Button size="small" variant="contained" onClick={() => onFixSource?.(check)} sx={{ minHeight: 40 }}>Add missing clock time</Button>
            ) : null}
            <Typography variant="body2" color="text.secondary">Correct the source record before approving.</Typography>
          </Stack>
        ) : <>
          <TextField
            size="small"
            label={resolved ? 'Reason to reopen (optional)' : 'Reason'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            helperText={resolved ? undefined : 'Needed to resolve or waive.'}
            disabled={busy !== ''}
            fullWidth
          />
          <Stack direction="row" spacing={1}>
            {!resolved ? <>
              <Button disabled={busy !== '' || !reason.trim()} size="small" variant="contained" onClick={() => decide('RESOLVED')} startIcon={spin('RESOLVED')} sx={{ minHeight: 40 }}>Resolve</Button>
              <Button disabled={busy !== '' || !reason.trim()} size="small" variant="outlined" onClick={() => decide('WAIVED')} startIcon={spin('WAIVED')} sx={{ minHeight: 40 }}>Waive</Button>
            </> : (
              <Button disabled={busy !== ''} size="small" variant="outlined" onClick={() => decide('REOPENED')} startIcon={spin('REOPENED')} sx={{ minHeight: 40 }}>Reopen check</Button>
            )}
          </Stack>
        </>}
      </Stack>
    </Paper>
  );
}

type TimesheetDrawerProps = {
  timesheetId: number | null;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
  onOpenTimesheet?: (id: number) => void;
  managerMode?: boolean;
  expectedPharmacyId?: number;
};

export default function TimesheetDetailDrawer(props: TimesheetDrawerProps) {
  const { user } = useAuth();
  const accountKey = String(user?.id ?? user?.email ?? '');
  return <TimesheetDetailContent key={`${accountKey}:${props.timesheetId}:${props.expectedPharmacyId}:${props.open}`} {...props} />;
}

function TimesheetDetailContent({
  timesheetId,
  open,
  onClose,
  onChanged,
  onOpenTimesheet,
  managerMode = true,
  expectedPharmacyId,
}: TimesheetDrawerProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<TimesheetDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [comment, setComment] = useState('');
  const [workerVisible, setWorkerVisible] = useState(true);
  const [reopenReason, setReopenReason] = useState('');
  const [coverReasons, setCoverReasons] = useState<Record<number, string>>({});
  const [missingPunchCheck, setMissingPunchCheck] = useState<TimesheetCheck | null>(null);
  const [missingPunchAt, setMissingPunchAt] = useState('');
  const [missingPunchReason, setMissingPunchReason] = useState('');
  const [adjustingDay, setAdjustingDay] = useState<any | null>(null);
  const [recovery, setRecovery] = useState<{ day: TimesheetDay; linkOnly?: boolean } | null>(null);
  const [periodRecovery, setPeriodRecovery] = useState<{ mode: 'open'; date: string } | { mode: 'correct'; id: number; start: string; end: string } | null>(null);
  const [recoveryStart, setRecoveryStart] = useState('');
  const [recoveryEnd, setRecoveryEnd] = useState('');
  const [periodReason, setPeriodReason] = useState('');
  const recoveryRangeValid = periodRecovery?.mode === 'open' && /^\d{4}-\d{2}-\d{2}$/.test(recoveryStart)
    && /^\d{4}-\d{2}-\d{2}$/.test(recoveryEnd)
    && recoveryStart <= periodRecovery.date && recoveryEnd >= periodRecovery.date;


  const readDetail = async (id: number) => {
    const result = await fetchTimesheetDetail(id, managerMode ? undefined : { ownOnly: true });
    if (expectedPharmacyId !== undefined && result.pharmacy.id !== expectedPharmacyId) {
      throw new Error('That timesheet belongs to a different pharmacy. Close this view to see the selected pharmacy.');
    }
    if (!managerMode && (!user?.id || result.worker?.id !== user.id)) {
      throw new Error('That timesheet is not available in your own history.');
    }
    if (managerMode) return result;
    const comments = result.comments.filter(row => row.worker_visible);
    return { ...result, comments, comments_count: comments.length };
  };
  const load = async () => {
    if (!timesheetId) return;
    setLoading(true);
    setData(null);
    setActionError('');
    try {
      setData(await readDetail(timesheetId));
    } catch (error: any) {
      setActionError(!managerMode && (error?.status === 404 || error?.response?.status === 404)
        ? 'That timesheet is not available in your own history.'
        : error?.response?.data?.error || error?.message || 'Unable to load timesheet.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { if (open) void load(); }, [open, timesheetId, managerMode, user?.id]);

  const openBlockers = data?.effective_blocking_checks ?? data?.blocking_checks ?? 0;
  const days = useMemo(() => data?.snapshot?.days ?? [], [data]);
  const checkPlacement = useMemo(() => placeTimesheetChecks(days, data?.checks ?? []), [data, days]);
  const datedDayEnds = useMemo(() => new Map(days.map((day, index) => [day.date, index])), [days]);
  const unmatchedDatedGroups = Array.from(checkPlacement.dated).filter(([date]) => !datedDayEnds.has(date));
  const renderChecks = (checks: TimesheetCheck[]) => checks.map(check => (
    <CheckCard key={check.id} check={check} onChanged={load} onFixSource={(next) => { setMissingPunchCheck(next); setMissingPunchAt(''); setMissingPunchReason(''); }} />
  ));

  const [pending, setPending] = useState('');
  const run = async (kind: string, fn: () => Promise<any>) => {
    setLoading(true);
    setPending(kind);
    setActionError('');
    try {
      const next = await fn();
      if (next?.id) setData(next);
      else await load();
      onChanged?.();
    } catch (error: any) {
      setActionError(errorText(error, "That didn't save. Try again."));
    } finally {
      setLoading(false);
      setPending('');
    }
  };
  const savePeriodRecovery = () => {
    if (!managerMode || !data || !timesheetId || !periodRecovery || loading) return;
    if (periodRecovery.mode === 'correct' && !periodReason.trim()) return;
    if (periodRecovery.mode === 'open' && !recoveryRangeValid) return;
    void run('period-recovery', async () => {
      if (periodRecovery.mode === 'correct') await correctTimesheetPeriod(periodRecovery.id, periodReason.trim());
      else await openTimesheetPeriod(data.pharmacy.id, recoveryStart, recoveryEnd);
      setPeriodRecovery(null);
      return readDetail(timesheetId);
    });
  };
  const messageWorker = () => {
    if (!managerMode || !data || loading) return;
    const route = user?.role === 'PHARMACY_MANAGER'
      ? `/dashboard/admin/${data.pharmacy.id}/chat`
      : resolveDashboardPath(user?.role, 'chat');
    navigate(`${route}?startDmWithUser=${data.worker.id}`);
  };
  const spin = (kind: string, icon?: ReactElement) => (pending === kind ? <CircularProgress size={16} color="inherit" /> : icon);
  const status = data ? timesheetStatus(data.status) : null;
  const warnings = data ? (data.effective_warning_checks ?? data.warning_checks) : 0;
  const timeZone = data?.snapshot?.period?.timezone;
  const totals: Array<[string, number | null]> = data ? [
    ['Worked', data.worked_minutes],
    ['Rostered', data.rostered_minutes],
    ['Planned paid breaks', data.planned_paid_break_minutes ?? 0],
    ['Planned unpaid breaks', data.planned_unpaid_break_minutes ?? data.planned_break_minutes],
    ['Recorded paid breaks', data.recorded_paid_break_minutes ?? 0],
    ['Contracted', data.contracted_minutes],
    ['Approved leave', data.approved_leave_minutes],
    ['Reviewed', data.reviewed_minutes],
  ] : [];
  const approveBlockedReason = !data ? '' : data.status === 'APPROVED' ? '' : openBlockers > 0
    ? `Fix ${plural(openBlockers, 'error')} first.`
    : data.needs_rebuild || !data.revision_number ? 'Recalculate this timesheet first.' : '';

  return (
    <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: '100%', md: 760 }, p: 0, bgcolor: 'var(--ct-page-bg, var(--ct-surface-bg))' } }}>
      <Stack sx={{ height: '100%' }}>
        <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2} sx={{ px: { xs: 2, md: 3 }, py: 2, borderBottom: '1px solid var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h2" sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 22, color: 'var(--ct-text-primary)', overflowWrap: 'anywhere' }}>
              {data?.worker?.name || 'Timesheet'}
            </Typography>
            {data?.snapshot?.period && (
              <Typography variant="body2" color="text.secondary">
                {shortDate(data.snapshot.period.start_date)} – {shortDate(data.snapshot.period.end_date)}
                {data.snapshot.pharmacy?.name ? ` · ${data.snapshot.pharmacy.name}` : ''}
              </Typography>
            )}
          </Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
            {managerMode && data && (
              <Button
                variant="outlined"
                size="small"
                onClick={() => timesheetId && run('recalculate', () => recalculateTimesheet(timesheetId))}
                disabled={loading}
                startIcon={spin('recalculate', <RefreshCw size={16} />)}
                sx={{ minHeight: 40 }}
              >
                Recalculate
              </Button>
            )}
            <IconButton aria-label="Close timesheet" onClick={onClose} sx={{ width: 44, height: 44 }}><X size={20} /></IconButton>
          </Stack>
        </Stack>

        <Box sx={{ p: { xs: 2, md: 3 }, overflowY: 'auto', flex: 1 }} aria-busy={loading}>
          {!data && loading && <DashboardContentState compact kind="loading" title="Loading timesheet" />}
          {!data && !loading && actionError && (
            <DashboardContentState compact kind="error" title="We couldn't load this timesheet" description={!managerMode && actionError === 'That timesheet is not available in your own history.' ? actionError : "Check your connection and try again."} actionLabel="Try again" onAction={() => void load()} />
          )}
          {data && actionError && <Alert severity="error" onClose={() => setActionError('')} sx={{ mb: 2 }}>{actionError}</Alert>}
          {data && <Stack spacing={3}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {status && <Pill tone={status.tone} label={status.label} title={status.hint || undefined} />}
              {data.needs_rebuild && <Pill tone="amber" label="Needs recalculating" title="Attendance, roster or leave changed since this was calculated." />}
              <Pill tone={openBlockers ? 'red' : 'green'} label={openBlockers ? plural(openBlockers, 'error') : 'No errors'} />
              {warnings > 0 && <Pill tone="amber" label={plural(warnings, 'warning')} />}
              {data.revision_number != null && <Pill tone="neutral" outlined label={`Version ${data.revision_number}`} title="Approval applies to this version of the hours." />}
            </Stack>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25 }}>
              {totals.map(([label, value]) => (
                <Box key={label} sx={{ ...boxSx, p: 1.5 }}>
                  <Typography variant="body2" color="text.secondary">{label}</Typography>
                  <Typography sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 20, color: 'var(--ct-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                    {formatHours(value)}
                  </Typography>
                </Box>
              ))}
            </Box>

            <Box component="section">
              <Typography component="h3" sx={sectionTitleSx}>Days</Typography>
              {days.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No rostered or worked days in this period.</Typography>
              ) : (
                <Stack spacing={1.25}>
                  {days.map((day, index) => (
                    <Fragment key={timesheetDayKey(day)}>
                    <Box sx={{ ...boxSx, p: 2 }}>
                      <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1}>
                        <Typography sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>{dateLabel(day.date)}</Typography>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)', fontVariantNumeric: 'tabular-nums' }}>{formatHours(day.worked_minutes)} worked</Typography>
                      </Stack>
                      <Box sx={{ mt: 1.25, display: 'grid', gridTemplateColumns: 'minmax(64px, auto) 1fr 1fr', columnGap: 2, rowGap: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                        <span />
                        <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--ct-text-secondary)' }}>{day.worked_start === undefined ? 'Punches' : 'Counted time'}</Typography>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--ct-text-secondary)' }}>Rostered</Typography>
                        <Typography variant="body2" color="text.secondary">Start</Typography><Typography variant="body2">{clock(day.worked_start === undefined ? day.actual_start : day.worked_start, timeZone)}</Typography><Typography variant="body2">{clock(day.rostered_start, timeZone)}</Typography>
                        <Typography variant="body2" color="text.secondary">Finish</Typography><Typography variant="body2">{clock(day.worked_end === undefined ? day.actual_end : day.worked_end, timeZone)}</Typography><Typography variant="body2">{clock(day.rostered_end, timeZone)}</Typography>
                        <Typography variant="body2" color="text.secondary">Break</Typography><Typography variant="body2">{day.recorded_break_minutes} min</Typography><Typography variant="body2">{day.planned_total_break_minutes ?? day.planned_break_minutes} min</Typography>
                      </Box>
                      <Typography variant="body2" sx={{ mt: 1 }}>Recorded: {day.recorded_paid_break_minutes ?? 0} min paid (included in worked time) · {day.recorded_unpaid_break_minutes ?? day.recorded_break_minutes} min unpaid.</Typography>
                      {Boolean(day.recorded_legacy_break_minutes) && <Typography variant="body2" color="text.secondary">{day.recorded_legacy_break_minutes} min has no recorded type; its existing unpaid calculation is retained.</Typography>}
                      <PlannedBreakSummary value={day.planned_breaks} legacyUnpaidMinutes={day.planned_break_minutes} />
                      {day.clock_out_note && <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>Clock-out note: {day.clock_out_note}</Typography>}
                      {([['Start', day.start_variance_minutes], ['Finish', day.finish_variance_minutes]] as const).map(([label, minutes]) =>
                        typeof minutes === 'number' && Math.abs(minutes) > 15 ?
                          <Alert key={label} severity="warning" sx={{ mt: 1 }}>{label}: {Number(Math.abs(minutes).toFixed(1))} minutes {minutes < 0 ? 'earlier' : 'later'} than rostered. Review the attendance.</Alert> : null)}
                      {managerMode && day.session_id != null && (
                        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 1.5 }}>
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={loading || data.status === 'APPROVED' || data.period_status === 'LOCKED'}
                            onClick={() => setAdjustingDay(day)}
                            sx={{ minHeight: 36 }}
                          >
                            Adjust times
                          </Button>
                        </Stack>
                      )}
                      {managerMode && onOpenTimesheet && day.recovery_timesheet_id != null ? (
                        <Button size="small" variant="outlined" sx={{ mt: 1.5, minHeight: 36 }}
                          onClick={() => onOpenTimesheet(day.recovery_timesheet_id!)}>Open roster-date timesheet</Button>
                      ) : managerMode && day.recovery_timesheet_id === null ? (
                        <Stack spacing={1} sx={{ mt: 1.5 }}>
                          {day.recovery_blocking_periods?.length ? <>
                            <Typography variant="body2" color="text.secondary">Attendance for this shift is in a locked period. Correct the affected periods before changing the hours.</Typography>
                            {day.recovery_blocking_periods.map(period => (
                              <Button key={period.id} variant="outlined" disabled={loading} sx={{ minHeight: 44 }}
                                onClick={() => { setPeriodReason(''); setPeriodRecovery({ mode: 'correct', id: period.id, start: period.start_date, end: period.end_date }); }}>
                                Correct period {shortDate(period.start_date)} – {shortDate(period.end_date)}
                              </Button>
                            ))}
                          </> : day.recovery_roster_date ? <>
                            <Typography variant="body2" color="text.secondary">Open a period covering {shortDate(day.recovery_roster_date)} to recover these hours.</Typography>
                            <Button variant="outlined" disabled={loading} sx={{ minHeight: 44 }} onClick={() => {
                              const date = day.recovery_roster_date!;
                              setRecoveryStart(date); setRecoveryEnd(date); setPeriodRecovery({ mode: 'open', date });
                            }}>Open roster-date period</Button>
                          </> : <Button variant="outlined" disabled={loading} onClick={() => void load()}>Refresh recovery options</Button>}
                        </Stack>
                      ) : managerMode && day.recovery_timesheet_id === undefined && day.assignment_id && day.rostered_start && day.rostered_end ? (
                        <Button size="small" variant="outlined" sx={{ mt: 1.5, minHeight: 36 }}
                          disabled={loading || data.status === 'APPROVED' || data.period_status === 'LOCKED' || data.needs_rebuild || !data.revision_number}
                          onClick={() => setRecovery({ day })}>Use rostered times</Button>
                      ) : null}
                      {managerMode && !!day.attendance_link_options?.length && (
                        <Button size="small" variant="outlined" sx={{ mt: 1.5, minHeight: 36 }}
                          disabled={loading || data.status === 'APPROVED' || data.period_status === 'LOCKED' || data.needs_rebuild || !data.revision_number}
                          onClick={() => setRecovery({ day, linkOnly: true })}>Link and keep clock times</Button>
                      )}
                      {!!checkPlacement.rows.get(timesheetDayKey(day))?.length && (
                        <Stack spacing={1.25} sx={{ mt: 1.5 }}>{renderChecks(checkPlacement.rows.get(timesheetDayKey(day)) ?? [])}</Stack>
                      )}
                    </Box>
                    {datedDayEnds.get(day.date) === index && !!checkPlacement.dated.get(day.date)?.length && (
                      <Box component="section" sx={{ ...boxSx, p: 2 }}>
                        <Typography component="h4" sx={sectionTitleSx}>Checks for {dateLabel(day.date)}</Typography>
                        <Stack spacing={1.25}>{renderChecks(checkPlacement.dated.get(day.date) ?? [])}</Stack>
                      </Box>
                    )}
                    </Fragment>
                  ))}
                </Stack>
              )}
            </Box>

            {!!data.snapshot?.leave?.length && <Box component="section">
              <Typography component="h3" sx={sectionTitleSx}>Approved leave</Typography>
              {data.snapshot.leave.map(row => <Box key={row.id} sx={{ ...boxSx, p: 1.5, mb: 1 }}>
                <Typography variant="body2">{row.leave_type} · {formatHours(row.minutes)} overlapping rostered time</Typography>
                <LeavePayTreatment value={row.pay_treatment} />
              </Box>)}
            </Box>}

            <Box component="section">
              <Stack direction="row" spacing={1} alignItems="baseline" flexWrap="wrap" useFlexGap>
                <Typography component="h3" sx={sectionTitleSx}>Checks</Typography>
                {data.checks.length > 0 && <Pill outlined tone={checkPlacement.cleared === data.checks.length ? 'green' : 'neutral'}
                  label={`${checkPlacement.cleared} of ${plural(data.checks.length, 'check')} cleared`} />}
              </Stack>
              <Stack spacing={1.25}>
                {data.checks.length === 0 && <Typography variant="body2" color="text.secondary">No checks on this version. Everything matches.</Typography>}
                {data.checks.length > 0 && !unmatchedDatedGroups.length && !checkPlacement.undated.length &&
                  <Typography variant="body2" color="text.secondary">All checks are shown with their days above.</Typography>}
                {unmatchedDatedGroups.map(([date, checks]) => (
                  <Stack key={date} spacing={1.25}>
                    <Typography component="h4" sx={{ fontWeight: 700 }}>Checks for {dateLabel(date)}</Typography>
                    {renderChecks(checks)}
                  </Stack>
                ))}
                {!!checkPlacement.undated.length && <>
                  <Typography component="h4" sx={{ fontWeight: 700 }}>Period-wide checks</Typography>
                  {renderChecks(checkPlacement.undated)}
                </>}
              </Stack>
            </Box>

            <Box component="section">
              <TimesheetCorrectionRequests timesheetId={data.id} revisionNumber={data.revision_number} managerMode={managerMode} />
              <Divider sx={{ my: 2 }} />
              <Typography component="h3" sx={sectionTitleSx}>Comments</Typography>
              <Stack spacing={1.25}>
                {data.comments.length === 0 && <Typography variant="body2" color="text.secondary">No comments yet.</Typography>}
                {data.comments.map((item) => (
                  <Box key={item.id} sx={{ bgcolor: 'var(--ct-subtle-bg)', borderRadius: '12px', p: 1.5 }}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>{item.author_name}</Typography>
                      {managerMode && !item.worker_visible && <Pill tone="neutral" outlined label="Managers only" />}
                    </Stack>
                    <Typography variant="body2" sx={{ color: 'var(--ct-text-primary)', whiteSpace: 'pre-wrap' }}>{item.body}</Typography>
                    <Typography variant="caption" color="text.secondary">{new Date(item.created_at).toLocaleString()}</Typography>
                  </Box>
                ))}
                <TextField multiline minRows={2} label="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} disabled={pending === 'comment'} />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} justifyContent="space-between">
                  {managerMode ? <FormControlLabel control={<Switch checked={workerVisible} onChange={(_, v) => setWorkerVisible(v)} />} label="Worker can see this comment" /> : <span />}
                  <Button
                    disabled={!comment.trim() || loading}
                    variant="outlined"
                    startIcon={spin('comment')}
                    sx={{ minHeight: 40 }}
                    onClick={() => timesheetId && run('comment', async () => { await addTimesheetComment(timesheetId, comment, workerVisible); setComment(''); return readDetail(timesheetId); })}
                  >
                    Add comment
                  </Button>
                </Stack>
              </Stack>
            </Box>

            {managerMode && data.included_payroll_cover?.map(flag => (
              <Alert key={flag.session_id} severity="info">
                <Stack spacing={1}>
                  <Typography variant="body2">{flag.message}: {formatHours(flag.worked_minutes)} on {flag.date}.</Typography>
                  {data.period_status !== 'LOCKED' && <>
                    <TextField size="small" value={coverReasons[flag.session_id] ?? ''} onChange={(e) => setCoverReasons(prev => ({ ...prev, [flag.session_id]: e.target.value }))} label="Reason to remove from payroll" disabled={loading} />
                    <Button variant="outlined" disabled={!(coverReasons[flag.session_id] ?? '').trim() || !data.revision_number || loading || data.needs_rebuild} startIcon={spin('cover')} sx={{ minHeight: 44, alignSelf: 'flex-start' }}
                      onClick={() => timesheetId && data.revision_number && run('cover', async () => { const next = await removeCoverFromPayroll(timesheetId, flag.session_id, coverReasons[flag.session_id], data.revision_number!); setCoverReasons(prev => ({ ...prev, [flag.session_id]: '' })); return next; })}>
                      Remove from payroll
                    </Button>
                  </>}
                </Stack>
              </Alert>
            ))}
            {managerMode && data.payroll_cover_flags?.map(flag => (
              <Alert key={flag.session_id} severity="warning">
                <Stack spacing={1}>
                  <Typography variant="body2">{flag.message}: {formatHours(flag.worked_minutes)} on {flag.date}.</Typography>
                  {data.period_status === 'LOCKED' ? null : flag.payroll_details_complete ? <>
                    <TextField size="small" value={coverReasons[flag.session_id] ?? ''} onChange={(e) => setCoverReasons(prev => ({ ...prev, [flag.session_id]: e.target.value }))} label="Reason to include in payroll" disabled={loading} />
                    <Button variant="outlined" disabled={!(coverReasons[flag.session_id] ?? '').trim() || !data.revision_number || loading} startIcon={spin('cover')} sx={{ minHeight: 44, alignSelf: 'flex-start' }}
                      onClick={() => timesheetId && data.revision_number && run('cover', async () => { const next = await includeCoverInPayroll(timesheetId, flag.session_id, coverReasons[flag.session_id], data.revision_number!); setCoverReasons(prev => ({ ...prev, [flag.session_id]: '' })); return next; })}>
                      Include in payroll
                    </Button>
                  </> : <>
                    <Typography variant="body2">Ask the worker to complete their payroll details in their own profile. Don’t request TFN or super details in chat.</Typography>
                    <Button variant="outlined" disabled={loading} sx={{ minHeight: 44, alignSelf: 'flex-start' }} onClick={messageWorker}>Message worker</Button>
                    <Button variant="text" disabled={loading} sx={{ minHeight: 44, alignSelf: 'flex-start' }} onClick={() => void load()}>Check payroll details again</Button>
                  </>}
                </Stack>
              </Alert>
            ))}
            {managerMode && <>
              <Divider />
              <Stack spacing={1.5}>
                {data.status === 'APPROVED' ? <>
                  <Typography variant="body2" color="text.secondary">Approved. To change these hours, reopen the timesheet with a reason.</Typography>
                  <TextField value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} label="Reason to reopen" disabled={loading} />
                  <Button color="warning" variant="outlined" disabled={!reopenReason.trim() || loading} startIcon={spin('reopen')} sx={{ minHeight: 44 }} onClick={() => timesheetId && run('reopen', () => reopenTimesheet(timesheetId, reopenReason))}>
                    Reopen timesheet
                  </Button>
                </> : <>
                  <Button
                    size="large"
                    variant="contained"
                    disabled={Boolean(approveBlockedReason) || loading}
                    startIcon={spin('approve', <CheckCircle2 size={18} />)}
                    onClick={() => timesheetId && data.revision_number && run('approve', () => approveTimesheet(timesheetId, data.revision_number!))}
                  >
                    {approveButtonLabel(data.worked_minutes)}
                  </Button>
                  {approveBlockedReason && <Typography variant="body2" color="text.secondary" textAlign="center">{approveBlockedReason}</Typography>}
                </>}
              </Stack>
            </>}
          </Stack>}
        </Box>
      </Stack>
      <Dialog open={periodRecovery != null} onClose={pending === 'period-recovery' ? undefined : () => setPeriodRecovery(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{periodRecovery?.mode === 'correct' ? 'Correct locked period' : 'Open roster-date period'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} pt={0.5}>
            {periodRecovery?.mode === 'correct' ? <>
              <Typography variant="body2">{shortDate(periodRecovery.start)} – {shortDate(periodRecovery.end)}. The existing locked record stays in the audit history. Review and lock it again after correcting attendance.</Typography>
              <TextField label="Reason for correction" required multiline value={periodReason} onChange={e => setPeriodReason(e.target.value)} disabled={loading} />
            </> : <>
              <Typography variant="body2">Choose the reporting dates covering {periodRecovery?.mode === 'open' ? shortDate(periodRecovery.date) : ''}. Use the pharmacy’s local dates.</Typography>
              <TextField label="Period start" type="date" value={recoveryStart} onChange={e => setRecoveryStart(e.target.value)} InputLabelProps={{ shrink: true }} disabled={loading} />
              <TextField label="Period end" type="date" value={recoveryEnd} onChange={e => setRecoveryEnd(e.target.value)} InputLabelProps={{ shrink: true }} disabled={loading} />
            </>}
            {actionError && <Alert severity="error">{actionError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, flexWrap: 'wrap' }}>
          <Button disabled={loading} onClick={() => setPeriodRecovery(null)}>Cancel</Button>
          <Button variant="contained" disabled={loading || (periodRecovery?.mode === 'correct' ? !periodReason.trim() : !recoveryRangeValid)} onClick={savePeriodRecovery}>
            {periodRecovery?.mode === 'correct' ? 'Reopen for correction' : 'Open period'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={missingPunchCheck != null} onClose={pending === 'punch' ? undefined : () => setMissingPunchCheck(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Add missing {missingPunchCheck?.code === 'MISSING_CLOCK_IN' ? 'clock-in' : 'clock-out'} time</DialogTitle>
        <DialogContent>
          <Stack spacing={2} pt={0.5}>
            <Typography variant="body2" color="text.secondary">
              This adds a manager-entered time. The worker's original attendance record isn't changed or deleted.
            </Typography>
            <TextField
              type="datetime-local"
              label="Actual time"
              InputLabelProps={{ shrink: true }}
              value={missingPunchAt}
              onChange={(e) => setMissingPunchAt(e.target.value)}
              disabled={pending === 'punch'}
            />
            <TextField label="Reason" required helperText="Required, e.g. confirmed with the worker by phone." multiline minRows={2} value={missingPunchReason} onChange={(e) => setMissingPunchReason(e.target.value)} disabled={pending === 'punch'} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setMissingPunchCheck(null)} disabled={pending === 'punch'}>Cancel</Button>
          <Button
            variant="contained"
            disabled={!timesheetId || !missingPunchCheck || !missingPunchAt || !missingPunchReason.trim() || pending === 'punch'}
            startIcon={spin('punch')}
            onClick={() => {
              if (!timesheetId || !missingPunchCheck) return;
              const sessionId = Number((missingPunchCheck.details as any)?.session_id);
              const eventType = missingPunchCheck.code === 'MISSING_CLOCK_IN' ? 'CLOCK_IN' : 'CLOCK_OUT';
              void run('punch', async () => {
                const result = await addMissingPunch(timesheetId, {
                  sessionId,
                  eventType,
                  occurredAtLocal: missingPunchAt,
                  reason: missingPunchReason,
                });
                setMissingPunchCheck(null);
                setMissingPunchAt('');
                setMissingPunchReason('');
                return result.timesheet;
              });
            }}
          >Save time</Button>
        </DialogActions>
      </Dialog>
      {adjustingDay && timesheetId && adjustingDay.session_id != null && (
        <TimesheetAdjustTimesDialog
          open={Boolean(adjustingDay)}
          onClose={() => setAdjustingDay(null)}
          timesheetId={timesheetId}
          sessionId={adjustingDay.session_id}
          day={adjustingDay}
          timeZone={timeZone}
          readOnly={!managerMode || data?.status === 'APPROVED' || data?.period_status === 'LOCKED'}
          onSaved={async () => {
            await load();
            onChanged?.();
          }}
        />
      )}
      {recovery && data && managerMode && (
        <TimesheetRosteredRecoveryDialog
          key={`${data.id}:${data.revision_number}:${recovery.day.assignment_id}:${recovery.day.session_id}:${recovery.linkOnly}`}
          timesheet={data} {...recovery} onClose={() => setRecovery(null)}
          onRefresh={() => { setRecovery(null); void load(); }}
          onSaved={(next) => { setData(next); setRecovery(null); onChanged?.(); }}
        />
      )}
    </Drawer>
  );
}
