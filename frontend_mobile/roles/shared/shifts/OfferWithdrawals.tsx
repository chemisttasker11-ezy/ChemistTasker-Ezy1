import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Portal, Text, TextInput } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { offerWithdrawals, withdrawalReasonValid, type WithdrawableOffer } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration as generation } from '@/utils/authSession';

type Pending = { scope: string; offer: WithdrawableOffer; reason: string };

export function OfferWithdrawals({ shiftId, onChanged }: { shiftId: number; onChanged: () => unknown }) {
  const { user } = useAuth();
  const sessionAtRender = generation();
  const scope = `${user?.id ?? 'none'}:${shiftId}:${sessionAtRender}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const [panel, setPanel] = useState<{ scope: string; rows: WithdrawableOffer[] } | null>(null);
  const [selected, setSelected] = useState<WithdrawableOffer | null>(null), [reason, setReason] = useState('');
  const [storedPending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false);
  const pending = storedPending?.scope === scope ? storedPending : null;
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const operation = useRef(0), running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { operation.current++; running.current = false; setPanel(null); setSelected(null); setPending(null); setReason(''); setBusy(false); setError(''); setNotice(''); }, [scope]);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || !user?.id || !alive.current || scopeRef.current !== scope || sessionAtRender !== generation()) return;
    running.current = true; setBusy(true); setError(''); setNotice('');
    const intent = ++operation.current, session = generation();
    const current = () => alive.current && scopeRef.current === scope && operation.current === intent && session === generation();
    try { await action(current); }
    catch (cause: any) { if (current()) {
      if ([401, 403, 404].includes(cause?.status)) { setPanel(null); setSelected(null); setPending(null); }
      setError(cause?.message || 'Unable to load pending offers.');
    } }
    finally { if (operation.current === intent) running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    if (pending) { setPanel({ scope, rows: [pending.offer] }); setSelected(pending.offer); return; }
    const rows = await offerWithdrawals.list(shiftId);
    if (current()) { setPanel({ scope, rows }); setSelected(null); setReason(''); }
  });
  const confirm = () => run(async current => {
    const request = pending || (panel?.scope === scope && selected && withdrawalReasonValid(reason) ? { scope, offer: selected, reason: reason.trim() } : null);
    if (!request) return;
    setPending(request);
    try { await offerWithdrawals.withdraw(request.offer.id, request.reason); }
    catch (cause: any) {
      if (!current()) return;
      if (cause?.status >= 400 && cause?.status < 500 && ![408, 429].includes(cause.status)) {
        setPending(null);
        if ([401, 403, 404].includes(cause.status)) { setPanel(null); setSelected(null); }
        setError(cause?.message || 'This offer can no longer be withdrawn. Refresh the list.');
      } else setError('The result is not confirmed. Retry this same withdrawal to check its outcome.');
      return;
    }
    if (!current()) return;
    setPending(null); setSelected(null); setPanel(null); setReason('');
    setNotice('Offer withdrawn. Your reason is included in the worker’s notices according to their preferences.');
    try { await onChanged(); }
    catch { if (current()) setError('The withdrawal is recorded, but the list could not refresh. Reopen it to check the remaining offers.'); }
  });
  const visible = panel?.scope === scope;
  return <View style={{ gap: 8 }}>
    <Button disabled={busy} onPress={() => void browse()}>{pending ? 'Review pending withdrawal' : 'Withdraw an offer'}</Button>
    {!!error && <Text accessibilityRole="alert">{error}</Text>}{!!notice && <Text>{notice}</Text>}
    <Portal><Dialog visible={visible} onDismiss={() => { if (!busy) setPanel(null); }}>
      <Dialog.Title>Withdraw an unconfirmed offer</Dialog.Title>
      <Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 16 }}>
        <Text>Choose an offer and explain the change to the worker. Confirmed bookings use the cancellation process.</Text>
        {visible && !selected && !panel.rows.length && <Text>No unconfirmed offers are available.</Text>}
        {visible && !selected && panel.rows.map(row => <Button key={row.id} disabled={busy} onPress={() => { setSelected(row); setReason(''); }}>
          Review {row.worker_name} · Offer #{row.id}{row.date ? ` · ${row.date}` : ''}
        </Button>)}
        {visible && selected && <>
          <Text>{selected.worker_name} · Offer #{selected.id}</Text>
          <TextInput label="Reason for the worker" multiline value={reason} disabled={busy || !!pending}
            maxLength={2000} onChangeText={setReason} />
          <Text>This reason is included in the worker’s app and email notices, subject to their notification preferences. Keep anonymous pharmacy details private.</Text>
          {pending && <Text>Retrying sends the same recorded reason.</Text>}
        </>}
        {!!error && <Text accessibilityRole="alert">{error}</Text>}
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions>
        <Button disabled={busy} onPress={() => setPanel(null)}>Close</Button>
        {selected && <Button disabled={busy || (!pending && !withdrawalReasonValid(reason))} onPress={() => void confirm()}>
          {pending ? 'Retry withdrawal' : 'Withdraw offer'}
        </Button>}
      </Dialog.Actions>
    </Dialog></Portal>
  </View>;
}
