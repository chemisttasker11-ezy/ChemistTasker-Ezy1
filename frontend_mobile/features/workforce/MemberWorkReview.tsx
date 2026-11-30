import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Modal, Portal, RadioButton, Text, TextInput } from 'react-native-paper';
import { createAsyncScope, rosterV2, type MemberRemovalAssignment } from '@chemisttasker/shared-core';

const labels: Record<string, string> = { FULL_PART_TIME: 'Own staff', LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };
const clock = (value: string, zone?: string) => new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' });

export default function MemberWorkReview({ rows, onSaved, acquire, release }: {
  rows: MemberRemovalAssignment[]; onSaved: () => Promise<void>; acquire?: () => boolean; release?: () => void;
}) {
  const [selected, setSelected] = useState<MemberRemovalAssignment | null>(null);
  const [audience, setAudience] = useState(''), [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const scope = useRef(createAsyncScope()).current, pending = useRef(false);
  useEffect(() => { scope.activate(); return () => scope.dispose(); }, [scope]);
  const priced = selected?.role === 'PHARMACIST' && audience !== 'FULL_PART_TIME';
  const submit = async () => {
    if (!selected || pending.current || !audience || (priced && !(Number(rate) > 0))) return;
    if (acquire && !acquire()) return;
    const ticket = scope.begin('cover');
    if (!ticket.isCurrent()) { release?.(); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await ticket.run(() => rosterV2.openCover({ assignment_id: selected.assignment_id,
        expected_start_at: selected.start_at, expected_end_at: selected.end_at, visibility: audience,
        ...(priced ? { fixed_rate: rate } : {}) }));
      setSelected(null);
      setNotice(result.requires_republish ? 'Cover prepared on the original shift. Republish the roster change to share it.' : 'Cover prepared on the original shift. Review and publish the roster when ready.');
      await onSaved();
    } catch (failure: any) {
      if (ticket.isCurrent()) setError(failure?.payload?.error || failure?.response?.data?.error || failure?.message || 'Refresh and review this work again.');
    } finally {
      pending.current = false; release?.();
      if (ticket.isCurrent()) setBusy(false);
    }
  };
  return <View style={{ gap: 12 }}>
    {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    {rows.map(row => <View key={row.assignment_id} style={{ gap: 6, borderBottomWidth: 1, borderColor: '#DCE4EF', paddingBottom: 10 }}>
      <Text variant="titleSmall">{row.worker_name} · {clock(row.start_at, row.timezone)} – {clock(row.end_at, row.timezone)} ({row.timezone})</Text>
      <Text>{row.kind === 'BOOKING' ? 'Confirmed work stays booked. Use the booking workflow to cancel or reassign it.' : row.cover_vacancy ? `Cover is ${row.cover_vacancy.status.toLowerCase()} on the original shift.` : 'Internal roster assignment stays assigned until you choose cover.'}</Text>
      {row.needs_unpublish && row.kind === 'INTERNAL_ROSTER' && <Text>Unpublish this shift in the roster before opening cover, then republish the reviewed change.</Text>}
      {row.can_request_cover && (!row.cover_vacancy || row.cover_vacancy.audience === 'FULL_PART_TIME') && <Button disabled={busy || row.needs_unpublish} onPress={() => { setSelected(row); setAudience(''); setRate(''); setError(''); }}>Review open cover</Button>}
    </View>)}
    <Portal><Modal visible={!!selected} onDismiss={busy ? undefined : () => setSelected(null)} contentContainerStyle={{ margin: 20, padding: 20, backgroundColor: 'white', borderRadius: 16, maxHeight: '90%' }}>
      <ScrollView contentContainerStyle={{ gap: 12 }}><Text variant="titleLarge">Open this shift for cover</Text>
        <Text>The original assignment and pay history are retained. Own staff use the internal roster. Outside cover uses the usual offer and booking confirmation process.</Text>
        <Text>{selected && `${clock(selected.start_at, selected.timezone)} – ${clock(selected.end_at, selected.timezone)}`}</Text>
        <RadioButton.Group value={audience} onValueChange={setAudience}>{selected?.cover_audiences?.map(value => <RadioButton.Item key={value} label={labels[value] || value} value={value} disabled={busy} />)}</RadioButton.Group>
        {priced && <TextInput label="Outside hourly rate ($)" keyboardType="decimal-pad" value={rate} disabled={busy} onChangeText={setRate} />}
        {!!error && <Text accessibilityRole="alert">{error}</Text>}
        <Button disabled={busy} onPress={() => setSelected(null)}>Cancel</Button><Button mode="contained" disabled={busy || !audience || (priced && !(Number(rate) > 0))} onPress={() => void submit()}>{busy ? 'Opening…' : 'Open cover'}</Button>
      </ScrollView>
    </Modal></Portal>
  </View>;
}
