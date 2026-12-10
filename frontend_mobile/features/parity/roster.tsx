import PlannedBreakEditor from '@/features/workforce/PlannedBreakEditor';
import type { PlannedRosterBreakApi } from '@chemisttasker/shared-core';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Button, Card, Checkbox, Chip, IconButton, Text } from 'react-native-paper';
import { GuardedDatePickerInput as DatePickerInput } from '@/components/security/GuardedModal';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { fetchRosterOwnerMembersService, fetchWorkerShiftRequestsService, isRosterMemberEligibleForRole, rosterMemberLabel, rosterMemberUserId, rosterV2, createAsyncScope, reviewRosterSelection, prepareRosterPublication, rosterRepublishWarnings, updateRosterShiftService, workforce, type RosterPharmacyMember, type RosterPublicationAttempt, type RosterRepublishWarning, type RosterValidationResult, type WorkerShiftRequest } from '@chemisttasker/shared-core';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { formatPharmacyShiftInstant, getApiConfig, type RosterCoverReview } from '@chemisttasker/shared-core';
import { RosterOutsideCover } from './RosterOutsideCover';
import { canPrepareOutsideCover } from './rosterOutsideCoverCommand';
import { ActionButtons, ChoiceChips, DataRow, EmptyState, Field, InfoNote, MetricGrid, ParityPage, PharmacyRequired, ScreenLink, Section, palette } from './ParityUI';
import { asArray, dateFromIso, dateLabel, errorMessage, isoDate, idempotencyKey, replaceUnderscore, startOfWeek, toNumber } from './utils';
import { BrandLoader, ContentState } from '@/components/ui';
import { getRoleHome } from '@/utils/mobilePersona';
import { RosterEntryRecovery, rosterReadFailure, type RosterReadFailure } from './rosterEntryRecovery';
import { TeamCover } from '@/features/workforce/TeamCover';
import MemberWorkReview from '@/features/workforce/MemberWorkReview';

type RosterScreen =
  | 'workspace'
  | 'calendar'
  | 'staff'
  | 'coverage'
  | 'shift-editor'
  | 'validate'
  | 'publish'
  | 'acknowledgements'
  | 'copy-week'
  | 'templates'
  | 'approvals'
  | 'audit';
type RepublishRecovery = 'unconfirmed' | 'checking' | 'retry' | 'published';
type RepublishNotify = 'worker' | 'team' | 'none';

const roster = rosterV2;
const hasRoutedRosterWeek = (screen: RosterScreen) =>
  screen === 'validate' || screen === 'publish' || screen === 'staff' || screen === 'calendar' || screen === 'templates'
  || screen === 'copy-week' || screen === 'shift-editor';

const titles: Record<RosterScreen, string> = {
  workspace: 'Roster workspace',
  calendar: 'Roster calendar',
  staff: 'Roster by staff',
  coverage: 'Coverage requirements',
  'shift-editor': 'Add / edit roster shift',
  validate: 'Validate revision',
  publish: 'Publish revision',
  acknowledgements: 'Acknowledgements',
  'copy-week': 'Copy week',
  templates: 'Roster templates',
  approvals: 'Swap & cover approvals',
  audit: 'Roster audit',
};

function reportPharmacyTimeZone(report: unknown): string | null {
  const raw = (report as { pharmacy_timezone?: unknown } | null | undefined)?.pharmacy_timezone;
  const zone = typeof raw === 'string' ? raw.trim() : '';
  // Reject numeric offsets: a selected pharmacy needs its named zone and DST rules.
  if (!/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(zone)) return null;
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: zone });
    return zone;
  } catch { return null; }
}

function reportRecordedTime(value: unknown, timeZone: string | null): string {
  return (typeof value === 'string' ? formatPharmacyShiftInstant(value, timeZone) : null) ?? 'Pharmacy time unavailable';
}

function RosterReportRow({ title, subtitle, status }: { title: string; subtitle: string; status?: string }) {
  const { width, fontScale } = useWindowDimensions();
  // Keep the zone and status readable wherever the side column would clip them.
  const reflow = width < 360 || fontScale >= 1.3;
  return <DataRow title={title} subtitle={subtitle} status={status} wrapText statusBelow={reflow} />;
}

function flattenAssignments(period: any) {
  const direct = asArray<any>(period?.assignments);
  if (direct.length) return direct;
  return asArray<any>(period?.staff_view).flatMap((row: any) => asArray<any>(row?.assignments || row?.shifts));
}

function slotSummary(row: any) {
  const date = row.slot_date || row.date || row.slot?.date || row.shift_date || '';
  // The API sends HH:MM:SS; people read HH:MM.
  const hm = (time: unknown) => String(time || '').slice(0, 5);
  const start = hm(row.start_time || row.slot?.start_time || row.slot_detail?.start_time || row.slotDetail?.startTime);
  const end = hm(row.end_time || row.slot?.end_time || row.slot_detail?.end_time || row.slotDetail?.endTime);
  const plan = asArray<PlannedRosterBreakApi>(row.planned_breaks);
  const breaks = plan.map(item=>`${item.kind==='PAID'?'Paid':'Unpaid'} ${item.minutes} min at ${hm(item.start_time)}`).join(' · ');
  return `${date || 'Date not set'} · ${start || '—'}–${end || '—'}${breaks ? ' · '+breaks : row.planned_break_minutes ? ' · Unpaid '+row.planned_break_minutes+' min (unscheduled)' : ''}`;
}

export function RosterParityScreen({ screen }: { screen: RosterScreen }) {
  const params = useLocalSearchParams<{ pharmacyId?: string; weekStart?: string }>();
  const router = useRouter();
  const workspace = useWorkspace();
  const { user } = useAuth();
  const config = getApiConfig();
  const scopedPharmacyId = Number(params.pharmacyId || 0);
  const pharmacyId = Number.isFinite(scopedPharmacyId) && scopedPharmacyId > 0 ? scopedPharmacyId : workspace.selectedPharmacyId;
  const pharmacyName = pharmacyId === workspace.selectedPharmacyId ? workspace.selectedPharmacyName : null;
  const [selectedWeek, setWeekStart] = useState(startOfWeek());
  const hasRoutedWeek = hasRoutedRosterWeek(screen);
  const explicitWeek = typeof params.weekStart === 'string' ? dateFromIso(params.weekStart) : undefined;
  const week = explicitWeek?.getDay() === 1 ? isoDate(explicitWeek) : null;
  const weekStart = hasRoutedWeek && week ? week : selectedWeek;
  if (hasRoutedWeek && params.weekStart != null && !week) {
    return <ParityPage title={titles[screen]}>
      <ContentState kind="error" title="Roster week unavailable"
        description="Open this pharmacy’s roster and choose the week you want to review."
        actionLabel="Open roster" onAction={() => router.replace(pharmacyId
          ? { pathname: '/manager/roster', params: { pharmacyId: String(pharmacyId) } } : '/manager/roster')} />
    </ParityPage>;
  }
  // A new selection owns new state and request lifetimes, including A -> B -> A.
  return <RosterSelectionScreen
    key={JSON.stringify([user?.id, user?.role, config.baseURL, config.getSessionGeneration?.(), pharmacyId, weekStart, screen])}
    screen={screen}
    pharmacyId={user?.id ? pharmacyId : null}
    pharmacyName={pharmacyName}
    dashboard={getRoleHome(user?.role)}
    weekStart={weekStart}
    setWeekStart={screen === 'copy-week' && week
      ? (next) => router.setParams({ weekStart: typeof next === 'function' ? next(weekStart) : next })
      : setWeekStart}
  />;
}

