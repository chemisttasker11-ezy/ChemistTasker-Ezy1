import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Checkbox, HelperText, Menu, ProgressBar, Text, TextInput, useTheme } from 'react-native-paper';
import { randomUUID } from 'expo-crypto';
import {
  createTarget, listTargets, listTargetContributions, newTarget, recordTargetContribution, targetAmount, targetDay,
  targetFormReady, targetPeriods, targetRoles, validTargetAmount, voidTargetContribution,
  type PharmacyTarget, type TargetEntry, type TargetFields, type TargetList, type TargetPeriod,
} from '@chemisttasker/shared-core';

export default function CalendarTargets({ pharmacy, name }: { pharmacy: number; name: string }) {
  const theme = useTheme();
  const [data, setData] = useState<TargetList | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [date, setDate] = useState('');
  const [lookupDate, setLookupDate] = useState('');
  const [reload, refresh] = useState(0);
  const [draft, setDraft] = useState<TargetFields | null>(null);
  const [presetMenu, setPresetMenu] = useState(false);
  const [recording, setRecording] = useState<PharmacyTarget | null>(null);
  const [amount, setAmount] = useState('1');
  const [history, setHistory] = useState<{ target: PharmacyTarget; rows: TargetEntry[] } | null>(null);
  const [confirmVoid, setConfirmVoid] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const pending = useRef<{ id: number; amount: string; key: string; period: string } | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    listTargets(pharmacy, date || undefined, abort.signal).then(result => {
      if (!abort.signal.aborted) { setData(result); setError(''); }
    }).catch(() => { if (!abort.signal.aborted) { setData(null); setError('Couldn’t load targets.'); } });
    return () => abort.abort();
  }, [pharmacy, date, reload]);

  const update = (fields: Partial<TargetFields>) => setDraft(value => value ? { ...value, ...fields } : null);
  async function action(run: () => Promise<void>, failure: string) {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage('');
    try { await run(); } catch { setMessage(failure); }
    finally { running.current = false; setBusy(false); }
  }

  async function readHistory(target: PharmacyTarget) {
    const result = await listTargetContributions(pharmacy, target.id, target.period_start);
    setHistory({ target, rows: result.items });
  }

  function record() {
    if (!recording || !validTargetAmount(amount, recording.unit) || running.current) return;
    pending.current ??= { id: recording.id, amount, key: randomUUID(), period: recording.period_start };
    const request = pending.current;
    if (request.id !== recording.id) return;
    void action(async () => {
      await recordTargetContribution(pharmacy, request.id, request.amount, request.key, request.period);
      pending.current = null;
      setRecording(null);
      refresh(value => value + 1);
    }, 'Couldn’t confirm the contribution. Retrying won’t count it twice.');
  }

  const buttons = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const;
  return <View accessibilityLabel="Pharmacy KPIs" style={{ gap: 12 }}>
    <Card mode="outlined" style={{ borderTopWidth: 3, borderTopColor: theme.colors.primary }}>
      <Card.Content style={{ gap: 6 }}>
        <Text variant="labelMedium" style={{ color: theme.colors.primary }}>PHARMACY PERFORMANCE</Text>
        <Text variant="headlineSmall" accessibilityRole="header">Pharmacy targets</Text>
        <Text variant="bodyMedium">{name} · shared team progress</Text>
        {data?.can_manage && !draft && <Button mode="contained" onPress={() => { setMessage(''); setDraft(newTarget(data.today)); }}>Set target</Button>}
      </Card.Content>
    </Card>
    {message !== '' && <HelperText type="error" accessibilityRole="alert">{message}</HelperText>}
    {draft && <Card mode="outlined"><Card.Content style={{ gap: 12 }}>
      <Text accessibilityRole="header" variant="titleLarge">Set a pharmacy target</Text>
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
      {draft.period === 'custom' ? <TextInput mode="outlined" label="End date (YYYY-MM-DD)" value={draft.ends_on || ''} onChangeText={ends_on => update({ ends_on })} autoCapitalize="none" />
        : <Checkbox.Item label="Repeat each period" status={draft.repeats ? 'checked' : 'unchecked'} onPress={() => update({ repeats: !draft.repeats })} />}
      {draft.unit === 'count' ? <View><Text variant="labelLarge">Who can contribute?</Text>
        {targetRoles.map(([id, label]) => <Checkbox.Item key={id} label={label} disabled={data?.presets.some(preset => preset.id === draft.preset && preset.roles_locked)} status={draft.roles.includes(id) ? 'checked' : 'unchecked'}
          onPress={() => update({ roles: draft.roles.includes(id) ? draft.roles.filter(role => role !== id) : [...draft.roles, id] })} />)}</View>
        : <Text>Only authorised pharmacy managers can view or record financial targets.</Text>}
      <View style={buttons}>
        <Button disabled={busy} onPress={() => { setDraft(null); setMessage(''); }}>Cancel</Button>
        <Button mode="contained" disabled={busy || !targetFormReady(draft)} onPress={() => void action(async () => {
          await createTarget(pharmacy, draft); setDraft(null); setDate(draft.starts_on === data?.today ? '' : draft.starts_on);
          refresh(n => n + 1);
        }, 'Couldn’t create the target. Check the date, amount or existing targets.')}>Save target</Button>
      </View>
    </Card.Content></Card>}
    <View style={{ gap: 6 }}>
      <TextInput mode="outlined" label="View targets on (YYYY-MM-DD)" value={lookupDate} onChangeText={setLookupDate} placeholder={date || data?.today} autoCapitalize="none" />
      <View style={buttons}>
        <Button mode="outlined" disabled={!/^\d{4}-\d{2}-\d{2}$/.test(lookupDate)} onPress={() => { setDate(lookupDate); refresh(n => n + 1); }}>View date</Button>
        {date !== '' && <Button onPress={() => { setLookupDate(''); setDate(''); }}>Current targets</Button>}
      </View>
    </View>
    {error ? <View><Text accessibilityRole="alert">{error}</Text><Button mode="outlined" onPress={() => refresh(n => n + 1)}>Retry</Button></View>
      : !data ? <Text accessibilityLiveRegion="polite">Loading targets…</Text>
        : !data.items.length && <Text>{data.can_manage ? 'No targets for this date. Set a target to get started.' : 'No targets for you on this date.'}</Text>}
    {data?.items.map(target => {
      const progress = Math.min(1, Number(target.total) / Number(target.goal));
      return <Card key={target.id} mode="outlined"><Card.Content style={{ gap: 10 }}>
        <Text variant="titleLarge" accessibilityRole="header">{target.title}</Text>
        <Text variant="bodyMedium">{targetDay(target.period_start)} – {targetDay(target.period_end)}</Text>
        <Text variant="headlineSmall">{targetAmount(target.total, target.unit)} / {targetAmount(target.goal, target.unit)}</Text>
        <ProgressBar accessibilityLabel={`${target.title}: ${Math.round(progress * 100)} percent`} progress={progress} />
        <Text>{progress >= 1 ? 'Target reached' : 'In progress'} · Your contribution: {targetAmount(target.mine, target.unit)}</Text>
        <View style={buttons}>
          {target.can_record && <Button mode="contained" disabled={Boolean(pending.current && pending.current.id !== target.id)} onPress={() => {
            setMessage(''); setRecording(target); setAmount(pending.current?.id === target.id ? pending.current.amount : target.unit === 'aud' ? '' : '1');
          }}>Record contribution</Button>}
          <Button mode="outlined" disabled={busy} onPress={() => void action(() => readHistory(target), 'Couldn’t load history. Try again.')}>
            {data.can_manage ? 'History' : 'My history'}
          </Button>
        </View>
        {recording?.id === target.id && <View style={{ gap: 8 }}>
          <TextInput label={target.unit === 'aud' ? 'Amount (AUD)' : 'Quantity'} mode="outlined" keyboardType={target.unit === 'aud' ? 'decimal-pad' : 'number-pad'} value={amount}
            onChangeText={setAmount} disabled={busy || Boolean(pending.current)} />
          <View style={buttons}>
            <Button disabled={busy} onPress={() => { setRecording(null); setMessage(''); }}>{pending.current ? 'Close for now' : 'Cancel'}</Button>
            <Button mode="contained" disabled={busy || !validTargetAmount(amount, target.unit)} onPress={record}>{pending.current && !busy ? 'Retry contribution' : 'Record'}</Button>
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
