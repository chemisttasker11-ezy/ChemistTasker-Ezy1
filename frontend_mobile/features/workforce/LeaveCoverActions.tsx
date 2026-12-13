import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { rosterV2, type LeaveAffectedAssignment, type WorkforceLeave } from '@chemisttasker/shared-core';
import { ChoiceChips, Field, InfoNote } from '@/features/parity/ParityUI';
import { errorMessage } from '@/features/parity/utils';

const localTime = (value: string, zone?: string) => `${new Date(value).toLocaleString(undefined, { timeZone: zone || 'UTC' })} (${zone || 'UTC'})`;

const labels: Record<string, string> = { LOCUM_CASUAL: 'Favourite locums and casuals', OWNER_CHAIN: 'Owner chain', ORG_CHAIN: 'Organisation', PLATFORM: 'Public board' };

export function LeaveCoverActions({ row, onSaved }: { row: WorkforceLeave; onSaved: () => Promise<void> }) {
  const [selected, setSelected] = useState<LeaveAffectedAssignment | null>(null);
  const [visibility, setVisibility] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (row.status !== 'APPROVED') return null;
  const needsCover = new Set(row.staffing_decisions?.filter(choice => choice.action === 'NEEDS_COVER').map(choice => choice.assignment_id));
  const shifts = (row.affected_assignments || []).filter(shift => needsCover.has(shift.assignment_id));
  const submit = async () => {
    if (!selected || pending.current || !visibility || (selected.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const vacancy = await rosterV2.openCover({ assignment_id: selected.assignment_id,
        expected_start_at: selected.start_at, expected_end_at: selected.end_at, visibility,
        ...(selected.role === 'PHARMACIST' ? { fixed_rate: rate } : {}) });
      if (!mounted.current) return;
      setSelected(null);
      setNotice(vacancy.requires_republish ? 'Cover prepared on the same shift. Republish the roster change to share it, then manage offers in Shifts.' : 'Cover is open on the same shift. Manage offers in Shifts.');
      await onSaved();
    } catch (e) {
      if (mounted.current) setError(errorMessage(e, 'Unable to open cover. Refresh the roster and try again.'));
    } finally {
      if (mounted.current) { pending.current = false; setBusy(false); }
    }
  };
  return <View style={{ gap: 8 }}>
    {notice ? <InfoNote title="Cover saved">{notice}</InfoNote> : null}
    {shifts.map(shift => <View key={shift.assignment_id} style={{ gap: 6 }}>
      <Text>{localTime(shift.start_at, shift.timezone)}{shift.cover_vacancy ? ` · cover ${shift.cover_vacancy.status.toLowerCase()}` : ''}</Text>
      {(!shift.cover_vacancy || shift.cover_vacancy.audience === 'FULL_PART_TIME') && (shift.can_request_cover || shift.cover_vacancy?.status === 'OPEN') ? <Button disabled={busy} onPress={() => { setSelected(shift); setVisibility(''); setRate(''); setError(''); }}>Open outside cover</Button> : null}
    </View>)}
    <Portal><Dialog visible={!!selected} onDismiss={() => !busy && setSelected(null)}><Dialog.Title>Open outside cover</Dialog.Title><Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 12, paddingVertical: 12 }}>
      <Text>Unpublish the shift or its roster week before opening cover, then republish the change. Original leave and pay history stays on the roster. Outside cover stays open until the usual booking payment or trial confirmation.</Text>
      <Text>{selected && `${localTime(selected.start_at, selected.timezone)} – ${localTime(selected.end_at, selected.timezone)}`}</Text>
      <Text>Cover audience</Text><ChoiceChips value={visibility} options={(selected?.cover_audiences || []).map(value => ({ value, label: labels[value] || value }))} onChange={setVisibility} disabled={busy} />
      {selected?.role === 'PHARMACIST' ? <Field label="Outside hourly rate ($)" value={rate} onChangeText={setRate} keyboardType="decimal-pad" disabled={busy} /> : null}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </ScrollView></Dialog.ScrollArea><Dialog.Actions><Button disabled={busy} onPress={() => setSelected(null)}>Cancel</Button><Button disabled={busy || !visibility || (selected?.role === 'PHARMACIST' && (!rate || Number(rate) <= 0))} loading={busy} onPress={() => void submit()}>Open cover</Button></Dialog.Actions></Dialog></Portal>
  </View>;
}
