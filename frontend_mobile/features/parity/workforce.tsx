import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Button, Card, Checkbox, Chip, IconButton, Switch, Text } from 'react-native-paper';
import { GuardedDatePickerInput as DatePickerInput } from '@/components/security/GuardedModal';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { workforce, type WorkforceEmploymentEngagement, type WorkforceTimesheetPeriod } from '@chemisttasker/shared-core';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { colors, font, radius, space, touch } from '@/constants/tokens';
import { ContentState } from '@/components/ui';
import { getRoleHome } from '@/utils/mobilePersona';
import { ActionButtons, ChoiceChips, DataRow, EmptyState, Field, InfoNote, MetricGrid, ParityPage, PharmacyRequired, ScreenLink, Section, palette } from './ParityUI';
import { dateFromIso, errorMessage, isoDate, money, replaceUnderscore, toNumber } from './utils';

type WorkforceScreen =
  | 'engagements'
  | 'engagement-detail'
  | 'engagement-new'
  | 'award-preview'
  | 'rates'
  | 'history'
  | 'payroll-configuration'
  | 'work-settings'
  | 'payroll-export';


const titleFor: Record<WorkforceScreen, string> = {
  engagements: 'Employment engagements',
  'engagement-detail': 'Engagement detail',
  'engagement-new': 'Create engagement',
  'award-preview': 'Award preview',
  rates: 'Agreed rates',
  history: 'Rate history',
  'payroll-configuration': 'Payroll configuration',
  'work-settings': 'Work settings',
  'payroll-export': 'Payroll-ready export',
};

const subtitleFor: Record<WorkforceScreen, string> = {
  engagements: 'Durable employment relationships, classifications and payment basis.',
  'engagement-detail': 'Review the dated employment terms and current status.',
  'engagement-new': 'Create a dated employment engagement without rewriting prior payroll history.',
  'award-preview': 'Preview current Award classification and rate guidance before saving.',
  rates: 'Review agreed weekday, weekend and penalty rates.',
  history: 'See when this worker’s employment terms and pay rates changed.',
  'payroll-configuration': 'Choose whether ChemistTasker payroll preparation is enabled for this pharmacy.',
  'work-settings': 'Maintain contracted hours and worker settings used by workforce calculations.',
  'payroll-export': 'Export frozen payroll time from a reviewed and locked period.',
};

const ratePairs = (row: any) => [
  ['Weekday', row?.rate_weekday],
  ['Saturday', row?.rate_saturday],
  ['Sunday', row?.rate_sunday],
  ['Public holiday', row?.rate_public_holiday],
  ['Early morning', row?.rate_early_morning],
  ['Late night', row?.rate_late_night],
].filter(([, value]) => value != null && value !== '');

const engagementStatus = (row: any) => {
  const today = isoDate();
  const start = String(row?.effective_from || '');
  const end = String(row?.effective_to || '');
  if (start && start > today) return 'Future';
  if (end && end < today) return 'Historical';
  return 'Current';
};

const nextIsoDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

type WorkforceReadIssue = 'retry' | 'denied' | 'gone' | 'sign-in';
type ScopedWorkforceRead = { scope: string; issue?: WorkforceReadIssue };

const confirmedEngagements = (rows: WorkforceEmploymentEngagement[], pharmacyId: number) => Array.isArray(rows)
  && rows.every(row => row && row.pharmacy_id === pharmacyId
    && Number.isSafeInteger(row.membership_id) && row.membership_id > 0
    && typeof row.public_id === 'string' && row.public_id.length > 0);

type HistoryRead =
  | { scope: string; rows: WorkforceEmploymentEngagement[] }
  | { scope: string; issue: 'retry' | 'denied' | 'gone' | 'sign-in' };

function usePharmacy() {
  const workspace = useWorkspace();
  const router = useRouter();
  const params = useLocalSearchParams<{ pharmacy_id?: string }>();
  const requested = typeof params.pharmacy_id === 'string' && /^[1-9]\d*$/.test(params.pharmacy_id)
    && Number.isSafeInteger(Number(params.pharmacy_id)) ? Number(params.pharmacy_id) : null;
  // An explicit link keeps its pharmacy even when the workspace has another
  // selection. Every private workforce request rechecks current manager scope.
  const pharmacyId = params.pharmacy_id == null ? workspace.selectedPharmacyId : requested;
  return {
    pharmacyId,
    pharmacyName: pharmacyId === workspace.selectedPharmacyId ? workspace.selectedPharmacyName : `Pharmacy #${pharmacyId}`,
    missing: !pharmacyId,
    missingView: <PharmacyRequired onOpen={() => router.push('/owner/dashboard' as any)} />,
  };
}