function RosterSelectionScreen({ screen, pharmacyId, pharmacyName, dashboard, weekStart, setWeekStart }: {
  screen: RosterScreen;
  pharmacyId: number | null;
  pharmacyName: string | null;
  dashboard: ReturnType<typeof getRoleHome>;
  weekStart: string;
  setWeekStart: React.Dispatch<React.SetStateAction<string>>;
}) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const requestScope = useRef(createAsyncScope()).current;
  const mounted = useRef(false);
  const config = getApiConfig();
  const origin = config.baseURL;
  const generation = config.getSessionGeneration?.();
  const authorityCurrent = useCallback(() => mounted.current && getApiConfig().baseURL === origin && getApiConfig().getSessionGeneration?.() === generation, [origin, generation]);
  useLayoutEffect(() => {
    mounted.current = true;
    requestScope.activate();
    return () => { mounted.current = false; requestScope.dispose(); };
  }, [requestScope]);
  const [period, setPeriod] = useState<any>(null);
  const [coverage, setCoverage] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [requests, setRequests] = useState<WorkerShiftRequest[]>([]);
  const [auditReport, setAuditReport] = useState<{ rows: any[]; timeZone: string | null }>({ rows: [], timeZone: null });
  const [acknowledgements, setAcknowledgements] = useState<any>(null);
  const [validation, setValidation] = useState<RosterValidationResult | null>(null);
  const [reviewedPeriodId, setReviewedPeriodId] = useState<number | null>(null);
  const [warningAcknowledgements, setWarningAcknowledgements] = useState<string[]>([]);
  const publicationAttempt = useRef<RosterPublicationAttempt | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readFailure, setReadFailure] = useState<RosterReadFailure | null>(null);
  const isInspection = screen === 'audit' || screen === 'acknowledgements';
  const hasRoutedWeek = hasRoutedRosterWeek(screen);
  const inspectionPending = useRef(false);
  const [republishNotify, setRepublishNotify] = useState<RepublishNotify>('worker');
  const [republishReview, setRepublishReview] = useState<{ slotId: number; warnings: RosterRepublishWarning[] } | null>(null);
  const [republishRecoveries, setRepublishRecoveries] = useState<Record<string, RepublishRecovery>>({});
  const latestRepublishRecoveries = useRef<Record<string, RepublishRecovery>>({});
  const previousRepublishNotify = useRef<Record<string, RepublishNotify>>({});
  const setRepublishRecovery = (key: string, status?: RepublishRecovery) => {
    const next = { ...latestRepublishRecoveries.current };
    if (status) next[key] = status;
    else delete next[key];
    latestRepublishRecoveries.current = next;
    setRepublishRecoveries(next);
  };

  const [coverAssignment, setCoverAssignment] = useState<number | null>(null);
  const [coverNotice, setCoverNotice] = useState('');
  const [publicationNotice, setPublicationNotice] = useState('');
  const slotMutation = useRef<object | null>(null);
  const acquireSlotMutation = () => {
    if (!authorityCurrent() || slotMutation.current || loading || busy) return null;
    const token = {};
    slotMutation.current = token;
    setBusy(true);
    return () => {
      if (slotMutation.current !== token) return;
      slotMutation.current = null;
      if (authorityCurrent()) setBusy(false);
    };
  };

  const load = useCallback(async () => {
    if (!authorityCurrent() || slotMutation.current || (isInspection && inspectionPending.current)) return;
    setCoverAssignment(null);
    const ticket = requestScope.begin('load');
    if (!ticket.isCurrent()) return;
    // Refresh invalidates a pending review/action; an old finally cannot clear a new busy state.
    requestScope.cancel('action');
    requestScope.cancel('initialization');
    setBusy(false);
    setLoading(Boolean(pharmacyId));
    setError('');
    setReadFailure(null);
    setPeriod(null);
    setCoverage([]);
    setTemplates([]);
    setRequests([]);
    setAuditReport({ rows: [], timeZone: null });
    setAcknowledgements(null);
    setValidation(null);
    setReviewedPeriodId(null);
    setWarningAcknowledgements([]);
    setRepublishReview(null);
    publicationAttempt.current = undefined;
    if (!pharmacyId) { setRefreshing(false); return; }
    if (isInspection) inspectionPending.current = true;
    try {
      if (screen === 'audit') {
        const result = await ticket.run(() => roster.getAudits(pharmacyId));
        if (!authorityCurrent()) return;
        const rows = (result as any)?.audits ?? (result as any)?.results ?? (result as any)?.data ?? result;
        if (!Array.isArray(rows) || rows.some(row => row == null || typeof row !== 'object' || row.id == null)) {
          throw new Error('Unconfirmed roster audit response.');
        }
        setAuditReport({ rows, timeZone: reportPharmacyTimeZone(result) });
        return;
      }
      const p = await ticket.run(() => roster.getPeriod(pharmacyId, weekStart));
      if (!authorityCurrent()) return;
      if ((screen === 'acknowledgements' || hasRoutedWeek) && (p?.pharmacy_id !== pharmacyId || p?.week_start !== weekStart
        || (p.status !== 'DRAFT' && p.status !== 'PUBLISHED' && p.status !== 'ARCHIVED')
        || (p.period_id !== null && (!Number.isSafeInteger(p.period_id) || p.period_id <= 0))
        || (p.period_id === null && p.status !== 'DRAFT'))) {
        throw new Error('Unconfirmed roster week.');
      }
      if ((screen === 'staff' || screen === 'calendar') && (!Array.isArray(p.assignments) || !Array.isArray(p.vacant_slots))) {
        throw new Error('Unconfirmed roster assignments');
      }
      setPeriod(p);
      if (screen === 'coverage') {
        const rows = await ticket.run(() => workforce.listCoverageRequirements(pharmacyId));
        if (!authorityCurrent()) return;
        setCoverage(asArray(rows));
      }
      if (screen === 'templates') {
        const rows = await ticket.run(() => roster.getTemplates(pharmacyId));
        if (!authorityCurrent()) return;
        const templates = rows as { id?: unknown; pharmacy_id?: unknown; name?: unknown }[] | null;
        if (!Array.isArray(templates) || templates.some((row) => !row || row.pharmacy_id !== pharmacyId
          || typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || row.id <= 0
          || typeof row.name !== 'string' || !row.name.trim())) {
          throw new Error('Unconfirmed roster templates');
        }
        setTemplates(templates);
      }
      if (screen === 'approvals') {
        const result = await ticket.run(() => fetchWorkerShiftRequestsService({ pharmacyId, status: 'PENDING' } as any));
        if (!authorityCurrent()) return;
        const rows = asArray<WorkerShiftRequest>(result)
          .filter((row) => String(row.status || '').toUpperCase() === 'PENDING');
        setRequests(rows);
      }
      if (screen === 'acknowledgements' && p?.period_id) {
        const result = await ticket.run(() => roster.getAcknowledgements(Number(p.period_id)));
        if (!authorityCurrent()) return;
        const payload = result as { period_id?: unknown; workers?: unknown; acknowledgements?: unknown; results?: unknown } | undefined;
        const rows = payload?.workers ?? payload?.acknowledgements ?? payload?.results;
        if (payload?.period_id !== p.period_id || !Array.isArray(rows)
          || rows.some(row => row == null || typeof row !== 'object' || (row.user_id ?? row.id) == null)) {
          throw new Error('Unconfirmed roster acknowledgement response.');
        }
        setAcknowledgements({ ...payload, workers: rows, timeZone: reportPharmacyTimeZone(result) });
      }
    } catch (e) {
      if (ticket.isCurrent() && authorityCurrent()) {
        if (screen === 'workspace' || screen === 'approvals' || isInspection || hasRoutedWeek) setReadFailure(rosterReadFailure(e));
        else setError(errorMessage(e, 'Unable to load roster data.'));
      }
    } finally {
      if (isInspection) inspectionPending.current = false;
      if (ticket.isCurrent() && authorityCurrent()) { setLoading(false); setRefreshing(false); }
    }
  }, [requestScope, pharmacyId, screen, weekStart, authorityCurrent, isInspection, hasRoutedWeek]);

  useEffect(() => { void load(); }, [load]);

  if (!pharmacyId) {
    return <ParityPage title={titles[screen]}><PharmacyRequired onOpen={() => router.push(dashboard)} /></ParityPage>;
  }

  if (readFailure) {
    return <RosterEntryRecovery title={titles[screen]} pharmacyName={pharmacyName} failure={readFailure}
      onRetry={load} onDashboard={() => router.replace(dashboard)}
      retryDescription={screen === 'audit' ? 'We couldn’t load this pharmacy’s roster history. Try again to see recent actions.'
        : screen === 'acknowledgements' ? 'We couldn’t check which workers have seen this roster. Try again to see the latest responses.'
        : screen === 'approvals' ? 'We couldn’t check this pharmacy’s cover requests. Try again before reviewing or acting on them.'
        : screen === 'staff' ? 'We couldn’t check staff allocations for this pharmacy and week. Try again to see the latest roster.'
        : screen === 'calendar' ? 'We couldn’t load this pharmacy’s schedule for the selected week. Try again to see the latest assignments.'
        : screen === 'templates' ? 'We couldn’t check this pharmacy’s saved roster templates. Try again before using a template.'
        : screen === 'copy-week' ? 'We couldn’t check the roster you want to copy. Try again to confirm this pharmacy and week.'
        : screen === 'shift-editor' ? 'We couldn’t check this pharmacy’s roster week. Try again before making changes.'
        : hasRoutedWeek ? 'We couldn’t check this pharmacy’s selected roster week. Try again before reviewing any changes.'
        : undefined} />;
  }

  const assignments = flattenAssignments(period);
  const vacant = asArray<any>(period?.vacant_slots);
  const periodId = Number(period?.period_id || period?.id || 0);

  const ensurePeriod = async () => {
    const ticket = requestScope.begin('initialization');
    ticket.assertCurrent();
    if (periodId) return period;
    const initialized = await ticket.run(() => roster.initializePeriod(pharmacyId, weekStart));
    setPeriod(initialized);
    return initialized;
  };

  const reviewIsCurrent = reviewedPeriodId === periodId &&
    validation?.draft_revision === Number(period?.draft_revision) &&
    period?.status !== 'ARCHIVED';

  const runValidation = async () => {
    const ticket = requestScope.begin('action');
    if (!ticket.isCurrent()) return;
    setBusy(true);
    setError('');
    setValidation(null);
    setReviewedPeriodId(null);
    setWarningAcknowledgements([]);
    publicationAttempt.current = undefined;
    try {
      const reviewed = await reviewRosterSelection({
        ticket,
        period,
        initialize: () => roster.initializePeriod(pharmacyId, weekStart),
        validate: (command) => roster.validate(command),
        onPeriod: setPeriod,
      });
      ticket.assertCurrent();
      setReviewedPeriodId(Number(reviewed.period.period_id || reviewed.period.id));
      setValidation(reviewed.validation);
    } catch (e) {
      if (ticket.isCurrent()) setError(errorMessage(e, 'Roster validation failed.'));
    } finally {
      if (ticket.isCurrent()) setBusy(false);
    }
  };

  const slotIdFor = (row: any) => Number(row?.slot_id ?? row?.slotId ?? row?.slot?.id ?? 0);
  const shiftIdFor = (row: any) => Number(row?.shift_id ?? row?.shiftId ?? row?.shift?.id ?? row?.shift ?? 0);
  const isRowUnpublished = (row: any) => Boolean(row?.is_unpublished ?? row?.isUnpublished);
  const occurrenceFor = (row: any) => {
    const slotId = slotIdFor(row);
    const shiftId = shiftIdFor(row);
    const date = row?.date ?? row?.slot_date ?? row?.slotDate;
    if (!Number.isSafeInteger(slotId) || slotId <= 0 || !Number.isSafeInteger(shiftId) || shiftId <= 0
      || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return { slotId, shiftId, date, key: `${shiftId}:${slotId}:${date}` };
  };
  const publicationIsUncertain = (row: any) => {
    const occurrence = occurrenceFor(row);
    return occurrence && Boolean(republishRecoveries[occurrence.key]) &&
      (republishRecoveries[occurrence.key] !== 'published' || isRowUnpublished(row));
  };

  const unpublishRosterShift = async (row: any) => {
    const slotId = slotIdFor(row);
    if (!slotId) {
      setError('This roster shift is missing its slot id.');
      return;
    }
    const release = acquireSlotMutation();
    if (!release) return;
    const ticket = requestScope.begin('action');
    setError('');
    try {
      await ticket.run(() => roster.unpublishShift(slotId));
      const occurrence = occurrenceFor(row);
      if (occurrence && ticket.isCurrent() && authorityCurrent()) {
        setRepublishRecovery(occurrence.key);
        delete previousRepublishNotify.current[occurrence.key];
      }
      release();
      if (authorityCurrent()) await load();
    } catch (e) {
      if (ticket.isCurrent() && authorityCurrent()) setError(errorMessage(e, 'Unable to unpublish shift for editing.'));
    } finally { release(); }
  };

  const republishRosterShift = async (row: any) => {
    const occurrence = occurrenceFor(row);
    if (!occurrence) {
      setError('This shift could not be verified. Refresh the roster before republishing.');
      return;
    }
    const { key, slotId } = occurrence;
    if (latestRepublishRecoveries.current[key]) return;
    const release = acquireSlotMutation();
    if (!release) return;
    const ticket = requestScope.begin('action');
    setError('');
    setCoverNotice('');
    setPublicationNotice('');
    previousRepublishNotify.current[key] = republishNotify;
    try {
      const keys = republishReview?.slotId === slotId ? republishReview.warnings.map(item => item.warning_key) : undefined;
      const result = await ticket.run(() => roster.republishShift(slotId, republishNotify, keys)) as
        { slot_id?: unknown; is_unpublished?: unknown } | null;
      if (!ticket.isCurrent() || !authorityCurrent()) return;
      if (result?.slot_id !== slotId || result.is_unpublished !== false) {
        setRepublishRecovery(key, 'unconfirmed');
        return;
      }
      setRepublishRecovery(key, 'published');
      release();
      setCoverNotice(row.cover_released_at ? 'Shift republished. Manage outside-cover offers in Shifts.' : 'Shift republished.');
      await load();
    } catch (e) {
      if (ticket.isCurrent() && authorityCurrent()) {
        const warnings = rosterRepublishWarnings(e);
        setRepublishReview(warnings ? { slotId, warnings } : null);
        if (!warnings) {
          if (rosterReadFailure(e) === 'access') { setPeriod(null); setReadFailure('access'); }
          else setRepublishRecovery(key, 'unconfirmed');
        }
      }
    } finally { release(); }
  };

  const checkShiftPublication = async (row: any) => {
    const occurrence = occurrenceFor(row);
    if (!occurrence) return;
    const { key, slotId, shiftId, date } = occurrence;
    const status = latestRepublishRecoveries.current[key];
    if (status !== 'unconfirmed' && status !== 'retry' && !(status === 'published' && isRowUnpublished(row))) return;
    const release = acquireSlotMutation();
    if (!release) return;
    const ticket = requestScope.begin('action');
    setPublicationNotice('');
    setRepublishRecovery(key, 'checking');
    try {
      // Re-read only this selected pharmacy and week; a missing/mismatched row
      // is not authority to either announce publication or resend a command.
      const refreshed = await ticket.run(() => roster.getPeriod(pharmacyId, weekStart));
      if (!ticket.isCurrent() || !authorityCurrent()) return;
      const scoped = refreshed?.pharmacy_id === pharmacyId && refreshed.week_start === weekStart
        && refreshed.period_id === periodId && refreshed.status === 'PUBLISHED';
      const matching = scoped ? [...asArray<any>(refreshed.assignments), ...asArray<any>(refreshed.vacant_slots)]
        .filter(item => item?.slot_id === slotId && item?.shift_id === shiftId && item?.date === date) : [];
      if (matching.length && matching.every(item => item.is_unpublished === false)) {
        setPeriod(refreshed);
        setRepublishRecovery(key, 'published');
        setRepublishReview(null);
        setPublicationNotice('The roster confirms this shift is published.');
      } else if (matching.length && matching.every(item => item.is_unpublished === true)) {
        setPeriod(refreshed);
        setRepublishRecovery(key);
        setRepublishReview(null);
        const original = previousRepublishNotify.current[key];
        if (original) setRepublishNotify(original);
        setPublicationNotice('This shift is still unpublished. Review your notification choice before republishing.');
      } else setRepublishRecovery(key, 'retry');
    } catch (e) {
      if (!ticket.isCurrent() || !authorityCurrent()) return;
      if (rosterReadFailure(e) === 'access') { setPeriod(null); setReadFailure('access'); }
      else setRepublishRecovery(key, 'retry');
    } finally { release(); }
  };

  const editRosterShift = (row: any) => {
    const shiftId = shiftIdFor(row);
    const slotId = slotIdFor(row);
    if (!shiftId || !slotId) {
      setError('This roster shift is missing its edit identifiers.');
      return;
    }
    const userId = row?.worker_id ?? row?.user_id ?? row?.userId ?? row?.user?.id ?? '';
    router.push({
      pathname: '/manager/roster/shift-editor',
      params: {
        pharmacyId: String(pharmacyId),
        mode: 'edit',
        weekStart,
        shiftId: String(shiftId),
        slotId: String(slotId),
        date: String(row?.date ?? row?.slot_date ?? row?.slotDate ?? ''),
        startTime: String(row?.start_time ?? row?.startTime ?? row?.slot?.start_time ?? ''),
        endTime: String(row?.end_time ?? row?.endTime ?? row?.slot?.end_time ?? ''),
        role: String(row?.role_needed ?? row?.role ?? row?.shift?.role_needed ?? 'PHARMACIST'),
        userId: userId ? String(userId) : '',
        plannedBreaks: JSON.stringify(row?.planned_breaks ?? []),
        plannedBreakMinutes: String(row?.planned_break_minutes ?? 0),
      },
    } as any);
  };

  const renderShiftActions = (row: any) => {
    const unpublished = isRowUnpublished(row);
    const published = String(period?.status || '').toUpperCase() === 'PUBLISHED';
    const occurrence = occurrenceFor(row);
    const recovery = occurrence ? republishRecoveries[occurrence.key] : undefined;
    const warnings = republishReview?.slotId === slotIdFor(row) ? republishReview?.warnings : undefined;
    const retained = Boolean(row.cover_released_at);
    const review: RosterCoverReview | undefined = row.cover_review;
    const canCover = !!review && canPrepareOutsideCover(review);
    const reviewing = coverAssignment === review?.assignment_id;
    const controlsDisabled = busy || loading || coverAssignment !== null;
    return (
      <View style={{ gap: 6, marginTop: 6 }}>
        {retained ? <InfoNote title="Original assignment retained">The worker’s original assignment and pay history remain recorded.</InfoNote> : null}
        {publicationIsUncertain(row) ? <>
          <View accessibilityLiveRegion="polite"><InfoNote title="Publication not yet confirmed" tone="warning">
            {recovery === 'retry' ? 'We couldn’t verify this shift. Check again before republishing.'
              : 'Check this shift before trying to publish it again.'}
          </InfoNote></View>
          <Button mode="contained" contentStyle={{ minHeight: 44 }} disabled={controlsDisabled || recovery === 'checking'} onPress={() => void checkShiftPublication(row)}>
            {recovery === 'checking' ? 'Checking shift status…' : 'Check shift status'}
          </Button>
        </> : <>
        {published && !unpublished && !retained ? (
          <Button mode="outlined" disabled={controlsDisabled} onPress={() => void unpublishRosterShift(row)}>
            Unpublish for editing
          </Button>
        ) : !retained ? (
          <Button mode="outlined" disabled={controlsDisabled} onPress={() => editRosterShift(row)}>
            Edit shift
          </Button>
        ) : null}
        {canCover && review && !reviewing ? <Button mode="outlined" disabled={controlsDisabled || review.needs_unpublish} onPress={() => { if (authorityCurrent()) { setCoverNotice(''); setCoverAssignment(review.assignment_id); } }}>Review outside cover</Button> : null}
        {canCover && review?.needs_unpublish ? <Text>Unpublish this shift for editing before preparing outside cover.</Text> : null}
        {reviewing && review ? <RosterOutsideCover key={review.assignment_id} review={review} pharmacyId={pharmacyId} disabled={busy} acquire={acquireSlotMutation} onCancel={() => setCoverAssignment(null)} onPrepared={async result => {
          if (!authorityCurrent()) return;
          setCoverNotice(result.requires_republish ? 'Cover prepared on the original shift. Republish the roster change, then manage offers in Shifts.' : 'Cover is open on the original shift. Manage offers in Shifts.');
          await load();
        }} /> : null}
        {unpublished && published ? (
          <>
            <InfoNote title="Unpublished">Hidden from workers until this shift is republished.</InfoNote>
            <ChoiceChips
              value={republishNotify}
              onChange={(value) => setRepublishNotify(value as RepublishNotify)}
              disabled={controlsDisabled}
              options={[
                { value: 'worker', label: 'Notify worker' },
                { value: 'team', label: 'Notify team' },
                { value: 'none', label: 'No notification' },
              ]}
            />
            {warnings?.map(item => <InfoNote key={item.warning_key} title="Approved leave">{item.message}</InfoNote>)}
            <Button mode="contained" disabled={controlsDisabled} onPress={() => void republishRosterShift(row)}>
              {warnings?.length ? 'Acknowledge and republish' : 'Republish shift'}
            </Button>
          </>
        ) : unpublished ? <InfoNote title="Draft week">Edit this shift, then review and publish the whole week to make it visible to workers.</InfoNote> : null}
        </>}
      </View>
    );
  };

  if (screen === 'shift-editor') {
    if (loading) return <ParityPage title={titles[screen]} loading>{null}</ParityPage>;
    return <ShiftEditor pharmacyId={pharmacyId} pharmacyName={pharmacyName || period?.pharmacy_name} weekStart={weekStart} period={period} ensurePeriod={ensurePeriod} onSaved={load} />;
  }
  if (screen === 'coverage') {
    return <CoverageScreen pharmacyId={pharmacyId} rows={coverage} loading={loading} error={error} onReload={load} />;
  }
  if (screen === 'copy-week') {
    return <CopyWeek pharmacyName={pharmacyName || period?.pharmacy_name} period={period} weekStart={weekStart} setWeekStart={setWeekStart} loading={loading} error={error} onReload={load} />;
  }
  if (screen === 'templates') {
    return <TemplatesScreen pharmacyId={pharmacyId} period={period} rows={templates} loading={loading} error={error} onReload={load} />;
  }
  if (screen === 'approvals') {
    return <ApprovalsScreen pharmacyId={pharmacyId} rows={requests} loading={loading} error={error} onReload={load} />;
  }
  const openInspectionRoster = () => router.push({
    pathname: '/manager/roster', params: { pharmacyId: String(pharmacyId) },
  });
  if (screen === 'audit') {
    return (
      <ParityPage title={titles[screen]} subtitle="Immutable roster action history for the selected pharmacy." loading={loading} error={error} onRetry={load}>
        <Section title="Recent actions">
          {auditReport.rows.length ? auditReport.rows.map((row: any) => <RosterReportRow
            key={row.id}
            title={replaceUnderscore(row.action_type || row.action || 'Roster action')}
            subtitle={`${row.performed_by || 'System'} · ${reportRecordedTime(row.created_at, auditReport.timeZone)}`}
            status={row.target_user || undefined}
          />) : <>
            <EmptyState title="No audit activity" body="Roster changes and approvals will appear here." />
            <ScreenLink title="Open this pharmacy’s roster" onPress={openInspectionRoster} />
          </>}
        </Section>
      </ParityPage>
    );
  }
  if (screen === 'acknowledgements') {
    const rows = asArray<any>(acknowledgements?.workers || acknowledgements?.acknowledgements || acknowledgements?.results);
    return (
      <ParityPage title={titles[screen]} subtitle="Published-roster acknowledgement status." loading={loading} error={error} onRetry={load}>
        {acknowledgements && <MetricGrid items={[
          { label: 'Acknowledged', value: acknowledgements?.acknowledged_count ?? rows.filter((x:any)=>x.acknowledged_at || x.is_acknowledged).length, tone: 'success' },
          { label: 'Pending', value: acknowledgements?.pending_count ?? rows.filter((x:any)=>!(x.acknowledged_at || x.is_acknowledged)).length, tone: 'warning' },
        ]} />}
        <Section title="Workers">
          {rows.length ? rows.map((row:any,index:number)=><RosterReportRow key={row.user_id || row.id || index} title={row.worker_name || row.user_name || row.name || `Worker ${index+1}`} subtitle={row.acknowledged_at || row.is_acknowledged ? reportRecordedTime(row.acknowledged_at, acknowledgements.timeZone) : 'Awaiting acknowledgement'} status={row.acknowledged_at || row.is_acknowledged ? 'Acknowledged' : 'Pending'} />) : <>
            <EmptyState title="No acknowledgement data" body={period?.status === 'DRAFT' ? 'Publish the roster before collecting acknowledgements.' : 'No workers are listed for this roster.'} />
            <ScreenLink title="Open this pharmacy’s roster" onPress={openInspectionRoster} />
          </>}
        </Section>
      </ParityPage>
    );
  }
  if (screen === 'validate') {
    const errors = asArray<any>(validation?.errors);
    const warnings = asArray<any>(validation?.warnings);
    return (
      <ParityPage title={titles[screen]} subtitle="Pre-publish safety and coverage validation." loading={loading} error={error} onRetry={load}>
        <InfoNote title="Revision">{`${pharmacyName || period?.pharmacy_name || 'Pharmacy'} · week of ${weekStart} · ${period?.status || 'DRAFT'}`}</InfoNote>
        <Button mode="contained" loading={busy} disabled={busy || loading || period?.status === 'ARCHIVED'} onPress={() => void runValidation()}>Run validation</Button>
        {validation ? <>
          <MetricGrid items={[{label:'Errors',value:errors.length,tone:errors.length?'danger':'success'},{label:'Warnings',value:warnings.length,tone:warnings.length?'warning':'success'}]} />
          <Section title="Results">
            {errors.map((row:any,index:number)=><DataRow key={'e'+index} title={row.message || row.code || 'Validation error'} status="Error" />)}
            {warnings.map((row:any,index:number)=><DataRow key={'w'+index} title={row.message || row.code || 'Validation warning'} status="Warning" />)}
            {!errors.length && !warnings.length ? <InfoNote title="Ready to publish" tone="success">No blocking validation issues were returned.</InfoNote> : null}
          </Section>
        </> : null}
      </ParityPage>
    );
  }
  if (screen === 'publish') {
    const publish = async () => {
      if (!reviewIsCurrent || !validation || validation.errors.length ||
          validation.warnings.some((warning) => !warningAcknowledgements.includes(warning.warning_key))) {
        setError('Review the current roster revision and acknowledge its warnings before publishing.');
        return;
      }
      const ticket = requestScope.begin('action');
      if (!ticket.isCurrent()) return;
      setBusy(true);
      setError('');
      try {
        const attempt = prepareRosterPublication(
          periodId, validation.draft_revision, warningAcknowledgements,
          () => idempotencyKey('roster-publication'), publicationAttempt.current,
        );
        publicationAttempt.current = attempt;
        await ticket.run(() => roster.publish(attempt.command));
        await load();
      } catch (e) {
        if (ticket.isCurrent()) setError(errorMessage(e, 'Unable to publish roster. Refresh and review if the revision changed.'));
      } finally { if (ticket.isCurrent()) setBusy(false); }
    };
    const unpublish = async () => {
      if (!periodId) return;
      const ticket = requestScope.begin('action');
      if (!ticket.isCurrent()) return;
      setBusy(true); setError('');
      try { await ticket.run(() => roster.unpublish({ period_id: periodId })); await load(); }
      catch(e){ if (ticket.isCurrent()) setError(errorMessage(e)); }
      finally { if (ticket.isCurrent()) setBusy(false); }
    };
    const ready = reviewIsCurrent && validation && !validation.errors.length &&
      validation.warnings.every((warning) => warningAcknowledgements.includes(warning.warning_key));
    const reflowMetrics = width < 360 || fontScale >= 1.3;
    return (
      <ParityPage title={titles[screen]} subtitle="Publish exactly the roster revision you reviewed." loading={loading} error={error} onRetry={load}>
        <MetricGrid reflowText={reflowMetrics} minItemWidth={reflowMetrics ? 134 : undefined} items={[{label:'Status',value:period?.status || 'DRAFT'},{label:'Assignments',value:period?.total_assignments ?? assignments.length},{label:'Vacancies',value:vacant.length,tone:vacant.length?'warning':'success'}]} />
        <InfoNote title="Reviewed publication">Review this revision first. A changed roster or warning requires a new review; a lost-response retry reuses the same operation ID.</InfoNote>
        <InfoNote title="Whole-week publication">Unpublishing the week hides every shift for editing. Publishing the draft week restores all its shifts, including individually unpublished shifts. To change only one worker's shift, use that shift's unpublish action while the week stays published.</InfoNote>
        <ActionButtons>
          {period?.status === 'PUBLISHED'
            ? <Button mode="outlined" loading={busy} disabled={busy || loading} onPress={() => void unpublish()}>Unpublish whole week</Button>
            : <>
              <Button mode="outlined" loading={busy} disabled={busy || loading || period?.status === 'ARCHIVED'} onPress={() => void runValidation()}>Review current revision</Button>
              <Button mode="contained" disabled={busy || loading || !ready} onPress={() => void publish()}>Publish reviewed revision</Button>
            </>}
        </ActionButtons>
        {reviewIsCurrent && validation ? <Section title={`Revision ${validation.draft_revision} review`}>
          {validation.errors.map((row, index) => <DataRow key={`error-${index}`} title={String(row.message || row.type || 'Validation error')} status="Error" />)}
          {validation.warnings.map((warning) => <Checkbox.Item
            key={warning.warning_key}
            label={String(warning.message || warning.type || 'Roster warning')}
            status={warningAcknowledgements.includes(warning.warning_key) ? 'checked' : 'unchecked'}
            disabled={busy}
            onPress={() => setWarningAcknowledgements((keys) => keys.includes(warning.warning_key)
              ? keys.filter((key) => key !== warning.warning_key) : [...keys, warning.warning_key])}
          />)}
          {!validation.errors.length && !validation.warnings.length ? <InfoNote title="Review passed" tone="success">No blocking errors or warnings were found for this revision.</InfoNote> : null}
        </Section> : null}
      </ParityPage>
    );
  }

  const reflowRosterCalendar = screen === 'calendar' && (width < 360 || fontScale >= 1.3);
  const reflowRosterMetrics = screen === 'workspace' || reflowRosterCalendar || (screen === 'staff' && (width < 360 || fontScale >= 1.3));
  const grouped = screen === 'staff'
    ? Object.values(assignments.reduce((acc:any,row:any)=>{const key=String(row.user_id || row.user?.id || row.worker_id || 'vacant');(acc[key] ||= {label:row.worker_name || row.user_name || row.user?.name || 'Vacant',rows:[]}).rows.push(row);return acc;},{}))
    : [];

  return (
    <ParityPage title={titles[screen]} subtitle={screen === 'workspace' ? 'Plan, validate and publish weekly pharmacy coverage.' : screen === 'calendar' ? 'Week-at-a-glance shift coverage.' : 'Staff-centred roster allocation.'} loading={loading} error={error} onRetry={load} onRefresh={busy ? undefined : () => {setRefreshing(true);void load();}} refreshing={refreshing} right={(screen === 'workspace' || screen === 'calendar') && loading ? undefined : <IconButton icon="plus" accessibilityLabel="Add roster shift" onPress={() => router.push({ pathname: '/manager/roster/shift-editor', params: { pharmacyId: String(pharmacyId), weekStart } })} />}>
      <View style={{ flexDirection:'row', gap:8, alignItems:'center' }}>
        <DatePickerInput
          locale="en-AU"
          label="Week starting"
          value={dateFromIso(weekStart)}
          onChange={(date) => {
            if (!date || slotMutation.current) return;
            const nextWeek = startOfWeek(date);
            if (screen === 'staff' || screen === 'calendar') router.setParams({ weekStart: nextWeek });
            else setWeekStart(nextWeek);
          }}
          inputMode="start"
        />
      </View>
      <MetricGrid reflowText={reflowRosterMetrics} minItemWidth={reflowRosterMetrics ? 134 : undefined} items={[
        { label:'Status',value:period?.status || 'DRAFT' },
        { label:'Assignments',value:period?.total_assignments ?? assignments.length },
        { label:'Vacancies',value:vacant.length,tone:vacant.length?'warning':'success' },
      ]} />
      {coverNotice ? <InfoNote title="Roster update" tone="success">{coverNotice}</InfoNote> : null}
      {publicationNotice ? <View accessibilityLiveRegion="polite"><InfoNote title="Shift status">{publicationNotice}</InfoNote></View> : null}
      {!!period?.removed_member_work?.length && <Section title="Review work for members who have left">
        <Text>These assignments were retained when membership access ended. Review them and open cover where needed.</Text>
        <MemberWorkReview rows={period.removed_member_work} onSaved={load} />
      </Section>}
      {screen === 'staff' ? <Section title="Staff allocation">
        {(grouped as any[]).length ? (grouped as any[]).map((group:any,index:number)=><Card key={index} mode="outlined"><Card.Content style={{gap:8}}><Text variant="titleSmall">{group.label}</Text>{group.rows.map((row:any,i:number)=><View key={i} style={{gap:4}}><Text variant="bodySmall" style={{color:palette.muted}}>{slotSummary(row)} · {replaceUnderscore(row.role || row.role_needed || '')}</Text>{renderShiftActions(row)}</View>)}</Card.Content></Card>) : <EmptyState title="No assignments" body="Create roster shifts or assign workers to this week." />}
      </Section> : <Section title={screen === 'calendar' ? 'Week schedule' : 'Roster assignments'}>
        {assignments.length ? assignments.map((row:any,index:number)=><View key={row.assignment_id || row.id || index} style={{gap:4}}><DataRow title={row.worker_name || row.user_name || row.user?.name || 'Assigned worker'} subtitle={`${slotSummary(row)} · ${replaceUnderscore(row.role || row.role_needed || row.shift?.role_needed || '')}`} wrapText={reflowRosterCalendar} statusBelow={reflowRosterCalendar} status={row.cover_released_at ? "Original retained" : publicationIsUncertain(row) ? undefined : isRowUnpublished(row) ? "Unpublished" : "Assigned"} />{renderShiftActions(row)}</View>) : vacant.length ? null : <EmptyState title="No assignments" body="This roster week has no assigned shifts yet." />}
        {vacant.map((row:any,index:number)=><View key={'vacant'+(row.id||index)} style={{gap:4}}><DataRow title={replaceUnderscore(row.role || row.role_needed || 'Open role')} subtitle={slotSummary(row)} wrapText={reflowRosterCalendar} statusBelow={reflowRosterCalendar} status={publicationIsUncertain(row) ? undefined : isRowUnpublished(row) ? "Unpublished" : "Vacant"} />{renderShiftActions(row)}</View>)}
      </Section>}
      {screen === 'workspace' ? <Section title="Roster tools">
        <ScreenLink title="Roster operations" subtitle="Manage existing assignments, open shifts and legacy cover requests." onPress={() => router.push('/manager/roster/operations' as any)} />
        <ScreenLink title="Calendar" subtitle="Week-by-week schedule." onPress={() => router.push({ pathname: '/manager/roster/calendar', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="By staff" subtitle="Review allocations by worker." onPress={() => router.push({ pathname: '/manager/roster/staff', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="Coverage requirements" subtitle="Minimum role coverage by weekday." onPress={() => router.push('/manager/roster/coverage' as any)} />
        <ScreenLink title="Validate revision" subtitle="Check blockers before publish." onPress={() => router.push({ pathname: '/manager/roster/validate', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="Publish revision" subtitle="Atomic server-side publish." onPress={() => router.push({ pathname: '/manager/roster/publish', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="Acknowledgements" subtitle="Track worker acknowledgement." onPress={() => router.push('/manager/roster/acknowledgements' as any)} />
        <ScreenLink title="Copy week" subtitle="Copy shifts and assignments safely." onPress={() => router.push({ pathname: '/manager/roster/copy-week', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="Templates" subtitle="Save and apply reusable rosters." onPress={() => router.push({ pathname: '/manager/roster/templates', params: { pharmacyId: String(pharmacyId), weekStart } })} />
        <ScreenLink title="Swap & cover approvals" subtitle="Review worker change requests." onPress={() => router.push({ pathname: '/manager/roster/approvals', params: { pharmacyId: String(pharmacyId) } })} />
        <ScreenLink title="Roster audit" subtitle="Review immutable manager actions." onPress={() => router.push('/manager/roster/audit' as any)} />
      </Section> : null}
    </ParityPage>
  );
}

function ShiftEditor({ pharmacyId, pharmacyName, weekStart, period, ensurePeriod, onSaved }: { pharmacyId:number; pharmacyName?:string|null; weekStart:string; period:any; ensurePeriod:()=>Promise<any>; onSaved:()=>Promise<void> }) {
  const router=useRouter();
  const editParams=useLocalSearchParams<{ mode?:string; shiftId?:string; slotId?:string; date?:string; startTime?:string; endTime?:string; role?:string; userId?:string; plannedBreaks?:string; plannedBreakMinutes?:string }>();
  const editing=editParams.mode === 'edit' && Number(editParams.shiftId || 0) > 0 && Number(editParams.slotId || 0) > 0;
  const [date,setDate]=useState(editing && editParams.date ? String(editParams.date) : weekStart);
  const [start,setStart]=useState(editing && editParams.startTime ? String(editParams.startTime).slice(0,5) : '09:00');
  const [end,setEnd]=useState(editing && editParams.endTime ? String(editParams.endTime).slice(0,5) : '17:00');
  const [role,setRole]=useState(editing && editParams.role ? String(editParams.role) : 'PHARMACIST');
  const [plannedBreaks,setPlannedBreaks]=useState<PlannedRosterBreakApi[]>(()=>{
    try { const rows=JSON.parse(String(editParams.plannedBreaks ?? '[]'));
      return Array.isArray(rows) && rows.every(row=>row && typeof row.start_time==='string'
        && ((row.kind==='PAID' && row.minutes===10)||(row.kind==='UNPAID' && row.minutes===30)))
        ? rows.map(({kind,minutes,start_time})=>({kind,minutes,start_time})) : [];
    } catch { return []; }
  });
  const [breaksEdited,setBreaksEdited]=useState(false);
  const [userId,setUserId]=useState<number|null>(() => {
    const parsed = Number(editParams.userId || 0);
    return editing && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  });
  const [eligibleMembers,setEligibleMembers]=useState<RosterPharmacyMember[]>([]);
  const [membersLoading,setMembersLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  useEffect(() => {
    let active = true;
    setMembersLoading(true);
    fetchRosterOwnerMembersService(pharmacyId, role)
      .then((rows) => {
        if (active) {
          setEligibleMembers(
            asArray<RosterPharmacyMember>(rows).filter((member) =>
              isRosterMemberEligibleForRole(member, role),
            ),
          );
        }
      })
      .catch((e) => {
        if (active) {
          setEligibleMembers([]);
          setError(errorMessage(e, 'Unable to load eligible pharmacy members.'));
        }
      })
      .finally(() => {
        if (active) setMembersLoading(false);
      });
    return () => { active = false; };
  }, [pharmacyId, role]);

  const save=async()=>{
    setBusy(true);setError('');
    try{
      if (editing) {
        await updateRosterShiftService(Number(editParams.shiftId), {
          role_needed: role,
          slots: [{
            id: Number(editParams.slotId),
            date,
            start_time: start,
            end_time: end,
            ...(breaksEdited ? { planned_breaks: plannedBreaks.map(({kind,minutes,start_time})=>({kind,minutes,start_time})),
              planned_break_minutes: plannedBreaks.filter(row=>row.kind==='UNPAID').reduce((sum,row)=>sum+row.minutes,0) } : {}),
          }],
          user_id: userId,
        });
      } else {
        const p=period?.period_id ? period : await ensurePeriod();
        await roster.bulkEdit(Number(p.period_id || p.id), [{action:'create_shift',date,start_time:start,end_time:end,role,planned_breaks:plannedBreaks.map(({kind,minutes,start_time})=>({kind,minutes,start_time})),...(userId?{user_id:userId}:{})}]);
      }
      await onSaved();
      router.replace({ pathname: '/manager/roster', params: { pharmacyId: String(pharmacyId) } } as any);
    }catch(e){setError(errorMessage(e, editing ? 'Unable to update roster shift.' : 'Unable to create roster shift.'));}finally{setBusy(false);}
  };
  return <ParityPage title={editing ? "Edit roster shift" : "Add roster shift"} subtitle={editing ? "Update this individually unpublished shift. It stays hidden until you explicitly republish it." : "Create a draft roster slot and optionally assign an eligible pharmacy team member."} error={error}>
    <InfoNote title={pharmacyName || `Pharmacy #${pharmacyId}`}>Roster changes are transactional and server validated before publication.</InfoNote>
    <Section title="Shift details">
      <DatePickerInput
        locale="en-AU"
        label="Shift date"
        value={dateFromIso(date)}
        onChange={(next) => next && setDate(isoDate(next))}
        inputMode="start"
      />
      <View style={{flexDirection:'row',gap:10}}>
        <View style={{flex:1}}><Field label="Start (HH:MM)" value={start} onChangeText={setStart} /></View>
        <View style={{flex:1}}><Field label="End (HH:MM)" value={end} onChangeText={setEnd} /></View>
      </View>
      <ChoiceChips value={role} onChange={(value)=>{setRole(value);setUserId(null);}} options={[{value:'PHARMACIST',label:'Pharmacist'},{value:'INTERN',label:'Intern'},{value:'TECHNICIAN',label:'Technician'},{value:'ASSISTANT',label:'Assistant'},{value:'STUDENT',label:'Student'}]} />
    </Section>
    <PlannedBreakEditor value={plannedBreaks} onChange={(rows)=>{setPlannedBreaks(rows);setBreaksEdited(true);}} disabled={busy} legacyUnpaidMinutes={Number(editParams.plannedBreakMinutes || 0)} />
    <Section title="Assignment" description="Leave unassigned to create a vacant roster slot, or choose an eligible worker.">
      <Chip selected={userId===null} onPress={()=>setUserId(null)}>Leave vacant</Chip>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
        {eligibleMembers.map((member)=>{
          const id=rosterMemberUserId(member);
          return <Chip key={member.id || id} selected={userId===id} onPress={()=>setUserId(id)}>{rosterMemberLabel(member)}</Chip>;
        })}
      </View>
      {membersLoading?<BrandLoader size={24} accessibilityLabel="Loading eligible members…" />:null}
      {!membersLoading&&!eligibleMembers.length?<Text variant="bodySmall" style={{color:palette.muted}}>No eligible active members were returned for this role.</Text>:null}
    </Section>
    <Button mode="contained" loading={busy} disabled={busy||!date||!start||!end} onPress={()=>void save()}>{editing ? 'Save shift changes' : 'Create draft shift'}</Button>
  </ParityPage>;
}

function CoverageScreen({pharmacyId,rows,loading,error,onReload}:{pharmacyId:number;rows:any[];loading:boolean;error:string;onReload:()=>Promise<void>}) {
  const [weekday,setWeekday]=useState('0'),[start,setStart]=useState('09:00'),[end,setEnd]=useState('17:00'),[role,setRole]=useState('PHARMACIST'),[minimum,setMinimum]=useState('1'),[busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  const create=async()=>{setBusy(true);setLocalError('');try{await workforce.createCoverageRequirement({pharmacy_id:pharmacyId,weekday:toNumber(weekday),start_time:start,end_time:end,role,minimum_staff:toNumber(minimum,1),active:true});await onReload();}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  const remove=async(id:number)=>{setBusy(true);try{await workforce.deleteCoverageRequirement(id);await onReload();}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title="Coverage requirements" subtitle="Minimum pharmacy role coverage used by roster validation." loading={loading} error={error||localError}>
    <Section title="Current rules">{rows.length?rows.map((row:any)=><DataRow key={row.id} title={replaceUnderscore(row.role)} subtitle={`Day ${Number(row.weekday)+1} · ${row.start_time}–${row.end_time} · minimum ${row.minimum_staff}`} right={<IconButton icon="delete-outline" disabled={busy} onPress={()=>void remove(Number(row.id))} />} />):<EmptyState title="No coverage rules" body="Add minimum staffing rules for the selected pharmacy." />}</Section>
    <Section title="Add requirement">
      <Field label="Weekday (0 Monday – 6 Sunday)" value={weekday} keyboardType="numeric" onChangeText={setWeekday} />
      <Field label="Start time" value={start} onChangeText={setStart} /><Field label="End time" value={end} onChangeText={setEnd} />
      <ChoiceChips value={role} onChange={setRole} options={[{value:'PHARMACIST',label:'Pharmacist'},{value:'INTERN',label:'Intern'},{value:'TECHNICIAN',label:'Technician'},{value:'ASSISTANT',label:'Assistant'}]} />
      <Field label="Minimum staff" value={minimum} keyboardType="numeric" onChangeText={setMinimum} />
      <Button mode="contained" loading={busy} onPress={()=>void create()}>Add rule</Button>
    </Section>
  </ParityPage>;
}

function CopyWeek({pharmacyName,period,weekStart,setWeekStart,loading,error,onReload}:{pharmacyName?:string;period:any;weekStart:string;setWeekStart:(v:string)=>void;loading:boolean;error:string;onReload:()=>Promise<void>}) {
  const [target,setTarget]=useState(''),[include,setInclude]=useState(true),[overwrite,setOverwrite]=useState(false),[busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  const copy=async()=>{const id=Number(period?.period_id||period?.id||0);if(!id)return;setBusy(true);setLocalError('');try{await roster.copyWeek({source_period_id:id,target_week_start:target,include_assignments:include,overwrite});setWeekStart(target);await onReload();}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title="Copy week" subtitle="Copy shifts into a new draft week with explicit overwrite controls." loading={loading} error={error||localError}>
    <InfoNote title="Source week">{[pharmacyName, weekStart, period?.period_id ? period.status : 'No saved roster'].filter(Boolean).join(' · ')}</InfoNote>
    <DatePickerInput
      locale="en-AU"
      label="Target week start"
      value={dateFromIso(target)}
      onChange={(date) => date && setTarget(startOfWeek(date))}
      inputMode="start"
    />
    <View style={{flexDirection:'row',alignItems:'center'}}><Checkbox status={include?'checked':'unchecked'} onPress={()=>setInclude(!include)} /><Text>Include assignments</Text></View>
    <View style={{flexDirection:'row',alignItems:'center'}}><Checkbox status={overwrite?'checked':'unchecked'} onPress={()=>setOverwrite(!overwrite)} /><Text>Overwrite existing target draft</Text></View>
    <Button mode="contained" loading={busy} disabled={!target||busy||!period?.period_id} onPress={()=>void copy()}>Copy roster week</Button>
  </ParityPage>;
}

function TemplatesScreen({pharmacyId,period,rows,loading,error,onReload}:{pharmacyId:number;period:any;rows:any[];loading:boolean;error:string;onReload:()=>Promise<void>}) {
  const [name,setName]=useState(''),[target,setTarget]=useState(''),[busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  const save=async()=>{if(!name.trim())return;setBusy(true);setLocalError('');try{await roster.createTemplate({name:name.trim(),pharmacy_id:pharmacyId,...(period?.period_id?{from_period_id:Number(period.period_id)}:{template_data:[]}),include_users:true});setName('');await onReload();}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  const apply=async(id:number)=>{if(!target)return;setBusy(true);setLocalError('');try{await roster.applyTemplate({template_id:id,target_week_start:target,include_assignments:true,overwrite:false});}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title="Roster templates" subtitle="Save reusable weekly patterns and apply them into draft periods." loading={loading} error={error||localError}>
    <Section title="Templates">{rows.length?rows.map((row:any)=><DataRow key={row.id} title={row.name} subtitle={`${row.total_slots||0} slots · updated ${dateLabel(row.updated_at||row.created_at)}`} right={<Button compact disabled={!target||busy} onPress={()=>void apply(Number(row.id))}>Apply</Button>} />):<EmptyState title="No templates" body="Save the current roster as a reusable template." />}</Section>
    <Section title="Save current week"><Field label="Template name" value={name} onChangeText={setName} /><Button mode="outlined" loading={busy} disabled={!name.trim()||busy||!period?.period_id} onPress={()=>void save()}>Save template</Button></Section>
    <Section title="Apply target">
      <DatePickerInput
        locale="en-AU"
        label="Target week start"
        value={dateFromIso(target)}
        onChange={(date) => date && setTarget(startOfWeek(date))}
        inputMode="start"
      />
    </Section>
  </ParityPage>;
}

function ApprovalsScreen({pharmacyId,rows,loading,error,onReload}:{pharmacyId:number;rows:WorkerShiftRequest[];loading:boolean;error:string;onReload:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  const [releaseId,setReleaseId]=useState<number|null>(null);
  const action=async(row:WorkerShiftRequest,kind:'release'|'reject')=>{
    setBusy(true);setLocalError('');
    try{
      if(kind==='release') await roster.releaseWorker(Number(row.id));
      else await roster.rejectRequest(Number(row.id),'Rejected from mobile manager review');
      setReleaseId(null);await onReload();
    }catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}
  };
  return <ParityPage title="Swap & cover approvals" subtitle="Review pending worker requests and accepted team cover." loading={loading} error={error||localError}>
    <TeamCover pharmacyId={pharmacyId} onChanged={()=>void onReload()} />
    <Section title="Release or reject a request" description="Releasing opens a linked vacancy on the same shift and keeps the original assignment history. Outside cover still uses the posted offer and payment workflow.">
      {rows.length?rows.map(row=><Card key={row.id} mode="outlined"><Card.Content style={{gap:10}}>
        <Text variant="titleSmall">{row.requesterName||'Worker request'}</Text>
        <Text>{[row.slotDate,row.startTime&&row.endTime?(row.startTime+'–'+row.endTime):'',replaceUnderscore(row.role||'')].filter(Boolean).join(' · ')}</Text>
        <Text>{row.note||'Roster change request'}</Text>
        {releaseId===Number(row.id)?<InfoNote title="Confirm release"><Text>Release this worker and open the same occurrence for cover? Unpublish the shift or week first if it is published, then republish the change.</Text><Button disabled={busy} onPress={()=>setReleaseId(null)}>Keep assigned</Button><Button disabled={busy} onPress={()=>void action(row,'release')}>Confirm release</Button></InfoNote>:<Button disabled={busy} onPress={()=>setReleaseId(Number(row.id))}>Review release</Button>}
        <Button disabled={busy} onPress={()=>void action(row,'reject')}>Reject request</Button>
      </Card.Content></Card>):<EmptyState title="No pending requests" body="Worker requests will appear here." />}
    </Section>
  </ParityPage>;
}
