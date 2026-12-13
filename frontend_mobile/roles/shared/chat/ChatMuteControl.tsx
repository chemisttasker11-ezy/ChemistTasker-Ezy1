import React, { useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, IconButton, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { chatDomain } from '@chemisttasker/shared-core';
import { BlockedContactsPanel } from './ChatPrivacyControls';
import { getSessionGeneration } from '@/utils/authSession';

type State = Awaited<ReturnType<typeof chatDomain.getChatMute>>;
type Duration = Parameters<typeof chatDomain.setChatMute>[0];

export default function ChatMuteControl({ roomId, onBlocksChanged }: { roomId?: number; onBlocksChanged?: () => void }) {
  const label = roomId === undefined ? 'All chat notifications' : 'Conversation notifications';
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const lock = useRef(false);
  const [generation] = useState(getSessionGeneration);
  const current = () => mounted.current && generation === getSessionGeneration();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const load = async () => {
    if (!current() || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await chatDomain.getChatMute(roomId);
      if (current()) setState(result);
    } catch {
      if (current()) { setState(null); setError('Unable to load notification preferences. Please retry.'); }
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  const save = async (duration: Duration) => {
    if (!current() || lock.current || !state) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await chatDomain.setChatMute(duration, roomId);
      if (current()) setState(result);
    } catch {
      if (current()) setError('Unable to save notification preferences. Please retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  const muted = state?.muted === true && (!state.muted_until || Date.parse(state.muted_until) > Date.now());
  return <>
    <IconButton icon={muted ? 'volume-off' : 'volume-high'} accessibilityLabel={label} onPress={() => { setOpen(true); void load(); }} />
    <Portal>
      <Dialog visible={open} dismissable={!busy} onDismiss={() => { if (!busy) setOpen(false); }}>
        <Dialog.Title>{label}</Dialog.Title>
        <Dialog.ScrollArea>
          <ScrollView contentContainerStyle={{ gap: 10, paddingVertical: 12 }}>
            <Text>Silence new-message notifications without deleting messages or unread history. Muting all chats also silences individual conversations.</Text>
            {busy && <Text accessibilityLiveRegion="polite">Working…</Text>}
            {error ? <Text accessibilityRole="alert">{error}</Text> : null}
            {state && <Text accessibilityLiveRegion="polite">{muted ? (state.muted_until ? 'Muted until ' + new Date(state.muted_until).toLocaleString() : 'Muted until you turn it off') : 'Not muted for this scope'}</Text>}
            {!state && !busy && <Button onPress={() => void load()}>Retry</Button>}
            {state && chatDomain.CHAT_MUTE_CHOICES.map(choice => (
              <Button key={choice.value} disabled={busy} mode="outlined" onPress={() => void save(choice.value)}>{choice.label}</Button>
            ))}
            {roomId === undefined && open && <BlockedContactsPanel onChanged={onBlocksChanged} />}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions><Button disabled={busy} onPress={() => setOpen(false)}>Close</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  </>;
}