export function WorkforceParityScreen({ screen }: { screen: WorkforceScreen }) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const { hasCapability, user } = useAuth();
  const params = useLocalSearchParams<{ id?: string; membershipId?: string; supersedes?: string; edit?: string }>();
  const { pharmacyId, pharmacyName, missing, missingView } = usePharmacy();
  const employmentPath = (path: string) => `${path}${path.includes('?') ? '&' : '?'}pharmacy_id=${pharmacyId}` as any;
  const shareGeneration = useRef(0);
  const shareScope = `${user?.id ?? 'signed-out'}:${pharmacyId ?? 'none'}`;
  const historyScope = screen === 'history' && user && pharmacyId
    ? JSON.stringify([shareScope, getSessionGeneration(), params.id]) : null;
  const engagementEntry = screen === 'engagement-detail' || screen === 'rates';
  const engagementId = engagementEntry && typeof params.id === 'string' && /^[A-Za-z0-9_-]+$/.test(params.id)
    ? params.id : null;
  const setupEntry = screen === 'award-preview' || (screen === 'engagement-new' && !params.edit && !params.supersedes);
  const scopedSettings = screen === 'engagements' || screen === 'work-settings'
    || screen === 'payroll-configuration' || screen === 'payroll-export' || engagementEntry || setupEntry;
  const settingsScope = scopedSettings && user && pharmacyId && (!engagementEntry || engagementId)
    ? JSON.stringify([shareScope, getSessionGeneration(), screen, engagementId, setupEntry ? params.membershipId : null]) : null;
  const settingsScopeRef = useRef(settingsScope);
  settingsScopeRef.current = settingsScope;
  const historyScopeRef = useRef(historyScope);
  historyScopeRef.current = historyScope;
  const shareScopeRef = useRef(shareScope);
  shareScopeRef.current = shareScope;
  useEffect(() => () => { shareGeneration.current += 1; }, [user?.id, pharmacyId]);
  const canReviewLeave = Boolean(pharmacyId && hasCapability('MANAGE_ROSTER', pharmacyId));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [engagements, setEngagements] = useState<any[]>([]);
  const [historyRead, setHistoryRead] = useState<HistoryRead | null>(null);
  const [settingsRead, setSettingsRead] = useState<ScopedWorkforceRead | null>(null);
  const [staff, setStaff] = useState<any[]>([]);
  const [payroll, setPayroll] = useState<any>(null);
  const [periods, setPeriods] = useState<WorkforceTimesheetPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null);
  const exportPeriodRef = useRef(selectedPeriodId);
  exportPeriodRef.current = selectedPeriodId;
  const [busy, setBusy] = useState(false);
  const loadGeneration = useRef(0);
  useEffect(() => () => { loadGeneration.current += 1; }, []);
  useEffect(() => {
    setPeriods([]); setSelectedPeriodId(null); setBusy(false);
    setEngagements([]); setStaff([]); setPayroll(null); setError(''); setLoading(true);
  }, [shareScope]);

  const load = useCallback(async () => {
    const request = ++loadGeneration.current, session = getSessionGeneration();
    const current = () => shareScopeRef.current === shareScope && historyScopeRef.current === historyScope
      && settingsScopeRef.current === settingsScope
      && request === loadGeneration.current && session === getSessionGeneration();
    if (!pharmacyId || !user || (engagementEntry && !engagementId)) {
      setLoading(false);
      return;
    }
    if (historyScope) setHistoryRead(null);
    if (settingsScope) setSettingsRead(null);
    setError('');
    try {
      if (screen === 'payroll-configuration') {
        const result = await workforce.getPayrollConfiguration(pharmacyId);
        if (!current()) return;
        if (result?.pharmacy_id !== pharmacyId || typeof result.use_chemisttasker_payroll !== 'boolean') {
          throw new Error('Unconfirmed payroll configuration');
        }
        setPayroll(result);
      } else if (screen === 'work-settings') {
        const rows = await workforce.listWorkSettings(pharmacyId);
        if (!current()) return;
        if (!Array.isArray(rows) || rows.some(row => !row || !Number.isSafeInteger(row.membership_id) || row.membership_id <= 0)) {
          throw new Error('Unconfirmed contracted hours');
        }
        setStaff(rows);
      } else if (screen === 'engagement-new' || screen === 'award-preview') {
        const [workRows, engagementRows] = await Promise.all([
          workforce.listWorkSettings(pharmacyId),
          workforce.listEmploymentEngagements(pharmacyId),
        ]);
        if (!current()) return;
        if (setupEntry && (!Array.isArray(workRows) || workRows.some(row => !row
          || !Number.isSafeInteger(row.membership_id) || row.membership_id <= 0
          || typeof row.employment_engagement_eligible !== 'boolean'
          || !Array.isArray(row.award_classification_options)
          || row.award_classification_options.some(option => !option || typeof option.value !== 'string' || typeof option.label !== 'string'))
          || !confirmedEngagements(engagementRows, pharmacyId))) {
          throw new Error('Unconfirmed employment setup');
        }
        setStaff(Array.isArray(workRows) ? workRows : []);
        setEngagements(Array.isArray(engagementRows) ? engagementRows : []);
      } else if (screen === 'payroll-export') {
        const result = await workforce.listTimesheetPeriods(pharmacyId);
        if (!current()) return;
        if (!Array.isArray(result) || result.some(row => !row || !Number.isSafeInteger(row.id) || row.id <= 0
          || row.pharmacy_id !== pharmacyId || !['OPEN', 'REVIEW', 'APPROVED', 'LOCKED'].includes(row.status)
          || typeof row.start_date !== 'string' || typeof row.end_date !== 'string')) {
          throw new Error('Unconfirmed payroll periods');
        }
        setPeriods(result);
        setSelectedPeriodId(previous => result.some(row => row.id === previous) ? previous : result[0]?.id ?? null);
      } else {
        const rows = await workforce.listEmploymentEngagements(pharmacyId);
        if (!current()) return;
        if (historyScope) {
          if (!Array.isArray(rows)) throw new Error('The pharmacy did not return employment history.');
          if (rows.some((row) => row?.pharmacy_id !== pharmacyId)) {
            setHistoryRead({ scope: historyScope, issue: 'denied' });
          } else {
            setHistoryRead({ scope: historyScope, rows });
          }
        } else {
          if (settingsScope && !confirmedEngagements(rows, pharmacyId)) {
            throw new Error('Unconfirmed employment terms');
          }
          setEngagements(Array.isArray(rows) ? rows : []);
        }
      }
      if (settingsScope && current()) setSettingsRead({ scope: settingsScope });
    } catch (e) {
      if (current()) {
        if (historyScope) {
          const status = (e as { status?: number } | null)?.status;
          setHistoryRead({ scope: historyScope, issue: status === 401 ? 'sign-in'
            : status === 403 ? 'denied' : status === 404 || status === 410 ? 'gone' : 'retry' });
        } else if (settingsScope) {
          const status = (e as { status?: number } | null)?.status;
          setSettingsRead({ scope: settingsScope, issue: status === 401 ? 'sign-in' : status === 403 ? 'denied'
            : status === 404 || status === 410 ? 'gone' : 'retry' });
        } else setError(errorMessage(e, 'Unable to load workforce data.'));
      }
    } finally {
      if (current()) { setLoading(false); setRefreshing(false); }
    }
  }, [pharmacyId, screen, shareScope, historyScope, settingsScope, engagementEntry, engagementId, setupEntry]);

  useEffect(() => { void load(); }, [load]);

  if (missing) {
    return <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]}>
      {scopedSettings ? <PharmacyRequired onOpen={() => router.replace('/workforce-settings')} /> : missingView}
    </ParityPage>;
  }

  const openEmploymentList = () => router.replace(employmentPath('/workforce/employment-engagements'));

  if (engagementEntry && user && !engagementId) {
    return <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]}>
      <ContentState kind="empty" title="Engagement link unavailable"
        description="Choose an engagement in the selected pharmacy’s employment list."
        actionLabel="Open employment list" onAction={openEmploymentList} />
    </ParityPage>;
  }

  if (scopedSettings) {
    const read = settingsRead?.scope === settingsScope ? settingsRead : null;
    const issue = settingsScope ? read?.issue : 'sign-in';
    if (!read || issue) return <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]} loading={Boolean(settingsScope && !read)}>
      {issue ? <ContentState
        kind={issue === 'retry' ? 'error' : 'forbidden'}
        title={engagementEntry ? (issue === 'retry' ? 'Employment terms not confirmed'
          : issue === 'gone' ? 'Engagement not found' : 'Employment terms are not available')
          : setupEntry ? (issue === 'retry' ? 'Eligible staff not confirmed'
            : issue === 'gone' ? 'Employment setup unavailable' : 'Employment setup is not available')
            : screen === 'payroll-export' ? (issue === 'retry' ? 'Payroll periods not confirmed' : 'Payroll periods are not available')
              : (issue === 'retry' ? 'Workforce settings not confirmed' : 'Workforce settings are not available')}
        description={engagementEntry ? (issue === 'retry' ? 'Try again to check these terms in the selected pharmacy.'
          : issue === 'gone' ? 'Check the selected pharmacy’s employment list.' : 'Return to choose a pharmacy or sign in to continue.')
          : setupEntry ? (issue === 'retry' ? 'Try again to check eligible staff for the selected pharmacy.'
            : issue === 'gone' ? 'Return to the selected pharmacy’s employment list.' : 'Return to choose a pharmacy or sign in to continue.')
            : screen === 'payroll-export' ? (issue === 'retry' ? 'Try again to check timesheet periods for this pharmacy. Nothing was exported.'
              : 'Return to your workspace or sign in to continue.')
              : (issue === 'retry' ? 'Try again to check the selected pharmacy. No settings have been changed.'
                : 'Return to choose a pharmacy or sign in to continue.')}
        actionLabel={issue === 'retry' ? 'Retry this pharmacy' : issue === 'gone' ? ((engagementEntry || setupEntry) ? 'Open employment list' : 'Open workforce settings')
          : issue === 'sign-in' ? 'Sign in' : 'Open your dashboard'}
        onAction={issue === 'retry' ? () => { void load(); } : issue === 'gone' && (engagementEntry || setupEntry)
          ? openEmploymentList : () => router.replace(issue === 'gone' ? '/workforce-settings' : issue === 'sign-in' ? '/login' : getRoleHome(user?.role))}
      /> : null}
    </ParityPage>;
  }

  if (setupEntry && !staff.some(row => row.employment_engagement_eligible)) {
    return <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]}>
      <ContentState kind="empty" title="No eligible staff"
        description="There are no eligible employees in the selected pharmacy."
        actionLabel="Open employment list" onAction={openEmploymentList} />
    </ParityPage>;
  }

  if (screen === 'engagement-new') {
    return <EngagementEditor key={setupEntry ? settingsScope : undefined} pharmacyId={pharmacyId!} pharmacyName={pharmacyName} staff={staff} engagements={engagements} loading={loading} error={error} onReload={load} />;
  }

  if (screen === 'award-preview') {
    return <AwardPreview key={settingsScope} staff={staff} loading={loading} error={error} />;
  }

  if (screen === 'payroll-configuration') {
    const enabled = Boolean(payroll?.use_chemisttasker_payroll);
    const update = async (next: boolean) => {
      if (!pharmacyId || busy) return;
      setBusy(true);
      setError('');
      try {
        setPayroll(await workforce.updatePayrollConfiguration({ pharmacy_id: pharmacyId, use_chemisttasker_payroll: next }));
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    };
    return (
      <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]} loading={loading} error={error} onRetry={load}>
        <Section title={payroll?.pharmacy_name || pharmacyName || 'Selected pharmacy'}>
          <Card mode="outlined">
            <Card.Content style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium">ChemistTasker payroll preparation</Text>
                  <Text variant="bodySmall" style={{ color: palette.muted }}>
                    {enabled ? 'Enabled for workforce calculations and payroll-ready workflows.' : 'Disabled. Timesheet and attendance records remain available.'}
                  </Text>
                </View>
                <Switch value={enabled} onValueChange={(next) => void update(next)} disabled={busy} />
              </View>
              <InfoNote title="Configuration boundary">
                This setting controls ChemistTasker payroll preparation. It does not send funds or replace your payroll processor.
              </InfoNote>
            </Card.Content>
          </Card>
        </Section>
      </ParityPage>
    );
  }

  if (screen === 'work-settings') {
    return <WorkSettingsScreen pharmacyName={pharmacyName} staff={staff} loading={loading} error={error} onReload={load} />;
  }

  if (screen === 'payroll-export') {
    const canExport = selectedPeriodId != null && periods.some(period => period.id === selectedPeriodId && period.status === 'LOCKED');
    const exportRows = async () => {
      if (!selectedPeriodId || !canExport || busy) return;
      setBusy(true);
      setError('');
      const generation = shareGeneration.current;
      const sessionGeneration = getSessionGeneration();
      const current = () => user?.id != null && shareScopeRef.current === shareScope && exportPeriodRef.current === selectedPeriodId && generation === shareGeneration.current && sessionGeneration === getSessionGeneration();
      let file: File | null = null;
      try {
        const document = await workforce.downloadPayrollCsv(selectedPeriodId);
        if (!current()) return;
        file = new File(Paths.cache, document.filename);
        file.create({ overwrite: true });
        await file.write(document.csv);
        if (!current()) return;
        const available = await Sharing.isAvailableAsync();
        if (!current()) return;
        if (!available) throw new Error('File sharing is unavailable on this device. Download the CSV from the web timesheets page.');
        await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Export payroll time' });
      } catch (e) {
        if (current()) setError(errorMessage(e, 'Unable to create payroll export.'));
      } finally {
        if (file) { try { file.delete(); } catch { /* best-effort cleanup */ } }
        if (current()) setBusy(false);
      }
    };
    return (
      <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]} loading={loading} error={error} onRetry={load}>
        <Section title="Timesheet period">
          {periods.length ? periods.map(period => (
            <DataRow
              key={period.id}
              title={`${period.start_date} – ${period.end_date}`}
              subtitle={replaceUnderscore(period.status)}
              status={selectedPeriodId === period.id ? 'Selected' : undefined}
              wrapText
              statusBelow={fontScale >= 1.4 || width <= 340}
              onPress={() => { if (!busy) setSelectedPeriodId(period.id); }}
            />
          )) : <EmptyState title="No timesheet periods" body="Open Timesheets and choose this pharmacy to review its periods."
            actionLabel="Open timesheets" onAction={() => router.replace('/workforce-timesheets')} />}
        </Section>
        <InfoNote title="Export rule">Lock the reviewed period first. The CSV contains frozen payroll assignment time and its audit reference. Contractor invoices and timesheet-only work are excluded. Pay, tax and leave entitlements remain with your payroll processor.</InfoNote>
        <Button mode="contained" icon="download" loading={busy} disabled={!canExport || busy} onPress={() => void exportRows()}>
          Export CSV
        </Button>
      </ParityPage>
    );
  }

  const target = engagementId
    ? engagements.find((row: WorkforceEmploymentEngagement) => row.public_id === engagementId)
    : null;
  const targetStatus = target ? engagementStatus(target) : null;
  const currentForTargetMembership = target
    ? engagements.find(
        (row: any) =>
          Number(row.membership_id) === Number(target.membership_id)
          && engagementStatus(row) === 'Current',
      )
    : null;
  const successorTarget = targetStatus === 'Current' ? target : currentForTargetMembership;

  if (screen === 'engagement-detail' || screen === 'rates') {
    return (
      <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]} loading={loading} error={error} onRetry={load}>
        {!target ? <EmptyState title="Engagement not found" body="The requested engagement is not available in the selected pharmacy."
          actionLabel="Open employment list" onAction={openEmploymentList} /> : (
          <>
            <Section title={target.worker_name || target.worker?.name || `Membership #${target.membership_id}`} description={`${replaceUnderscore(target.role)} · ${replaceUnderscore(target.employment_type)}`}>
              <MetricGrid minItemWidth={155} reflowText items={[
                { label: 'Pay basis', value: replaceUnderscore(target.pay_basis || '—') },
                { label: 'Effective from', value: target.effective_from || '—' },
                { label: 'Effective to', value: target.effective_to || 'Current', tone: target.effective_to ? 'warning' : 'success' },
              ]} />
              <DataRow title="Classification" subtitle={target.award_classification || 'Not recorded'} status={target.terms_editable ? 'Editable future terms' : engagementStatus(target)} />
              {ratePairs(target).map(([label, value]) => <DataRow key={label} title={label} right={<Text variant="titleSmall">{money(value)}/hr</Text>} />)}
              {target.notes ? <InfoNote title="Notes">{target.notes}</InfoNote> : null}
            </Section>
            {target.ordinary_hours_pattern?.days?.length ? (
              <Section title="Part-time agreed ordinary hours" description="Frozen with these dated terms.">
                {target.ordinary_hours_pattern.days.map((day: any) => (
                  <DataRow
                    key={day.weekday}
                    title={day.weekday_label || `Day ${day.weekday}`}
                    subtitle={`${day.start_time}–${day.end_time} · ${day.meal_break_minutes || 0} min meal break${day.meal_break_start ? ` from ${day.meal_break_start}` : ''}`}
                  />
                ))}
              </Section>
            ) : null}
            <ActionButtons>
              {targetStatus !== 'Future' ? (
                successorTarget ? (
                  <Button
                    mode="contained"
                    onPress={() => router.push(employmentPath(`/workforce/employment-engagements/new?membershipId=${target.membership_id}&supersedes=${successorTarget.public_id}`))}
                  >
                    New terms
                  </Button>
                ) : (
                  <Button
                    mode="contained"
                    onPress={() => router.push(employmentPath(`/workforce/employment-engagements/new?membershipId=${target.membership_id}`))}
                  >
                    New engagement
                  </Button>
                )
              ) : null}
              <Button mode="outlined" onPress={() => router.push(employmentPath(`/workforce/employment-engagements/new?membershipId=${target.membership_id}&edit=${target.public_id}`))}>
                {target.terms_editable ? 'Edit future' : 'End / notes'}
              </Button>
              <Button mode="outlined" onPress={() => router.push(employmentPath(`/workforce/employment-engagements/${target.public_id}/history`))}>History</Button>
            </ActionButtons>
          </>
        )}
      </ParityPage>
    );
  }

  if (screen === 'history') {
    const read = historyRead?.scope === historyScope ? historyRead : null;
    const verified = read && 'rows' in read ? read.rows : null;
    const membershipId = verified?.find((row) => String(row.public_id || row.id) === String(params.id))?.membership_id;
    const rows = verified?.filter((row) => membershipId
      ? Number(row.membership_id) === Number(membershipId)
      : String(row.public_id || row.id) === String(params.id));
    const issue = !user ? 'sign-in' : read && 'issue' in read ? read.issue : null;
    const openList = () => router.push(employmentPath('/workforce/employment-engagements'));
    const recovery = issue === 'sign-in'
      ? { title: 'Sign in to see history', label: 'Sign in', action: () => router.push('/login') }
      : issue === 'denied'
        ? { title: 'History unavailable', detail: 'You can’t view employment history for this pharmacy.',
          label: 'Open dashboard', action: () => router.push('/owner/dashboard') }
        : issue === 'gone' || (rows?.length === 0 && verified?.length)
          ? { title: 'Terms not found', detail: 'Look for these terms in this pharmacy’s employment list.',
            label: 'Open employment list', action: openList }
          : null;
    return (
      <ParityPage title={titleFor[screen]} subtitle={subtitleFor[screen]} loading={Boolean(historyScope && !read)}
        error={issue === 'retry' ? 'Couldn’t check employment history for this pharmacy.' : undefined}
        onRetry={issue === 'retry' ? load : undefined}>
        {recovery ? <Card mode="outlined" style={{ backgroundColor: colors.subtleBg, borderColor: colors.border, borderRadius: radius.card }}>
          <Card.Content style={{ gap: space.sm }} accessibilityLiveRegion="polite">
            <Text variant="titleLarge" accessibilityRole="header" style={{ color: colors.textPrimary, fontFamily: font.outfit.semiBold }}>
              {recovery.title}
            </Text>
            {recovery.detail ? <Text variant="bodyMedium">{recovery.detail}</Text> : null}
            <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={recovery.action}>{recovery.label}</Button>
          </Card.Content>
        </Card> : null}
        {rows && (rows.length > 0 || verified?.length === 0) ? (
          <Section title="Dated terms">
            {rows.length ? rows.sort((a, b) => String(b.effective_from || '').localeCompare(String(a.effective_from || ''))).map((row) => (
              <Card key={row.public_id || row.id} mode="outlined"
                style={{ borderColor: colors.border, borderRadius: radius.nested, backgroundColor: colors.surfaceBg }}>
                <Card.Content style={{ gap: space.sm }}>
                  <Text variant="titleMedium" accessibilityRole="header" style={{ color: colors.textPrimary, fontFamily: font.outfit.semiBold }}>
                    {row.award_classification || replaceUnderscore(row.role) || 'Employment terms'}
                  </Text>
                  <Text variant="bodySmall" style={{ alignSelf: 'flex-start', padding: space.xs, borderRadius: radius.control,
                    backgroundColor: colors.tone.violet.bg, color: colors.tone.violet.fg }}>{engagementStatus(row)}</Text>
                  <Text variant="bodyMedium">{row.effective_from ? `From ${row.effective_from}` : 'Start date not recorded'}</Text>
                  <Text variant="bodyMedium">{row.effective_to ? `Until ${row.effective_to}` : 'No end date'}</Text>
                  {row.rate_weekday != null && row.rate_weekday !== '' ? <Text variant="bodyMedium">Weekday {money(row.rate_weekday)}/hr</Text> : null}
                  <Button mode="outlined" contentStyle={{ minHeight: touch.min }}
                    onPress={() => router.push(employmentPath(`/workforce/employment-engagements/${row.public_id || row.id}`))}>View terms</Button>
                </Card.Content>
              </Card>
            )) : <EmptyState title="No history" body="No dated employment terms were found." />}
          </Section>
        ) : null}
      </ParityPage>
    );
  }

  return (
    <ParityPage
      title={titleFor[screen]}
      subtitle={subtitleFor[screen]}
      loading={loading}
      error={error}
      onRetry={load}
      onRefresh={() => { setRefreshing(true); void load(); }}
      refreshing={refreshing}
      right={<IconButton icon="plus" onPress={() => router.push(employmentPath('/workforce/employment-engagements/new'))} />}
    >
      <Section title={pharmacyName || 'Employment relationships'} description="Current and historical terms remain separate for auditability.">
        {engagements.length ? engagements.map((row: any) => (
          <DataRow
            key={row.public_id || row.id}
            title={row.worker_name || row.worker?.name || `Membership #${row.membership_id}`}
            subtitle={`${replaceUnderscore(row.employment_type)} · ${row.award_classification || replaceUnderscore(row.role)} · ${row.effective_from || '—'} → ${row.effective_to || 'Current'}`}
            status={engagementStatus(row)}
            onPress={() => router.push(employmentPath(`/workforce/employment-engagements/${row.public_id || row.id}`))}
          />
        )) : <EmptyState title="No employment engagements" body="Add dated employment terms for eligible employee memberships." actionLabel="New engagement" onAction={() => router.push(employmentPath('/workforce/employment-engagements/new'))} />}
      </Section>
      <Section title="Workforce tools">
        {canReviewLeave ? <ScreenLink title="Leave requests" subtitle="Review dated and partial-day workforce leave." onPress={() => router.push('/workforce/leave-requests' as any)} /> : null}
        <ScreenLink title="Award preview" subtitle="Preview classifications and rates." onPress={() => router.push(employmentPath('/workforce/award-preview'))} />
        <ScreenLink title="Payroll configuration" subtitle="Control payroll preparation for this pharmacy." onPress={() => router.push(employmentPath('/workforce/payroll-configuration'))} />
        <ScreenLink title="Work settings" subtitle="Contracted hours and worker settings." onPress={() => router.push(employmentPath('/workforce/work-settings'))} />
        <ScreenLink title="Payroll-ready export" subtitle="Share approved timesheets as CSV." onPress={() => router.push(employmentPath('/workforce/payroll-export'))} />
      </Section>
    </ParityPage>
  );
}

