import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { workforce, canAdministerLeave, clearLeaveCommandSessions, createLeaveAdministrationWorkspace,
  defaultLeaveAdminForm, leaveAdminFields, leaveAdministrationError, leaveBalanceQuantity, pendingLeaveCommandLines, LEAVE_ADMIN_ACTIONS,
  type LeaveAdministrationCommandKind, type LeaveAdministrationScope, type LeaveAdminForm,
  type WorkforceLeaveBalanceAccount } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { Field, InfoNote, ParityPage, Section } from '@/features/parity/ParityUI';
import { LeaveBalanceAccounts } from '@/features/workforce/LeaveBalanceSummary';
import { LeaveSelect } from '@/features/workforce/LeaveSelect';
import { bindNativeLeavePending } from '@/features/workforce/leavePending';

export default function LeaveBalancesScreen() {
  const { user } = useAuth();
  const accountKey = user ? `${user.id ?? user.email ?? ''}:${getSessionGeneration()}` : '';
  useEffect(() => { if (!accountKey) clearLeaveCommandSessions(); }, [accountKey]);
  return accountKey ? <LeaveAccount key={accountKey} accountKey={accountKey} accountId={Number(user?.id)} />
    : <ParityPage title="Leave balances"><InfoNote title="Sign in required">Sign in to review your leave balances.</InfoNote></ParityPage>;
}

