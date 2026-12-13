import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Portal, RadioButton, Text, TextInput } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { chatDomain } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';

type Target = chatDomain.ChatReportTarget;
type Reason = chatDomain.ChatReportReason;
export default function ChatReportDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const [reason, setReason] = useState<Reason | ''>('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  const [generation] = useState(getSessionGeneration);
  const current = () => mounted.current && generation === getSessionGeneration();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const send = async () => {
    if (!current() || lock.current || !reason || done) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await chatDomain.submitChatReport(target, reason, details);
      if (current()) setDone(true);
    } catch {
      if (current()) setError('Unable to submit this report. Check your access or connection and retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  return <Portal><Dialog visible dismissable={!busy} onDismiss={() => { if (!busy) onClose(); }}>
    <Dialog.Title>{target.kind === 'message' ? 'Report message' : 'Report participant'}</Dialog.Title>
    <Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 10, paddingVertical: 12 }}>
      {done ? <Text accessibilityLiveRegion="polite">Report received. Thank you for letting us know.</Text> : <>
        <Text>Your report is private and goes to the moderation team. The other participant will not be told that you submitted it.</Text>
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        <RadioButton.Group value={reason} onValueChange={value => { if (!busy) setReason(value as Reason); }}>
          <View>{chatDomain.CHAT_REPORT_REASONS.map(item => <RadioButton.Item key={item.value} value={item.value} label={item.label} disabled={busy} />)}</View>
        </RadioButton.Group>
        <TextInput mode="outlined" multiline label="Additional details (optional)" maxLength={500} value={details} disabled={busy} onChangeText={setDetails} />
        <Text variant="bodySmall">Avoid including unnecessary personal or patient details.</Text>
      </>}
    </ScrollView></Dialog.ScrollArea>
    <Dialog.Actions>
      <Button disabled={busy} onPress={onClose}>{done ? 'Close' : 'Cancel'}</Button>
      {!done && <Button disabled={!reason || busy} loading={busy} onPress={() => void send()}>Submit report</Button>}
    </Dialog.Actions>
  </Dialog></Portal>;
}
