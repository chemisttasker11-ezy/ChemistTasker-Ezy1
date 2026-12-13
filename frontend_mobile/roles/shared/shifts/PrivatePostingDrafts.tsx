import React, { useLayoutEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { capturePrivatePostingDraft, getApiConfig, postingPurchaseDraftSignature, privatePostingAutomaticWidening, privatePostingDrafts, type PrivatePostingDraft, type PrivatePostingDraftWrite, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { idempotencyKey } from '@/features/parity/utils';
import { getSessionGeneration } from '@/utils/authSession';

export type FreshDraftWriteState = 'idle' | 'pending' | 'conflict';

export default function PrivatePostingDrafts({ pharmacyId, draft, onRestore, selectedDraftRef, pendingWriteRef, onPendingWriteChange, disabled, freshDraftId, latestFreshDraft,
  onFreshDraftSaved, onFreshWriteState, canSaveFresh, automaticWideningHours }: {
  pharmacyId: number; draft: () => ShiftPostingDraft; onRestore: (row: PrivatePostingDraft) => boolean | void | Promise<boolean | void>; disabled: boolean;
  selectedDraftRef?: { current: PrivatePostingDraft | null };
  pendingWriteRef?: { current: PrivatePostingDraftWrite | null };
  onPendingWriteChange?: () => void;
  freshDraftId?: string;
  latestFreshDraft?: PrivatePostingDraft | null;
  onFreshDraftSaved?: (row: PrivatePostingDraft) => void;
  onFreshWriteState?: (state: FreshDraftWriteState) => void;
  canSaveFresh?: () => Promise<boolean>;
  automaticWideningHours?: number;
}) {
  const [rows, setRows] = useState<PrivatePostingDraft[]>([]);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const localSelected = useRef<PrivatePostingDraft | null>(null), localPending = useRef<PrivatePostingDraftWrite | null>(null);
  const selected = selectedDraftRef ?? localSelected;
  const pending = pendingWriteRef ?? localPending;
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const liveAutomaticWidening = useRef<number | undefined>(undefined);
  liveAutomaticWidening.current = automaticWideningHours;
  const cannotSaveNewDraft = () => liveAutomaticWidening.current !== undefined && !pending.current
    && !privatePostingAutomaticWidening({ everyHours: liveAutomaticWidening.current });
  const running = useRef(false), alive = useRef(false);
  const operation = useRef(0);
  const conflictRef = useRef(false), [freshConflict, setFreshConflict] = useState(false);
  const renderedSession = getSessionGeneration(), renderedOrigin = getApiConfig().baseURL;
  const liveDisabled = useRef(disabled);
  const liveCanSaveFresh = useRef(canSaveFresh);
  liveDisabled.current = disabled;
  liveCanSaveFresh.current = canSaveFresh;
  const scopeCurrent = () => alive.current && getSessionGeneration() === renderedSession
    && getApiConfig().baseURL === renderedOrigin;
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || liveDisabled.current || !scopeCurrent() || conflictRef.current) return;
    running.current = true; setBusy(true); setError(''); setMessage('');
    const intent = ++operation.current;
    const current = () => scopeCurrent() && operation.current === intent;
    if (freshDraftId) onFreshWriteState?.('pending');
    try {
      const verifyFreshSave = liveCanSaveFresh.current;
      if (freshDraftId && verifyFreshSave && (!await verifyFreshSave() || !current())) {
        if (current() && !liveDisabled.current) setError('Review the existing posting request before saving this draft. Your current form was kept.');
        return;
      }
      if (current() && !liveDisabled.current) await action(current);
    }
    catch (cause: any) { if (current()) {
      if ([401, 403].includes(cause?.status)) { setRows([]); setOpen(false); }
      if (freshDraftId && cause?.status === 409 && cause?.payload?.code === 'DRAFT_CHANGED') {
        pending.current = null; conflictRef.current = true; setFreshConflict(true);
        setError('This draft changed elsewhere. Your current edits are still visible. Start a fresh copy to save again.');
      } else {
        setError(cause?.payload?.detail || cause?.message || 'Unable to save the draft. Your form has been kept.');
      }
    } }
    finally {
      running.current = false;
      if (current()) {
        setBusy(false);
        if (freshDraftId) onFreshWriteState?.(conflictRef.current ? 'conflict' : pending.current ? 'pending' : 'idle');
      }
    }
  };
  const browse = () => run(async current => {
    const next = await privatePostingDrafts.list(pharmacyId);
    if (current()) { setRows(next); setOpen(true); }
  });
  const save = (asNew = false) => {
    if (cannotSaveNewDraft() || (asNew && pending.current !== null)) return;
    const requestedHours = liveAutomaticWidening.current;
    return run(async current => {
      // A previous ambiguous write can only replay its exact payload. If an
      // initial save's widening changed during preflight, require a new press.
      if (cannotSaveNewDraft() || (!pending.current && requestedHours !== liveAutomaticWidening.current)) return;
      if (asNew && pending.current !== null) return;
      if (!pending.current && freshDraftId && latestFreshDraft?.id === freshDraftId && latestFreshDraft.pharmacy_id === pharmacyId
        && latestFreshDraft.revision > (selected.current?.revision ?? 0)) selected.current = latestFreshDraft;
      pending.current ??= { id: (asNew ? undefined : selected.current?.id) ?? freshDraftId ?? idempotencyKey(), pharmacy_id: pharmacyId,
        expected_revision: asNew ? 0 : selected.current?.revision ?? 0, payload: capturePrivatePostingDraft(currentDraft.current(), requestedHours) };
      onPendingWriteChange?.();
      const submitted = pending.current;
      const row = await privatePostingDrafts.save(submitted).catch((cause: any) => {
        if (current() && !freshDraftId && (cause?.status === 404
          || (cause?.status === 409 && cause?.payload?.code === 'DRAFT_CHANGED'))) { pending.current = null; onPendingWriteChange?.(); }
        throw cause;
      });
      if (!current()) return;
      if (row.id !== submitted.id || row.pharmacy_id !== pharmacyId || row.revision !== submitted.expected_revision + 1
        || postingPurchaseDraftSignature(row.payload) !== postingPurchaseDraftSignature(submitted.payload)) {
        throw new Error('The new private draft could not be verified. Retry the exact saved request.');
      }
      selected.current = row; pending.current = null; onPendingWriteChange?.();
      if (freshDraftId) onFreshDraftSaved?.(row);
      setMessage(cannotSaveNewDraft() || postingPurchaseDraftSignature(capturePrivatePostingDraft(currentDraft.current(), liveAutomaticWidening.current))
        !== postingPurchaseDraftSignature(submitted.payload)
        ? 'The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.'
        : 'Draft saved privately until you delete it.');
    });
  };
  const load = (id: string) => run(async current => {
    if (pending.current) return;
    const row = await privatePostingDrafts.get(id);
    if (!current() || row.pharmacy_id !== pharmacyId) return;
    Alert.alert('Load saved draft?', 'This replaces the form you are currently editing.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Load', onPress: async () => {
        if (!current() || liveDisabled.current || pending.current) return;
        try {
          const restored = await onRestore(row);
          if (!current()) return;
          if (restored === false) { setError('The form could not be restored in this workspace.'); return; }
          selected.current = row; setOpen(false);
          setMessage('Draft loaded. Review dates, rates and audience before posting.');
        } catch (cause: any) { if (current()) setError(cause?.message || 'Unable to load this draft. Your current form has been kept.'); }
      } },
    ]);
  });
  const remove = (row: PrivatePostingDraft) => {
    if (pending.current?.id === row.id) return;
    const session = getSessionGeneration();
    Alert.alert('Delete saved draft?', 'This does not delete any posted shift.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => { if (!scopeCurrent() || session !== getSessionGeneration()) return; void run(async current => {
      if (pending.current?.id === row.id) return;
      await privatePostingDrafts.remove(row.id, row.revision);
      if (!current()) return;
      setRows(previous => previous.filter(item => item.id !== row.id));
      if (selected.current?.id === row.id) selected.current = null;
      setMessage('Saved draft deleted.');
    }); } },
    ]);
  };
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      <Button disabled={disabled || busy || freshConflict || cannotSaveNewDraft()} loading={busy} onPress={() => void save()}>Save private draft</Button>
      {!freshDraftId ? <>
        <Button disabled={disabled || busy} onPress={() => void browse()}>My saved drafts</Button>
        <Button disabled={disabled || busy || pending.current !== null || cannotSaveNewDraft()} onPress={() => void save(true)}>Save as new draft</Button>
      </> : null}
    </View>
    {cannotSaveNewDraft() && <Text accessibilityLiveRegion="polite">Choose a valid automatic widening interval before saving this draft.</Text>}
    {!!message && <Text accessibilityRole="alert">{message}</Text>}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    {!busy && pending.current !== null && <Text accessibilityLiveRegion="polite">Choose Save private draft to retry the earlier save.</Text>}
    <Portal><Dialog visible={open} onDismiss={() => { if (!busy) setOpen(false); }}>
      <Dialog.Title>My saved drafts</Dialog.Title>
      <Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 16 }}>
        {!rows.length && <Text>No saved drafts for this pharmacy.</Text>}
        {rows.map(row => <View key={row.id}>
          <Text>{row.payload.roleNeeded || 'Untitled shift'} · {new Date(row.updated_at).toLocaleString()}</Text>
          <Text>{row.payload.description?.slice(0, 120) || 'No description yet'}</Text>
          <View style={{ flexDirection: 'row' }}><Button disabled={busy || pending.current !== null} onPress={() => void load(row.id)}>Load draft</Button><Button disabled={busy || pending.current?.id === row.id} onPress={() => remove(row)}>Delete draft</Button></View>
        </View>)}
        {pending.current !== null && <Text accessibilityLiveRegion="polite">Close this list and choose Save private draft to retry the earlier save.</Text>}
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions><Button disabled={busy} onPress={() => setOpen(false)}>Close</Button></Dialog.Actions>
    </Dialog></Portal>
  </View>;
}
