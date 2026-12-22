import { formatSlotLabel, pharmacyZoneLabel } from '@chemisttasker/shared-core';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncScope, pharmacyUnavailability, type PharmacyUnavailableTeam, type PharmacyUnavailableWindow } from '@chemisttasker/shared-core';
import { ChoiceChips, Field, InfoNote, Section } from '@/features/parity/ParityUI';

/** Mounted by the roster with an account/pharmacy key; all writes require a connection. */
export function PharmacyUnavailability({ pharmacyId }: { pharmacyId: number }) {
  const [expanded, setExpanded] = useState(false);
  const scope = useRef(createAsyncScope()).current;
  const [team, setTeam] = useState<PharmacyUnavailableTeam | null>(null);
  const [rows, setRows] = useState<PharmacyUnavailableWindow[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [date, setDate] = useState(''), [start, setStart] = useState('09:00'), [end, setEnd] = useState('17:00');
  const [allDay, setAllDay] = useState(true), [removeId, setRemoveId] = useState<number | null>(null);
  const pending = useRef(false);
  const load = async () => {
    const ticket = scope.begin('load');
    setLoading(true); setError('');
    try {
      const teams = await ticket.run(() => pharmacyUnavailability.teams());
      const ownTeam = teams.find(row => row.id === pharmacyId) || null;
      setTeam(ownTeam);
      setRows(ownTeam ? await ticket.run(() => pharmacyUnavailability.list(pharmacyId)) : []);
    } catch (e: any) {
      if (ticket.isCurrent()) { setRows([]); setError(e?.message || 'Unable to load your unavailable times.'); }
    } finally { if (ticket.isCurrent()) setLoading(false); }
  };
  useEffect(() => {
    scope.activate(); void load();
    return () => scope.dispose();
  }, [pharmacyId, scope]);

  const change = async (id?: number) => {
    if (!team || pending.current || (id === undefined && (!date || (!allDay && (!start || !end))))) return;
    const ticket = scope.begin('write');
    pending.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const network = await ticket.run(() => NetInfo.fetch());
      if (network.isConnected === false || network.isInternetReachable === false) {
        setError('Reconnect to change unavailable times. Your entries are kept here.'); return;
      }
      if (id === undefined) await ticket.run(() => pharmacyUnavailability.create({
        pharmacy: pharmacyId, date, start_time: allDay ? '00:00' : start,
        end_time: allDay ? '00:00' : end, is_all_day: allDay,
      }));
      else await ticket.run(() => pharmacyUnavailability.remove(id));
      if (id === undefined) setDate('');
      setRemoveId(null);
      setNotice(id === undefined ? 'Unavailable time saved for this pharmacy.' : 'Unavailable time removed.');
      await load();
    } catch (e: any) {
      if (ticket.isCurrent()) setError(e?.message || 'The result could not be confirmed. Refresh before trying again.');
    } finally { if (ticket.isCurrent()) { pending.current = false; setBusy(false); } }
  };

  if (loading) return <ActivityIndicator accessibilityLabel="Loading unavailable times" />;
  if (!team && !error) return null;
  if (team && !expanded && !error && !notice) {
    return <Button mode="text" onPress={() => setExpanded(true)}>My unavailable times</Button>;
  }
  return <Section title="My unavailable times" description={`Let ${team?.name || 'your pharmacy'} know when you can’t work. Your roster manager will see this. Your shifts and leave stay as they are.`}>
    {error ? <InfoNote title="Unavailable times could not be updated">{error}<Button disabled={busy} onPress={() => void load()}>Refresh</Button></InfoNote> : null}
    {notice ? <InfoNote title="Saved">{notice}</InfoNote> : null}
    {team ? <>
      <Text>Use {pharmacyZoneLabel(team.timezone)} time. An end time earlier than the start finishes the next morning.</Text>
      <Field label="Unavailable date (YYYY-MM-DD)" value={date} disabled={busy} onChangeText={setDate} />
      <ChoiceChips value={allDay ? 'ALL_DAY' : 'HOURS'} options={[{ value: 'ALL_DAY', label: 'All day' }, { value: 'HOURS', label: 'Set times' }]} disabled={busy} onChange={value => setAllDay(value === 'ALL_DAY')} />
      {!allDay ? <><Field label="Unavailable from (HH:mm)" value={start} disabled={busy} onChangeText={setStart} /><Field label="Unavailable until (HH:mm)" value={end} disabled={busy} onChangeText={setEnd} /></> : null}
      <Button mode="outlined" disabled={busy || !date || (!allDay && (!start || !end))} onPress={() => void change()}>Save unavailable time</Button>
      {!rows.length ? <Text>No unavailable times set for this pharmacy.</Text> : null}
      {rows.map(row => <View key={row.id} style={{ gap: 8 }}>
        <Text>{formatSlotLabel({ date: row.date, startTime: row.start_time, endTime: row.end_time, isAllDay: row.is_all_day })}</Text>
        {removeId === row.id ? <>
          <Text>Remove this unavailable time?</Text>
          <Button disabled={busy} onPress={() => setRemoveId(null)}>Keep time</Button>
          <Button disabled={busy} onPress={() => void change(row.id)}>Confirm removal</Button>
        </> : <Button disabled={busy} onPress={() => setRemoveId(row.id)}>Remove unavailable time</Button>}
      </View>)}
    </> : null}
  </Section>;
}