function AwardPreview({ staff, loading, error }: { staff: any[]; loading: boolean; error: string }) {
  const [membershipId, setMembershipId] = useState<number | null>(null);
  const [classification, setClassification] = useState('');
  const [employmentType, setEmploymentType] = useState('FULL_TIME');
  const [effectiveFrom, setEffectiveFrom] = useState(isoDate());
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const selected = staff.find((row) => Number(row.membership_id) === membershipId);
  const classificationOptions = selected?.award_classification_options || [];

  useEffect(() => {
    if (!selected) return;
    setEmploymentType(selected.employment_type || 'FULL_TIME');
    setClassification(selected.default_award_classification || selected.award_classification_options?.[0]?.value || '');
    setPreview(null);
  }, [selected]);

  const run = async () => {
    if (!membershipId || !classification || !effectiveFrom) return;
    setBusy(true);
    setLocalError('');
    try {
      setPreview(await workforce.previewEmploymentEngagementAward({
        membership_id: membershipId,
        employment_type: employmentType,
        award_classification: classification,
        effective_from: effectiveFrom,
      }));
    } catch (e) {
      setLocalError(errorMessage(e, 'Unable to preview Award rates.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ParityPage title="Award preview" subtitle={subtitleFor['award-preview']} loading={loading} error={error || localError}>
      <Section title="Eligible staff">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {staff.filter((row) => row.employment_engagement_eligible !== false).map((row) => (
            <Chip key={row.membership_id} selected={membershipId === Number(row.membership_id)} onPress={() => setMembershipId(Number(row.membership_id))}>
              {row.worker_name || `#${row.membership_id}`}
            </Chip>
          ))}
        </View>
      </Section>
      {selected ? (
        <>
          <ChoiceChips
            value={employmentType}
            onChange={(value) => { setEmploymentType(value); setPreview(null); }}
            options={[{ value: 'FULL_TIME', label: 'Full time' }, { value: 'PART_TIME', label: 'Part time' }, { value: 'CASUAL', label: 'Casual' }]}
          />
          <DatePickerInput
            locale="en-AU"
            label="Effective from"
            value={dateFromIso(effectiveFrom)}
            onChange={(date) => {
              setEffectiveFrom(date ? isoDate(date) : '');
              setPreview(null);
            }}
            inputMode="start"
            disabled={busy}
          />
          {classificationOptions.length ? (
            <Section title="Award classification" description="Choose from the backend-provided classifications for this worker.">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {classificationOptions.map((option: any) => (
                  <Chip key={option.value} selected={classification === option.value} onPress={() => { setClassification(option.value); setPreview(null); }}>
                    {option.label}
                  </Chip>
                ))}
              </View>
            </Section>
          ) : <Field label="Award classification" value={classification} onChangeText={(value) => { setClassification(value); setPreview(null); }} />}
          <Button mode="contained" loading={busy} disabled={!classification || !effectiveFrom || busy} onPress={() => void run()}>
            Preview Award
          </Button>
        </>
      ) : <EmptyState title="Choose a worker" body="Select an eligible employee membership to resolve its Award options." />}
      {preview ? (
        <Section title="Preview">
          <InfoNote title={preview.classification_label || preview.award_source_label || 'Award source'}>
            {preview.award_effective_basis || (preview.award_effective_from ? `Effective ${preview.award_effective_from}` : 'Award guidance for the selected date')}
          </InfoNote>
          {preview.rate_scope === 'junior' ? (
            <InfoNote title="Junior rate">
              {preview.age_at_effective_date != null ? `Age ${preview.age_at_effective_date}` : 'DOB-based rate'}
              {preview.junior_percentage ? ` · ${preview.junior_percentage}%` : ''}
              {preview.next_rate_review_date ? ` · review again from ${preview.next_rate_review_date}` : ''}
            </InfoNote>
          ) : null}
          {ratePairs(preview).map(([label, value]) => <DataRow key={label} title={label} right={<Text variant="titleSmall">{money(value)}/hr</Text>} />)}
          {preview.ordinary_hours_note ? <InfoNote title="Ordinary hours">{preview.ordinary_hours_note}</InfoNote> : null}
        </Section>
      ) : null}
    </ParityPage>
  );
}

type PartTimeDay = {
  weekday: number;
  label: string;
  enabled: boolean;
  start_time: string;
  end_time: string;
  meal_break_start: string;
  meal_break_minutes: number;
};

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function buildPartTimeDays(pattern?: any): PartTimeDay[] {
  const saved = Array.isArray(pattern?.days) ? pattern.days : [];
  return WEEKDAYS.map((label, weekday) => {
    const row = saved.find((day: any) => Number(day.weekday) === weekday);
    return {
      weekday,
      label,
      enabled: Boolean(row),
      start_time: String(row?.start_time || '09:00'),
      end_time: String(row?.end_time || '17:00'),
      meal_break_start: String(row?.meal_break_start || ''),
      meal_break_minutes: Number(row?.meal_break_minutes || 0),
    };
  });
}

function EngagementEditor({
  pharmacyId,
  pharmacyName,
  staff,
  engagements,
  loading,
  error,
  onReload,
}: {
  pharmacyId: number;
  pharmacyName: string | null;
  staff: any[];
  engagements: any[];
  loading: boolean;
  error: string;
  onReload: () => Promise<void>;
}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ membershipId?: string; supersedes?: string; edit?: string }>();
  const editing = params.edit ? engagements.find((row) => String(row.public_id || row.id) === String(params.edit)) : null;
  const superseded = params.supersedes ? engagements.find((row) => String(row.public_id || row.id) === String(params.supersedes)) : null;
  const source = editing || superseded;
  const historical = Boolean(editing && editing.terms_editable === false);
  const completedHistorical = Boolean(historical && editing?.effective_to && String(editing.effective_to) < isoDate());
  const today = isoDate();
  const supersededStart = String(superseded?.effective_from || '');
  const successorEffectiveFrom = superseded
    ? supersededStart >= today
      ? nextIsoDate(supersededStart)
      : today
    : today;
  const initialMembership = params.membershipId ? Number(params.membershipId) : source?.membership_id ? Number(source.membership_id) : null;
  const [membershipId, setMembershipId] = useState<number | null>(initialMembership);
  const worker = staff.find((row) => Number(row.membership_id) === membershipId);
  const [employmentType, setEmploymentType] = useState(String(source?.employment_type || worker?.employment_type || 'FULL_TIME'));
  const [effectiveFrom, setEffectiveFrom] = useState(String(editing?.effective_from || successorEffectiveFrom));
  const [effectiveTo, setEffectiveTo] = useState(String(editing?.effective_to || ''));
  const [jobTitle, setJobTitle] = useState(String(source?.job_title || ''));
  const [payBasis, setPayBasis] = useState(String(source?.pay_basis || 'AWARD'));
  const [classification, setClassification] = useState(String(source?.award_classification || worker?.default_award_classification || ''));
  const [adultConfirmed, setAdultConfirmed] = useState(Boolean(source?.adult_rate_confirmed));
  const [notes, setNotes] = useState(String(editing?.notes || ''));
  const [preview, setPreview] = useState<any>(null);
  const [partTimeDays, setPartTimeDays] = useState<PartTimeDay[]>(buildPartTimeDays(source?.ordinary_hours_pattern));
  const [rates, setRates] = useState({
    rate_weekday: String(source?.rate_weekday || ''),
    rate_saturday: String(source?.rate_saturday || ''),
    rate_sunday: String(source?.rate_sunday || ''),
    rate_public_holiday: String(source?.rate_public_holiday || ''),
    rate_early_morning: String(source?.rate_early_morning || ''),
    rate_late_night: String(source?.rate_late_night || ''),
    early_morning_applicable: Boolean(source?.early_morning_applicable),
    late_night_applicable: Boolean(source?.late_night_applicable),
  });
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const classificationOptions = worker?.award_classification_options || [];

  useEffect(() => {
    if (!worker || editing || superseded) return;
    setEmploymentType(String(worker.employment_type || 'FULL_TIME'));
    setClassification(String(worker.default_award_classification || worker.award_classification_options?.[0]?.value || ''));
  }, [worker, editing, superseded]);

  const updatePartTimeDay = (weekday: number, patch: Partial<PartTimeDay>) => {
    setPartTimeDays((rows) => rows.map((day) => day.weekday === weekday ? { ...day, ...patch } : day));
  };

  const previewAward = async () => {
    if (!membershipId || !classification || !effectiveFrom) return;
    setBusy(true);
    setLocalError('');
    try {
      const next = await workforce.previewEmploymentEngagementAward({
        membership_id: membershipId,
        employment_type: employmentType,
        award_classification: classification,
        effective_from: effectiveFrom,
      });
      setPreview(next);
      if (payBasis === 'AWARD') {
        setRates((current) => ({
          ...current,
          rate_weekday: String(next.rate_weekday || ''),
          rate_saturday: String(next.rate_saturday || ''),
          rate_sunday: String(next.rate_sunday || ''),
          rate_public_holiday: String(next.rate_public_holiday || ''),
          rate_early_morning: String(next.rate_early_morning || ''),
          rate_late_night: String(next.rate_late_night || ''),
          early_morning_applicable: Boolean(next.early_morning_applicable),
          late_night_applicable: Boolean(next.late_night_applicable),
        }));
      }
    } catch (e) {
      setLocalError(errorMessage(e, 'Unable to preview Award rates.'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!membershipId || busy) return;
    if (!historical && (!classification || !effectiveFrom)) return;
    setBusy(true);
    setLocalError('');
    try {
      if (historical && editing) {
        await workforce.updateEmploymentEngagement(
          editing.public_id,
          completedHistorical
            ? { notes }
            : { effective_to: effectiveTo || null, notes },
        );
      } else {
        const payload: any = {
          membership_id: membershipId,
          ...(params.supersedes ? { supersedes_public_id: params.supersedes } : {}),
          effective_from: effectiveFrom,
          effective_to: effectiveTo || null,
          employment_type: employmentType,
          job_title: jobTitle,
          pay_basis: payBasis,
          award_classification: classification,
          adult_rate_confirmed: adultConfirmed,
          notes,
        };
        if (employmentType === 'PART_TIME') {
          payload.ordinary_hours_pattern = {
            days: partTimeDays.filter((day) => day.enabled).map((day) => ({
              weekday: day.weekday,
              start_time: day.start_time,
              end_time: day.end_time,
              meal_break_start: day.meal_break_minutes ? day.meal_break_start || null : null,
              meal_break_minutes: day.meal_break_minutes,
            })),
          };
        }
        if (payBasis === 'ABOVE_AWARD') {
          Object.assign(payload, {
            rate_weekday: rates.rate_weekday,
            rate_saturday: rates.rate_saturday,
            rate_sunday: rates.rate_sunday,
            rate_public_holiday: rates.rate_public_holiday,
            rate_early_morning: rates.early_morning_applicable ? rates.rate_early_morning : null,
            rate_late_night: rates.late_night_applicable ? rates.rate_late_night : null,
            early_morning_applicable: rates.early_morning_applicable,
            late_night_applicable: rates.late_night_applicable,
          });
        }
        if (editing) await workforce.updateEmploymentEngagement(editing.public_id, payload);
        else await workforce.createEmploymentEngagement(payload);
      }
      await onReload();
      router.replace(`/workforce/employment-engagements?pharmacy_id=${pharmacyId}` as any);
    } catch (e) {
      setLocalError(errorMessage(e, historical ? 'Unable to update this engagement.' : 'Unable to save employment engagement.'));
    } finally {
      setBusy(false);
    }
  };

  const enabledPartTimeDays = partTimeDays.filter((day) => day.enabled);
  const partTimePatternComplete = employmentType !== 'PART_TIME' || (
    enabledPartTimeDays.length > 0
    && enabledPartTimeDays.every(
      (day) => Boolean(day.start_time && day.end_time && (!day.meal_break_minutes || day.meal_break_start)),
    )
  );
  const aboveAwardComplete = payBasis !== 'ABOVE_AWARD' || Boolean(
    rates.rate_weekday
    && rates.rate_saturday
    && rates.rate_sunday
    && rates.rate_public_holiday
    && (!rates.early_morning_applicable || rates.rate_early_morning)
    && (!rates.late_night_applicable || rates.rate_late_night)
  );
  const canSave = historical || Boolean(
    membershipId
    && classification
    && effectiveFrom
    && partTimePatternComplete
    && aboveAwardComplete
  );

  const title = completedHistorical ? 'Update historical notes' : historical ? 'End engagement / notes' : editing ? 'Edit future engagement' : params.supersedes ? 'Create successor terms' : 'Create engagement';

  return (
    <ParityPage title={title} subtitle={subtitleFor['engagement-new']} loading={loading} error={error || localError}>
      <InfoNote title={pharmacyName || `Pharmacy #${pharmacyId}`}>
        {completedHistorical
          ? 'Completed employment terms are locked for payroll history. The end date is immutable; only notes can be amended.'
          : historical
          ? 'Started employment terms are locked for payroll history. Only the end date and notes can be amended.'
          : params.supersedes
            ? 'Saving successor terms atomically ends the current engagement on the day before the new effective date.'
            : 'Employment engagements are dated records. Historical payroll evidence is never rewritten.'}
      </InfoNote>

      <Section title="Worker">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {staff.filter((row) => row.employment_engagement_eligible !== false).map((row) => (
            <Chip
              key={row.membership_id}
              selected={membershipId === Number(row.membership_id)}
              disabled={Boolean(editing || params.supersedes)}
              onPress={() => { setMembershipId(Number(row.membership_id)); setPreview(null); }}
            >
              {row.worker_name || `#${row.membership_id}`}
            </Chip>
          ))}
        </View>
      </Section>

      {worker ? (
        <>
          <DatePickerInput
            locale="en-AU"
            label="Effective from"
            value={dateFromIso(effectiveFrom)}
            onChange={(date) => {
              setEffectiveFrom(date ? isoDate(date) : '');
              setPreview(null);
            }}
            inputMode="start"
            disabled={historical || busy}
          />
          <DatePickerInput
            locale="en-AU"
            label="Effective to (optional)"
            value={dateFromIso(effectiveTo)}
            onChange={(date) => setEffectiveTo(date ? isoDate(date) : '')}
            inputMode="start"
            disabled={completedHistorical || busy}
          />

          {!historical ? (
            <>
              <ChoiceChips
                value={employmentType}
                onChange={(value) => { setEmploymentType(value); setPreview(null); }}
                options={[{ value: 'FULL_TIME', label: 'Full time' }, { value: 'PART_TIME', label: 'Part time' }, { value: 'CASUAL', label: 'Casual' }]}
              />
              <Field label="Job title" value={jobTitle} onChangeText={setJobTitle} />

              {employmentType === 'PART_TIME' ? (
                <Section title="Part-time agreed ordinary hours" description="Record the written day/start/finish/meal-break pattern. The backend validates Award limits and minimum shift rules.">
                  {partTimeDays.map((day) => (
                    <Card key={day.weekday} mode="outlined">
                      <Card.Content style={{ gap: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Checkbox status={day.enabled ? 'checked' : 'unchecked'} onPress={() => updatePartTimeDay(day.weekday, { enabled: !day.enabled })} />
                          <Text variant="titleSmall" style={{ flex: 1 }}>{day.label}</Text>
                        </View>
                        {day.enabled ? (
                          <>
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                              <View style={{ flex: 1 }}><Field label="Start (HH:MM)" value={day.start_time} onChangeText={(value) => updatePartTimeDay(day.weekday, { start_time: value })} /></View>
                              <View style={{ flex: 1 }}><Field label="Finish (HH:MM)" value={day.end_time} onChangeText={(value) => updatePartTimeDay(day.weekday, { end_time: value })} /></View>
                            </View>
                            <ChoiceChips
                              value={String(day.meal_break_minutes)}
                              onChange={(value) => updatePartTimeDay(day.weekday, { meal_break_minutes: Number(value), meal_break_start: Number(value) ? day.meal_break_start : '' })}
                              options={[{ value: '0', label: 'No meal break' }, { value: '30', label: '30 min' }, { value: '45', label: '45 min' }, { value: '60', label: '60 min' }]}
                            />
                            {day.meal_break_minutes ? <Field label="Meal break starts (HH:MM)" value={day.meal_break_start} onChangeText={(value) => updatePartTimeDay(day.weekday, { meal_break_start: value })} /> : null}
                          </>
                        ) : null}
                      </Card.Content>
                    </Card>
                  ))}
                  <InfoNote title="Written variation">Later changes should be saved as new dated terms rather than overwriting this frozen part-time agreement.</InfoNote>
                </Section>
              ) : null}

              {classificationOptions.length ? (
                <Section title="Award classification" description="Select the classification from duties, competencies and qualifications; do not infer it from the role name.">
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {classificationOptions.map((option: any) => (
                      <Chip key={option.value} selected={classification === option.value} onPress={() => { setClassification(option.value); setPreview(null); }}>
                        {option.label}
                      </Chip>
                    ))}
                  </View>
                </Section>
              ) : <Field label="Award classification" value={classification} onChangeText={(value) => { setClassification(value); setPreview(null); }} />}

              <ChoiceChips
                value={payBasis}
                onChange={(value) => {
                  setPayBasis(value);
                  setPreview(null);
                  if (value === 'ABOVE_AWARD') {
                    setRates((current) => ({ ...current, rate_weekday: '', rate_saturday: '', rate_sunday: '', rate_public_holiday: '', rate_early_morning: '', rate_late_night: '', early_morning_applicable: false, late_night_applicable: false }));
                  }
                }}
                options={[{ value: 'AWARD', label: 'Award' }, { value: 'ABOVE_AWARD', label: 'Above Award' }]}
              />

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Checkbox status={adultConfirmed ? 'checked' : 'unchecked'} onPress={() => setAdultConfirmed(!adultConfirmed)} />
                <Text style={{ flex: 1 }}>Adult rate confirmed where applicable</Text>
              </View>

              <Button mode="outlined" loading={busy} disabled={!classification || !effectiveFrom || busy} onPress={() => void previewAward()}>
                Preview Award for effective date
              </Button>

              {preview ? (
                <Section title={payBasis === 'AWARD' ? 'Award hourly rate summary' : 'Award minimum underpinning'}>
                  <InfoNote title={preview.classification_label || preview.award_source_label || 'Award preview'}>
                    {preview.award_effective_basis || (preview.award_effective_from ? `Effective ${preview.award_effective_from}` : 'Award guidance loaded')}
                  </InfoNote>
                  {preview.rate_scope === 'junior' ? (
                    <InfoNote title="DOB-based junior rate">
                      {preview.age_at_effective_date != null ? `Age ${preview.age_at_effective_date}` : 'Junior rate'}
                      {preview.junior_percentage ? ` · ${preview.junior_percentage}%` : ''}
                      {preview.next_rate_review_date ? ` · create successor terms from ${preview.next_rate_review_date}` : ''}
                    </InfoNote>
                  ) : null}
                  {ratePairs(preview).map(([label, value]) => <DataRow key={label} title={label} right={<Text variant="titleSmall">{money(value)}/hr</Text>} />)}
                  {preview.ordinary_hours_note ? <InfoNote title="Ordinary hours">{preview.ordinary_hours_note}</InfoNote> : null}
                </Section>
              ) : null}

              {payBasis === 'ABOVE_AWARD' ? (
                <Section title="Agreed hourly rates" description="The API enforces the selected Award minimum as the floor.">
                  <Field label="Weekday 8 am–7 pm" value={rates.rate_weekday} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_weekday: value }))} />
                  <Field label="Saturday 8 am–6 pm" value={rates.rate_saturday} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_saturday: value }))} />
                  <Field label="Sunday 7 am–9 pm" value={rates.rate_sunday} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_sunday: value }))} />
                  <Field label="Public holiday" value={rates.rate_public_holiday} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_public_holiday: value }))} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Checkbox status={rates.early_morning_applicable ? 'checked' : 'unchecked'} onPress={() => setRates((current) => ({ ...current, early_morning_applicable: !current.early_morning_applicable }))} />
                    <Text style={{ flex: 1 }}>Separate weekday 7–8 am agreed rate applies</Text>
                  </View>
                  {rates.early_morning_applicable ? <Field label="Weekday 7–8 am rate" value={rates.rate_early_morning} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_early_morning: value }))} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Checkbox status={rates.late_night_applicable ? 'checked' : 'unchecked'} onPress={() => setRates((current) => ({ ...current, late_night_applicable: !current.late_night_applicable }))} />
                    <Text style={{ flex: 1 }}>Separate weekday 9 pm–midnight agreed rate applies</Text>
                  </View>
                  {rates.late_night_applicable ? <Field label="Weekday 9 pm–midnight rate" value={rates.rate_late_night} keyboardType="decimal-pad" onChangeText={(value) => setRates((current) => ({ ...current, rate_late_night: value }))} /> : null}
                  <InfoNote title="Penalty floor">When no separate agreed penalty-window rate is recorded, payroll must still use at least the frozen Award floor.</InfoNote>
                </Section>
              ) : null}
            </>
          ) : null}

          <Field label="Agreement notes" value={notes} multiline onChangeText={setNotes} />
          <Button
            mode="contained"
            loading={busy}
            disabled={busy || !canSave}
            onPress={() => void save()}
          >
            {historical ? 'Save end date / notes' : editing ? 'Save changes' : 'Save engagement'}
          </Button>
        </>
      ) : <EmptyState title="Choose an eligible worker" body="Only employee memberships eligible for employment engagement setup are shown." />}
    </ParityPage>
  );
}