function LeaveAccount({ accountKey, accountId }: { accountKey: string; accountId: number }) {
  const authGeneration = useRef(getSessionGeneration());
  const router = useRouter();
  const [scopes, setScopes] = useState<LeaveAdministrationScope[]>([]);
  const [own, setOwn] = useState<WorkforceLeaveBalanceAccount[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [ownState, setOwnState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [scopeState, setScopeState] = useState<{ kind: 'loading' | 'ready' | 'error'; after?: number }>({ kind: 'loading' });
  const [blocked, setBlocked] = useState(false);
  const updateBlocked = useCallback((value: boolean) => setBlocked(value), []);
  const mounted = useRef(true);
  const ownRequest = useRef<symbol | null>(null), scopeRequest = useRef<symbol | null>(null);
  const authorityVersion = useRef(0);
  const verifiedScopes = useRef<{ version: number; ids: Set<number> } | null>(null);
  const currentAccount = useCallback(() => mounted.current && getSessionGeneration() === authGeneration.current, []);
  const getAuthority = useCallback((pharmacyId: number) => currentAccount() && verifiedScopes.current?.ids.has(pharmacyId)
    ? verifiedScopes.current.version : null, [currentAccount]);

  const loadOwn = useCallback(async () => {
    if (!currentAccount() || ownRequest.current) return;
    const attempt = Symbol();
    ownRequest.current = attempt;
    const current = () => currentAccount() && ownRequest.current === attempt;
    setOwnState('loading');
    try {
      const balances = await workforce.listLeaveBalances();
      if (current()) { setOwn(balances); setOwnState('ready'); }
    } catch {
      if (current()) setOwnState('error');
    } finally {
      if (ownRequest.current === attempt) ownRequest.current = null;
    }
  }, [currentAccount]);

  const loadScopes = useCallback(async (after?: number) => {
    if (!currentAccount() || scopeRequest.current) return;
    const attempt = Symbol();
    scopeRequest.current = attempt;
    const current = () => currentAccount() && scopeRequest.current === attempt;
    // Revalidation starts immediately for a fresh first page. Pagination must not
    // invalidate an already confirmed pharmacy while looking for more choices.
    if (after == null) verifiedScopes.current = null;
    setScopeState({ kind: 'loading', after });
    try {
      const value = await workforce.getLeaveAdministrationScopes(after);
      if (!current()) return;
      const prior = after == null ? null : verifiedScopes.current;
      const ids = new Set([...(prior?.ids ?? []), ...value.pharmacies.map(pharmacy => pharmacy.id)]);
      verifiedScopes.current = { version: prior?.version ?? ++authorityVersion.current, ids };
      setScopes(previous => after != null ? [...previous, ...value.pharmacies] : value.pharmacies);
      setNext(value.next_cursor);
      setSelected(previous => previous != null && ids.has(previous) ? previous : ids.values().next().value ?? null);
      setScopeState({ kind: 'ready' });
    } catch {
      if (current()) setScopeState({ kind: 'error', after });
    } finally {
      if (scopeRequest.current === attempt) scopeRequest.current = null;
    }
  }, [currentAccount]);

  const loadAll = useCallback(() => { void loadScopes(); void loadOwn(); }, [loadOwn, loadScopes]);
  useEffect(() => {
    mounted.current = true;
    loadAll();
    return () => { mounted.current = false; ownRequest.current = null; scopeRequest.current = null; verifiedScopes.current = null; };
  }, [loadAll]);

  const ownLoading = ownState === 'loading', scopeLoading = scopeState.kind === 'loading';
  const scopeConfirmed = scopeState.kind === 'ready' || scopeState.after != null;
  return <ParityPage title="Leave balances" subtitle="Certified balances, ordinary hours and commitments. Payroll connection is optional."
    onRefresh={blocked ? undefined : loadAll} refreshing={ownLoading || scopeLoading}>
    {ownState === 'error' ? <>
      <Section title={own.length ? "Leave balance update" : "Leave balances"}>
        <InfoNote title="Couldn’t load your leave balances" tone="warning">{own.length
          ? 'The last recorded balances are shown below. Retry to check for changes.'
          : 'Retry to check your recorded balances. A failed read does not mean you have no entitlement.'}</InfoNote>
        <Button mode="outlined" disabled={blocked} onPress={() => void loadOwn()}>Retry my leave balances</Button>
      </Section>
      {own.length > 0 && <LeaveBalanceAccounts accounts={own} loading={false} disabled onRefresh={() => void loadOwn()} />}
    </> : ownLoading ? <Section title="Leave balances">
      <Text accessibilityRole="progressbar" accessibilityLabel="Loading leave balances">Loading leave balances…</Text>
    </Section> : <LeaveBalanceAccounts accounts={own} loading={false} disabled={blocked} onRefresh={() => void loadOwn()} />}
    <Button disabled={blocked} onPress={() => router.push('/my-leave')}>Open my leave requests</Button>
    <Section title="Pharmacy administration" description="Only the current owner and explicitly designated leave administrators can manage these records.">
      {scopeLoading && <Text accessibilityRole="progressbar" accessibilityLabel={scopeState.after != null
        ? 'Loading more authorized pharmacies' : 'Checking which pharmacies you can manage'}>{scopeState.after != null
        ? 'Loading more authorized pharmacies…' : 'Checking which pharmacies you can manage…'}</Text>}
      {scopeState.kind === 'error' && <>
        <InfoNote title={scopeState.after != null ? 'Couldn’t load more pharmacies' : 'Couldn’t check pharmacy access'} tone="warning">
          {scopes.length && scopeState.after == null
            ? 'Pharmacy records and actions are paused until you check access again.'
            : scopes.length ? 'You can still manage pharmacies you already have access to.'
              : 'Retry to check which pharmacies you can manage.'}
        </InfoNote>
        <Button mode="outlined" disabled={scopeState.after != null && blocked} onPress={() => void loadScopes(scopeState.after)}>{scopeState.after != null ? 'Retry loading more pharmacies' : 'Retry pharmacy access'}</Button>
      </>}
      {scopes.length ? scopeConfirmed
        ? <LeaveSelect label="Authorized pharmacy" value={String(selected ?? '')} disabled={scopeLoading || blocked}
          options={scopes.map(scope => ({ value: String(scope.id), label: scope.name }))} onChange={value => { if (!scopeLoading && !blocked && getAuthority(Number(value)) != null) setSelected(Number(value)); }} />
        : <View style={{ gap: 4 }}>
          <Text variant="labelLarge">Last confirmed pharmacy</Text>
          <Text>{scopes.find(scope => scope.id === selected)?.name ?? scopes[0].name}</Text>
          {scopes.length > 1 && <Text variant="bodySmall">And {scopes.length - 1} other previously confirmed {scopes.length === 2 ? 'pharmacy' : 'pharmacies'}.</Text>}
        </View>
        : scopeState.kind === 'ready' && <Text>No pharmacy currently authorizes leave administration for this account.</Text>}
      {next !== null && scopeState.kind !== 'error' && <Button disabled={scopeLoading || blocked} onPress={() => void loadScopes(next)}>Load more authorized pharmacies</Button>}
    </Section>
    {selected && scopes.some(scope => scope.id === selected) && <LeavePharmacy key={`${accountKey}:${selected}`}
      accountKey={accountKey} accountId={accountId} pharmacyId={selected} onBlocked={updateBlocked}
      authorityReady={scopeConfirmed && getAuthority(selected) != null} getAuthority={getAuthority} />}
  </ParityPage>;
}

function LeavePharmacy({ accountKey, accountId, pharmacyId, onBlocked, authorityReady, getAuthority }: {
  accountKey: string; accountId: number; pharmacyId: number; onBlocked: (value: boolean) => void;
  authorityReady: boolean; getAuthority: (pharmacyId: number) => number | null;
}) {
  const [sessionGeneration] = useState(getSessionGeneration);
  const [workspace] = useState(() => {
    const isCurrent = () => getSessionGeneration() === sessionGeneration;
    return createLeaveAdministrationWorkspace(accountKey, pharmacyId, {
      ...workforce,
      // A read may wait for secure saved-command restoration before it starts.
      // Recheck parent authority at dispatch without invalidating the command store.
      getLeaveAdministration: (site, query) => getAuthority(site) != null
        ? workforce.getLeaveAdministration(site, query)
        : Promise.reject(new Error('Check pharmacy access before loading its leave records.')),
    }, { isCurrent, storage: bindNativeLeavePending(accountId, pharmacyId, isCurrent) });
  });
  const [view, setView] = useState(workspace.snapshot);
  const [kind, setKind] = useState<LeaveAdministrationCommandKind>('policies');
  const [form, setForm] = useState<LeaveAdminForm>({});
  const [exportError, setExportError] = useState('');
  const mounted = useRef(true);
  useFocusEffect(useCallback(() => {
    mounted.current = true;
    const stop = workspace.subscribe(setView);
    if (authorityReady && getAuthority(pharmacyId) != null) void workspace.load();
    return () => { mounted.current = false; stop(); };
  }, [workspace, authorityReady, getAuthority, pharmacyId]));
  useEffect(() => () => onBlocked(false), [onBlocked]);
  useEffect(() => { onBlocked(view.busy || view.pending); }, [view.busy, view.pending, onBlocked]);
  useEffect(() => {
    if (view.data && !view.pending) {
      setForm(defaultLeaveAdminForm(view.data));
      setKind(previous => canAdministerLeave(view.data!, previous) ? previous
        : LEAVE_ADMIN_ACTIONS.find(action => canAdministerLeave(view.data!, action.value))?.value ?? 'policies');
    }
  }, [view.data, view.pending]);
  const canUsePharmacy = () => authorityReady && getAuthority(pharmacyId) != null;
  const withAuthority = (action: () => void) => { if (canUsePharmacy()) action(); };
  const data = view.data, disabled = !canUsePharmacy() || view.loading || view.busy || view.pending || Boolean(view.preview);
  const change = (name: string, value: string) => {
    if (disabled) return;
    setForm(previous => ({ ...previous, [name]: value,
      ...(name !== 'confirm_staffing' ? { confirm_staffing: '' } : {}),
      ...(name !== 'confirm_dated' ? { confirm_dated: '' } : {}),
      ...(name === 'ordinary_source' ? { confirm_pattern: '' } : {}),
      ...(name === 'membership_id' ? { engagement_id: '', confirm_pattern: '' } : {}),
      ...(name === 'account_id' ? { leave_id: '' } : {}) }));
  };
  const exportCsv = async () => {
    const authority = getAuthority(pharmacyId);
    const current = () => mounted.current && getSessionGeneration() === sessionGeneration
      && authority != null && getAuthority(pharmacyId) === authority;
    if (disabled || !current()) return;
    let file: File | null = null; setExportError('');
    try {
      const { csv, filename } = await workforce.downloadLeaveLedgerCsv(pharmacyId);
      if (!current()) return;
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable on this device.');
      if (!current()) return;
      file = new File(Paths.cache, `${Date.now()}-${filename}`); file.write(csv);
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export certified leave ledger' });
    } catch (error) { if (current()) setExportError(leaveAdministrationError(error)); }
    finally { if (file?.exists) file.delete(); }
  };
  // Keep the workspace and its pending-command store intact while withholding
  // private records and actions. Permission refresh never retries a command.
  if (!canUsePharmacy()) return view.pending
    ? <InfoNote title="Pending action kept" tone="warning">Confirm pharmacy access before you retry the saved action.</InfoNote>
    : null;

  return <View style={{ gap: 16 }}>
    {view.loading && <Text accessibilityRole="progressbar" accessibilityLabel="Loading current certified leave records">Loading current certified leave records…</Text>}
    {!data && view.error && <InfoNote title="Unable to load pharmacy" tone="warning">{view.error}<Button onPress={() => withAuthority(() => void workspace.load())}>Retry</Button></InfoNote>}
    {view.pending && <InfoNote title="Result not confirmed" tone="warning">A submitted action has no confirmed result yet. Its exact request is retained for this account and pharmacy. Retry it before editing or starting another operation.
      {pendingLeaveCommandLines(view.pendingCommand, data).map(line => <Text key={line}>{line}</Text>)}
      <Button disabled={view.busy} onPress={() => withAuthority(() => void workspace.retry())}>Retry same action</Button></InfoNote>}
    {data && <>
      <Section title={data.pharmacy_name} description={`Pharmacy time zone: ${data.timezone}. Use dates with an explicit offset. Missing balances are uninitialized; a certified zero is shown as zero.`}>
        {data.next_membership_cursor !== null && <Text>Showing a bounded employee page. Finish the current action before moving to another page.</Text>}
        <Button disabled={disabled} onPress={() => withAuthority(() => void workspace.load({}))}>First employee page</Button>
        {data.next_membership_cursor !== null && <Button disabled={disabled} onPress={() => withAuthority(() => void workspace.load({ after_membership_id: data.next_membership_cursor! }))}>Next employee page</Button>}
      </Section>
      <LeaveBalanceAccounts accounts={data.accounts} loading={view.loading} disabled={disabled} manager onRefresh={() => withAuthority(() => void workspace.load())} />
      <Section title="Certified employment and sources">
        {!data.certifications.length && <Text>No employee&apos;s coverage and ordinary hours have been certified on this page.</Text>}
        {data.certifications.map(row => <View key={row.id} style={{ gap: 4 }}>
          <Text variant="titleSmall">{data.memberships.find(member => member.id === row.membership_id)?.name} · revision {row.version}</Text>
          <Text>{row.coverage.instrument.replace(/_/g, ' ')} · {row.effective_from} to {row.effective_to || 'ongoing'}.</Text>
          <Text>Annual {row.coverage.annual_weeks} ordinary weeks; shared personal/carer {row.coverage.personal_weeks} ordinary weeks.</Text>
          <Text>{'mode' in row.ordinary_schedule ? 'Only separately certified dates supply ordinary hours.' : `Complete ${row.ordinary_schedule.cycle_days}-day cycle from ${row.ordinary_schedule.anchor_date}.`} Evidence: {row.source_reference}</Text>
        </View>)}
        {data.dated_hours?.map(row => <Text key={row.id}>Employee #{row.membership_id}: dated ordinary hours {row.start_date} to {row.end_date} · revision {row.version}. Evidence: {row.source_reference}</Text>)}
        {data.sources.map(row => <Text key={row.id}>Account #{row.account_id}: {row.mode === 'STANDALONE' ? 'Standalone accrual' : 'External certified source'} · cutover {row.cutover_at} · revision {row.version}.</Text>)}
        {data.accrual_reviews?.map(row => row.status === 'REVIEW_REQUIRED'
          ? <InfoNote key={row.id} title={`Account #${row.account_id} requires review`} tone="warning">{row.detail} {row.entry_id ? `Earned credit was retained as entry #${row.entry_id}.` : 'No guessed accrual was posted.'}</InfoNote>
          : <Text key={row.id}>Account #{row.account_id}: {row.status === 'EXTERNAL' ? 'External source; automatic accrual disabled' : `Completed service reviewed through ${row.through}`}.</Text>)}
        {!!data.accounts.length && !data.sources.length && <InfoNote title="Source selection required" tone="warning">Select the explicit balance source after certifying openings. No accrual source is assumed.</InfoNote>}
      </Section>
      {data.can_designate_administrators && <Section title="Administrator designation history">
        {data.administrator_history?.map(row => <Text key={row.id}>Account #{row.user_id} · revision {row.version} · {row.enabled ? row.operations.join(', ') : 'Revoked'} · {row.reason}</Text>)}
        {data.next_grant_cursor && <Button disabled={disabled} onPress={() => withAuthority(() => void workspace.load({ before_grant_id: data.next_grant_cursor! }))}>Earlier designation history</Button>}
        {data.next_administrator_cursor && <Button disabled={disabled} onPress={() => withAuthority(() => void workspace.load({ after_admin_user_id: data.next_administrator_cursor! }))}>More existing pharmacy administrators</Button>}
      </Section>}
      {LEAVE_ADMIN_ACTIONS.some(action => canAdministerLeave(data, action.value)) && <Section title="Record a leave operation">
        <LeaveSelect label="Leave operation" value={kind} disabled={disabled}
          options={LEAVE_ADMIN_ACTIONS.filter(action => canAdministerLeave(data, action.value))}
          onChange={value => { if (!disabled && canUsePharmacy()) { setKind(value as LeaveAdministrationCommandKind); setForm(defaultLeaveAdminForm(data)); } }} />
        <Text>{LEAVE_ADMIN_ACTIONS.find(action => action.value === kind)?.description}</Text>
        {kind === 'certifications' && !data.engagements.length && <InfoNote title="Employment source required">Create the authoritative dated employment engagement before certifying leave hours. Payroll setup is optional.</InfoNote>}
        {leaveAdminFields(kind, data, form).map(field => <View key={field.name} style={{ gap: 4 }}>
          {field.options ? <LeaveSelect label={field.label} value={form[field.name] ?? ''} options={field.options}
            disabled={disabled} onChange={value => change(field.name, value)} />
            : <Field label={field.label} value={form[field.name] ?? ''} multiline={field.multiline} disabled={disabled} onChangeText={value => change(field.name, value)} />}
          {field.help && <Text variant="bodySmall">{field.help}</Text>}
        </View>)}
        {view.preview && <View style={{ gap: 8 }}><Text variant="titleSmall">Review the exact certified opening batch</Text>
          <Text>Source: {view.preview.request.source_reference}. Cutover: {view.preview.request.cutover_policy}.</Text>
          {view.preview.request.rows.map(row => <Text key={`${row.membership_id}:${row.account_code}`}>
            {data.memberships.find(member => member.id === row.membership_id)?.name} (#{row.membership_id}) · {row.account_code} · {leaveBalanceQuantity(row.quantity, row.unit)} · as of {row.as_of}
          </Text>)}
          <Button disabled={view.busy || view.pending} onPress={() => withAuthority(() => void workspace.confirmOpening())}>Confirm certified openings</Button>
          <Button disabled={view.busy || view.pending} onPress={() => withAuthority(() => workspace.discardPreview())}>Edit preview</Button>
        </View>}
        {view.error && <InfoNote title="Operation needs review" tone="warning">{view.error}</InfoNote>}
        {view.notice && <InfoNote title="Recorded">{view.notice}</InfoNote>}
        {!view.preview && <Button mode="contained" disabled={disabled} onPress={() => withAuthority(() => kind === 'opening-import'
          ? void workspace.previewOpening(form) : void workspace.submit(kind, form))}>
          {kind === 'opening-import' ? 'Preview certified openings' : 'Record operation'}
        </Button>}
      </Section>}
      {data.capabilities.includes('READ_BALANCES') && <Button disabled={disabled} onPress={() => void exportCsv()}>Share complete leave ledger CSV</Button>}
      {view.error && !LEAVE_ADMIN_ACTIONS.some(action => canAdministerLeave(data, action.value)) && <InfoNote title="Operation needs review" tone="warning">{view.error}</InfoNote>}
      {exportError && <InfoNote title="Export unavailable" tone="warning">{exportError}</InfoNote>}
    </>}
  </View>;
}
