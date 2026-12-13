import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { chatDomain } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';

export function BlockContactDialog({ roomId, userId, onClose, onBlocked }: {
  roomId: number; userId: number; onClose: () => void; onBlocked: () => void;
}) {
  const [generation] = useState(getSessionGeneration);
  const mounted = useRef(false);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && generation === getSessionGeneration();
  const submit = async () => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await chatDomain.blockChatContact(roomId, userId); if (current()) onBlocked(); }
    catch { if (current()) setError('Unable to block this contact. Check your access or connection and retry.'); }
    finally { lock.current = false; if (current()) setBusy(false); }
  };
  return <Portal><Dialog visible dismissable={!busy} onDismiss={() => { if (!busy) onClose(); }}>
    <Dialog.Title>Block direct messages?</Dialog.Title>
    <Dialog.Content>
      <Text>Neither of you will be able to send direct messages to the other. Your direct conversation will be hidden from you, not deleted. Shared pharmacy and team chats are unaffected. You can unblock this contact in chat settings.</Text>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </Dialog.Content>
    <Dialog.Actions><Button disabled={busy} onPress={onClose}>Cancel</Button><Button loading={busy} disabled={busy} onPress={() => void submit()}>Block</Button></Dialog.Actions>
  </Dialog></Portal>;
}

export function BlockedContactsPanel({ onChanged }: { onChanged?: () => void }) {
  const [generation] = useState(getSessionGeneration);
  const mounted = useRef(false);
  const lock = useRef(false);
  const [rows, setRows] = useState<chatDomain.BlockedChatContact[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = () => mounted.current && generation === getSessionGeneration();
  const load = async () => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { const data = await chatDomain.getBlockedChatContacts(); if (current()) setRows(data.results); }
    catch { if (current()) setError('Unable to load blocked contacts.'); }
    finally { lock.current = false; if (current()) setBusy(false); }
  };
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, []);
  const unblock = async (id: number) => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await chatDomain.unblockChatContact(id); if (current()) { setRows(previous => previous?.filter(row => row.user_id !== id) ?? null); onChanged?.(); } }
    catch { if (current()) setError('Unable to unblock contact. Please retry.'); }
    finally { lock.current = false; if (current()) setBusy(false); }
  };
  return <View style={{ gap: 8 }}>
    <Text variant="titleMedium">Blocked contacts</Text>
    {busy && <Text accessibilityLiveRegion="polite">Working…</Text>}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {rows === null && !busy && <Button onPress={() => void load()}>Retry</Button>}
    {rows?.length === 0 && <Text>No blocked contacts.</Text>}
    {rows?.map(row => <View key={row.user_id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ flex: 1 }}>{row.name}</Text><Button disabled={busy} onPress={() => void unblock(row.user_id)}>Unblock</Button>
    </View>)}
  </View>;
}