function WorkSettingsScreen({ pharmacyName, staff, loading, error, onReload }: { pharmacyName?: string | null; staff: any[]; loading: boolean; error: string; onReload: () => Promise<void> }) {
  const [editing, setEditing] = useState<any>(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const start = (row: any) => { setEditing(row); setMinutes(row.contracted_weekly_minutes == null ? '' : String(row.contracted_weekly_minutes)); };
  const save = async () => {
    if (!editing || busy) return;
    setBusy(true); setLocalError('');
    try {
      await workforce.saveWorkSettings({
        membership_id: editing.membership_id,
        contracted_weekly_minutes: minutes.trim() ? toNumber(minutes) : null,
        effective_from: isoDate(),
        work_pattern: editing.work_pattern || {},
      });
      setEditing(null);
      await onReload();
    } catch (e) { setLocalError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  return (
    <ParityPage title="Work settings" subtitle={subtitleFor['work-settings']} loading={loading} error={error || localError}>
      <Section title="Workers" description={pharmacyName || undefined}>
        {staff.length ? staff.map((row) => <DataRow
          key={row.membership_id}
          title={row.worker_name || `Membership #${row.membership_id}`}
          subtitle={`${replaceUnderscore(row.role)} · ${replaceUnderscore(row.employment_type)} · ${row.contracted_weekly_minutes == null ? 'No contracted hours' : (Number(row.contracted_weekly_minutes) / 60).toFixed(1) + ' h/week'}`}
          onPress={() => start(row)}
        />) : <EmptyState title="No workforce settings" body="No pharmacy staff settings are available." />}
      </Section>
      {editing ? <Card mode="outlined"><Card.Content style={{ gap: 12 }}>
        <Text variant="titleMedium">{editing.worker_name || 'Worker settings'}</Text>
        <Field label="Contracted weekly minutes" value={minutes} keyboardType="numeric" onChangeText={setMinutes} />
        <ActionButtons><Button mode="contained" loading={busy} onPress={() => void save()}>Save</Button><Button onPress={() => setEditing(null)}>Cancel</Button></ActionButtons>
      </Card.Content></Card> : null}
    </ParityPage>
  );
}
