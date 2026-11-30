import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Text, TextInput, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { finance, type FinanceInvoice } from '@chemisttasker/shared-core';
import { GuardedModal } from '@/components/security/GuardedModal';
import { getSessionGeneration } from '@/utils/authSession';

// A durable request identity, never an authentication credential.
const requestKey = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16);
});

export default function InvoiceReminderDialog({ invoice, onClose, onSent }: {
  invoice: FinanceInvoice; onClose: () => void; onSent: (detail: string) => void;
}) {
  const theme = useTheme();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const running = useRef(false);
  const alive = useRef(true);
  const session = useRef(getSessionGeneration());
  const intent = useRef<{ key: string; note: string } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const current = () => alive.current && session.current === getSessionGeneration();
  const send = async () => {
    if (running.current || !current()) return;
    running.current = true; setBusy(true); setError(''); setStatus('');
    intent.current ??= { key: requestKey(), note: note.trim() };
    try {
      const result = await finance.remind(invoice.id, invoice.version, intent.current.key, intent.current.note);
      if (!current()) return;
      if (result.status === 'sent') { onSent(result.detail); onClose(); }
      else setStatus(result.detail);
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'The reminder could not be sent. Retry to check the same request.');
    } finally {
      running.current = false;
      if (current()) setBusy(false);
    }
  };
  return <GuardedModal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text variant="headlineSmall">Send a reminder for {invoice.number}?</Text>
        <Text>Email {invoice.payload.customer?.email || 'the saved recipient'} with revision {invoice.version} attached as a PDF. You can add a note. One automatic reminder is sent four days after the invoice email is accepted if it remains unpaid.</Text>
        {!current() && <Text accessibilityRole="alert">Your session changed. Close this dialog and reopen the invoice in your current account.</Text>}
        {!!error && <Text accessibilityRole="alert" style={{ color: theme.colors.error }}>{error}</Text>}
        {!!status && <Text accessibilityLiveRegion="polite">{status}</Text>}
        <TextInput mode="outlined" multiline label="Note (optional)" value={note} maxLength={2000}
          disabled={busy || Boolean(intent.current) || !current()} onChangeText={setNote} />
        <Text variant="bodySmall">{intent.current ? 'Retry checks the same reminder and keeps your original note.' : 'Up to 2000 characters.'}</Text>
        <View style={{ gap: 12 }}>
          <Button mode="contained" loading={busy} disabled={busy || !current() || note.length > 2000} onPress={() => void send()}>{busy ? 'Sending…' : intent.current ? 'Retry or check reminder' : 'Send reminder'}</Button>
          <Button disabled={busy} onPress={onClose}>Cancel</Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  </GuardedModal>;
}
