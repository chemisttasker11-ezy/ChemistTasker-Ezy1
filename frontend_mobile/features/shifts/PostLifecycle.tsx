import React, { useEffect, useState } from 'react';
import { ScrollView, TouchableOpacity } from 'react-native';
import { Button, Portal, Text, TextInput } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { ArchiveX, RotateCcw } from 'lucide-react-native';
import { postLifecycleReasonValid, type Shift } from '@chemisttasker/shared-core';
import { colors, touch } from '@/constants/tokens';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { usePostLifecycle } from './usePostLifecycle';

export function PostLifecycleControl({ shiftId, postingState, onChanged }: {
  shiftId: number; postingState?: Shift['postingState']; onChanged: () => unknown;
}) {
  const [open, setOpen] = useState(false);
  const data = usePostLifecycle({ shiftId, active: open, onChanged });
  const withdrawn = (data.row?.state ?? postingState?.state) === 'WITHDRAWN';
  const label = data.pending ? 'Check previous post change' : withdrawn ? 'Reopen post' : 'Withdraw post';
  return <>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} disabled={data.busy}
      style={{ minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' }}
      onPress={event => { event.stopPropagation(); setOpen(true); }}>
      {withdrawn ? <RotateCcw size={18} color={colors.textMuted} /> : <ArchiveX size={18} color={colors.textMuted} />}
    </TouchableOpacity>
    {open ? <PostLifecycleDialog data={data} onClose={() => setOpen(false)} /> : null}
  </>;
}

function PostLifecycleDialog({ data, onClose }: { data: ReturnType<typeof usePostLifecycle>; onClose: () => void }) {
  const guard = useUnsavedChangesGuard({ reason: data.reason, pending: Boolean(data.pending) }, {
    enabled: true, saving: data.busy,
    message: data.pending ? 'This post change is not confirmed. Stay to check the same request, or leave and review the post later.' : 'Leave without recording this post change?',
  });
  useEffect(() => { guard.markClean({ reason: '', pending: false }); }, [data.scope, data.row?.revision]);
  const close = () => { if (!data.busy) guard.confirmDiscard(() => { if (data.discard()) onClose(); }); };
  const action = data.pending?.action ?? (data.row?.state === 'WITHDRAWN' ? 'reopen' : 'withdraw');
  return (
    <Portal><Dialog visible onDismiss={close} style={{ maxHeight: '85%' }}>
      <Dialog.Title>Review post status</Dialog.Title>
      <Dialog.ScrollArea style={{ flexShrink: 1 }}><ScrollView contentContainerStyle={{ gap: 16, paddingVertical: 12 }}>
        {data.busy ? <Text accessibilityRole="progressbar">Checking the current post…</Text> : null}
        {data.error ? <Text accessibilityRole="alert">{data.error}</Text> : null}
        {data.notice ? <Text>{data.notice}</Text> : null}
        {data.pending ? <Text>The previous result is not confirmed. Checking it uses the same recorded decision and note.</Text> : null}
        {data.row ? <>
          <Text variant="titleMedium">Post #{data.row.shift_id} · {data.row.state === 'WITHDRAWN' ? 'Withdrawn' : 'Open'}</Text>
          <Text>{action === 'withdraw'
            ? 'Withdraw this unconfirmed post from discovery and close its pending applications and offers. It stays in Active Shifts for review or reopening.'
            : 'Reopen this same post with its existing identity. Workers must apply or accept again; previous consent is not restored.'}</Text>
          <Text>Confirmed bookings, roster-linked work and a post owned by an active payment attempt use their existing change workflows.</Text>
          <TextInput label={action === 'withdraw' ? 'Optional withdrawal note' : 'Optional reopening note'} multiline value={data.reason}
            disabled={data.busy || Boolean(data.pending)} maxLength={1000} onChangeText={data.editReason} />
          <Text variant="bodySmall">Add a note of up to 1,000 characters for this recorded decision.</Text>
        </> : null}
        <Button disabled={data.busy || Boolean(data.pending)} onPress={data.refresh}>Refresh post status</Button>
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions>
        <Button disabled={data.busy} onPress={close}>Close</Button>
        {data.row || data.pending ? <Button mode="contained" disabled={data.busy || (!data.pending && !postLifecycleReasonValid(data.reason))} onPress={() => void data.confirm()}>
          {data.pending ? 'Check previous request' : action === 'withdraw' ? 'Confirm withdrawal' : 'Confirm reopening'}
        </Button> : null}
      </Dialog.Actions>
    </Dialog></Portal>
  );
}
