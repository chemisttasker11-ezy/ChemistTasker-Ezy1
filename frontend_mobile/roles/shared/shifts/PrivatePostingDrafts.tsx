import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { capturePrivatePostingDraft, privatePostingDrafts, type PrivatePostingDraft, type PrivatePostingDraftWrite, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { idempotencyKey } from '@/features/parity/utils';
import { getSessionGeneration } from '@/utils/authSession';

export default function PrivatePostingDrafts({ pharmacyId, draft, onRestore, disabled }: {
  pharmacyId: number; draft: () => ShiftPostingDraft; onRestore: (row: PrivatePostingDraft) => void | Promise<void>; disabled: boolean;
}) {
  const [rows, setRows] = useState<PrivatePostingDraft[]>([]);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const selected = useRef<PrivatePostingDraft | null>(null), pending = useRef<PrivatePostingDraftWrite | null>(null);
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const running = useRef(false), alive = useRef(true);
  const operation = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || disabled) return;
    running.current = true; setBusy(true); setError(''); setMessage('');
    const session = getSessionGeneration(), intent = ++operation.current;
    const current = () => alive.current && getSessionGeneration() === session && operation.current === intent;
    try { await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403].includes(cause?.status)) { setRows([]); setOpen(false); }
      setError(cause?.payload?.detail || cause?.message || 'Unable to save the draft. Your form has been kept.');
    } }
    finally { running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    const next = await privatePostingDrafts.list(pharmacyId);
    if (current()) { setRows(next); setOpen(true); }
  });
  const save = (asNew = false) => run(async current => {
    if (asNew) { selected.current = null; pending.current = null; }
    pending.current ??= { id: selected.current?.id ?? idempotencyKey(), pharmacy_id: pharmacyId,
      expected_revision: selected.current?.revision ?? 0, payload: capturePrivatePostingDraft(draft()) };
    const submitted = pending.current;
    const row = await privatePostingDrafts.save(submitted);
    if (!current()) return;
    selected.current = row; pending.current = null;
    setMessage(JSON.stringify(capturePrivatePostingDraft(currentDraft.current())) !== JSON.stringify(submitted.payload)
      ? 'The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.'
      : 'Draft saved privately until you delete it.');
  });
  const load = (id: string) => run(async current => {
    const row = await privatePostingDrafts.get(id);
    if (!current() || row.pharmacy_id !== pharmacyId) return;
    Alert.alert('Load saved draft?', 'This replaces the form you are currently editing.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Load', onPress: async () => {
        if (!current()) return;
        try {
          await onRestore(row);
          if (!current()) return;
          selected.current = row; pending.current = null; setOpen(false);
          setMessage('Draft loaded. Review dates, rates and audience before posting.');
        } catch (cause: any) { if (current()) setError(cause?.message || 'Unable to load this draft. Your current form has been kept.'); }
      } },
    ]);
  });
  const remove = (row: PrivatePostingDraft) => {
    const session = getSessionGeneration();
    Alert.alert('Delete saved draft?', 'This does not delete any posted shift.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => { if (!alive.current || session !== getSessionGeneration()) return; void run(async current => {
      await privatePostingDrafts.remove(row.id, row.revision);
      if (!current()) return;
      setRows(previous => previous.filter(item => item.id !== row.id));
      if (selected.current?.id === row.id) { selected.current = null; pending.current = null; }
      setMessage('Saved draft deleted.');
    }); } },
    ]);
  };
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      <Button disabled={disabled || busy} onPress={() => void save()}>Save private draft</Button>
      <Button disabled={disabled || busy} onPress={() => void browse()}>My saved drafts</Button>
      <Button disabled={disabled || busy} onPress={() => void save(true)}>Save as new draft</Button>
    </View>
    {!!message && <Text accessibilityRole="alert">{message}</Text>}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    <Portal><Dialog visible={open} onDismiss={() => { if (!busy) setOpen(false); }}>
      <Dialog.Title>My saved drafts</Dialog.Title>
      <Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 16 }}>
        {!rows.length && <Text>No saved drafts for this pharmacy.</Text>}
        {rows.map(row => <View key={row.id}>
          <Text>{row.payload.roleNeeded || 'Untitled shift'} · {new Date(row.updated_at).toLocaleString()}</Text>
          <Text>{row.payload.description?.slice(0, 120) || 'No description yet'}</Text>
          <View style={{ flexDirection: 'row' }}><Button disabled={busy} onPress={() => void load(row.id)}>Load draft</Button><Button disabled={busy} onPress={() => remove(row)}>Delete draft</Button></View>
        </View>)}
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions><Button disabled={busy} onPress={() => setOpen(false)}>Close</Button></Dialog.Actions>
    </Dialog></Portal>
  </View>;
}
