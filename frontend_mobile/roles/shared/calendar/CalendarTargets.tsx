import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import { Button, Card, Checkbox, HelperText, Menu, ProgressBar, Text, TextInput, useTheme } from 'react-native-paper';
import { randomUUID } from 'expo-crypto';
import {
  ApiError, createTarget, createTargetsForStores, groupTargetPortfolio, listTargets, listTargetContributions, listTargetPortfolio, manageTarget,
  newTarget, recordTargetContribution, targetAmount, targetDay,
  targetFormReady, targetPeriods, targetRoles, validTargetAmount, voidTargetContribution,
  type PharmacyTarget, type TargetEntry, type TargetFields, type TargetList, type TargetPeriod,
} from '@chemisttasker/shared-core';

type Portfolio = Awaited<ReturnType<typeof listTargetPortfolio>>;
type Management = { target: PharmacyTarget; action: 'adjust' | 'end'; goal: string; effective: 'current' | 'next' };

const pendingContributions = new Map<string, { amount: string; key: string; period: string }>();
const retryMessage = 'Couldn’t confirm the contribution. Retrying won’t count it twice.';

const statusText = { active: 'Active', paused: 'Paused', ended: 'Ended', scheduled: 'Scheduled', completed: 'Completed' } as const;

function percentComplete(row: PharmacyTarget) {
  const goal = Number(row.goal), total = Number(row.total);
  if (!(goal > 0)) return 0;
  return total < goal ? Math.min(99, Math.round(total * 100 / goal)) : Math.round(total * 100 / goal);
}

