import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Portal, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { agreementEmailStatus, bookingAgreements, type BookingAgreementSummary } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { nativeFileBytes } from '@/features/parity/nativeFileBytes';

export function BookingAgreements({ shiftId }: { shiftId: number }) {
  const { user } = useAuth();
  const scope = `${user?.id ?? 'none'}:${shiftId}:${getSessionGeneration()}`;
  const scopeRef = useRef(scope); scopeRef.current = scope;
  const [panel, setPanel] = useState<{ scope: string; rows: BookingAgreementSummary[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef(0), running = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { operation.current++; running.current = false; setPanel(null); setBusy(false); setError(''); }, [scope]);
  const run = async (action: (current: () => boolean) => Promise<void>) => {
    if (running.current || !user?.id) return;
    running.current = true; setBusy(true); setError('');
    const intent = ++operation.current, session = getSessionGeneration();
    const current = () => alive.current && scopeRef.current === scope && operation.current === intent && session === getSessionGeneration();
    try { await action(current); }
    catch (cause: any) { if (current()) { if ([401, 403, 404].includes(cause?.status)) setPanel(null); setError(cause?.message || 'Unable to open the agreement.'); } }
    finally { if (operation.current === intent) running.current = false; if (current()) setBusy(false); }
  };
  const browse = () => run(async current => {
    const rows = await bookingAgreements.list(shiftId);
    if (current()) setPanel({ scope, rows });
  });
  const download = (row: BookingAgreementSummary) => run(async current => {
    if (!(await Sharing.isAvailableAsync())) throw new Error('PDF sharing is unavailable on this device.');
    if (!current()) return;
    const blob = await bookingAgreements.pdf(row.id);
    if (!current()) return;
    const bytes = await nativeFileBytes(blob);
    if (!current()) return;
    if (bytes.length < 5 || [37, 80, 68, 70, 45].some((value, index) => bytes[index] !== value)) throw new Error('The agreement could not be opened as a PDF.');
    const file = new File(Paths.cache, `booking-agreement-${row.offer_id}-${Date.now()}.pdf`);
    try {
      file.create({ overwrite: false }); await file.write(bytes);
      if (!current()) return;
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Agreed shift terms' });
    } finally { try { file.delete(); } catch { /* The share provider may already have removed it. */ } }
  });
  const visible = panel?.scope === scope;
  return <View style={{ gap: 8 }}>
    <Button disabled={busy} onPress={() => void browse()}>Agreed terms PDF</Button>
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    <Portal><Dialog visible={visible} onDismiss={() => { if (!busy) setPanel(null); }}>
      <Dialog.Title>Agreed shift terms</Dialog.Title>
      <Dialog.ScrollArea><ScrollView contentContainerStyle={{ gap: 16 }}>
        {visible && !panel.rows.length && <Text>No agreement copy is available yet. For an anonymous pharmacy, confirm the booking first.</Text>}
        {visible && panel.rows.map(row => <View key={row.id}>
          <Text>{row.worker_name} · {row.current ? 'Latest terms' : 'Earlier terms'}</Text>
          <Text>{new Date(row.created_at).toLocaleString()} · {agreementEmailStatus(row.email_status)}</Text>
          <Button disabled={busy} onPress={() => void download(row)}>Download PDF · {row.version.slice(0, 12)}</Button>
        </View>)}
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions><Button disabled={busy} onPress={() => setPanel(null)}>Close</Button></Dialog.Actions>
    </Dialog></Portal>
  </View>;
}