export default function CalendarTargets({ pharmacy, name }: { pharmacy: number; name: string }) {
  const theme = useTheme();
  const [data, setData] = useState<TargetList | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState<{ target: number; period: string; text: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [date, setDate] = useState('');
  const [lookupDate, setLookupDate] = useState('');
  const [reload, refresh] = useState(0);
  const [draft, setDraft] = useState<TargetFields | null>(null);
  const [presetMenu, setPresetMenu] = useState(false);
  const [viewAcross, setViewAcross] = useState(false);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [portfolioError, setPortfolioError] = useState(false);
  const [storePicker, setStorePicker] = useState(false);
  const [chosenStores, setChosenStores] = useState<number[]>([]);
  const [comparisonMenu, setComparisonMenu] = useState(false);
  const [comparisonKey, setComparisonKey] = useState('');
  const [management, setManagement] = useState<Management | null>(null);
  const [recording, setRecording] = useState<PharmacyTarget | null>(null);
  const [amount, setAmount] = useState('1');
  const [history, setHistory] = useState<{ target: PharmacyTarget; rows: TargetEntry[] } | null>(null);
  const [confirmVoid, setConfirmVoid] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const pending = recording && pendingContributions.get(`${pharmacy}:${recording.id}`);

  // A new store or date must never show, or act on, the previous selection's targets.
  useEffect(() => { setData(null); setError(''); }, [pharmacy, date]);

  useEffect(() => {
    const abort = new AbortController();
    listTargets(pharmacy, date || undefined, abort.signal).then(result => {
      if (!abort.signal.aborted) { setData(result); setError(''); }
    }).catch(() => { if (!abort.signal.aborted) { setData(null); setError('Couldn’t load targets.'); } });
    return () => abort.abort();
  }, [pharmacy, date, reload]);

  const portfolioNeeded = Boolean(data?.can_manage) && (viewAcross || draft !== null);
  useEffect(() => {
    if (!portfolioNeeded) { setPortfolio(null); setPortfolioError(false); return; }
    const abort = new AbortController();
    setPortfolio(null); setPortfolioError(false);
    listTargetPortfolio(date || undefined, abort.signal).then(result => {
      if (!abort.signal.aborted) setPortfolio(result);
    }).catch(() => { if (!abort.signal.aborted) setPortfolioError(true); });
    return () => abort.abort();
  }, [pharmacy, date, reload, portfolioNeeded]);

  const groups = useMemo(() => groupTargetPortfolio(portfolio?.items ?? []), [portfolio]);
  const comparison = groups.find(group => group.id === comparisonKey) ?? groups[0];
  const managerView = Boolean(data?.can_manage) && viewAcross;
  const stores = portfolio?.pharmacies ?? [{ id: pharmacy, name, today: data?.today ?? '' }];
  const earliestStart = stores.filter(store => chosenStores.includes(store.id))
    .reduce((latest, store) => store.today > latest ? store.today : latest, '');
  const readyToSave = Boolean(draft && targetFormReady(draft) && chosenStores.length && draft.starts_on >= earliestStart
    && chosenStores.every(id => stores.some(store => store.id === id)));

  const update = (fields: Partial<TargetFields>) => setDraft(value => value ? { ...value, ...fields } : null);
  async function action(run: () => Promise<void>, failure: string) {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage(''); setNotice('');
    try { await run(); } catch { setMessage(failure); }
    finally { running.current = false; setBusy(false); }
  }

  async function readHistory(target: PharmacyTarget) {
    const result = await listTargetContributions(pharmacy, target.id, target.period_start);
    setHistory({ target, rows: result.items });
  }

  function record() {
    if (!recording || running.current) return;
    const slot = `${pharmacy}:${recording.id}`;
    const retry = pendingContributions.get(slot) ?? pending;
    if (!retry && (!recording.can_record || !validTargetAmount(amount, recording.unit))) return;
    const request = retry || { amount, key: randomUUID(), period: recording.period_start };
    pendingContributions.set(slot, request);
    void action(async () => {
      try {
        await recordTargetContribution(pharmacy, recording.id, request.amount, request.key, request.period);
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status < 400 || cause.status >= 500) throw cause;
        if (pendingContributions.get(slot) === request) pendingContributions.delete(slot);
        setMessage(cause.message);
        return;
      }
      if (pendingContributions.get(slot) === request) pendingContributions.delete(slot);
      const confirmation = `Recorded +${targetAmount(request.amount, recording.unit)}`;
      setReceipt({ target: recording.id, period: request.period, text: confirmation });
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(confirmation);
      setRecording(null);
      refresh(value => value + 1);
    }, retryMessage);
  }

  function applyManagement(target: PharmacyTarget, input: Parameters<typeof manageTarget>[2]) {
    void action(async () => {
      await manageTarget(pharmacy, target.id, input);
      setNotice({ adjust: 'Goal saved.', pause: 'Target paused.', resume: 'Target resumed.', end: 'Target ended. History is still available.' }[input.action]);
      setManagement(null);
      refresh(n => n + 1);
    }, 'Couldn’t save this change. Refresh the target before trying again.');
  }

  function changeView(across: boolean) {
    setViewAcross(across); setDraft(null); setStorePicker(false); setManagement(null);
    setRecording(null); setHistory(null); setConfirmVoid(null); setMessage(''); setNotice('');
  }

  function changeDate(value: string) {
    setDate(value); setPortfolio(null); setRecording(null); setHistory(null);
    setConfirmVoid(null); setManagement(null); setMessage('');
    refresh(n => n + 1);
  }

  const buttons = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;
  return <View accessibilityLabel="Pharmacy KPIs" style={{ gap: 12 }}>
    <Card mode="outlined" style={{ borderTopWidth: 3, borderTopColor: theme.colors.primary }}>
      <Card.Content style={{ gap: 6 }}>
        <Text variant="labelMedium" style={{ color: theme.colors.primary }}>PHARMACY PERFORMANCE</Text>
        <Text variant="headlineSmall" accessibilityRole="header">Pharmacy targets</Text>
        <Text variant="bodyMedium">{managerView ? 'Managed pharmacies · shared KPI periods' : `${name} · shared team progress`}</Text>
        {data?.can_manage && <View style={buttons} accessibilityLabel="KPI view">
          <Button mode={!managerView ? 'contained-tonal' : 'outlined'} accessibilityState={{ selected: !managerView }}
            disabled={busy} onPress={() => changeView(false)}>This store</Button>
          <Button mode={managerView ? 'contained-tonal' : 'outlined'} accessibilityState={{ selected: managerView }}
            disabled={busy} onPress={() => changeView(true)}>Across stores</Button>
        </View>}
        {data?.can_manage && !draft && <Button mode="contained" disabled={busy} onPress={() => {
          changeView(false); setChosenStores([pharmacy]); setDraft(newTarget(data.today));
        }}>Set target</Button>}
      </Card.Content>
    </Card>
    {message !== '' && !recording && <HelperText type="error" accessibilityRole="alert">{message}</HelperText>}
    {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
    {data?.can_manage && draft && <Card mode="outlined"><Card.Content style={{ gap: 12 }}>
      <Text accessibilityRole="header" variant="titleLarge">Set a pharmacy target</Text>
      <Button mode="outlined" disabled={busy} accessibilityState={{ expanded: storePicker }} onPress={() => setStorePicker(v => !v)}>
        {chosenStores.length === 1 && chosenStores[0] === pharmacy ? `Stores: ${name}` : `Stores selected: ${chosenStores.length}`}
      </Button>
      {storePicker && <View>
        <Text variant="bodySmall">The same target will be set for each selected store.</Text>
        {portfolioError ? <View>
          <Text accessibilityRole="alert">Couldn’t load your other stores.</Text>
          <Button onPress={() => refresh(n => n + 1)}>Retry stores</Button>
        </View> : !portfolio ? <Text accessibilityLiveRegion="polite">Loading stores…</Text>
          : portfolio.pharmacies.map(store => <Checkbox.Item key={store.id} label={store.name} disabled={busy}
            status={chosenStores.includes(store.id) ? 'checked' : 'unchecked'} onPress={() =>
              setChosenStores(ids => ids.includes(store.id) ? ids.filter(id => id !== store.id) : [...ids, store.id])
            } />)}
      </View>}
      <Menu visible={presetMenu} onDismiss={() => setPresetMenu(false)} anchor={<Button mode="outlined" onPress={() => setPresetMenu(true)}>
        {data?.presets.find(row => row.id === draft.preset)?.title || 'Choose preset or custom KPI'}
      </Button>}>
        <Menu.Item title="Custom KPI" onPress={() => { update({ preset: '', title: '', unit: 'count', roles: [] }); setPresetMenu(false); }} />
        {data?.presets.map(row => <Menu.Item key={row.id} title={row.title} onPress={() => {
          update({ preset: row.id, title: row.title, unit: row.unit, roles: row.roles }); setPresetMenu(false);
        }} />)}
      </Menu>
      <TextInput mode="outlined" label="Target name" value={draft.title} onChangeText={title => update({ title })} />
      {!draft.preset && <View style={buttons}>{(['count', 'aud'] as const).map(unit =>
        <Button key={unit} mode={unit === draft.unit ? 'contained-tonal' : 'outlined'} onPress={() => update({ unit })}>{unit === 'aud' ? 'AUD' : 'Count'}</Button>)}</View>}
      <TextInput mode="outlined" label={draft.unit === 'aud' ? 'Target amount (AUD)' : 'Target quantity'} keyboardType={draft.unit === 'aud' ? 'decimal-pad' : 'number-pad'} value={draft.goal} onChangeText={goal => update({ goal })} />
      <Text variant="labelLarge">Period</Text><View style={buttons}>{targetPeriods.map(([id, label]) =>
        <Button key={id} mode={draft.period === id ? 'contained-tonal' : 'outlined'} accessibilityState={{ selected: draft.period === id }}
          onPress={() => update({ period: id as TargetPeriod, repeats: id !== 'custom', ends_on: null })}>{label}</Button>)}</View>
      <TextInput mode="outlined" label="Start date (YYYY-MM-DD)" value={draft.starts_on} onChangeText={starts_on => update({ starts_on })} autoCapitalize="none" />
      {draft.starts_on && earliestStart && draft.starts_on < earliestStart && <HelperText type="error" accessibilityRole="alert">
        Choose {targetDay(earliestStart)} or later for these stores.
      </HelperText>}
      {draft.period === 'custom' ? <TextInput mode="outlined" label="End date (YYYY-MM-DD)" value={draft.ends_on || ''} onChangeText={ends_on => update({ ends_on })} autoCapitalize="none" />
        : <Checkbox.Item label="Repeat each period" status={draft.repeats ? 'checked' : 'unchecked'} onPress={() => update({ repeats: !draft.repeats })} />}
      {draft.unit === 'count' ? <View><Text variant="labelLarge">Who can contribute?</Text>
        {targetRoles.map(([id, label]) => <Checkbox.Item key={id} label={label} disabled={data?.presets.some(preset => preset.id === draft.preset && preset.roles_locked)} status={draft.roles.includes(id) ? 'checked' : 'unchecked'}
          onPress={() => update({ roles: draft.roles.includes(id) ? draft.roles.filter(role => role !== id) : [...draft.roles, id] })} />)}</View>
        : <Text>Only authorised pharmacy managers can view or record financial targets.</Text>}
      <View style={buttons}>
        <Button disabled={busy} onPress={() => { setDraft(null); setStorePicker(false); setMessage(''); }}>Cancel</Button>
        <Button mode="contained" disabled={busy || !readyToSave} onPress={() => void action(async () => {
          if (chosenStores.length === 1 && chosenStores[0] === pharmacy) {
            await createTarget(pharmacy, draft);
            setDate(draft.starts_on === data?.today ? '' : draft.starts_on);
            setLookupDate('');
            setNotice('Target set.');
          } else {
            await createTargetsForStores(chosenStores, draft);
            if (chosenStores.length > 1) {
              setViewAcross(true); setDate(draft.starts_on); setLookupDate('');
              setNotice(`Target set for ${chosenStores.length} stores.`);
            } else {
              const destination = portfolio?.pharmacies.find(store => store.id === chosenStores[0])?.name || 'the selected store';
              setNotice(`Target set for ${destination}. Switch pharmacy to view it.`);
            }
          }
          setDraft(null); setStorePicker(false);
          refresh(n => n + 1);
        }, 'Couldn’t create the target. Check the date, amount or existing targets.')}>Save target</Button>
      </View>
    </Card.Content></Card>}
    <View style={{ gap: 6 }}>
      <TextInput mode="outlined" label="View targets on (YYYY-MM-DD)" value={lookupDate} onChangeText={setLookupDate} placeholder={date || data?.today} autoCapitalize="none" />
      <View style={buttons}>
        <Button mode="outlined" disabled={busy || !/^\d{4}-\d{2}-\d{2}$/.test(lookupDate)} onPress={() => changeDate(lookupDate)}>View date</Button>
        {date !== '' && <Button disabled={busy} onPress={() => { setLookupDate(''); changeDate(''); }}>Current targets</Button>}
      </View>
    </View>
    {managerView && <Card mode="outlined"><Card.Content style={{ gap: 10 }}>
      <Text variant="titleLarge" accessibilityRole="header">Across stores</Text>
      <Text variant="bodyMedium">Compare the same KPI for matching dates and periods.</Text>
      {portfolioError ? <View>
        <Text accessibilityRole="alert">Couldn’t load your stores’ KPIs.</Text>
        <Button onPress={() => refresh(n => n + 1)}>Retry comparison</Button>
      </View> : !portfolio ? <Text accessibilityLiveRegion="polite">Loading store comparisons…</Text>
        : comparison ? <>
          <Menu visible={comparisonMenu} onDismiss={() => setComparisonMenu(false)}
            anchor={<Button mode="outlined" accessibilityLabel="Choose KPI to compare" onPress={() => setComparisonMenu(true)}>
              {comparison.title}
            </Button>}>
            {groups.map(group => <Menu.Item key={group.id}
              title={`${group.title} · ${targetDay(group.period_start)} – ${targetDay(group.period_end)}`}
              onPress={() => { setComparisonKey(group.id); setComparisonMenu(false); }} />)}
          </Menu>
          <Text variant="bodySmall">{targetDay(comparison.period_start)} – {targetDay(comparison.period_end)}</Text>
          {comparison.rows.map(row => <View key={`${row.pharmacy_id}:${row.id}`} style={{ gap: 3, paddingVertical: 6 }}>
            <Text variant="titleMedium">{row.pharmacy_name}</Text>
            <Text>{`${targetAmount(row.total, row.unit)} / ${targetAmount(row.goal, row.unit)} · ${percentComplete(row)}%${
              row.status && row.status !== 'active' ? ` · ${statusText[row.status]}` : ''}`}</Text>
            <ProgressBar accessibilityLabel={`${row.pharmacy_name}: ${percentComplete(row)} percent of goal`}
              progress={Math.min(1, percentComplete(row) / 100)} />
          </View>)}
        </> : <Text>No matching KPIs for two or more stores in this period. Choose another date or set the same KPI across stores.</Text>}
    </Card.Content></Card>}
    {error ? <View><Text accessibilityRole="alert">{error}</Text><Button mode="outlined" onPress={() => refresh(n => n + 1)}>Retry</Button></View>
      : !data ? <Text accessibilityLiveRegion="polite">Loading targets…</Text>
        : !managerView && !data.items.length && <Text>{data.can_manage ? 'No targets for this date. Set a target to get started.' : 'No targets for you on this date.'}</Text>}
    {!managerView && data?.items.map(target => {
      const percent = percentComplete(target);
      const progress = Math.min(1, percent / 100);
      const managerActions = data.can_manage && target.can_manage;
      const retry = pendingContributions.get(`${pharmacy}:${target.id}`);
      return <Card key={target.id} mode="outlined"><Card.Content style={{ gap: 10 }}>
        <Text variant="titleLarge" accessibilityRole="header">{target.title}</Text>
        <Text variant="bodyMedium">{targetDay(target.period_start)} – {targetDay(target.period_end)}</Text>
        <Text variant="headlineSmall">{targetAmount(target.total, target.unit)} / {targetAmount(target.goal, target.unit)}</Text>
        <ProgressBar accessibilityLabel={`${target.title}: ${percent} percent`} progress={progress} />
        <Text>{target.status && target.status !== 'active' ? statusText[target.status] : percent >= 100 ? 'Target reached' : 'In progress'} · Your contribution: {targetAmount(target.mine, target.unit)}</Text>
        {target.next_goal && data.can_manage && <Text variant="bodySmall">
          Next goal: {targetAmount(target.next_goal.goal, target.unit)} from {targetDay(target.next_goal.effective_on)}
        </Text>}
        {receipt?.target === target.id && receipt.period === target.period_start && <Text style={{ color: theme.colors.primary }} accessibilityLiveRegion="polite">{receipt.text}</Text>}
        <View style={buttons}>
          {(target.can_record || retry) && <Button mode="contained" disabled={busy} onPress={() => {
            setMessage(retry ? retryMessage : ''); setReceipt(null); setRecording(target);
            setAmount(retry?.amount ?? (target.unit === 'aud' ? '' : '1'));
          }}>{retry ? 'Resume pending contribution' : 'Record contribution'}</Button>}
          <Button mode="outlined" disabled={busy} onPress={() => void action(() => readHistory(target), 'Couldn’t load history. Try again.')}>
            {data.can_manage ? 'History' : 'My history'}
          </Button>
        </View>
        {managerActions && target.status && target.status !== 'ended' && target.status !== 'completed' && <>
          <View style={buttons}>
            <Button mode="outlined" disabled={busy} onPress={() => {
              setMessage('');
              setManagement({ target, action: 'adjust', goal: target.next_goal?.goal ?? target.goal,
                effective: target.can_adjust_next ? 'next' : 'current' });
            }}>Adjust goal</Button>
            {(target.status === 'active' || target.status === 'paused') && <Button mode="outlined" disabled={busy}
              onPress={() => { setManagement(null); applyManagement(target, { action: target.status === 'paused' ? 'resume' : 'pause' }); }}>
              {target.status === 'paused' ? 'Resume target' : 'Pause target'}
            </Button>}
            <Button disabled={busy} onPress={() => {
              setMessage(''); setManagement({ target, action: 'end', goal: target.goal, effective: 'current' });
            }}>End target</Button>
          </View>
          {management?.target.id === target.id && <View style={{ gap: 8 }}>
            {management.action === 'adjust' ? <>
              <TextInput mode="outlined" label={target.unit === 'aud' ? 'New goal (AUD)' : 'New goal'} value={management.goal}
                keyboardType={target.unit === 'aud' ? 'decimal-pad' : 'number-pad'} disabled={busy}
                onChangeText={goal => setManagement(value => value ? { ...value, goal } : null)} />
              {target.can_adjust_next && <View style={buttons}>{(['next','current'] as const).map(effective =>
                <Button key={effective} mode={effective === management.effective ? 'contained-tonal' : 'outlined'}
                  accessibilityState={{ selected: effective === management.effective }} disabled={busy}
                  onPress={() => setManagement(value => value ? { ...value, effective } : null)}>
                  {effective === 'next' ? 'Next period' : 'This period'}
                </Button>)}</View>}
              <Text variant="bodySmall">Closed periods keep their original goals and results.</Text>
            </> : <Text variant="bodyMedium">End this target? New contributions will stop. Its history will still be available.</Text>}
            <View style={buttons}>
              <Button disabled={busy} onPress={() => { setManagement(null); setMessage(''); }}>Cancel change</Button>
              {management.action === 'end' ? <Button mode="contained" disabled={busy}
                onPress={() => applyManagement(target, { action: 'end' })}>Confirm end target</Button>
                : <Button mode="contained" disabled={busy || !validTargetAmount(management.goal, target.unit)}
                  onPress={() => applyManagement(target, { action: 'adjust', goal: management.goal, effective: management.effective })}>
                  Save goal
                </Button>}
            </View>
          </View>}
        </>}
        {recording?.id === target.id && <View style={{ gap: 8 }}>
          {message !== '' && <HelperText type="error" accessibilityRole="alert">{message}</HelperText>}
          <TextInput label={target.unit === 'aud' ? 'Amount (AUD)' : 'Quantity'} mode="outlined" keyboardType={target.unit === 'aud' ? 'decimal-pad' : 'number-pad'} value={pending?.amount ?? amount}
            onChangeText={setAmount} disabled={busy || Boolean(pending)} />
          <View style={buttons}>
            <Button disabled={busy} onPress={() => { setRecording(null); setMessage(''); }}>{pending ? 'Close for now' : 'Cancel'}</Button>
            <Button mode="contained" disabled={busy || (!pending && (!target.can_record || !validTargetAmount(amount, target.unit)))} onPress={record}>{pending && !busy ? 'Retry contribution' : 'Record'}</Button>
          </View>
        </View>}
        {history?.target.id === target.id && <View style={{ gap: 8 }}><Text variant="titleMedium">Contribution history</Text>
          {!history.rows.length && <Text>No contributions yet.</Text>}
          {history.rows.map(row => <View key={row.id}>
            <Text>{targetAmount(row.value, target.unit)}{row.actor ? ` · ${row.actor}` : ''}{row.voided_at ? ' · Corrected' : ''}</Text>
            {data.can_manage && !row.voided_at && <Button disabled={busy} onPress={() => {
              if (confirmVoid !== row.id) { setConfirmVoid(row.id); return; }
              void action(async () => {
                await voidTargetContribution(pharmacy, target.id, row.id);
                setConfirmVoid(null); refresh(n => n + 1); await readHistory(target);
              }, 'Couldn’t confirm the correction. Retry to check it.');
            }}>{confirmVoid === row.id ? 'Confirm remove from total' : 'Correct contribution'}</Button>}
          </View>)}
          <Button disabled={busy} onPress={() => { setHistory(null); setConfirmVoid(null); }}>Close history</Button>
        </View>}
      </Card.Content></Card>;
    })}
  </View>;
}
